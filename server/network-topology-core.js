/**
 * network-topology-core.js
 *
 * Pure logic (no I/O, no Kuma imports) for the network topology map:
 *  - parseNagiosHosts : Nagios `define host` blocks -> parent edges (template `use` + `+` / `null` aware)
 *  - parseIdentity / parseLldp / parseCdp : flat SNMP varbinds -> device identity / neighbours
 *  - resolveNeighbors : neighbours -> edges between known devices (mgmt IP > chassis MAC > sysName)
 *  - mergeGraph : cfg edges + discovered edges -> one edge list with a confidence state
 *
 * Varbind shape used everywhere: { oid: "1.3.6...", value: Buffer|string|number }
 *
 * Compatibility notes (reliable sources: IEEE 802.1AB LLDP-MIB, CISCO-CDP-MIB,
 * IF-MIB, BRIDGE-MIB, ENTITY-MIB practice from LibreNMS / Observium / net-snmp):
 *  - LLDP standard OIDs work on modern Cisco, Aruba OS-CX, HPE Comware, Juniper,
 *    Extreme, Huawei (with iso view), Broadcom, etc.
 *  - CDP remains Cisco-centric but many third-party devices still answer it.
 *  - Identity: sysName + bridge address + LLDP local chassis + ifPhysAddress (when walked)
 *    + optional ENTITY physical serial / model for richer matching.
 *  - Chassis / Port ID subtypes beyond MAC are decoded so networkAddress and
 *    interfaceName values are still usable for correlation.
 */

"use strict";

// ─── OIDs (standard + widely implemented) ─────────────────────────────────────

const OID = {
    // MIB-II system
    sysDescr: "1.3.6.1.2.1.1.1.0",
    sysObjectID: "1.3.6.1.2.1.1.2.0",
    sysName: "1.3.6.1.2.1.1.5.0",

    // BRIDGE-MIB
    bridgeAddress: "1.3.6.1.2.1.17.1.1.0", // dot1dBaseBridgeAddress

    // IF-MIB (base of tables)
    ifPhysAddress: "1.3.6.1.2.1.2.2.1.6",   // ifPhysAddress (walk)
    ifName: "1.3.6.1.2.1.31.1.1.1.1",       // ifName
    ifDescr: "1.3.6.1.2.1.2.2.1.2",         // ifDescr

    // LLDP-MIB (IEEE 802.1AB) – local
    lldpLocChassisIdSubtype: "1.0.8802.1.1.2.1.3.1.0",
    lldpLocChassisId: "1.0.8802.1.1.2.1.3.2.0",
    lldpLocSysName: "1.0.8802.1.1.2.1.3.3.0",
    lldpLocSysDesc: "1.0.8802.1.1.2.1.3.4.0",
    lldpLocPortEntry: "1.0.8802.1.1.2.1.3.7.1", // .2 idSubtype .3 id .4 desc ; index: localPortNum

    // LLDP-MIB – remote
    lldpRemEntry: "1.0.8802.1.1.2.1.4.1.1", // .4 chassisIdSubtype .5 chassisId .6 portIdSubtype .7 portId .8 portDesc .9 sysName .10 sysDesc
    lldpRemManAddrEntry: "1.0.8802.1.1.2.1.4.2.1", // index: timeMark.localPortNum.remIndex.addrSubtype.addr(len-prefixed)

    // CISCO-CDP-MIB
    cdpCacheEntry: "1.3.6.1.4.1.9.9.23.1.2.1.1", // .3 addrType .4 address .6 deviceId .7 devicePort .8 platform .17 sysName

    // ENTITY-MIB (optional richer identity – many vendors implement at least entPhysicalSerialNum / ModelName)
    entPhysicalSerialNum: "1.3.6.1.2.1.47.1.1.1.1.11", // walk, take first non-empty chassis-ish
    entPhysicalModelName: "1.3.6.1.2.1.47.1.1.1.1.13",
    entPhysicalName: "1.3.6.1.2.1.47.1.1.1.1.7",
};

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * @param {string} s text
 * @returns {boolean} true for a valid dotted IPv4
 */
function isIpv4(s) {
    const m = IPV4.exec(String(s));
    return !!m && m.slice(1).every((x) => Number(x) <= 255);
}

// ─── value helpers ────────────────────────────────────────────────────────────

/**
 * @param {Buffer|string|number|null|undefined} v SNMP value
 * @returns {string} printable text (control characters removed)
 */
