<template>
    <div class="topo-edit-page">
        <div class="edit-head">
            <div>
                <h1 class="mb-0">{{ L("Topology editor", "แก้ไขผังเครือข่าย") }}</h1>
                <div class="text-secondary small">
                    {{
                        L(
                            "Drag nodes to place · Click parent then child to link · Or drag from parent to child · Shift+drag the background to box-select",
                            "ลากโหนดจัดตำแหน่ง · คลิกแม่แล้วคลิกลูกเพื่อเชื่อม · หรือลากจากแม่ไปลูก · Shift+ลากพื้นหลังเพื่อครอบเลือกหลายตัว"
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
                <button
                    type="button"
                    class="btn btn-sm"
                    :class="boxMode ? 'btn-primary' : 'btn-outline-secondary'"
                    :aria-pressed="boxMode"
                    :title="L('Drag a box over the background to select several devices, then drag one of them to move the group (Shift + drag does the same)', 'ลากกรอบบนพื้นหลังเพื่อเลือกหลายตัว แล้วลากตัวใดตัวหนึ่งเพื่อย้ายทั้งกลุ่ม (กด Shift ค้างแล้วลากก็ได้)')"
                    @click="toggleBox"
                >
                    {{ L("Box select", "ครอบเลือก") }}
                </button>
                <button type="button" class="btn btn-sm btn-outline-secondary" :disabled="!pendingParent" @click="cancelPending">
                    {{ L("Cancel parent pick", "ยกเลิกการเลือกแม่") }}
                </button>
                <button type="button" class="btn btn-sm btn-outline-secondary" @click="autoLayout">{{ L("Auto layout", "จัดเรียงอัตโนมัติ") }}</button>
                <button type="button" class="btn btn-sm btn-outline-secondary" @click="fitView">{{ L("Fit", "พอดีจอ") }}</button>
                <button
                    type="button"
                    class="btn btn-sm"
                    :class="animate ? 'btn-primary' : 'btn-outline-secondary'"
                    :aria-pressed="animate"
                    :title="L('Show a marker animation when a device is located (shared with the map page)', 'แสดงอนิเมชั่นบอกตำแหน่งเมื่อค้นหาอุปกรณ์ (ใช้ร่วมกับหน้าแผนที่)')"
                    @click="toggleAnimate"
                >
                    {{ L("Animation", "อนิเมชั่น") }}
                </button>
                <NetworkSearchBox
                    v-model="filterQ"
                    class="filter-box"
                    :items="nodes"
                    :placeholder="L('Filter name / IP…', 'กรองชื่อ / IP…')"
                    @pick="locateNode"
                    @enter="locateFirst"
                />
                <span class="small text-secondary ms-auto">
                    {{ L("Links", "เส้นเชื่อม") }}: <b>{{ drafts.length }}</b>
                    · {{ L("devices", "อุปกรณ์") }}: <b>{{ nodes.length }}</b>
                </span>
            </div>
            <div v-if="pendingParent" class="small mt-2 text-primary">
                {{ L("Parent selected:", "เลือกแม่แล้ว:") }}
                <span class="mono">{{ pendingParent }}</span>
                {{ nameOf(pendingParent) }}
                — {{ L("now click the child", "จากนั้นคลิกลูก") }}
            </div>
            <div v-if="groupIps.length" class="small mt-2 text-primary">
                {{ L("Selected devices:", "เลือกอยู่:") }} <b>{{ groupIps.length }}</b>
                — {{ L("drag one of them to move the group", "ลากตัวใดตัวหนึ่งเพื่อย้ายทั้งกลุ่ม") }}
                <button type="button" class="btn btn-sm btn-outline-secondary py-0 ms-1" @click="groupIps = []">{{ L("Clear selection", "ล้างการเลือก") }}</button>
            </div>
            <div v-if="msg" class="small mt-2" :class="msg.ok ? 'text-primary' : 'text-danger'">{{ msg.text }}</div>
        </div>

        <div class="edit-body">
            <div class="edit-canvas shadow-box" ref="canvas" @wheel.prevent="onWheel" @pointerdown="onCanvasDown">
                <svg :width="size.w" :height="size.h" class="edit-svg" :class="{ live: animate }">
                    <g :transform="`translate(${view.x},${view.y}) scale(${view.k})`">
                        <!-- draft edges -->
                        <g class="edges">
                            <g v-for="d in visibleDrafts" :key="'e-' + d.id" class="edge" :class="{ sel: selectedEdge === d.id }">
                                <path class="edge-hit" :d="edgePath(d.parentIp, d.childIp)" @pointerdown.stop @click.stop="onEdgeClick($event, d)" />
                                <path
                                    class="edge-draft"
                                    :d="edgePath(d.parentIp, d.childIp)"
                                    :stroke="d.color || DEFAULT_COLOR"
                                    :marker-end="`url(#${markerId(d.color)})`"
                                />
                            </g>
                            <!-- rubber-band while linking by drag -->
                            <path v-if="linkDrag" class="edge-rubber" :d="rubberPath" />
                        </g>
                        <defs>
                            <marker
                                v-for="c in arrowColors"
                                :id="markerId(c)"
                                :key="c"
                                viewBox="0 0 10 10"
                                refX="9"
                                refY="5"
                                markerWidth="7"
                                markerHeight="7"
                                orient="auto-start-reverse"
                            >
                                <path d="M 0 0 L 10 5 L 0 10 z" :fill="c" />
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
                                    ok: dropIp === n.ip || flashIp === n.ip,
                                    located: locateIp === n.ip,
                                    grouped: groupSet.has(n.ip),
                                },
                            ]"
                            :transform="`translate(${posOf(n.ip).x},${posOf(n.ip).y})`"
                            @pointerdown.stop="onNodeDown($event, n)"
                            @click.stop="onNodeClick(n)"
                        >
                            <title>{{ n.name }} · {{ n.ip }}</title>
                            <circle v-if="animate && n.status === 'down'" class="alert-ring" r="14" />
                            <circle v-if="animate && n.status === 'down'" class="alert-ring late" r="14" />
                            <circle class="halo" r="18" />
                            <template v-if="locateIp === n.ip">
                                <circle class="locate-ring" r="16" />
                                <circle v-if="animate" class="locate-ping" r="16" />
                                <circle v-if="animate" class="locate-ping late" r="16" />
                            </template>
                            <circle v-if="dropIp === n.ip || flashIp === n.ip" class="ring" r="16.5" />
                            <circle class="body" r="12" />
                            <text class="label" y="28" text-anchor="middle">{{ shortName(n.name) }}</text>
                            <text class="ip" y="40" text-anchor="middle">{{ n.ip }}</text>
                        </g>
                    </g>
                </svg>
                <div v-if="box" class="marquee" :style="{ left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' }"></div>
                <div v-if="!nodes.length" class="edit-empty">{{ L("No device with an IPv4 address.", "ไม่มีอุปกรณ์ที่มี IPv4") }}</div>

                <div v-if="!sideOpen" class="side-float" @pointerdown.stop>
                    <button type="button" class="side-tab btn btn-sm btn-outline-secondary" @click="toggleSide">
                        &lt; {{ L("Uplink list", "รายการเส้นเชื่อม") }} ({{ drafts.length }})
                    </button>
                    <button type="button" class="btn btn-sm btn-primary" :disabled="busy || available === false" @click="saveAll">
                        {{ busy ? L("Saving…", "กำลังบันทึก…") : L("Save uplinks", "บันทึกเส้นเชื่อม") }}
                    </button>
                </div>

                <!-- click an edge: colour / ports / note / delete -->
                <div v-if="editEdge" class="edge-pop shadow-box" :style="{ left: pop.x + 'px', top: pop.y + 'px' }" @pointerdown.stop @wheel.stop>
                    <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
                        <div class="small">
                            <div class="mono">{{ editEdge.parentIp }} → {{ editEdge.childIp }}</div>
                            <div class="text-secondary pop-names">{{ nameOf(editEdge.parentIp) }} → {{ nameOf(editEdge.childIp) }}</div>
                        </div>
                        <button type="button" class="btn-close" :aria-label="L('Close', 'ปิด')" @click="selectedEdge = ''"></button>
                    </div>
                    <div class="small mb-1">{{ L("Colour", "สีเส้น") }}</div>
                    <div class="d-flex flex-wrap align-items-center gap-1 mb-2">
                        <button
                            v-for="c in EDGE_COLORS"
                            :key="c"
                            type="button"
                            class="swatch-btn"
                            :class="{ on: (editEdge.color || DEFAULT_COLOR) === c }"
                            :style="{ background: c }"
                            :title="c"
                            @click="editEdge.color = c === DEFAULT_COLOR ? '' : c"
                        ></button>
                        <input
                            type="color"
                            class="swatch-input"
                            :value="editEdge.color || DEFAULT_COLOR"
                            :title="L('Custom colour', 'เลือกสีเอง')"
                            @input="editEdge.color = $event.target.value"
                        />
                    </div>
                    <div class="row g-1 mb-1">
                        <div class="col-6">
                            <input v-model="editEdge.parentPort" class="form-control form-control-sm" maxlength="64" :placeholder="L('Parent port', 'พอร์ตแม่')" />
                        </div>
                        <div class="col-6">
                            <input v-model="editEdge.localPort" class="form-control form-control-sm" maxlength="64" :placeholder="L('Child port', 'พอร์ตลูก')" />
                        </div>
                    </div>
                    <textarea v-model="editEdge.note" class="form-control form-control-sm mb-2" rows="2" maxlength="200" :placeholder="L('Note', 'หมายเหตุ')"></textarea>
                    <div class="d-flex align-items-center justify-content-between gap-2">
                        <span class="text-secondary pop-hint">{{ L("Press Save uplinks to keep changes", "กด “บันทึกเส้นเชื่อม” เพื่อเก็บการแก้ไข") }}</span>
                        <button type="button" class="btn btn-sm btn-outline-danger" @click="removeDraft(editEdge.id)">{{ L("Delete", "ลบเส้น") }}</button>
                    </div>
                </div>
            </div>

            <aside v-show="sideOpen" class="edit-side shadow-box">
                <div class="d-flex align-items-center justify-content-between mb-1">
                    <h5 class="mb-0">{{ L("Uplink list", "รายการเส้นเชื่อม") }}</h5>
                    <button type="button" class="btn btn-sm btn-outline-secondary py-0" :title="L('Collapse panel', 'พับเก็บแผงข้าง')" @click="toggleSide"> > </button>
                </div>
                <p class="text-secondary small mb-2">
                    {{ L("Parent → child. Save replaces all manual uplinks on the server.", "แม่ → ลูก การบันทึกจะแทนที่เส้นมือทั้งหมดบน server") }}
                </p>

                <div class="mb-2">
                    <div v-for="(r, i) in addRows" :key="i" class="add-row mb-1">
                        <input v-model="r.parentIp" class="form-control form-control-sm mono" :placeholder="L('Parent IP', 'IP แม่')" list="edit-ip-list" @keydown.enter="addFromForm" />
                        <span class="text-secondary">→</span>
                        <input v-model="r.childIp" class="form-control form-control-sm mono" :placeholder="L('Child IP (several: separate with , or space)', 'IP ลูก (หลายตัวคั่นด้วย , หรือเว้นวรรค)')" list="edit-ip-list" @keydown.enter="addFromForm" />
                        <button type="button" class="btn btn-sm btn-outline-danger py-0 px-1" :class="{ invisible: addRows.length < 2 }" :title="L('Remove row', 'ลบแถว')" @click="removeRow(i)">×</button>
                    </div>
                    <div class="d-flex gap-1 mt-1">
                        <button type="button" class="btn btn-sm btn-outline-secondary flex-fill" @click="addRow">+ {{ L("Add row", "เพิ่มแถว") }}</button>
                        <button type="button" class="btn btn-sm btn-primary flex-fill" :disabled="busy" @click="addFromForm">{{ L("Add all", "เพิ่มทั้งหมด") }} ({{ filledRows }})</button>
                    </div>
                    <datalist id="edit-ip-list">
                        <option v-for="n in nodes" :key="n.ip" :value="n.ip">{{ n.name }}</option>
                    </datalist>
                </div>

                <div class="draft-list">
                    <div v-if="!drafts.length" class="text-secondary small">{{ L("No links yet.", "ยังไม่มีเส้นเชื่อม") }}</div>
                    <div
                        v-for="d in drafts"
                        :key="d.id"
                        class="draft-row"
                        :class="{ sel: selectedEdge === d.id }"
                        :title="`${nameOf(d.parentIp)} → ${nameOf(d.childIp)}${d.note ? ' · ' + d.note : ''}`"
                        @click="focusEdge(d)"
                    >
                        <span class="swatch" :style="{ background: d.color || DEFAULT_COLOR }"></span>
                        <span class="mono small draft-ips">{{ d.parentIp }} → {{ d.childIp }}</span>
                        <button type="button" class="btn btn-sm btn-outline-danger py-0 px-1" :disabled="busy" :title="L('Remove', 'ลบ')" @click.stop="removeDraft(d.id)">×</button>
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
                        {{ L("Clear all links", "ล้างรายการทั้งหมด") }}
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

import NetworkSearchBox from "../components/NetworkSearchBox.vue";

const STATUS_RANK = { down: 0, pending: 1, maintenance: 2, up: 3, unknown: 4, paused: 5 };
const STATUS_KEY = { 0: "down", 1: "up", 2: "pending", 3: "maintenance" };
const CALL_TIMEOUT_MS = 20000;
const DEFAULT_COLOR = "#2563eb";
const EDGE_COLORS = [ DEFAULT_COLOR, "#16a34a", "#dc2626", "#f59e0b", "#9333ea", "#0f172a" ];
const LAYOUT_SAVE_DELAY_MS = 400;
const FLASH_MS = 1800;
const SIDE_KEY = "topoEditSideOpen";
const ANIMATE_KEY = "networkMapAnimate"; // same key as the map page, so the button is shared
const LOCATE_MS = 5000;
const SLIDE_MS = 450;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** Split "a, b c" into separate IPs. */
function splitIps(s) {
    return String(s || "").split(/[\s,;]+/).filter(Boolean);
}

function readAnimate() {
    try {
        return localStorage.getItem(ANIMATE_KEY) === "1";
    } catch {
        return false;
    }
}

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
    components: { NetworkSearchBox },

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
            selectedEdge: "", // draft id whose popover is open
            pop: { x: 12, y: 12 },
            sideOpen: true,
            DEFAULT_COLOR,
            EDGE_COLORS,
            savedLayout: {}, // ip -> {x,y} as stored on the server
            layoutDirty: {}, // ip -> {x,y} waiting to be sent
            layoutTimer: null,
            needFit: true,
            dropIp: "", // link drag is hovering a valid target
            flashIp: "", // link just made: target shows a green ring for a moment
            flashTimer: null,
            addRows: [ { parentIp: "", childIp: "" } ], // several parent → child pairs can be added in one go
            clearCfg: false,
            clearDiscovery: false,
            busy: false,
            msg: null,
            filterQ: "",
            boxMode: false, // background drag = box select instead of pan
            box: null, // { x, y, w, h } rubber box in canvas px
            groupIps: [], // devices selected with the box: they move together
            animate: readAnimate(),
            locateIp: "", // device just found with the filter box
            locateTimer: null,
            slideRaf: 0,
            serverCfgCount: null,
            serverDiscCount: null,
            // pointer state
            justDragged: false, // a finished rubber-band drag must not also count as a click
            drag: null, // { kind: 'pan'|'node'|'link', ip?, ox, oy, sx, sy }
            linkDrag: null, // { from, x, y }
            ro: null,
            clock: null,
        };
    },

    computed: {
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

        groupSet() {
            return new Set(this.groupIps);
        },

        filledRows() {
            return this.addRows.filter((r) => r.parentIp.trim() || r.childIp.trim()).length;
        },

        editEdge() {
            return this.drafts.find((d) => d.id === this.selectedEdge) || null;
        },

        arrowColors() {
            return [ ...new Set([ DEFAULT_COLOR, ...this.drafts.map((d) => d.color).filter(Boolean) ]) ];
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
            handler() {
                this.syncPositions();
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
        try {
            this.sideOpen = localStorage.getItem(SIDE_KEY) !== "0";
        } catch {
            // storage blocked: keep the default
        }
        this.loadFromServer();
        window.addEventListener("pointermove", this.onPointerMove);
        window.addEventListener("pointerup", this.onPointerUp);
        window.addEventListener("keydown", this.onKeyDown);
    },

    beforeUnmount() {
        clearInterval(this.clock);
        this.ro?.disconnect();
        window.removeEventListener("pointermove", this.onPointerMove);
        window.removeEventListener("pointerup", this.onPointerUp);
        window.removeEventListener("keydown", this.onKeyDown);
        clearTimeout(this.flashTimer);
        clearTimeout(this.layoutTimer);
        clearTimeout(this.locateTimer);
        cancelAnimationFrame(this.slideRaf);
        if (Object.keys(this.layoutDirty).length) {
            this.flushLayout().catch(() => {}); // leaving the page right after a drag must not lose it
        }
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
            // a complete IPv4 that exists means exactly that device, not 192.168.200.2xx
            if (isIpv4(q) && this.nodeByIp.has(q)) {
                return n.ip === q;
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

        /**
         * Grid positions for the given nodes, rows starting at y0.
         * @param {object[]} list nodes
         * @param {number} y0 y of the first row
         * @returns {Object<string, {x: number, y: number}>} ip -> position
         */
        gridFor(list, y0) {
            const cols = Math.max(3, Math.ceil(Math.sqrt((this.nodes.length || 1) * 1.4)));
            const out = {};
            list.forEach((node, i) => {
                out[node.ip] = { x: 80 + (i % cols) * 140, y: y0 + Math.floor(i / cols) * 100 };
            });
            return out;
        },

        /** Keep the dragged / saved positions, put only the nodes without one on a grid below them. */
        syncPositions() {
            const next = {};
            for (const n of this.nodes) {
                const p = this.pos[n.ip] || this.savedLayout[n.ip];
                if (p) {
                    next[n.ip] = { x: p.x, y: p.y };
                }
            }
            const missing = this.nodes.filter((n) => !next[n.ip]);
            if (missing.length) {
                const placed = Object.values(next);
                const y0 = placed.length ? Math.max(...placed.map((p) => p.y)) + 100 : 60;
                Object.assign(next, this.gridFor(missing, y0));
            }
            this.pos = next;
            if (this.needFit && this.nodes.length) {
                this.needFit = false;
                this.$nextTick(() => this.fitView());
            }
        },

        /** Reset every node to the grid and store that as the new layout. */
        autoLayout() {
            this.pos = this.gridFor(this.nodes, 60);
            this.savedLayout = { ...this.pos };
            this.layoutDirty = {};
            clearTimeout(this.layoutTimer);
            this.flushLayout(true).catch(() => {});
            this.$nextTick(() => this.fitView());
        },

        queueLayoutSave(ip) {
            const p = this.pos[ip];
            if (!p) {
                return;
            }
            this.savedLayout = { ...this.savedLayout, [ip]: { x: p.x, y: p.y } };
            this.layoutDirty = { ...this.layoutDirty, [ip]: { x: p.x, y: p.y } };
            clearTimeout(this.layoutTimer);
            this.layoutTimer = setTimeout(() => {
                this.flushLayout().catch(() => {});
            }, LAYOUT_SAVE_DELAY_MS);
        },

        /**
         * Send node positions to the server.
         * @param {boolean} replace true = send every position and drop the stored ones first
         * @returns {Promise<void>} resolves when stored; on failure the positions stay queued
         */
        async flushLayout(replace = false) {
            const payload = replace ? { ...this.pos } : this.layoutDirty;
            if (!replace) {
                if (!Object.keys(payload).length) {
                    return;
                }
                this.layoutDirty = {};
            }
            try {
                await this.call("setTopologyLayout", payload, replace);
            } catch (err) {
                if (!replace) {
                    this.layoutDirty = { ...payload, ...this.layoutDirty };
                }
                this.msg = { ok: false, text: this.L("Could not save node positions.", "บันทึกตำแหน่งโหนดไม่สำเร็จ") };
                throw err;
            }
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
                if (Object.keys(this.layoutDirty).length) {
                    await this.flushLayout().catch(() => {}); // an older server copy must not overwrite a fresh drag
                }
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
                    color: String(u.color || ""),
                }));
                const saved = t.layout && typeof t.layout === "object" ? t.layout : {};
                this.savedLayout = saved;
                if (this.nodes.some((n) => saved[n.ip])) {
                    this.pos = {};
                    this.needFit = true;
                }
                this.syncPositions();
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

        /**
         * @param {string} parentIp parent
         * @param {string} childIp child
         * @returns {string} reason the link is not allowed, "" when it is
         */
        linkError(parentIp, childIp) {
            if (!isIpv4(parentIp) || !isIpv4(childIp)) {
                return this.L("Parent and child must be valid IPv4.", "แม่และลูกต้องเป็น IPv4 ที่ถูกต้อง");
            }
            if (parentIp === childIp) {
                return this.L("Parent and child cannot be the same device.", "แม่กับลูกต้องไม่ใช่อุปกรณ์เดียวกัน");
            }
            if (this.drafts.some((d) => d.parentIp === parentIp && d.childIp === childIp)) {
                return this.L("This parent → child link already exists.", "มีเส้นแม่ → ลูกคู่นี้แล้ว");
            }
            if (this.wouldCycle(parentIp, childIp)) {
                return this.L("This link would create a cycle.", "เส้นนี้จะทำให้เกิดวงจร");
            }
            return "";
        },

        addDraft(parentIp, childIp) {
            parentIp = String(parentIp || "").trim();
            childIp = String(childIp || "").trim();
            const err = this.linkError(parentIp, childIp);
            if (err) {
                this.msg = { ok: false, text: err };
                return false;
            }
            this.pushDraft(parentIp, childIp);
            this.msg = { ok: true, text: this.L(`Linked ${parentIp} → ${childIp}`, `เชื่อม ${parentIp} → ${childIp}`) };
            return true;
        },

        pushDraft(parentIp, childIp) {
            this.drafts.push({
                id: uid(),
                parentIp,
                childIp,
                localPort: "",
                parentPort: "",
                note: "",
                color: "",
            });
            this.flash(childIp);
        },

        /**
         * Green ring on the device that just received a link.
         * @param {string} ip child ip
         * @returns {void}
         */
        flash(ip) {
            this.flashIp = ip;
            clearTimeout(this.flashTimer);
            this.flashTimer = setTimeout(() => (this.flashIp = ""), FLASH_MS);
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
            if (this.selectedEdge === id) {
                this.selectedEdge = "";
            }
        },

        markerId(color) {
            return "arrow-" + String(color || DEFAULT_COLOR).slice(1);
        },

        toggleSide() {
            this.sideOpen = !this.sideOpen;
            try {
                localStorage.setItem(SIDE_KEY, this.sideOpen ? "1" : "0");
            } catch {
                // storage blocked: the state only lives for this visit
            }
        },

        /**
         * Open the edge popover near a point of the canvas.
         * @param {number} cx x inside the canvas (px)
         * @param {number} cy y inside the canvas (px)
         * @returns {void}
         */
        placePop(cx, cy) {
            this.pop = {
                x: Math.max(8, Math.min(cx + 10, this.size.w - 280)),
                y: Math.max(8, Math.min(cy + 10, this.size.h - 250)),
            };
        },

        onEdgeClick(e, d) {
            const r = this.$refs.canvas.getBoundingClientRect();
            this.selectedEdge = d.id;
            this.placePop(e.clientX - r.left, e.clientY - r.top);
        },

        /**
         * Sidebar row click: open the popover at the middle of that edge.
         * @param {{id: string, parentIp: string, childIp: string}} d draft
         * @returns {void}
         */
        focusEdge(d) {
            this.selectedEdge = d.id;
            const a = this.posOf(d.parentIp);
            const b = this.posOf(d.childIp);
            this.placePop(((a.x + b.x) / 2) * this.view.k + this.view.x, ((a.y + b.y) / 2) * this.view.k + this.view.y);
        },

        onKeyDown(e) {
            if (e.key === "Escape") {
                this.groupIps = [];
                this.selectedEdge = "";
                this.cancelPending();
            }
        },

        addRow() {
            this.addRows.push({ parentIp: "", childIp: "" });
        },

        removeRow(i) {
            this.addRows.splice(i, 1);
            if (!this.addRows.length) {
                this.addRow();
            }
        },

        /** Add every filled row. A row may hold several IPs (parents × children). Rows that added nothing stay so they can be fixed. */
        addFromForm() {
            let added = 0;
            const errors = [];
            const keep = [];
            for (const r of this.addRows) {
                const parents = splitIps(r.parentIp);
                const children = splitIps(r.childIp);
                if (!parents.length && !children.length) {
                    continue;
                }
                if (!parents.length || !children.length) {
                    errors.push(this.L("A row needs both parent and child IP.", "แต่ละแถวต้องมีทั้ง IP แม่และ IP ลูก"));
                    keep.push(r);
                    continue;
                }
                let rowAdded = 0;
                for (const p of parents) {
                    for (const c of children) {
                        const err = this.linkError(p, c);
                        if (err) {
                            errors.push(`${p} → ${c}: ${err}`);
                        } else {
                            this.pushDraft(p, c);
                            rowAdded++;
                        }
                    }
                }
                added += rowAdded;
                if (!rowAdded) {
                    keep.push(r);
                }
            }
            if (!added && !errors.length) {
                this.msg = { ok: false, text: this.L("Enter at least one parent and child IP.", "กรอก IP แม่และ IP ลูกอย่างน้อย 1 คู่") };
                return;
            }
            this.addRows = keep.length ? keep : [ { parentIp: "", childIp: "" } ];
            const head = added ? this.L(`Added ${added} link(s).`, `เพิ่มแล้ว ${added} เส้น`) : "";
            const tail = errors.length
                ? this.L(`Skipped ${errors.length}: `, `ข้าม ${errors.length} เส้น: `) + errors.slice(0, 3).join(" · ") + (errors.length > 3 ? " …" : "")
                : "";
            this.msg = { ok: !errors.length, text: [ head, tail ].filter(Boolean).join(" ") };
        },

        toggleBox() {
            this.boxMode = !this.boxMode;
            if (this.boxMode) {
                this.mode = "move";
                this.cancelPending();
            }
        },

        toggleAnimate() {
            this.animate = !this.animate;
            try {
                localStorage.setItem(ANIMATE_KEY, this.animate ? "1" : "0");
            } catch {
                // storage blocked: the choice lasts for this visit only
            }
        },

        /** Enter in the filter box: locate the best match, or say that there is none. */
        locateFirst() {
            const q = this.filterQ.trim().toLowerCase();
            if (!q) {
                return;
            }
            const hit = this.nodes.find((n) => n.ip === q || n.name.toLowerCase() === q)
                || this.nodes.find((n) => n.ip.startsWith(q))
                || this.nodes.find((n) => n.ip.includes(q) || n.name.toLowerCase().includes(q));
            if (hit) {
                this.locateNode(hit);
            } else {
                this.locateIp = "";
                this.msg = { ok: false, text: this.L(`Not found: ${this.filterQ.trim()}`, `ไม่พบอุปกรณ์: ${this.filterQ.trim()}`) };
            }
        },

        /**
         * Slide the view to a device and, with Animation on, mark where it is.
         * @param {{ip: string, name: string}} n device picked from the suggestion list
         * @returns {void}
         */
        locateNode(n) {
            const p = this.pos[n.ip];
            if (!p) {
                this.msg = { ok: false, text: this.L(`Not found: ${n.ip}`, `ไม่พบอุปกรณ์: ${n.ip}`) };
                return;
            }
            this.filterQ = n.ip;
            this.selectedIp = n.ip;
            const k = Math.max(this.view.k, 1);
            this.slideTo({ k, x: this.size.w / 2 - p.x * k, y: this.size.h / 2 - p.y * k });
            clearTimeout(this.locateTimer);
            this.locateIp = n.ip;
            this.locateTimer = setTimeout(() => (this.locateIp = ""), LOCATE_MS);
            this.msg = {
                ok: true,
                text: this.animate
                    ? this.L(`Found ${n.ip} ${n.name}`, `พบ ${n.ip} ${n.name}`)
                    : this.L(`Found ${n.ip} ${n.name} (turn Animation on to see the marker)`, `พบ ${n.ip} ${n.name} (เปิดปุ่มอนิเมชั่นเพื่อให้มีแอนิเมชั่นบอกตำแหน่ง)`),
            };
        },

        /**
         * Move the view to a target: smooth with Animation on, instant with it off.
         * @param {{k: number, x: number, y: number}} to target view
         * @returns {void}
         */
        slideTo(to) {
            cancelAnimationFrame(this.slideRaf);
            if (!this.animate) {
                this.view = to;
                return;
            }
            const from = { ...this.view };
            const t0 = performance.now();
            const step = (now) => {
                const t = Math.min(1, (now - t0) / SLIDE_MS);
                const e = 1 - Math.pow(1 - t, 3);
                this.view = {
                    k: from.k + (to.k - from.k) * e,
                    x: from.x + (to.x - from.x) * e,
                    y: from.y + (to.y - from.y) * e,
                };
                if (t < 1) {
                    this.slideRaf = requestAnimationFrame(step);
                }
            };
            this.slideRaf = requestAnimationFrame(step);
        },

        onNodeClick(n) {
            if (this.justDragged) {
                return;
            }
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
                if (e.shiftKey || e.ctrlKey || e.metaKey) {
                    // add / remove one device of the selected group
                    this.groupIps = this.groupSet.has(n.ip) ? this.groupIps.filter((ip) => ip !== n.ip) : [ ...this.groupIps, n.ip ];
                    return;
                }
                if (this.boxMode && !this.groupSet.has(n.ip)) {
                    this.groupIps = [ n.ip ];
                }
                // a device of the group drags the whole group, any other device drags alone
                const ips = this.groupSet.has(n.ip) ? this.groupIps.slice() : [ n.ip ];
                const starts = {};
                for (const ip of ips) {
                    const p = this.posOf(ip);
                    starts[ip] = { x: p.x, y: p.y };
                }
                const w = this.screenToWorld(e.clientX, e.clientY);
                this.drag = { kind: "node", ips, starts, wx: w.x, wy: w.y, moved: false };
                return;
            }
            // link mode: start rubber-band from this node
            const w = this.screenToWorld(e.clientX, e.clientY);
            this.drag = { kind: "link", ip: n.ip, moved: false, hover: "" };
            this.linkDrag = { from: n.ip, x: w.x, y: w.y };
        },

        onCanvasDown(e) {
            if (e.button !== 0) {
                return;
            }
            // pan background (also closes the edge popover)
            this.selectedEdge = "";
            if (this.boxMode || e.shiftKey) {
                const r = this.$refs.canvas.getBoundingClientRect();
                const x0 = e.clientX - r.left;
                const y0 = e.clientY - r.top;
                this.drag = { kind: "box", x0, y0, add: e.ctrlKey || e.metaKey };
                this.box = { x: x0, y: y0, w: 0, h: 0 };
                return;
            }
            this.drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y, moved: false };
        },

        onPointerMove(e) {
            if (!this.drag) {
                return;
            }
            if (this.drag.kind === "box") {
                const r = this.$refs.canvas.getBoundingClientRect();
                const x1 = e.clientX - r.left;
                const y1 = e.clientY - r.top;
                this.box = { x: Math.min(this.drag.x0, x1), y: Math.min(this.drag.y0, y1), w: Math.abs(x1 - this.drag.x0), h: Math.abs(y1 - this.drag.y0) };
                return;
            }
            if (this.drag.kind === "pan") {
                if (Math.abs(e.clientX - this.drag.sx) + Math.abs(e.clientY - this.drag.sy) > 3) {
                    this.drag.moved = true;
                }
                this.view = {
                    ...this.view,
                    x: this.drag.vx + (e.clientX - this.drag.sx),
                    y: this.drag.vy + (e.clientY - this.drag.sy),
                };
                return;
            }
            if (this.drag.kind === "node") {
                const w = this.screenToWorld(e.clientX, e.clientY);
                const dx = w.x - this.drag.wx;
                const dy = w.y - this.drag.wy;
                const next = { ...this.pos };
                for (const ip of this.drag.ips) {
                    next[ip] = { x: this.drag.starts[ip].x + dx, y: this.drag.starts[ip].y + dy };
                }
                this.pos = next;
                this.drag.moved = true;
                return;
            }
            if (this.drag.kind === "link" && this.linkDrag) {
                const w = this.screenToWorld(e.clientX, e.clientY);
                this.linkDrag = { ...this.linkDrag, x: w.x, y: w.y };
                this.drag.moved = true;
                const hit = this.hitNode(e.clientX, e.clientY);
                const ip = hit && hit.ip !== this.drag.ip ? hit.ip : "";
                if (ip !== this.drag.hover) {
                    this.drag.hover = ip;
                    this.dropIp = ip && !this.linkError(this.drag.ip, ip) ? ip : "";
                }
            }
        },

        onPointerUp(e) {
            if (!this.drag) {
                return;
            }
            if (this.drag.kind === "link" && this.drag.moved) {
                this.justDragged = true;
                setTimeout(() => (this.justDragged = false), 0); // the click event of this same gesture fires right after pointerup
                const target = this.hitNode(e.clientX, e.clientY);
                if (target && target.ip !== this.drag.ip) {
                    this.addDraft(this.drag.ip, target.ip);
                    this.pendingParent = "";
                }
            }
            if (this.drag.kind === "node" && this.drag.moved) {
                for (const ip of this.drag.ips) {
                    this.queueLayoutSave(ip);
                }
            }
            if (this.drag.kind === "pan" && !this.drag.moved) {
                this.groupIps = []; // a plain click on the background clears the selection
            }
            if (this.drag.kind === "box") {
                this.finishBox();
            }
            this.drag = null;
            this.linkDrag = null;
            this.dropIp = "";
        },

        /** Select the devices inside the rubber box (Ctrl / Cmd adds to the current selection). */
        finishBox() {
            const b = this.box;
            const add = this.drag.add;
            this.box = null;
            if (!b || (b.w < 4 && b.h < 4)) {
                if (!add) {
                    this.groupIps = [];
                }
                return;
            }
            const x0 = (b.x - this.view.x) / this.view.k;
            const x1 = (b.x + b.w - this.view.x) / this.view.k;
            const y0 = (b.y - this.view.y) / this.view.k;
            const y1 = (b.y + b.h - this.view.y) / this.view.k;
            const inside = this.nodes.filter((n) => {
                const p = this.posOf(n.ip);
                return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
            }).map((n) => n.ip);
            this.groupIps = add ? [ ...new Set([ ...this.groupIps, ...inside ]) ] : inside;
            this.msg = inside.length
                ? { ok: true, text: this.L(`Selected ${inside.length} device(s). Drag one to move them together.`, `เลือก ${inside.length} ตัว ลากตัวใดตัวหนึ่งเพื่อย้ายทั้งกลุ่ม`) }
                : { ok: false, text: this.L("No device inside the box.", "ไม่มีอุปกรณ์ในกรอบ") };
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
                    color: d.color || "",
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
    background-color: #f8fafc;
    background-image: radial-gradient(rgba(100, 116, 139, 0.25) 1px, transparent 1px);
    background-size: 22px 22px;
    cursor: grab;
    touch-action: none;
}
.dark .edit-canvas {
    background-color: #0b1220;
    background-image: radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px);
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
    align-items: center;
    gap: 6px;
    padding: 3px 4px;
    border-bottom: 1px solid rgba(128, 128, 128, 0.2);
    cursor: pointer;
}
.draft-row.sel {
    background: rgba(37, 99, 235, 0.12);
}
.draft-ips {
    flex: 1 1 auto;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.swatch {
    flex: 0 0 10px;
    height: 10px;
    border-radius: 50%;
}
.add-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 4px;
}
.add-row .form-control {
    flex: 1 1 0;
    min-width: 0;
    padding-left: 6px;
    padding-right: 6px;
}
.side-float {
    position: absolute;
    top: 8px;
    right: 8px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
}
.side-tab {
    background: var(--bs-body-bg, #fff);
}
/* the fixed white background above must not hide the hover text (it turned the button blank) */
.side-tab:hover,
.side-tab:focus-visible,
.side-tab:active {
    background: #e2e8f0;
    color: #0f172a;
    border-color: #64748b;
}
.dark .side-tab:hover,
.dark .side-tab:focus-visible,
.dark .side-tab:active {
    background: #334155;
    color: #e2e8f0;
    border-color: #94a3b8;
}
.filter-box {
    width: 200px;
}
.edge-pop {
    position: absolute;
    z-index: 5;
    width: 270px;
    padding: 10px;
    cursor: default;
    background: var(--bs-body-bg, #fff);
}
.pop-names {
    font-size: 0.72rem;
}
.pop-hint {
    font-size: 0.68rem;
    line-height: 1.2;
}
.swatch-btn {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 2px solid transparent;
    border-radius: 50%;
    cursor: pointer;
}
.swatch-btn.on {
    border-color: var(--bs-body-color, #0f172a);
}
.swatch-input {
    width: 28px;
    height: 24px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
}
.edge-hit {
    fill: none;
    stroke: transparent;
    stroke-width: 14;
    pointer-events: stroke;
    cursor: pointer;
}
.edge.sel .edge-draft {
    stroke-width: 3.6;
}
.mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.edge-draft {
    fill: none;
    stroke-width: 2.2;
    stroke-linecap: round;
    pointer-events: none;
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
.node .ring {
    fill: none;
    stroke: #16a34a;
    stroke-width: 4;
    pointer-events: none;
}
.node.ok .body {
    stroke: #16a34a;
    stroke-width: 3.5;
}
.node.dim {
    opacity: 0.22;
}
.node.located {
    opacity: 1;
}
.node.grouped .body {
    stroke: #f59e0b;
    stroke-width: 3.5;
}
.node.grouped .halo {
    fill: #f59e0b;
    opacity: 0.35;
}
.marquee {
    position: absolute;
    z-index: 4;
    border: 1.5px dashed #2563eb;
    background: rgba(37, 99, 235, 0.12);
    pointer-events: none;
}
/* Animation button: red devices ripple, green devices breathe (same switch as the map page) */
.node .alert-ring {
    fill: none;
    stroke: #ef4444;
    stroke-width: 2;
    opacity: 0;
    pointer-events: none;
    animation: alert-ripple 2s ease-out infinite;
}
.node .alert-ring.late {
    animation-delay: 1s;
}
.live .node.s-up .halo {
    animation: halo-breathe 3.2s ease-in-out infinite;
}
@keyframes alert-ripple {
    0% {
        opacity: 0.9;
        transform: scale(0.8);
    }
    100% {
        opacity: 0;
        transform: scale(2.8);
    }
}
@keyframes halo-breathe {
    50% {
        opacity: 0.5;
    }
}
.node .locate-ring {
    fill: none;
    stroke: #0ea5e9;
    stroke-width: 3.5;
    pointer-events: none;
}
.node .locate-ping {
    fill: none;
    stroke: #0ea5e9;
    stroke-width: 2.5;
    opacity: 0;
    pointer-events: none;
    animation: locate-ping 1.4s ease-out infinite;
}
.node .locate-ping.late {
    animation-delay: 0.7s;
}
@keyframes locate-ping {
    0% {
        opacity: 0.9;
        transform: scale(0.8);
    }
    100% {
        opacity: 0;
        transform: scale(4);
    }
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
