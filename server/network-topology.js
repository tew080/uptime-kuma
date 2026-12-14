/**
 * network-topology.js
 *
 * Server side of the network topology map.
 *  - cfg import : Nagios `parents` -> edges           (socket "importTopologyCfg")
 *  - discovery  : LLDP / CDP over SNMP v1 / v2c       (socket "runTopologyDiscovery" / "stopTopologyDiscovery")
 *  - view       : both sources merged with a state    (socket "getTopology", push "topology" / "topologyProgress")
 *
 * Either source works alone; when both exist an edge seen by both is "confirmed".
 * State is kept in <DATA_DIR>/network-topology.json (never contains the SNMP community).
 * Registered once from telegram-polling.js (same lazy io pattern as the ack API) or call registerTopologyApi() from server.js.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { R } = require("redbean-node");
const { log } = require("../src/util");
const core = require("./network-topology-core");

const STORE_FILE = path.join(path.resolve(process.env.DATA_DIR || "./data/"), "network-topology.json");

const CONCURRENCY = 8;
const MAX_TARGETS = 1024;
const MAX_CFG_BYTES = 2 * 1024 * 1024;
const MAX_VARBINDS_PER_WALK = 5000;
const DEVICE_DEADLINE_MS = 75 * 1000;
const WALK_DEADLINE_MS = 15 * 1000;
const SNMP_TIMEOUT_MS = 3000;
const SNMP_RETRIES = 1;
const KEEP_LIST = 50; // diagnostics lists sent to the browser
const MAX_NEIGHBORS_PER_DEVICE = 512; // a misbehaving agent must not bloat the store

/** @typedef {{ok: boolean, error?: string, sysName?: string, macs?: string[], neighbors?: object[], polledAt?: string, lastOkAt?: string}} DeviceResult */

/** @type {{version: number, cfg: object|null, discovery: object|null, uplinks: object[], layout: Object<string, {x: number, y: number}>}} */
let store = { version: 1, cfg: null, discovery: null, uplinks: [], layout: {} };

/** @type {{startedAt: string, total: number, done: number, ok: number, failed: number, abort: boolean}|null} */
let running = null;

// ─── persistence ──────────────────────────────────────────────────────────────

function saveStore() {
    const body = JSON.stringify(store);
    try {
        fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
        const tmp = STORE_FILE + ".tmp";
        fs.writeFileSync(tmp, body, "utf8");
        try {
            fs.renameSync(tmp, STORE_FILE);
        } catch {
            fs.writeFileSync(STORE_FILE, body, "utf8"); // Windows: file locked (antivirus) -> write in place
            try {
                fs.unlinkSync(tmp);
            } catch {
                // ignore
            }
        }
    } catch (e) {
        log.warn("network-topology", `Could not save ${STORE_FILE}: ${e.message}`);
    }
}

/**
 * @param {*} c css color from the browser
 * @returns {string} "#rrggbb" (lower case) or "" when not a plain hex color
 */
function normalizeColor(c) {
    const v = String(c || "").trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(v) ? v : "";
}

/**
 * Keep only IPv4 -> {x, y} pairs with sane finite numbers.
 * @param {*} raw layout object from disk or the browser
 * @returns {Object<string, {x: number, y: number}>} clean layout
 */
function normalizeLayout(raw) {
    const out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return out;
    }
    let n = 0;
    for (const [ ip, p ] of Object.entries(raw)) {
        const x = Number(p?.x);
        const y = Number(p?.y);
        if (!core.isIpv4(ip) || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) {
            continue;
        }
        out[ip] = { x: Math.round(x), y: Math.round(y) };
        if (++n >= 5000) {
            break;
        }
    }
    return out;
}

/**
 * @param {*} p edge-like object
 * @returns {boolean} true when it has {name, ip} strings
 */
const validEndpoint = (p) => p && typeof p.ip === "string" && p.ip && typeof p.name === "string";

