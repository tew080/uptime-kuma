<template>
    <div class="topo-edit-page">
        <div class="edit-head">
            <div>
                <h1 class="mb-0">{{ L("Topology editor", "แก้ไขผังเครือข่าย") }}</h1>
                <div class="text-secondary small">
                    {{
                        L(
                            "Drag nodes to place · Click parent then child to link · Or drag from parent to child",
                            "ลากโหนดจัดตำแหน่ง · คลิกแม่แล้วคลิกลูกเพื่อเชื่อม · หรือลากจากแม่ไปลูก"
                        )
                    }}
                </div>
            </div>
            <div class="d-flex flex-wrap gap-2 align-items-center">
                <router-link :to="{ path: '/network/map', query: $route.query }" class="btn btn-sm btn-outline-secondary">
                    ← {{ L("Back to map", "กลับแผนที่") }}
                </router-link>
                <router-link :to="{ path: '/network', query: $route.query }" class="btn btn-sm btn-outline-secondary">
                    {{ L("Dashboard", "แดชบอร์ด") }}
                </router-link>
            </div>
        </div>

        <div v-if="available === false" class="alert alert-warning" role="alert">
            {{
                L(
                    "The topology service did not answer. Install server/network-topology.js + network-topology-core.js and restart the Kuma service.",
                    "บริการแผนที่ฝั่ง server ไม่ตอบ ให้วางไฟล์ server/network-topology.js + network-topology-core.js แล้วรีสตาร์ท service Kuma"
                )
            }}
        </div>

        <div class="edit-toolbar shadow-box">
            <div class="d-flex flex-wrap gap-2 align-items-center">
                <span class="badge rounded-pill" :class="mode === 'link' ? 'bg-primary' : 'bg-secondary'">
                    {{ mode === "link" ? L("Link mode", "โหมดเชื่อม") : L("Move mode", "โหมดย้าย") }}
                </span>
                <div class="btn-group btn-group-sm" role="group">
                    <button type="button" class="btn btn-outline-secondary" :class="{ active: mode === 'move' }" @click="mode = 'move'">
                        {{ L("Move nodes", "ย้ายโหนด") }}
                    </button>
                    <button type="button" class="btn btn-outline-secondary" :class="{ active: mode === 'link' }" @click="mode = 'link'">
                        {{ L("Draw uplink", "วาดเส้นแม่→ลูก") }}
                    </button>
                </div>
                <button type="button" class="btn btn-sm btn-outline-secondary" :disabled="!pendingParent" @click="cancelPending">
                    {{ L("Cancel parent pick", "ยกเลิกการเลือกแม่") }}
                </button>
                <button type="button" class="btn btn-sm btn-outline-secondary" @click="autoLayout">{{ L("Auto layout", "จัดเรียงอัตโนมัติ") }}</button>
                <button type="button" class="btn btn-sm btn-outline-secondary" @click="fitView">{{ L("Fit", "พอดีจอ") }}</button>
                <input
                    v-model="filterQ"
                    type="search"
                    class="form-control form-control-sm"
                    style="max-width: 200px"
                    :placeholder="L('Filter name / IP…', 'กรองชื่อ / IP…')"
                />
                <span class="small text-secondary ms-auto">
                    {{ L("Draft links", "เส้นร่าง") }}: <b>{{ drafts.length }}</b>
                    · {{ L("devices", "อุปกรณ์") }}: <b>{{ nodes.length }}</b>
                </span>
            </div>
            <div v-if="pendingParent" class="small mt-2 text-primary">
                {{ L("Parent selected:", "เลือกแม่แล้ว:") }}
                <span class="mono">{{ pendingParent }}</span>
                {{ nameOf(pendingParent) }}
                — {{ L("now click the child", "จากนั้นคลิกลูก") }}
            </div>
            <div v-if="msg" class="small mt-2" :class="msg.ok ? 'text-primary' : 'text-danger'">{{ msg.text }}</div>
        </div>

        <div class="edit-body">
            <div class="edit-canvas shadow-box" ref="canvas" @wheel.prevent="onWheel" @pointerdown="onCanvasDown">
                <svg :width="size.w" :height="size.h" class="edit-svg">
                    <g :transform="`translate(${view.x},${view.y}) scale(${view.k})`">
                        <!-- draft edges -->
                        <g class="edges">
                            <path
                                v-for="d in visibleDrafts"
                                :key="'e-' + d.id"
                                class="edge-draft"
                                :d="edgePath(d.parentIp, d.childIp)"
                                marker-end="url(#arrow)"
                            />
                            <!-- rubber-band while linking by drag -->
                            <path v-if="linkDrag" class="edge-rubber" :d="rubberPath" />
                        </g>
                        <defs>
                            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                                <path d="M 0 0 L 10 5 L 0 10 z" fill="#2563eb" />
                            </marker>
                        </defs>
                        <!-- nodes -->
                        <g
                            v-for="n in visibleNodes"
                            :key="n.ip"
                            class="node"
                            :class="[
                                's-' + n.status,
                                {
                                    pending: pendingParent === n.ip,
                                    selected: selectedIp === n.ip,
                                    dim: filterQ && !matchFilter(n),
                                },
                            ]"
                            :transform="`translate(${posOf(n.ip).x},${posOf(n.ip).y})`"
                            @pointerdown.stop="onNodeDown($event, n)"
                            @click.stop="onNodeClick(n)"
                        >
                            <circle class="halo" r="18" />
                            <circle class="body" r="12" />
                            <text class="label" y="28" text-anchor="middle">{{ shortName(n.name) }}</text>
                            <text class="ip" y="40" text-anchor="middle">{{ n.ip }}</text>
                        </g>
                    </g>
                </svg>
                <div v-if="!nodes.length" class="edit-empty">{{ L("No device with an IPv4 address.", "ไม่มีอุปกรณ์ที่มี IPv4") }}</div>
            </div>

            <aside class="edit-side shadow-box">
                <h5 class="mb-2">{{ L("Draft uplinks", "เส้นเชื่อมร่าง") }}</h5>
                <p class="text-secondary small">
                    {{ L("Parent → child. Save replaces all manual uplinks on the server.", "แม่ → ลูก การบันทึกจะแทนที่เส้นมือทั้งหมดบน server") }}
                </p>

                <div class="mb-2">
                    <label class="form-label small mb-1">{{ L("Add by IP", "เพิ่มด้วย IP") }}</label>
                    <div class="row g-1">
                        <div class="col-5">
                            <input v-model="form.parentIp" class="form-control form-control-sm mono" :placeholder="L('Parent IP', 'IP แม่')" list="edit-ip-list" />
                        </div>
                        <div class="col-5">
                            <input v-model="form.childIp" class="form-control form-control-sm mono" :placeholder="L('Child IP', 'IP ลูก')" list="edit-ip-list" />
                        </div>
                        <div class="col-2">
                            <button type="button" class="btn btn-sm btn-primary w-100" :disabled="busy" @click="addFromForm">+</button>
                        </div>
                    </div>
                    <datalist id="edit-ip-list">
                        <option v-for="n in nodes" :key="n.ip" :value="n.ip">{{ n.name }}</option>
                    </datalist>
                </div>

                <div class="draft-list">
                    <div v-if="!drafts.length" class="text-secondary small">{{ L("No draft links yet.", "ยังไม่มีเส้นร่าง") }}</div>
                    <div v-for="d in drafts" :key="d.id" class="draft-row">
                        <div class="mono small">
                            <span class="text-secondary">{{ nameOf(d.parentIp) }}</span>
                            <div>{{ d.parentIp }} → {{ d.childIp }}</div>
                            <span class="text-secondary">{{ nameOf(d.childIp) }}</span>
                        </div>
                        <button type="button" class="btn btn-sm btn-outline-danger py-0" :disabled="busy" @click="removeDraft(d.id)">{{ L("Remove", "ลบ") }}</button>
                    </div>
                </div>

                <hr />

                <h6>{{ L("On save", "เมื่อบันทึก") }}</h6>
                <div class="form-check">
                    <input id="clr-cfg" v-model="clearCfg" class="form-check-input" type="checkbox" />
                    <label class="form-check-label small" for="clr-cfg">
                        {{ L("Clear Nagios cfg parents", "ล้าง parents จาก Nagios cfg") }}
                        <span v-if="serverCfgCount != null" class="text-secondary">({{ serverCfgCount }})</span>
                    </label>
                </div>
                <div class="form-check">
                    <input id="clr-disc" v-model="clearDiscovery" class="form-check-input" type="checkbox" />
                    <label class="form-check-label small" for="clr-disc">
                        {{ L("Clear LLDP/CDP discovery links", "ล้างเส้นจาก LLDP/CDP") }}
                        <span v-if="serverDiscCount != null" class="text-secondary">({{ serverDiscCount }})</span>
                    </label>
                </div>
                <p class="text-secondary small mt-1 mb-2">
                    {{ L("Use these when manual links should be the only source (remove auto pairs).", "ใช้เมื่อต้องการให้เหลือเฉพาะเส้นมือ (ลบการจับคู่อัตโนมัติ)") }}
                </p>

                <div class="d-grid gap-2">
                    <button type="button" class="btn btn-primary" :disabled="busy || available === false" @click="saveAll">
                        {{ busy ? L("Saving…", "กำลังบันทึก…") : L("Save uplinks", "บันทึกเส้นเชื่อม") }}
                    </button>
                    <button type="button" class="btn btn-outline-secondary" :disabled="busy || !drafts.length" @click="drafts = []">
                        {{ L("Clear draft list", "ล้างรายการร่าง") }}
                    </button>
                    <button type="button" class="btn btn-outline-danger" :disabled="busy || available === false" @click="loadFromServer">
                        {{ L("Reload from server", "โหลดใหม่จาก server") }}
                    </button>
                </div>

                <div v-if="selected" class="mt-3 small">
                    <strong>{{ selected.name }}</strong>
                    <div class="mono">{{ selected.ip }}</div>
                    <div><span class="dot" :class="'s-' + selected.status">●</span> {{ selected.status }}</div>
                </div>
            </aside>
        </div>
    </div>