function toText(v) {
    if (v === null || v === undefined) {
        return "";
    }
    const s = Buffer.isBuffer(v) ? v.toString("utf8") : String(v);
    // eslint-disable-next-line no-control-regex
    return s.replace(/[\u0000-\u001f\u007f]/g, "").trim();
}

/**
 * @param {Buffer|string} v 6 raw bytes (or an already formatted MAC)
 * @returns {string} "aa:bb:cc:dd:ee:ff" (lower case), "" when not a MAC
 */
function toMac(v) {
    if (Buffer.isBuffer(v)) {
        if (v.length === 6) {
            return [ ...v ].map((b) => b.toString(16).padStart(2, "0")).join(":");
        }
        // Some agents return 8-byte values with leading length or padding
        if (v.length === 8 && v[0] === 0 && v[1] === 6) {
            return [ ...v.slice(2) ].map((b) => b.toString(16).padStart(2, "0")).join(":");
        }
        return "";
    }
    const s = String(v ?? "").trim().toLowerCase();
    // Accept aa:bb:..., aa-bb-..., aabb.ccdd.eeff, or plain 12 hex
    const hex = s.replace(/[^0-9a-f]/g, "");
    if (hex.length === 12) {
        return hex.match(/.{2}/g).join(":");
    }
    return /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/.test(s) ? s.replace(/-/g, ":") : "";
}

/**
 * Decode LLDP Chassis ID / Port ID according to subtype (IEEE 802.1AB).
 * Returns { kind: "mac"|"ip"|"ifname"|"local"|"other", value: string }
 * @param {number} subtype
 * @param {*} raw
 * @returns {{kind: string, value: string}}
 */
function decodeLldpId(subtype, raw) {
    const st = Number(subtype);
    if (st === 4) { // macAddress
        const m = toMac(raw);
        return m ? { kind: "mac", value: m } : { kind: "other", value: toText(raw) };
    }
    if (st === 5) { // networkAddress – first byte is IANA Address Family (1 = IPv4)
        if (Buffer.isBuffer(raw) && raw.length >= 5 && raw[0] === 1) {
            const ip = [ raw[1], raw[2], raw[3], raw[4] ].join(".");
            if (isIpv4(ip)) {
                return { kind: "ip", value: ip };
            }
        }
        return { kind: "other", value: toText(raw) };
    }
    if (st === 6 || st === 7) { // interfaceName / local
        return { kind: st === 6 ? "ifname" : "local", value: toText(raw) };
    }
    if (st === 3) { // macAddress (older docs sometimes list 3)
        const m = toMac(raw);
        if (m) {
            return { kind: "mac", value: m };
        }
    }
    return { kind: "other", value: toText(raw) || (Buffer.isBuffer(raw) ? raw.toString("hex") : "") };
}

/**
 * Index part of an OID below a prefix.
 * @param {string} oid full OID
 * @param {string} prefix column / table OID
 * @returns {number[]|null} numeric index components, null when not below the prefix
 */
function suffixOf(oid, prefix) {
    if (!oid.startsWith(prefix + ".")) {
        return null;
    }
    const parts = oid.slice(prefix.length + 1).split(".").map(Number);
    return parts.every(Number.isInteger) ? parts : null;
}

/**
 * Primary normalised name: lower case, domain removed (not for IPs / MACs),
 * trailing "(ip)" / "[type]" of a Kuma monitor name removed.
 * @param {string} s name
 * @returns {string} normalised name ("" when empty)
 */
function normName(s) {
    let n = String(s ?? "").trim();
    // drop trailing [tag] or (ip)
    n = n.replace(/\s*\[[^\]]*\]\s*$/, "").replace(/\s*\(\s*\d{1,3}(?:\.\d{1,3}){3}\s*\)\s*$/, "").trim().toLowerCase();
    // FQDN -> short hostname
    if (n && !isIpv4(n) && !toMac(n) && n.includes(".")) {
        n = n.split(".")[0];
    }
    return n;
}

/** Compact form: remove separators so "dc-5" and "dc5" share a key. */
function compactName(s) {
    return String(s || "").toLowerCase().replace(/[\s_\-./]+/g, "");
}

/**
 * Extra lookup keys so cfg host_name "SRTH-SW-OPD-FL2-DC5" matches sysName "SRTH-SW-DC-5".
 * Returns unique non-empty keys, longest first (prefer more specific matches).
 * @param {string} s raw name
 * @returns {string[]} keys
 */