function loadStore() {
    let raw;
    try {
        raw = fs.readFileSync(STORE_FILE, "utf8");
    } catch (e) {
        if (e.code !== "ENOENT") {
            log.warn("network-topology", `Could not read ${STORE_FILE}: ${e.message}`);
        }
        return;
    }
    try {
        const s = JSON.parse(raw.replace(/^\uFEFF/, ""));
        const next = { version: 1, cfg: null, discovery: null, uplinks: [], layout: {} };
        if (s?.cfg && Array.isArray(s.cfg.edges)) {
            next.cfg = {
                importedAt: String(s.cfg.importedAt || ""),
                hostCount: Number(s.cfg.hostCount) || 0,
                edges: s.cfg.edges.filter((e) => validEndpoint(e?.child) && validEndpoint(e?.parent)),
                unresolved: Array.isArray(s.cfg.unresolved) ? s.cfg.unresolved.slice(0, 500) : [],
                cycles: Number(s.cfg.cycles) || 0,
            };
        }
        if (s?.discovery && s.discovery.devices && typeof s.discovery.devices === "object") {
            next.discovery = {
                startedAt: String(s.discovery.startedAt || ""),
                finishedAt: String(s.discovery.finishedAt || ""),
                version: String(s.discovery.version || ""),
                devices: s.discovery.devices,
                edges: Array.isArray(s.discovery.edges) ? s.discovery.edges.filter((e) => e && typeof e.a === "string" && typeof e.b === "string" && Array.isArray(e.ports)) : [],
                unresolved: Array.isArray(s.discovery.unresolved) ? s.discovery.unresolved.slice(0, 500) : [],
            };
        }
        if (Array.isArray(s?.uplinks)) {
            next.uplinks = s.uplinks
                .filter((u) => u && core.isIpv4(u.childIp) && core.isIpv4(u.parentIp) && u.childIp !== u.parentIp)
                .map((u) => ({
                    id: String(u.id || `${u.childIp}>${u.parentIp}`),
                    childIp: String(u.childIp),
                    parentIp: String(u.parentIp),
                    localPort: String(u.localPort || ""),
                    parentPort: String(u.parentPort || ""),
                    note: String(u.note || "").slice(0, 200),
                    color: normalizeColor(u.color),
                }))
                .slice(0, 5000);
        }
        next.layout = normalizeLayout(s?.layout);
        store = next;
        log.info("network-topology", `Loaded topology (${next.cfg ? next.cfg.edges.length : 0} cfg, ${next.discovery ? next.discovery.edges.length : 0} disc, ${next.uplinks.length} manual uplinks)`);
    } catch (e) {
        log.warn("network-topology", `Ignoring corrupt ${STORE_FILE}: ${e.message}`);
    }
}

loadStore();

// ─── view ─────────────────────────────────────────────────────────────────────

/**
 * Payload sent to the browser: merged edges + diagnostics. Never contains credentials.
 * @returns {object} view
 */
function getView() {
    const cfg = store.cfg;
    const disc = store.discovery;
    const polled = {};
    for (const [ ip, d ] of Object.entries(disc?.devices || {})) {
        polled[ip] = { ok: !!d.lastOkAt, neighbors: Array.isArray(d.neighbors) ? d.neighbors.length : 0 };
    }
    const edges = core.mergeGraph(cfg?.edges || [], disc?.edges || [], polled, store.uplinks || []);
    const counts = { confirmed: 0, discovered: 0, "cfg-only": 0, "cfg-mismatch": 0 };
    for (const e of edges) {
        counts[e.state] = (counts[e.state] || 0) + 1;
    }
    const devs = Object.entries(disc?.devices || {});
    return {
        cfg: cfg && {
            importedAt: cfg.importedAt,
            hostCount: cfg.hostCount,
            edgeCount: cfg.edges.length,
            unresolvedCount: cfg.unresolved.length,
            unresolved: cfg.unresolved.slice(0, KEEP_LIST),
            cycles: cfg.cycles,
        },
        discovery: disc && {
            startedAt: disc.startedAt,
            finishedAt: disc.finishedAt,
            version: disc.version,
            deviceCount: devs.length,
            okCount: devs.filter(([ , d ]) => d.ok).length,
            failedCount: devs.filter(([ , d ]) => !d.ok).length,
            noNeighborCount: devs.filter(([ , d ]) => d.ok && !(d.neighbors || []).length).length,
            failures: devs.filter(([ , d ]) => !d.ok).slice(0, KEEP_LIST).map(([ ip, d ]) => ({ ip, error: d.error || "" })),
            unresolvedCount: disc.unresolved.length,
            unresolved: disc.unresolved.slice(0, KEEP_LIST),
        },
        edges,
        counts,
        uplinks: (store.uplinks || []).slice(),
        layout: store.layout || {},
        running: running && { startedAt: running.startedAt, total: running.total, done: running.done, ok: running.ok, failed: running.failed },
    };
}

