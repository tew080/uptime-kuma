/**
 * NetworkTopologyDemo.js
 *
 * REMOVABLE DEMO — synthetic topology for UI stress tests (~300 switches).
 * Delete this file and every `// === TOPOLOGY_DEMO` block in NetworkTopologyMap.vue
 * when demo mode is no longer needed. Does not touch the server or store.
 */

"use strict";

const SITES = [ "OPD", "ER", "ICU", "LAB", "ADM", "PHARM", "RAD", "OR" ];
const FLOORS = [ "FL1", "FL2", "FL3", "FL4", "FL5", "FL6", "FL7" ];
const STATUS_CYCLE = [
    "up", "up", "up", "up", "up", "up", "up",
    "down", "pending", "maintenance", "paused", "unknown", "up", "up",
];

/**
 * @param {number} n target device count (clamped 50–400)
 * @returns {{ rows: object[], edges: object[], uplinks: object[] }}
 */
export function buildTopologyDemo(n = 300) {
    const count = Math.max(50, Math.min(400, Number(n) || 300));
    const rows = [];
    const edges = [];
    const uplinks = [];

    // Core + distribution + access hierarchy
    const cores = [];
    const dist = [];
    const access = [];

    for (let i = 0; i < count; i++) {
        const ip = `10.200.${Math.floor(i / 250)}.${(i % 250) + 1}`;
        const site = SITES[i % SITES.length];
        const floor = FLOORS[i % FLOORS.length];
        let role = "ACC";
        if (i < 3) {
            role = "CORE";
        } else if (i < 15) {
            role = "DIST";
        }
        const statusKey = STATUS_CYCLE[i % STATUS_CYCLE.length];
        const name = `DEMO-SW-${role}-${site}-${floor}-${String(i).padStart(3, "0")}`;
        const downFor = statusKey === "down" ? `${(i % 180) + 5}m` : "";
        const row = {
            id: 900000 + i,
            name,
            displayName: name,
            host: ip,
            statusKey,
            statusText: statusKey,
            downFor,
            monitor: { id: 900000 + i, name, hostname: ip, tags: [ { name: "demo", value: role } ] },
        };
        rows.push(row);
        if (role === "CORE") {
            cores.push(ip);
        } else if (role === "DIST") {
            dist.push(ip);
        } else {
            access.push(ip);
        }
    }

    // Core mesh (redundant)
    for (let i = 0; i < cores.length; i++) {
        for (let j = i + 1; j < cores.length; j++) {
            const a = cores[i] < cores[j] ? cores[i] : cores[j];
            const b = cores[i] < cores[j] ? cores[j] : cores[i];
            edges.push({
                a, b,
                parent: cores[0],
                sources: [ "manual", "lldp" ],
                ports: [ { aPort: `gi1/0/${j + 1}`, bPort: `gi1/0/${i + 1}`, via: [ "lldp", "manual" ] } ],
                state: "confirmed",
            });
            uplinks.push({
                id: `${cores[j]}>${cores[i]}`,
                childIp: cores[j],
                parentIp: cores[i],
                localPort: `gi1/0/${i + 1}`,
                parentPort: `gi1/0/${j + 1}`,
                note: "demo-core-mesh",
            });
        }
    }

    // Dist → core (dual-homed when possible)
    dist.forEach((ip, idx) => {
        const p1 = cores[idx % cores.length];
        const p2 = cores[(idx + 1) % cores.length];
        pushLink(edges, uplinks, ip, p1, `gi1/0/1`, `gi1/0/${10 + idx}`, "confirmed", [ "manual", "lldp" ]);
        if (p2 !== p1) {
            pushLink(edges, uplinks, ip, p2, `gi1/0/2`, `gi1/0/${20 + idx}`, "confirmed", [ "manual" ]);
        }
    });

    // Access → dist (mostly single, some dual)
    access.forEach((ip, idx) => {
        const p1 = dist[idx % dist.length] || cores[0];
        pushLink(edges, uplinks, ip, p1, `gi1/0/24`, `gi1/0/${(idx % 40) + 1}`, idx % 7 === 0 ? "discovered" : "confirmed", idx % 7 === 0 ? [ "lldp" ] : [ "cdp", "manual" ]);
        if (idx % 11 === 0 && dist.length > 1) {
            const p2 = dist[(idx + 3) % dist.length];
            pushLink(edges, uplinks, ip, p2, `gi1/0/25`, `gi1/0/${(idx % 40) + 2}`, "cfg-only", [ "cfg" ]);
        }
        if (idx % 29 === 0 && idx + 1 < access.length) {
            // occasional access–access cross-link
            pushLink(edges, uplinks, ip, access[idx + 1], "gi1/0/48", "gi1/0/48", "discovered", [ "lldp" ]);
        }
    });

    return { rows, edges, uplinks, meta: { cores: cores.length, dist: dist.length, access: access.length, edgeCount: edges.length } };
}

function pushLink(edges, uplinks, childIp, parentIp, localPort, parentPort, state, sources) {
    if (!childIp || !parentIp || childIp === parentIp) {
        return;
    }
    const a = childIp < parentIp ? childIp : parentIp;
    const b = childIp < parentIp ? parentIp : childIp;
    const aPort = childIp < parentIp ? localPort : parentPort;
    const bPort = childIp < parentIp ? parentPort : localPort;
    const key = `${a}|${b}`;
    const existing = edges.find((e) => `${e.a}|${e.b}` === key);
    if (existing) {
        existing.ports.push({ aPort, bPort, via: sources.slice() });
        for (const s of sources) {
            if (!existing.sources.includes(s)) {
                existing.sources.push(s);
            }
        }
        existing.sources.sort();
        return;
    }
    edges.push({
        a, b,
        parent: parentIp,
        sources: sources.slice().sort(),
        ports: [ { aPort, bPort, via: sources.slice() } ],
        state,
    });
    if (sources.includes("manual") || sources.includes("cfg")) {
        uplinks.push({
            id: `${childIp}>${parentIp}>${localPort}`,
            childIp,
            parentIp,
            localPort,
            parentPort,
            note: "demo",
        });
    }
}