function nameKeys(s) {
    const base = normName(s);
    if (!base) {
        return [];
    }
    const keys = new Set([ base, compactName(base) ]);

    // strip leading site / numeric prefixes repeatedly: "1srth-", "srth-", "mec-"
    let stripped = base;
    for (let i = 0; i < 3; i++) {
        const next = stripped.replace(/^(?:\d+)?[a-z]{2,10}-/i, "");
        if (!next || next === stripped) {
            break;
        }
        stripped = next;
        keys.add(stripped);
        keys.add(compactName(stripped));
    }

    const parts = base.split(/[-_]/).filter(Boolean);
    if (parts.length >= 2) {
        keys.add(parts[parts.length - 1]);
        keys.add(compactName(parts[parts.length - 1]));
        if (parts.length >= 3) {
            keys.add(parts.slice(-2).join("-"));
            keys.add(compactName(parts.slice(-2).join("-")));
            keys.add(parts.slice(-3).join("-"));
            keys.add(compactName(parts.slice(-3).join("-")));
        }
        // drop common middle tokens (site / role / floor) then rejoin
        const drop = new Set([ "sw", "switch", "opd", "opdn", "er", "fl1", "fl2", "fl3", "fl4", "fl5", "fl6", "fl7", "fl8", "fl9", "flg", "cc", "dc", "exp", "cent", "central" ]);
        const core = parts.filter((p) => !drop.has(p) || /^\d+$/.test(p) || /^(dc|cc|fl)\d+/i.test(p));
        // keep tokens like dc5, dc-5 style: if part is "dc" and next is digits, merge
        const merged = [];
        for (let i = 0; i < parts.length; i++) {
            if (/^(dc|cc|fl|sw)$/i.test(parts[i]) && i + 1 < parts.length && /^\d+[a-z]*$/i.test(parts[i + 1])) {
                merged.push(parts[i] + parts[i + 1]);
                i++;
            } else {
                merged.push(parts[i]);
            }
        }
        for (const m of merged) {
            if (m.length >= 3) {
                keys.add(m);
                keys.add(compactName(m));
            }
        }
        if (core.length) {
            keys.add(core.join("-"));
            keys.add(compactName(core.join("-")));
            keys.add(core[core.length - 1]);
        }
    }

    keys.add(base.replace(/\s+/g, ""));
    return [ ...keys ].filter((k) => k && k.length >= 2).sort((a, b) => b.length - a.length);
}

// ─── Nagios cfg ───────────────────────────────────────────────────────────────

const MAX_INHERIT_DEPTH = 10;

/**
 * Parse Nagios `define host` blocks and return the parent edges.
 * Handles templates (`use`, `register 0`), additive inheritance (`+value`), `null`, several parents,
 * case-insensitive names, unknown parents, self parents and reports parent cycles.
 * @param {string} text cfg file text
 * @returns {{hosts: {name: string, ip: string}[], edges: {child: {name: string, ip: string}, parent: {name: string, ip: string}}[], unresolved: {host: string, parent: string, reason: string}[], cycles: number, templates: number}} result
 */