/**
 * Normalize and validate one manual uplink row.
 * @param {object} u input
 * @returns {{id: string, childIp: string, parentIp: string, localPort: string, parentPort: string, note: string, color: string}}
 */
function normalizeUplink(u) {
    const childIp = String(u?.childIp || "").trim();
    const parentIp = String(u?.parentIp || "").trim();
    if (!core.isIpv4(childIp) || !core.isIpv4(parentIp)) {
        throw new Error("childIp and parentIp must be valid IPv4");
    }
    if (childIp === parentIp) {
        throw new Error("child and parent cannot be the same IP");
    }
    return {
        id: String(u?.id || `${childIp}>${parentIp}>${u?.localPort || ""}`).slice(0, 120),
        childIp,
        parentIp,
        localPort: String(u?.localPort || "").trim().slice(0, 64),
        parentPort: String(u?.parentPort || "").trim().slice(0, 64),
        note: String(u?.note || "").trim().slice(0, 200),
        color: normalizeColor(u?.color),
    };
}

/**
 * Save node positions of the editor. The map page uses them too, so a (debounced) topology push follows.
 * @param {Object<string, {x: number, y: number}>} positions ip -> position
 * @param {boolean} replace true = drop every stored position first (auto layout)
 * @returns {{count: number}} stored positions
 */
function setLayout(positions, replace) {
    const clean = normalizeLayout(positions);
    store.layout = replace ? clean : { ...(store.layout || {}), ...clean };
    saveStore();
    pushTopology();
    return { count: Object.keys(store.layout).length };
}

/**
 * Replace entire uplinks list (or merge one). Logged-in admin only via socket.
 * @param {{childIp: string, parentIp: string, localPort?: string, parentPort?: string, note?: string}[]} list
 * @returns {{count: number}}
 */
function setUplinks(list) {
    if (!Array.isArray(list)) {
        throw new Error("uplinks must be an array");
    }
    if (list.length > 5000) {
        throw new Error("Too many uplinks (max 5000)");
    }
    const seen = new Set();
    const out = [];
    for (const raw of list) {
        const u = normalizeUplink(raw);
        const key = `${u.childIp}|${u.parentIp}|${u.localPort}`;
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        out.push(u);
    }
    store.uplinks = out;
    saveStore();
    pushTopology();
    return { count: out.length };
}

/**
 * Add or update one uplink (same child+parent+localPort replaces).
 * @param {object} u uplink
 * @returns {{uplink: object}}
 */
function upsertUplink(u) {
    const row = normalizeUplink(u);
    const list = store.uplinks || [];
    const i = list.findIndex((x) => x.childIp === row.childIp && x.parentIp === row.parentIp && x.localPort === row.localPort);
    if (i >= 0) {
        list[i] = row;
    } else {
        if (list.length >= 5000) {
            throw new Error("Too many uplinks (max 5000)");
        }
        list.push(row);
    }
    store.uplinks = list;
    saveStore();
    pushTopology();
    return { uplink: row };
}

/**
 * Edit one existing uplink in place (keeps its id, so parent / child / ports / note can all change).
 * @param {string} id uplink id
 * @param {object} patch fields to change (childIp, parentIp, localPort, parentPort, note)
 * @returns {{uplink: object}}
 */
function updateUplink(id, patch) {
    const key = String(id || "");
    const list = store.uplinks || [];
    const i = list.findIndex((u) => u.id === key);
    if (i < 0) {
        throw new Error("Uplink not found");
    }
    const row = normalizeUplink({ ...list[i], ...(patch || {}), id: list[i].id });
    if (list.some((u, j) => j !== i && u.childIp === row.childIp && u.parentIp === row.parentIp && u.localPort === row.localPort)) {
        throw new Error("This uplink already exists");
    }
    list[i] = row;
    store.uplinks = list;
    saveStore();
    pushTopology();
    return { uplink: row };
}