</template>

<script>
/**
 * Separate topology editor: drag nodes, click/drag parent→child uplinks, save manual list,
 * optional clear of cfg / discovery auto-pairs.
 * Socket API: getTopology, setTopologyUplinks, clearTopology (same as NetworkTopologyMap).
 */

const STATUS_RANK = { down: 0, pending: 1, maintenance: 2, up: 3, unknown: 4, paused: 5 };
const STATUS_KEY = { 0: "down", 1: "up", 2: "pending", 3: "maintenance" };
const CALL_TIMEOUT_MS = 20000;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isIpv4(s) {
    const m = IPV4.exec(String(s));
    return !!m && m.slice(1).every((x) => Number(x) <= 255);
}

function beatMs(time) {
    const s = String(time || "").trim().replace(" ", "T");
    const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? s : s + "Z");
    return Number.isFinite(ms) ? ms : 0;
}

function outageStart(beats) {
    let i = beats.length - 1;
    while (i > 0 && beats[i - 1].status === 0) {
        i--;
    }
    return { since: beatMs(beats[i].time), atLeast: i === 0 };
}

function duration(ms) {
    const m = Math.floor(ms / 60000);
    if (m < 1) {
        return "<1m";
    }
    if (m < 60) {
        return `${m}m`;
    }
    const h = Math.floor(m / 60);
    return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

function buildRows(list, hb, now) {
    let newest = 0;
    for (const beats of Object.values(hb)) {
        if (Array.isArray(beats) && beats.length) {
            newest = Math.max(newest, beatMs(beats[beats.length - 1].time));
        }
    }
    const out = [];
    for (const id of Object.keys(list)) {
        const m = list[id];
        if (!m || m.type === "group") {
            continue;
        }
        const host = String(m.hostname || "").trim();
        if (!isIpv4(host)) {
            continue;
        }
        const beats = Array.isArray(hb[id]) ? hb[id] : [];
        const last = beats[beats.length - 1] || null;
        const lastBeatMs = last ? beatMs(last.time) : 0;
        const quietLimit = Math.max((Number(m.interval) || 60) * 3, 300) * 1000;
        let statusKey = "unknown";
        if (!m.active || m.forceInactive) {
            statusKey = "paused";
        } else if (m.maintenance) {
            statusKey = "maintenance";
        } else if (last && !(lastBeatMs && newest - lastBeatMs > quietLimit)) {
            statusKey = STATUS_KEY[last.status] || "unknown";
        }
        let downFor = "";
        let downMs = 0;
        if (statusKey === "down") {
            const { since, atLeast } = outageStart(beats);
            if (since) {
                downMs = Math.max(0, now - since);
                downFor = (atLeast ? "≥ " : "") + duration(downMs);
            }
        }
        out.push({
            id: Number(id),
            name: String(m.name || host),
            displayName: String(m.name || host),
            host,
            statusKey,
            statusText: statusKey,
            downFor,
            downMs,
            lastBeatMs,
            monitor: m,
        });
    }
    return out;
}

function worstStatus(statuses) {
    return statuses.slice().sort((a, b) => (STATUS_RANK[a] ?? 9) - (STATUS_RANK[b] ?? 9))[0] || "unknown";
}

function uid() {
    return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export default {
    data() {
        return {
            available: null,
            now: Date.now(),
            size: { w: 800, h: 520 },
            view: { x: 40, y: 40, k: 1 },
            pos: {}, // ip -> {x,y}
            mode: "link", // link | move
            pendingParent: "",
            selectedIp: "",
            drafts: [],
            form: { parentIp: "", childIp: "" },
            clearCfg: false,
            clearDiscovery: false,
            busy: false,
            msg: null,
            filterQ: "",
            serverCfgCount: null,
            serverDiscCount: null,
            // pointer state
            drag: null, // { kind: 'pan'|'node'|'link', ip?, ox, oy, sx, sy }
            linkDrag: null, // { from, x, y }
            ro: null,
            clock: null,
        };
    },

    computed: {
        L() {
            return (en, th) => (String(this.$i18n?.locale || "en").toLowerCase().startsWith("th") ? th : en);
        },

        rows() {
            const out = buildRows(this.$root.monitorList || {}, this.$root.heartbeatList || {}, this.now);
            out.sort((a, b) => (STATUS_RANK[a.statusKey] ?? 9) - (STATUS_RANK[b.statusKey] ?? 9) || a.name.localeCompare(b.name));
            return out;
        },

        nodes() {
            const m = new Map();
            for (const r of this.rows) {
                const ip = String(r.host || "").trim();
                if (!isIpv4(ip)) {
                    continue;
                }
                if (!m.has(ip)) {
                    m.set(ip, { ip, rows: [] });
                }
                m.get(ip).rows.push(r);
            }
            return [ ...m.values() ].map((n) => {
                const known = (r) => (STATUS_RANK[r.statusKey] === undefined ? "unknown" : r.statusKey);
                const status = worstStatus(n.rows.map(known));
                const rep = n.rows.filter((r) => known(r) === status).sort((a, b) => (b.downMs || 0) - (a.downMs || 0))[0];
                return {
                    ip: n.ip,
                    id: rep.id,
                    name: rep.displayName || rep.name || n.ip,
                    status,
                };
            });
        },

        nodeByIp() {
            return new Map(this.nodes.map((n) => [ n.ip, n ]));
        },

        selected() {
            return this.nodeByIp.get(this.selectedIp) || null;
        },

        visibleNodes() {
            return this.nodes;
        },

        visibleDrafts() {
            return this.drafts.filter((d) => this.pos[d.parentIp] && this.pos[d.childIp]);
        },

        rubberPath() {
            if (!this.linkDrag) {
                return "";
            }
            const a = this.posOf(this.linkDrag.from);
            return `M ${a.x} ${a.y} L ${this.linkDrag.x} ${this.linkDrag.y}`;
        },
    },

    watch: {
        nodes: {
            immediate: true,
            handler(list) {
                const next = { ...this.pos };
                let missing = false;
                for (const n of list) {
                    if (!next[n.ip]) {
                        missing = true;
                        break;
                    }
                }
                if (missing || Object.keys(next).length === 0) {
                    this.autoLayout();
                } else {
                    // drop positions for removed IPs
                    for (const ip of Object.keys(next)) {
                        if (!list.some((n) => n.ip === ip)) {
                            delete next[ip];
                        }
                    }
                    this.pos = next;
                }
            },
        },
    },

    mounted() {
        this.measure();
        this.ro = typeof ResizeObserver !== "undefined"
            ? new ResizeObserver(() => this.measure())
            : null;
        if (this.ro && this.$refs.canvas) {
            this.ro.observe(this.$refs.canvas);
        }
        this.clock = setInterval(() => (this.now = Date.now()), 15000);
        this.loadFromServer();
        window.addEventListener("pointermove", this.onPointerMove);
        window.addEventListener("pointerup", this.onPointerUp);
    },

    beforeUnmount() {
        clearInterval(this.clock);
        this.ro?.disconnect();
        window.removeEventListener("pointermove", this.onPointerMove);
        window.removeEventListener("pointerup", this.onPointerUp);
    },

    methods: {
        L(en, th) {
            return String(this.$i18n?.locale || "en").toLowerCase().startsWith("th") ? th : en;
        },

        nameOf(ip) {
            return this.nodeByIp.get(ip)?.name || "";
        },

        shortName(name) {
            const s = String(name || "");
            return s.length > 18 ? s.slice(0, 16) + "…" : s;
        },

        matchFilter(n) {
            const q = this.filterQ.trim().toLowerCase();
            if (!q) {
                return true;
            }
            return n.ip.includes(q) || n.name.toLowerCase().includes(q);
        },

        posOf(ip) {
            return this.pos[ip] || { x: 0, y: 0 };
        },

        edgePath(a, b) {
            const p = this.posOf(a);
            const q = this.posOf(b);
            // shorten so arrow tip sits outside the child circle
            const dx = q.x - p.x;
            const dy = q.y - p.y;
            const len = Math.hypot(dx, dy) || 1;
            const ox = (dx / len) * 14;
            const oy = (dy / len) * 14;
            return `M ${p.x + ox} ${p.y + oy} L ${q.x - ox} ${q.y - oy}`;
        },

        measure() {
            const el = this.$refs.canvas;
            if (!el) {
                return;
            }
            const r = el.getBoundingClientRect();
            this.size = { w: Math.max(320, Math.floor(r.width)), h: Math.max(360, Math.floor(r.height)) };
        },

        autoLayout() {
            const list = this.nodes;
            const n = list.length || 1;
            const cols = Math.max(3, Math.ceil(Math.sqrt(n * 1.4)));
            const gapX = 140;
            const gapY = 100;
            const next = {};
            list.forEach((node, i) => {
                const col = i % cols;
                const row = Math.floor(i / cols);
                next[node.ip] = { x: 80 + col * gapX, y: 60 + row * gapY };
            });
            this.pos = next;
            this.$nextTick(() => this.fitView());
        },

        fitView() {
            const ips = this.nodes.map((n) => n.ip);
            if (!ips.length) {
                return;
            }
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            for (const ip of ips) {
                const p = this.posOf(ip);
                minX = Math.min(minX, p.x);
                minY = Math.min(minY, p.y);
                maxX = Math.max(maxX, p.x);
                maxY = Math.max(maxY, p.y);
            }
            const pad = 60;
            const bw = maxX - minX || 1;
            const bh = maxY - minY || 1;
            const k = Math.min(1.4, Math.max(0.35, Math.min((this.size.w - pad * 2) / bw, (this.size.h - pad * 2) / bh)));
            this.view = {
                k,
                x: this.size.w / 2 - ((minX + maxX) / 2) * k,
                y: this.size.h / 2 - ((minY + maxY) / 2) * k,
            };
        },

        call(event, ...args) {
            return new Promise((resolve, reject) => {
                let sock;
                try {
                    sock = this.$root.getSocket();
                } catch (e) {
                    return reject(e);
                }
                sock.timeout(CALL_TIMEOUT_MS).emit(event, ...args, (err, res) => {
                    if (err) {
                        reject(new Error("no reply"));
                    } else if (!res?.ok) {
                        reject(new Error(res?.msg || "error"));
                    } else {
                        resolve(res);
                    }
                });
            });
        },

        async loadFromServer() {
            this.msg = null;
            try {
                const res = await this.call("getTopology");
                this.available = true;
                const t = res.topology || {};
                this.serverCfgCount = t.cfg ? t.cfg.edgeCount : 0;
                this.serverDiscCount = t.discovery ? (t.counts?.discovered || 0) + (t.counts?.confirmed || 0) : 0;
                const ups = Array.isArray(t.uplinks) ? t.uplinks : [];
                this.drafts = ups.map((u) => ({
                    id: String(u.id || `${u.parentIp}>${u.childIp}`),
                    parentIp: String(u.parentIp),
                    childIp: String(u.childIp),
                    localPort: String(u.localPort || ""),
                    parentPort: String(u.parentPort || ""),
                    note: String(u.note || ""),
                }));
            } catch {
                if (this.available === null) {
                    this.available = false;
                }
                this.msg = { ok: false, text: this.L("Could not load topology from server.", "โหลดผังจาก server ไม่ได้") };
            }
        },

        cancelPending() {
            this.pendingParent = "";
            this.linkDrag = null;
        },

        addDraft(parentIp, childIp) {
            parentIp = String(parentIp || "").trim();
            childIp = String(childIp || "").trim();
            if (!isIpv4(parentIp) || !isIpv4(childIp)) {
                this.msg = { ok: false, text: this.L("Parent and child must be valid IPv4.", "แม่และลูกต้องเป็น IPv4 ที่ถูกต้อง") };
                return false;
            }
            if (parentIp === childIp) {
                this.msg = { ok: false, text: this.L("Parent and child cannot be the same device.", "แม่กับลูกต้องไม่ใช่อุปกรณ์เดียวกัน") };
                return false;
            }
            if (this.drafts.some((d) => d.parentIp === parentIp && d.childIp === childIp)) {
                this.msg = { ok: false, text: this.L("This parent → child link already exists.", "มีเส้นแม่ → ลูกคู่นี้แล้ว") };
                return false;
            }
            // simple cycle: if child already reaches parent
            if (this.wouldCycle(parentIp, childIp)) {
                this.msg = { ok: false, text: this.L("This link would create a cycle.", "เส้นนี้จะทำให้เกิดวงจร") };
                return false;
            }
            this.drafts.push({
                id: uid(),
                parentIp,
                childIp,
                localPort: "",
                parentPort: "",
                note: "",
            });
            this.msg = { ok: true, text: this.L(`Linked ${parentIp} → ${childIp}`, `เชื่อม ${parentIp} → ${childIp}`) };
            return true;
        },

        wouldCycle(parentIp, childIp) {
            const children = new Map();
            for (const d of this.drafts) {
                if (!children.has(d.parentIp)) {
                    children.set(d.parentIp, []);
                }
                children.get(d.parentIp).push(d.childIp);
            }
            // walk from parent toward roots? cycle if from parent we can reach child already via existing, and we add parent<-child direction...
            // parent is upstream of child: edge parent → child means child.parent = parent
            // cycle if child can already reach parent following parent→child edges
            const seen = new Set();
            const stack = [ childIp ];
            while (stack.length) {
                const cur = stack.pop();
                if (cur === parentIp) {
                    return true;
                }
                if (seen.has(cur)) {
                    continue;
                }
                seen.add(cur);
                for (const n of children.get(cur) || []) {
                    stack.push(n);
                }
            }
            return false;
        },

        removeDraft(id) {
            this.drafts = this.drafts.filter((d) => d.id !== id);
        },

        addFromForm() {
            if (this.addDraft(this.form.parentIp, this.form.childIp)) {
                this.form = { parentIp: "", childIp: "" };
            }
        },

        onNodeClick(n) {
            this.selectedIp = n.ip;
            if (this.mode !== "link") {
                return;
            }
            if (!this.pendingParent) {
                this.pendingParent = n.ip;
                return;
            }
            if (this.pendingParent === n.ip) {
                this.pendingParent = "";
                return;
            }
            this.addDraft(this.pendingParent, n.ip);
            this.pendingParent = "";
        },

        screenToWorld(clientX, clientY) {
            const el = this.$refs.canvas;
            const r = el.getBoundingClientRect();
            const x = (clientX - r.left - this.view.x) / this.view.k;
            const y = (clientY - r.top - this.view.y) / this.view.k;
            return { x, y };
        },

        hitNode(clientX, clientY) {
            const w = this.screenToWorld(clientX, clientY);
            let best = null;
            let bestD = 18;
            for (const n of this.nodes) {
                const p = this.posOf(n.ip);
                const d = Math.hypot(p.x - w.x, p.y - w.y);
                if (d < bestD) {
                    bestD = d;
                    best = n;
                }
            }
            return best;
        },

        onNodeDown(e, n) {
            if (e.button !== 0) {
                return;
            }
            e.currentTarget?.setPointerCapture?.(e.pointerId);
            this.selectedIp = n.ip;
            if (this.mode === "move") {
                const w = this.screenToWorld(e.clientX, e.clientY);
                const p = this.posOf(n.ip);
                this.drag = { kind: "node", ip: n.ip, ox: w.x - p.x, oy: w.y - p.y };
                return;
            }
            // link mode: start rubber-band from this node
            const w = this.screenToWorld(e.clientX, e.clientY);
            this.drag = { kind: "link", ip: n.ip, moved: false };
            this.linkDrag = { from: n.ip, x: w.x, y: w.y };
            this.pendingParent = n.ip;
        },

        onCanvasDown(e) {
            if (e.button !== 0) {
                return;
            }
            // pan background
            this.drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
        },

        onPointerMove(e) {
            if (!this.drag) {
                return;
            }
            if (this.drag.kind === "pan") {
                this.view = {
                    ...this.view,
                    x: this.drag.vx + (e.clientX - this.drag.sx),
                    y: this.drag.vy + (e.clientY - this.drag.sy),
                };
                return;
            }
            if (this.drag.kind === "node") {
                const w = this.screenToWorld(e.clientX, e.clientY);
                this.pos = {
                    ...this.pos,
                    [this.drag.ip]: { x: w.x - this.drag.ox, y: w.y - this.drag.oy },
                };
                return;
            }
            if (this.drag.kind === "link" && this.linkDrag) {
                const w = this.screenToWorld(e.clientX, e.clientY);
                this.linkDrag = { ...this.linkDrag, x: w.x, y: w.y };
                this.drag.moved = true;
            }
        },

        onPointerUp(e) {
            if (!this.drag) {
                return;
            }
            if (this.drag.kind === "link" && this.drag.moved) {
                const target = this.hitNode(e.clientX, e.clientY);
                if (target && target.ip !== this.drag.ip) {
                    this.addDraft(this.drag.ip, target.ip);
                    this.pendingParent = "";
                }
            }
            this.drag = null;
            this.linkDrag = null;
        },

        onWheel(e) {
            const factor = e.deltaY < 0 ? 1.12 : 0.9;
            const el = this.$refs.canvas;
            const r = el.getBoundingClientRect();
            const mx = e.clientX - r.left;
            const my = e.clientY - r.top;
            const k0 = this.view.k;
            const k = Math.min(3, Math.max(0.25, k0 * factor));
            const wx = (mx - this.view.x) / k0;
            const wy = (my - this.view.y) / k0;
            this.view = { k, x: mx - wx * k, y: my - wy * k };
        },

        async saveAll() {
            if (this.busy) {
                return;
            }
            this.msg = null;
            const q = this.clearCfg || this.clearDiscovery
                ? this.L(
                    `Save ${this.drafts.length} manual uplink(s)` +
                        (this.clearCfg ? " and clear cfg parents" : "") +
                        (this.clearDiscovery ? " and clear discovery links" : "") +
                        "?",
                    `บันทึกเส้นมือ ${this.drafts.length} เส้น` +
                        (this.clearCfg ? " และล้าง parents จาก cfg" : "") +
                        (this.clearDiscovery ? " และล้างเส้น discovery" : "") +
                        "?"
                )
                : this.L(`Replace all manual uplinks with these ${this.drafts.length} link(s)?`, `แทนที่เส้นมือทั้งหมดด้วย ${this.drafts.length} เส้นนี้?`);
            if (!window.confirm(q)) {
                return;
            }
            this.busy = true;
            try {
                const list = this.drafts.map((d) => ({
                    id: d.id,
                    childIp: d.childIp,
                    parentIp: d.parentIp,
                    localPort: d.localPort || "",
                    parentPort: d.parentPort || "",
                    note: d.note || "",
                }));
                await this.call("setTopologyUplinks", list);
                if (this.clearCfg) {
                    await this.call("clearTopology", "cfg");
                }
                if (this.clearDiscovery) {
                    await this.call("clearTopology", "discovery");
                }
                this.clearCfg = false;
                this.clearDiscovery = false;
                await this.loadFromServer();
                this.msg = {
                    ok: true,
                    text: this.L(`Saved ${list.length} uplink(s).`, `บันทึกแล้ว ${list.length} เส้น`),
                };
            } catch (err) {
                this.msg = { ok: false, text: err.message || String(err) };
            } finally {
                this.busy = false;
            }
        },
    },
};
</script>

<style scoped>
.topo-edit-page {
    display: flex;
    flex-direction: column;
    height: calc(100vh - 48px);
    max-height: calc(100vh - 48px);
    padding: 0.4rem 0.6rem 0.35rem;
    box-sizing: border-box;
    overflow: hidden;
}
.edit-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.35rem;
    flex: 0 0 auto;
}
.edit-head h1 {
    font-size: 1.2rem;
    font-weight: 700;
    line-height: 1.2;
}
.edit-toolbar {
    flex: 0 0 auto;
    padding: 10px 12px;
    margin-bottom: 8px;
}
.edit-body {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    gap: 10px;
}
.edit-canvas {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    background: radial-gradient(ellipse at 50% 40%, #f1f5f9 0%, #e2e8f0 100%);
    cursor: grab;
    touch-action: none;
}
.dark .edit-canvas {
    background: radial-gradient(ellipse at 50% 40%, #0f172a 0%, #020617 100%);
}
.edit-canvas:active {
    cursor: grabbing;
}
.edit-svg {
    display: block;
    width: 100%;
    height: 100%;
    user-select: none;
}
.edit-empty {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    opacity: 0.7;
}
.edit-side {
    flex: 0 0 300px;
    max-width: 340px;
    overflow: auto;
    padding: 12px;
}
.draft-list {
    max-height: 280px;
    overflow: auto;
    margin-bottom: 8px;
}
.draft-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 4px;
    border-bottom: 1px solid rgba(128, 128, 128, 0.2);
}
.mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.edge-draft {
    fill: none;
    stroke: #2563eb;
    stroke-width: 2.2;
    stroke-linecap: round;
}
.edge-rubber {
    fill: none;
    stroke: #94a3b8;
    stroke-width: 1.8;
    stroke-dasharray: 6 4;
}
.node {
    cursor: pointer;
}
.node .body {
    fill: #94a3b8;
    stroke: #0f172a;
    stroke-width: 1.5;
}
.node .halo {
    fill: #94a3b8;
    opacity: 0.15;
}
.node.s-up .body,
.node.s-up .halo {
    fill: #22c55e;
}
.node.s-down .body,
.node.s-down .halo {
    fill: #ef4444;
}
.node.s-pending .body,
.node.s-pending .halo {
    fill: #f59e0b;
}
.node.s-maintenance .body,
.node.s-maintenance .halo {
    fill: #3b82f6;
}
.node.pending .body {
    stroke: #2563eb;
    stroke-width: 3.5;
}
.node.selected .body {
    stroke: #0ea5e9;
    stroke-width: 3;
}
.node.dim {
    opacity: 0.22;
}
.node .label {
    font-size: 11px;
    font-weight: 600;
    fill: #0f172a;
    pointer-events: none;
}
.node .ip {
    font-size: 10px;
    fill: #64748b;
    pointer-events: none;
}
.dark .node .label {
    fill: #e2e8f0;
}
.dark .node .ip {
    fill: #94a3b8;
}
.dot {
    color: #8a8f98;
}
.dot.s-up {
    color: var(--bs-primary, #5cdd8b);
}
.dot.s-down {
    color: var(--bs-danger, #dc3545);
}
.dot.s-pending {
    color: var(--bs-warning, #f8a306);
}
.dot.s-maintenance {
    color: var(--bs-maintenance, #1747f5);
}
@media (max-width: 991px) {
    .edit-body {
        flex-direction: column;
    }
    .edit-side {
        flex: 0 0 auto;
        max-width: none;
        max-height: 40%;
    }
}
</style>