function parseNagiosHosts(text) {
    const src = String(text ?? "").replace(/^\uFEFF/, "");
    // Line scanner (linear time): `define host {` starts a block at the beginning of a line, the first `}` ends it.
    // (A regex like /define host \{[\s\S]*?\}/ is quadratic on input with many unclosed blocks.)
    const blocks = [];
    let cur = null;
    const feed = (rawLine) => {
        let text = rawLine.split(";")[0];
        const closed = text.includes("}");
        if (closed) {
            text = text.split("}")[0];
        }
        const line = text.trim();
        if (line && !line.startsWith("#")) {
            const mm = /^(\S+)\s+(.*)$/.exec(line);
            if (mm) {
                cur[mm[1].toLowerCase()] = mm[2].trim();
            }
        }
        if (closed) {
            blocks.push(cur);
            cur = null;
        }
    };
    for (const raw of src.split(/\r?\n/)) {
        if (!cur) {
            const m = /^\s*define\s+host\s*\{(.*)$/i.exec(raw);
            if (m) {
                cur = {};
                feed(m[1]);
            }
        } else {
            feed(raw);
        }
    }

    const templates = new Map();
    for (const b of blocks) {
        if (b.name) {
            templates.set(b.name.toLowerCase(), b);
        }
    }

    /**
     * Value of a directive including inherited ones (`+` appends to the inherited value, `null` clears it).
     * @param {object} block host / template block
     * @param {string} key directive
     * @param {number} depth recursion guard
     * @param {Set<object>} seen visited blocks (cycle guard)
     * @returns {string|undefined} value
     */
    const valueOf = (block, key, depth = 0, seen = new Set()) => {
        if (depth > MAX_INHERIT_DEPTH || seen.has(block)) {
            return undefined;
        }
        seen.add(block);
        const own = block[key];
        const inheritedOf = () => {
            for (const u of String(block.use || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) {
                const t = templates.get(u);
                if (t) {
                    const v = valueOf(t, key, depth + 1, new Set(seen));
                    if (v !== undefined) {
                        return v;
                    }
                }
            }
            return undefined;
        };
        if (own === undefined) {
            return inheritedOf();
        }
        if (own.startsWith("+")) {
            const inh = inheritedOf();
            return [ inh, own.slice(1) ].filter((x) => x !== undefined && x !== "").join(",");
        }
        return own;
    };

    const hosts = [];
    const byName = new Map();
    const byIp = new Map();
    for (const b of blocks) {
        if (!b.host_name || b.register === "0") {
            continue;
        }
        const ip = valueOf(b, "address");
        if (!ip) {
            continue;
        }
        const h = { name: b.host_name, ip: ip.trim(), block: b };
        if (!byName.has(h.name.toLowerCase())) {
            hosts.push(h);
            byName.set(h.name.toLowerCase(), h);
            byIp.set(h.ip.toLowerCase(), h);
        }
    }

    const edges = [];
    const unresolved = [];
    const seenEdge = new Set();
    for (const h of hosts) {
        const raw = valueOf(h.block, "parents");
        for (const pn of String(raw ?? "").split(",").map((x) => x.trim()).filter((x) => x && x.toLowerCase() !== "null")) {
            const p = byName.get(pn.toLowerCase()) || byIp.get(pn.toLowerCase());
            if (!p) {
                unresolved.push({ host: h.name, parent: pn, reason: "unknown-parent" });
            } else if (p === h) {
                unresolved.push({ host: h.name, parent: pn, reason: "self-parent" });
            } else {
                const key = `${h.ip}>${p.ip}`;
                if (!seenEdge.has(key)) {
                    seenEdge.add(key);
                    edges.push({ child: { name: h.name, ip: h.ip }, parent: { name: p.name, ip: p.ip } });
                }
            }
        }
    }

    // parent cycles (a -> b -> a ...): reported, the layout copes with them
    const parentsOf = new Map();
    for (const e of edges) {
        if (!parentsOf.has(e.child.ip)) {
            parentsOf.set(e.child.ip, []);
        }
        parentsOf.get(e.child.ip).push(e.parent.ip);
    }
    let cycles = 0;
    const state = new Map(); // 1 = visiting, 2 = done
    const visit = (ip) => {
        state.set(ip, 1);
        for (const p of parentsOf.get(ip) || []) {
            if (state.get(p) === 1) {
                cycles++;
            } else if (!state.has(p)) {
                visit(p);
            }
        }
        state.set(ip, 2);
    };
    for (const ip of parentsOf.keys()) {
        if (!state.has(ip)) {
            visit(ip);
        }
    }

    return {
        hosts: hosts.map((h) => ({ name: h.name, ip: h.ip })),
        edges,
        unresolved,
        cycles,
        templates: [ ...templates.values() ].length,
    };
}

// ─── SNMP parsers ─────────────────────────────────────────────────────────────

/**
 * Own identity (sysName + MAC addresses + optional model/serial) from identity GETs / short walks.
 * @param {{oid: string, value: *}[]} vbs varbinds
 * @returns {{sysName: string, sysDescr: string, sysObjectID: string, macs: string[], model: string, serial: string}} identity
 */
function parseIdentity(vbs) {
    const get = (oid) => vbs.find((v) => v.oid === oid)?.value;
    const macs = new Set();

    const bridge = toMac(get(OID.bridgeAddress));
    if (bridge) {
        macs.add(bridge);
    }

    const locSt = Number(get(OID.lldpLocChassisIdSubtype));
    const locId = decodeLldpId(locSt, get(OID.lldpLocChassisId));
    if (locId.kind === "mac" && locId.value) {
        macs.add(locId.value);
    }

    // ifPhysAddress entries (from a short walk)
    for (const { oid, value } of vbs) {
        if (oid.startsWith(OID.ifPhysAddress + ".")) {
            const m = toMac(value);
            if (m) {
                macs.add(m);
            }
        }
    }

    // ENTITY-MIB: first non-empty serial / model (often chassis)
    let serial = "";
    let model = "";
    for (const { oid, value } of vbs) {
        if (!serial && oid.startsWith(OID.entPhysicalSerialNum + ".")) {
            const t = toText(value);
            if (t && t.length > 2 && !/^not\s*specified$/i.test(t)) {
                serial = t;
            }
        }
        if (!model && oid.startsWith(OID.entPhysicalModelName + ".")) {
            const t = toText(value);
            if (t && t.length > 1) {
                model = t;
            }
        }
    }

    const sysName = toText(get(OID.sysName)) || toText(get(OID.lldpLocSysName));
    return {
        sysName,
        sysDescr: toText(get(OID.sysDescr)),
        sysObjectID: toText(get(OID.sysObjectID)),
        macs: [ ...macs ],
        model,
        serial,
    };
}

/**
 * Port name from an LLDP (sub)type + id + description: interface names win over MACs / free text.
 * @param {number} subtype LLDP PortIdSubtype (5 = interfaceName, 3 = macAddress ...)
 * @param {*} id port id value
 * @param {*} desc port description value
 * @returns {string} port name
 */
function lldpPortName(subtype, id, desc) {
    const d = toText(desc);
    const decoded = decodeLldpId(subtype, id);
    if (decoded.kind === "ifname" || decoded.kind === "local") {
        return decoded.value || d;
    }
    if (decoded.kind === "mac") {
        return d || decoded.value;
    }
    // Prefer human-readable description when the id is opaque
    return d || decoded.value;
}

/**
 * LLDP neighbours of a device.
 * @param {{oid: string, value: *}[]} vbs varbinds of lldpRemEntry, lldpRemManAddrEntry and lldpLocPortEntry
 * @returns {{via: string, localPort: string, remPort: string, remChassisMac: string, remSysName: string, remIps: string[], remChassisId: string}[]} neighbours
 */
function parseLldp(vbs) {
    const loc = new Map(); // localPortNum -> { st, id, desc }
    const rem = new Map(); // "t.l.i" -> record
    const addrs = new Map(); // "t.l.i" -> ip[]

    for (const { oid, value } of vbs) {
        let ix = suffixOf(oid, OID.lldpLocPortEntry + ".2");
        if (ix && ix.length === 1) {
            loc.set(ix[0], { ...(loc.get(ix[0]) || {}), st: Number(value) });
            continue;
        }
        ix = suffixOf(oid, OID.lldpLocPortEntry + ".3");
        if (ix && ix.length === 1) {
            loc.set(ix[0], { ...(loc.get(ix[0]) || {}), id: value });
            continue;
        }
        ix = suffixOf(oid, OID.lldpLocPortEntry + ".4");
        if (ix && ix.length === 1) {
            loc.set(ix[0], { ...(loc.get(ix[0]) || {}), desc: value });
            continue;
        }
        for (const [ col, field ] of [
            [ 4, "chSt" ], [ 5, "ch" ], [ 6, "pSt" ], [ 7, "p" ],
            [ 8, "pDesc" ], [ 9, "sys" ], [ 10, "sysDesc" ],
        ]) {
            ix = suffixOf(oid, `${OID.lldpRemEntry}.${col}`);
            if (ix && ix.length === 3) {
                const k = ix.join(".");
                rem.set(k, { ...(rem.get(k) || { local: ix[1] }), [field]: value });
                break;
            }
        }
        // Management address table – IPv4 (subtype 1) and also accept bare 4-byte forms some agents emit
        ix = suffixOf(oid, `${OID.lldpRemManAddrEntry}.3`);
        if (ix && ix.length >= 4) {
            const [ t, l, r, subtype, ...rest ] = ix;
            let bytes = rest;
            // Standard is length-prefixed (first of rest is length)
            if (rest.length === 5 && rest[0] === 4) {
                bytes = rest.slice(1);
            } else if (rest.length > 4 && rest[0] === 4) {
                bytes = rest.slice(1, 5);
            }
            if (Number(subtype) === 1 && bytes.length === 4 && bytes.every((b) => b >= 0 && b <= 255)) {
                const k = `${t}.${l}.${r}`;
                const ip = bytes.join(".");
                if (isIpv4(ip)) {
                    addrs.set(k, [ ...(addrs.get(k) || []), ip ]);
                }
            }
        }
    }

    const out = [];
    for (const [ k, r ] of rem) {
        const lp = loc.get(r.local);
        const ch = decodeLldpId(Number(r.chSt), r.ch);
        out.push({
            via: "lldp",
            localPort: lp ? lldpPortName(lp.st, lp.id, lp.desc) : `port${r.local}`,
            remPort: lldpPortName(Number(r.pSt), r.p, r.pDesc),
            remChassisMac: ch.kind === "mac" ? ch.value : "",
            remChassisId: ch.value || "",
            remSysName: toText(r.sys) || toText(r.sysDesc),
            remIps: [ ...new Set([
                ...(addrs.get(k) || []),
                ...(ch.kind === "ip" ? [ ch.value ] : []),
            ]) ],
        });
    }
    return out;
}

/**
 * CDP neighbours of a device.
 * Pulls address, deviceId, port, platform and sysName when present.
 * @param {{oid: string, value: *}[]} vbs varbinds of cdpCacheEntry + ifName (+ ifDescr)
 * @returns {{via: string, localPort: string, remPort: string, remChassisMac: string, remSysName: string, remIps: string[], remPlatform: string}[]} neighbours
 */
function parseCdp(vbs) {
    const names = new Map();
    const descrs = new Map();
    const rows = new Map();
    for (const { oid, value } of vbs) {
        let ix = suffixOf(oid, OID.ifName);
        if (ix && ix.length === 1) {
            names.set(ix[0], toText(value));
            continue;
        }
        ix = suffixOf(oid, OID.ifDescr);
        if (ix && ix.length === 1) {
            descrs.set(ix[0], toText(value));
            continue;
        }
        // Columns commonly present: 3=addrType, 4=address, 6=deviceId, 7=devicePort, 8=platform, 17=sysName
        for (const [ col, field ] of [
            [ 3, "aType" ], [ 4, "addr" ], [ 6, "dev" ], [ 7, "port" ],
            [ 8, "platform" ], [ 17, "sysName" ],
        ]) {
            ix = suffixOf(oid, `${OID.cdpCacheEntry}.${col}`);
            if (ix && ix.length === 2) {
                const k = ix.join(".");
                rows.set(k, { ...(rows.get(k) || { ifIndex: ix[0] }), [field]: value });
                break;
            }
        }
    }
    const out = [];
    for (const r of rows.values()) {
        const ips = [];
        if (Buffer.isBuffer(r.addr) && r.addr.length === 4 && (r.aType === undefined || Number(r.aType) === 1)) {
            const ip = [ ...r.addr ].join(".");
            if (isIpv4(ip)) {
                ips.push(ip);
            }
        }
        // Some agents return address as a string
        if (!ips.length && r.addr) {
            const t = toText(r.addr);
            if (isIpv4(t)) {
                ips.push(t);
            }
        }
        const sys = toText(r.sysName) || toText(r.dev);
        out.push({
            via: "cdp",
            localPort: names.get(r.ifIndex) || descrs.get(r.ifIndex) || `if${r.ifIndex}`,
            remPort: toText(r.port),
            remChassisMac: "",
            remSysName: sys,
            remIps: ips,
            remPlatform: toText(r.platform),
        });
    }
    return out;
}

// ─── resolve + merge ──────────────────────────────────────────────────────────

/**
 * Neighbours -> edges between known devices.
 * Remote device lookup order:
 *   1. management IP reported by LLDP/CDP
 *   2. chassis MAC (from identity of polled devices)
 *   3. exact / multi-key sysName ↔ Kuma name (unique only)
 *   4. chassisId that is itself an IPv4
 *   5. unique partial name match (one side contains the other, min length 4)
 * @param {Map<string, {name?: string, sysName?: string, macs?: string[]}>} devices all known devices by IP (monitors + polled)
 * @param {Map<string, object[]>} neighborsByIp neighbours per polled device
 * @returns {{edges: {a: string, b: string, ports: {aPort: string, bPort: string, via: string[]}[]}[], unresolved: {ip: string, sysName: string, ips: string[], via: string}[]}} edges + neighbours that could not be mapped
 */
/**
 * Does `long` contain `short` without cutting a number in half? ("sw12" is not inside "sw123")
 * @param {string} long text to search in
 * @param {string} short text to look for
 * @returns {boolean} true when found on a number boundary
 */
function containsToken(long, short) {
    if (!long.includes(short)) {
        return false;
    }
    const esc = short.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const before = /^\d/.test(short) ? "(?<!\\d)" : "";
    const after = /\d$/.test(short) ? "(?!\\d)" : "";
    return new RegExp(before + esc + after).test(long);
}

function resolveNeighbors(devices, neighborsByIp) {
    const macIdx = new Map();
    /** @type {Map<string, string|null>} key -> ip (null = ambiguous) */
    const nameIdx = new Map();
    const addName = (n, ip) => {
        for (const k of nameKeys(n)) {
            if (nameIdx.has(k) && nameIdx.get(k) !== ip) {
                nameIdx.set(k, null);
            } else {
                nameIdx.set(k, ip);
            }
        }
    };
    // Collect all name keys per device for partial matching later
    const deviceKeys = new Map(); // ip -> string[]
    for (const [ ip, d ] of devices) {
        for (const mac of d.macs || []) {
            if (mac) {
                macIdx.set(mac, ip);
            }
        }
        addName(d.name, ip);
        addName(d.sysName, ip);
        const keys = [ ...nameKeys(d.name), ...nameKeys(d.sysName) ];
        deviceKeys.set(ip, [ ...new Set(keys) ].filter(Boolean));
    }

    const lookupName = (raw) => {
        if (!raw) {
            return undefined;
        }
        // 1) exact key hit (including compact forms from nameKeys)
        //    short / numbers-only remote keys ("73", "fl1") are too weak to identify a device alone
        for (const k of nameKeys(raw)) {
            if (k.length < 5 || /^\d+$/.test(k)) {
                continue;
            }
            const hit = nameIdx.get(k);
            if (hit) {
                return hit;
            }
        }
        // 2) unique partial: remote key contained in exactly one device key (or vice versa)
        const candidates = new Set();
        const remoteKeys = nameKeys(raw).filter((k) => k.length >= 3);
        if (!remoteKeys.length) {
            return undefined;
        }
        for (const [ ip, keys ] of deviceKeys) {
            for (const rk of remoteKeys) {
                if (keys.some((dk) => {
                    if (dk === rk) {
                        return true;
                    }
                    if (dk.length < 3 || rk.length < 3) {
                        return false;
                    }
                    // prefer compact compare so "dc-5" ↔ "dc5"
                    const a = compactName(dk);
                    const b = compactName(rk);
                    return a === b || (a.length >= 4 && b.length >= 4 && (containsToken(a, b) || containsToken(b, a)));
                })) {
                    candidates.add(ip);
                    break;
                }
            }
        }
        return candidates.size === 1 ? [ ...candidates ][0] : undefined;
    };

    const pairs = new Map();
    const unresolved = [];
    for (const [ ip, list ] of neighborsByIp) {
        for (const n of list) {
            let remote = (n.remIps || []).find((x) => devices.has(x));
            if (!remote && n.remChassisMac) {
                remote = macIdx.get(n.remChassisMac);
            }
            if (!remote) {
                remote = lookupName(n.remSysName);
            }
            // Last chance: some devices put the IP inside remChassisId when subtype was networkAddress
            if (!remote && n.remChassisId && isIpv4(n.remChassisId) && devices.has(n.remChassisId)) {
                remote = n.remChassisId;
            }
            if (!remote) {
                unresolved.push({ ip, sysName: n.remSysName, ips: n.remIps || [], via: n.via });
                continue;
            }
            if (remote === ip) {
                continue;
            }
            const a = ip < remote ? ip : remote;
            const b = ip < remote ? remote : ip;
            const key = `${a}|${b}`;
            if (!pairs.has(key)) {
                pairs.set(key, { a, b, ports: new Map() });
            }
            const aPort = a === ip ? n.localPort : n.remPort;
            const bPort = a === ip ? n.remPort : n.localPort;
            const pk = `${aPort}|${bPort}`;
            const p = pairs.get(key).ports.get(pk) || { aPort, bPort, via: new Set() };
            p.via.add(n.via);
            pairs.get(key).ports.set(pk, p);
        }
    }
    const edges = [ ...pairs.values() ]
        .sort((x, y) => (x.a + x.b).localeCompare(y.a + y.b))
        .map((e) => ({ a: e.a, b: e.b, ports: [ ...e.ports.values() ].map((p) => ({ aPort: p.aPort, bPort: p.bPort, via: [ ...p.via ].sort() })) }));
    return { edges, unresolved };
}

/**
 * One edge list from manual uplinks + cfg parents + discovered links (same IP pair = one edge).
 * Confidence (highest wins display state):
 *  confirmed = (manual or cfg) + discovery, or manual alone
 *  discovered = discovery only
 *  cfg-only / cfg-mismatch = cfg without discovery support
 * Manual and discovery on the same pair share one line; sources lists all origins.
 * @param {{child: {ip: string}, parent: {ip: string}}[]} cfgEdges parent edges
 * @param {{a: string, b: string, ports: object[]}[]} discEdges discovered edges
 * @param {Object<string, {ok: boolean, neighbors?: number}>} polled poll result per IP
 * @param {{childIp: string, parentIp: string, localPort?: string, parentPort?: string, note?: string}[]} [manualEdges] admin uplinks
 * @returns {{a: string, b: string, parent: string|null, sources: string[], ports: object[], state: string}[]} merged edges (a < b)
 */
function mergeGraph(cfgEdges, discEdges, polled, manualEdges) {
    const map = new Map();
    const get = (x, y) => {
        const a = x < y ? x : y;
        const b = x < y ? y : x;
        const k = `${a}|${b}`;
        if (!map.has(k)) {
            map.set(k, { a, b, parent: null, sources: new Set(), ports: [] });
        }
        return map.get(k);
    };
    const pushPort = (m, aPort, bPort, via) => {
        const pk = `${aPort || ""}|${bPort || ""}|${via}`;
        if (!m._portKeys) {
            m._portKeys = new Set();
        }
        if (m._portKeys.has(pk)) {
            return;
        }
        m._portKeys.add(pk);
        const existing = m.ports.find((p) => (p.aPort || "") === (aPort || "") && (p.bPort || "") === (bPort || ""));
        if (existing) {
            if (!existing.via.includes(via)) {
                existing.via = [ ...existing.via, via ].sort();
            }
        } else {
            m.ports.push({ aPort: aPort || "", bPort: bPort || "", via: [ via ] });
        }
    };
    // Manual first: defines parent direction when present
    for (const e of manualEdges || []) {
        const c = String(e.childIp || e.child?.ip || "").trim();
        const p = String(e.parentIp || e.parent?.ip || "").trim();
        if (!c || !p || c === p || !isIpv4(c) || !isIpv4(p)) {
            continue;
        }
        const m = get(c, p);
        m.parent = p;
        m.sources.add("manual");
        const aPort = c < p ? (e.localPort || "") : (e.parentPort || "");
        const bPort = c < p ? (e.parentPort || "") : (e.localPort || "");
        pushPort(m, aPort, bPort, "manual");
    }
    for (const e of cfgEdges || []) {
        if (e.child.ip !== e.parent.ip) {
            const m = get(e.child.ip, e.parent.ip);
            if (!m.parent) {
                m.parent = e.parent.ip;
            }
            m.sources.add("cfg");
        }
    }
    for (const e of discEdges || []) {
        const m = get(e.a, e.b);
        for (const p of e.ports || []) {
            for (const v of p.via || [ "lldp" ]) {
                m.sources.add(v);
                pushPort(m, p.aPort, p.bPort, v);
            }
        }
        if (!(e.ports || []).length) {
            m.sources.add("lldp");
        }
    }
    const reported = (ip) => !!polled?.[ip]?.ok && (polled[ip].neighbors || 0) > 0;
    return [ ...map.values() ]
        .sort((x, y) => (x.a + x.b).localeCompare(y.a + y.b))
        .map((m) => {
            const hasManual = m.sources.has("manual");
            const hasCfg = m.sources.has("cfg");
            const hasDisc = m.sources.has("lldp") || m.sources.has("cdp");
            let state = "discovered";
            if (hasManual || (hasCfg && hasDisc)) {
                state = "confirmed";
            } else if (hasCfg) {
                state = reported(m.a) || reported(m.b) ? "cfg-mismatch" : "cfg-only";
            }
            return {
                a: m.a,
                b: m.b,
                parent: m.parent,
                sources: [ ...m.sources ].sort(),
                ports: m.ports,
                state,
            };
        });
}

module.exports = {
    OID,
    isIpv4,
    toText,
    toMac,
    suffixOf,
    normName,
    nameKeys,
    parseNagiosHosts,
    parseIdentity,
    parseLldp,
    parseCdp,
    resolveNeighbors,
    mergeGraph,
};