/**
 * @param {string} id uplink id
 * @returns {{removed: boolean}}
 */
function removeUplink(id) {
    const key = String(id || "");
    const before = (store.uplinks || []).length;
    store.uplinks = (store.uplinks || []).filter(
        (u) => u.id !== key && `${u.childIp}>${u.parentIp}` !== key
    );
    const removed = store.uplinks.length < before;
    if (removed) {
        saveStore();
        pushTopology();
    }
    return { removed };
}

// ─── push to the web UI ───────────────────────────────────────────────────────

/** @returns {import("socket.io").Server} io */
function getIo() {
    const { UptimeKumaServer } = require("./uptime-kuma-server");
    return UptimeKumaServer.getInstance().io;
}

const timers = {};

/**
 * Debounced push to every logged-in socket.
 * @param {string} event event name
 * @param {number} ms debounce
 * @param {() => object} payload payload factory
 * @returns {void}
 */
function pushDebounced(event, ms, payload) {
    if (timers[event]) {
        return;
    }
    timers[event] = setTimeout(() => {
        delete timers[event];
        try {
            const data = payload();
            for (const s of getIo().sockets.sockets.values()) {
                if (s.userID) {
                    s.emit(event, data);
                }
            }
        } catch (e) {
            log.debug("network-topology", `push ${event} skipped: ${e.message}`);
        }
    }, ms);
    timers[event].unref?.();
}

const pushTopology = () => pushDebounced("topology", 250, getView);
const pushProgress = () => pushDebounced("topologyProgress", 300, () => (running ? { total: running.total, done: running.done, ok: running.ok, failed: running.failed } : null));

// ─── cfg import ───────────────────────────────────────────────────────────────

/**
 * Parse a Nagios cfg and store its `parents` edges.
 * @param {string} text cfg text
 * @returns {object} summary
 */
function importCfg(text) {
    if (typeof text !== "string" || !text.trim()) {
        throw new Error("Empty file");
    }
    if (Buffer.byteLength(text, "utf8") > MAX_CFG_BYTES) {
        throw new Error("File is too large (max 2 MB)");
    }
    const r = core.parseNagiosHosts(text);
    if (!r.hosts.length) {
        throw new Error("No `define host` block with host_name + address found");
    }
    store.cfg = {
        importedAt: new Date().toISOString(),
        hostCount: r.hosts.length,
        edges: r.edges,
        unresolved: r.unresolved.slice(0, 500),
        cycles: r.cycles,
    };
    saveStore();
    pushTopology();
    return { hostCount: r.hosts.length, edgeCount: r.edges.length, unresolvedCount: r.unresolved.length, cycles: r.cycles };
}

// ─── SNMP ─────────────────────────────────────────────────────────────────────

/**
 * Monitors of the user that have a host name: { ip -> name }.
 * Discovery may only poll these (no arbitrary scan targets).
 * @param {number} userID user id
 * @returns {Promise<Map<string, string>>} ip -> monitor name
 */
async function listMonitorHosts(userID) {
    const rows = await R.getAll("SELECT name, hostname FROM monitor WHERE user_id = ? AND hostname IS NOT NULL AND TRIM(hostname) != ''", [ userID ]);
    const out = new Map();
    for (const r of rows) {
        const h = String(r.hostname).trim();
        if (core.isIpv4(h) && !out.has(h)) {
            out.set(h, String(r.name || ""));
        }
    }
    return out;
}

/**
 * @param {string} message error message
 * @returns {string} short, credential-free error text
 */
function shortError(message) {
    const m = String(message || "error");
    return /timed out|timeout/i.test(m) ? "timeout (no SNMP reply: wrong community, SNMP off or ACL)" : m.slice(0, 160);
}

/**
 * Poll one device (identity + LLDP + CDP). Never throws; always closes its UDP socket.
 * @param {string} ip device address
 * @param {{community: string, version: string}} creds SNMP v1 / v2c credentials
 * @param {{port?: number, timeout?: number, retries?: number, snmp?: object}} [opt] test hooks / tuning
 * @returns {Promise<DeviceResult>} result
 */
async function pollDevice(ip, creds, opt = {}) {
    const snmp = opt.snmp || require("net-snmp");
    let session;
    let deadline;
    try {
        session = snmp.createSession(ip, creds.community, {
            port: opt.port || 161,
            version: snmp.Version[creds.version],
            timeout: opt.timeout || SNMP_TIMEOUT_MS,
            retries: opt.retries ?? SNMP_RETRIES,
            transport: "udp4",
        });
        session.on("error", () => {
            // socket errors surface through the request callbacks; an unhandled 'error' event would crash the server
        });

        const isTimeout = (e) => e instanceof snmp.RequestTimedOutError;
        /** GET one OID; undefined when the object does not exist. Only `fatal` requests may fail the whole device. */
        const get = (oid, fatal) =>
            new Promise((resolve, reject) => {
                session.get([ oid ], (err, vbs) => {
                    if (err) {
                        return fatal && isTimeout(err) ? reject(err) : resolve(undefined); // v1: noSuchName fails the whole request
                    }
                    resolve(vbs && vbs[0] && !snmp.isVarbindError(vbs[0]) ? vbs[0].value : undefined);
                });
            });
        /**
         * Walk a subtree. Always resolves ({out, err}); bounded by a varbind cap and a wall-clock deadline because
         * a buggy GETNEXT implementation can loop forever. RequestFailedError (v1 noSuchName) is just the end of the tree.
         */
        const soft = [];
        const walk = (oid) =>
            new Promise((resolve) => {
                const out = [];
                let finished = false;
                const finish = (err) => {
                    if (finished) {
                        return;
                    }
                    finished = true;
                    clearTimeout(t);
                    if (err && !(err instanceof snmp.RequestFailedError)) {
                        soft.push(err.message);
                    }
                    resolve(out);
                };
                const t = setTimeout(() => finish(new Error("walk timeout")), opt.walkDeadline || WALK_DEADLINE_MS);
                session.subtree(oid, 20, (vbs) => {
                    if (finished) {
                        return true; // late answer after the deadline: stop the walk
                    }
                    for (const vb of vbs) {
                        if (!snmp.isVarbindError(vb)) {
                            out.push({ oid: vb.oid, value: vb.value });
                        }
                    }
                    if (out.length >= MAX_VARBINDS_PER_WALK) {
                        finish();
                        return true; // true stops the walk
                    }
                    return false;
                }, (err) => finish(err));
            });

        const work = (async () => {
            const sys = await get(core.OID.sysName, true); // reachability probe: a timeout here fails the device fast
            const idVbs = [ { oid: core.OID.sysName, value: sys } ];
            for (const oid of [ core.OID.bridgeAddress, core.OID.lldpLocChassisIdSubtype, core.OID.lldpLocChassisId, core.OID.lldpLocSysName ]) {
                idVbs.push({ oid, value: await get(oid, false) });
            }
            const ident = core.parseIdentity(idVbs.filter((v) => v.value !== undefined));
            const lldp = [];
            for (const oid of [ core.OID.lldpRemEntry, core.OID.lldpLocPortEntry, core.OID.lldpRemManAddrEntry ]) {
                lldp.push(...(await walk(oid))); // sequential: one outstanding request per device
            }
            const cdp = await walk(core.OID.cdpCacheEntry);
            let ifs = [];
            if (cdp.length) {
                ifs = await walk(core.OID.ifName);
                if (!ifs.length) {
                    ifs = await walk(core.OID.ifDescr);
                }
            }
            const neighbors = [ ...core.parseLldp(lldp), ...core.parseCdp([ ...cdp, ...ifs ]) ].slice(0, MAX_NEIGHBORS_PER_DEVICE);
            if (!neighbors.length && soft.length) {
                // answered the identity probe but nothing usable from LLDP / CDP: count as a failed poll so the last known links are kept
                return { ok: false, error: `LLDP/CDP query failed: ${/timed? ?out|timeout/i.test(soft[0]) ? "timeout" : String(soft[0]).slice(0, 100)}` };
            }
            return { ok: true, sysName: ident.sysName, macs: ident.macs, neighbors };
        })();

        const timeout = new Promise((_, reject) => {
            deadline = setTimeout(() => reject(new Error("device poll timeout")), opt.deadline || DEVICE_DEADLINE_MS);
        });
        return await Promise.race([ work, timeout ]);
    } catch (e) {
        return { ok: false, error: shortError(e.message) };
    } finally {
        clearTimeout(deadline);
        try {
            session?.close();
        } catch {
            // already closed
        }
    }
}

// ─── discovery run ────────────────────────────────────────────────────────────

/**
 * Start a discovery run in the background and return as soon as it is accepted.
 * @param {number} userID user id
 * @param {{community?: string, version?: string, ips?: string[]}} opts credentials + optional subset of monitor IPs
 * @param {{pollDevice?: Function}} [hooks] test hooks
 * @returns {Promise<{total: number, done: Promise<void>}>} accepted run (done resolves when finished)
 */
async function runDiscovery(userID, opts, hooks = {}) {
    if (running) {
        throw new Error("A discovery run is already in progress");
    }
    const version = String(opts?.version ?? "2c");
    const community = opts?.community;
    if (version !== "1" && version !== "2c") {
        throw new Error("Only SNMP v1 / v2c is supported");
    }
    // eslint-disable-next-line no-control-regex
    if (typeof community !== "string" || !community || community.length > 255 || /[\u0000-\u001f]/.test(community)) {
        throw new Error("SNMP community is required (1-255 characters)");
    }
    running = { startedAt: new Date().toISOString(), total: 0, done: 0, ok: 0, failed: 0, abort: false }; // reserve the slot before any await (race)
    let targets;
    let known;
    try {
        known = await listMonitorHosts(userID);
        targets = [ ...known.keys() ];
        if (Array.isArray(opts.ips) && opts.ips.length) {
            const want = new Set(opts.ips.map(String));
            targets = targets.filter((ip) => want.has(ip));
        }
        if (!targets.length) {
            throw new Error("No monitored device with an IPv4 address to poll");
        }
        if (targets.length > MAX_TARGETS) {
            throw new Error(`Too many devices (max ${MAX_TARGETS} per run)`);
        }
    } catch (e) {
        running = null;
        throw e;
    }
    const run = running;
    run.total = targets.length;
    pushProgress();

    const poll = hooks.pollDevice || pollDevice;
    const done = (async () => {
        try {
            const results = new Map();
            let next = 0;
            const worker = async () => {
                while (!run.abort) {
                    const i = next++;
                    if (i >= targets.length) {
                        return;
                    }
                    const r = await poll(targets[i], { community, version }, hooks.pollOpt);
                    results.set(targets[i], r);
                    run.done++;
                    r.ok ? run.ok++ : run.failed++;
                    pushProgress();
                }
            };
            await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));
            if (run.abort) {
                log.info("network-topology", "Discovery stopped by the user; previous results kept");
                return;
            }
            commitDiscovery(run, version, known, results);
        } catch (e) {
            log.error("network-topology", `Discovery failed: ${e.message}`);
        } finally {
            running = null;
            pushProgress();
            pushTopology();
        }
    })();
    return { total: targets.length, done };
}

/**
 * Merge a finished run into the store: per-device results are kept (a device that fails keeps its last known
 * neighbours), devices that are no longer monitored are dropped, edges are re-resolved from all devices.
 * @param {{startedAt: string}} run run info
 * @param {string} version SNMP version used
 * @param {Map<string, string>} known ip -> monitor name
 * @param {Map<string, DeviceResult>} results results of this run
 * @returns {void}
 */
function commitDiscovery(run, version, known, results) {
    const now = new Date().toISOString();
    const prev = store.discovery?.devices || {};
    const devices = {};
    for (const [ ip, old ] of Object.entries(prev)) {
        if (known.has(ip)) {
            devices[ip] = old;
        }
    }
    for (const [ ip, r ] of results) {
        const old = devices[ip];
        if (r.ok) {
            devices[ip] = { ok: true, sysName: r.sysName, macs: r.macs, neighbors: r.neighbors, polledAt: now, lastOkAt: now };
        } else {
            devices[ip] = { ...(old || {}), ok: false, error: r.error, polledAt: now };
        }
    }

    const known2 = new Map();
    for (const [ ip, name ] of known) {
        const d = devices[ip];
        known2.set(ip, { name, sysName: d?.sysName, macs: d?.macs });
    }
    const neighborsByIp = new Map();
    for (const [ ip, d ] of Object.entries(devices)) {
        if (Array.isArray(d.neighbors) && d.neighbors.length) {
            neighborsByIp.set(ip, d.neighbors);
        }
    }
    const { edges, unresolved } = core.resolveNeighbors(known2, neighborsByIp);
    store.discovery = { startedAt: run.startedAt, finishedAt: now, version, devices, edges, unresolved: unresolved.slice(0, 500) };
    saveStore();
}

/** @returns {boolean} true when a run was running and was asked to stop */
function stopDiscovery() {
    if (!running) {
        return false;
    }
    running.abort = true;
    return true;
}

/**
 * @param {string} what "cfg" | "discovery" | "auto" (cfg + discovery, manual uplinks kept) | "uplinks" | "all"
 * @returns {void}
 */
function clearTopology(what) {
    if (![ "cfg", "discovery", "auto", "uplinks", "all" ].includes(what)) {
        throw new Error("Unknown target");
    }
    const touchesDiscovery = what === "discovery" || what === "auto" || what === "all";
    if (running && touchesDiscovery) {
        throw new Error("Stop the running discovery first"); // otherwise its result would come back after the clear
    }
    if (what === "cfg" || what === "auto" || what === "all") {
        store.cfg = null;
    }
    if (touchesDiscovery) {
        store.discovery = null;
    }
    if (what === "uplinks" || what === "all") {
        store.uplinks = [];
    }
    saveStore();
    pushTopology();
}

// ─── socket API ───────────────────────────────────────────────────────────────

let apiRegistered = false;

/** Idempotent. Binds the topology events on every current and future socket (login required for each call). */
function registerTopologyApi() {
    if (apiRegistered) {
        return;
    }
    const io = getIo();
    const { checkLogin } = require("./util-server");

    const on = (socket, event, fn) => {
        socket.on(event, async (...args) => {
            const callback = typeof args[args.length - 1] === "function" ? args.pop() : null;
            if (!callback) {
                return;
            }
            try {
                checkLogin(socket);
                callback({ ok: true, ...(await fn(socket, ...args)) });
            } catch (e) {
                callback({ ok: false, msg: e.message });
            }
        });
    };
    const bind = (socket) => {
        on(socket, "getTopology", () => ({ topology: getView() }));
        on(socket, "importTopologyCfg", (_s, text) => ({ summary: importCfg(text) }));
        on(socket, "runTopologyDiscovery", async (s, opts) => {
            const r = await runDiscovery(s.userID, opts || {});
            r.done.catch(() => {});
            return { total: r.total };
        });
        on(socket, "stopTopologyDiscovery", () => ({ stopped: stopDiscovery() }));
        on(socket, "clearTopology", (_s, what) => {
            clearTopology(what);
            return {};
        });
        on(socket, "setTopologyLayout", (_s, positions, replace) => setLayout(positions, !!replace));
        on(socket, "setTopologyUplinks", (_s, list) => setUplinks(list || []));
        on(socket, "upsertTopologyUplink", (_s, u) => upsertUplink(u || {}));
        on(socket, "updateTopologyUplink", (_s, id, patch) => updateUplink(String(id || ""), patch || {}));
        on(socket, "removeTopologyUplink", (_s, id) => removeUplink(String(id || "")));
    };
    io.on("connection", bind);
    for (const s of io.sockets.sockets.values()) {
        bind(s);
    }
    apiRegistered = true;
}

module.exports = {
    STORE_FILE,
    registerTopologyApi,
    getView,
    importCfg,
    runDiscovery,
    stopDiscovery,
    clearTopology,
    setUplinks,
    upsertUplink,
    updateUplink,
    removeUplink,
    setLayout,
    // exported for tests
    _pollDevice: pollDevice,
};
