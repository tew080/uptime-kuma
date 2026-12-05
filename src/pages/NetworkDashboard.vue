<template>
    <div class="network-dashboard container-fluid">
        <!-- Title -->
        <div class="d-flex flex-wrap align-items-end justify-content-between mb-3 gap-2">
            <h1 class="mb-0">{{ L("Network Dashboard", "แดชบอร์ดเครือข่าย") }}</h1>
            <div class="text-secondary small">
                {{ L("Showing", "แสดง") }} {{ visibleRows.length }} / {{ rows.length }}
                {{ L("devices", "อุปกรณ์") }}
                <button type="button" class="btn btn-primary ms-3" @click="showBulk = true">
                    {{ L("Bulk settings", "ตั้งค่าแบบกลุ่ม") }}
                </button>
            </div>
        </div>

        <NetworkBulkEdit
            v-if="showBulk"
            :group-options="groupOptions"
            :tag-options="tagOptions"
            :initial-group="f.group"
            :initial-tag="f.tag"
            @close="showBulk = false"
        />

        <!-- KPI cards (same figures as the original Quick Stats, scoped to the current group / tag filter) -->
        <div class="shadow-box big-padding mb-3">
            <div class="row g-2 text-center">
                <div v-for="k in kpis" :key="k.key" class="col-6 col-md-4 col-xl-2">
                    <div
                        class="kpi"
                        :class="{ active: f.status === k.key }"
                        role="button"
                        tabindex="0"
                        :title="L('Click to filter', 'คลิกเพื่อกรอง')"
                        @click="toggleStatus(k.key)"
                        @keydown.enter="toggleStatus(k.key)"
                    >
                        <h3 class="kpi-title">{{ k.label }}</h3>
                        <span class="num" :class="k.count > 0 ? 'text-' + k.color : 'text-secondary'">{{ k.count }}</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Overview charts -->
        <div class="row g-3 mb-3">
            <!-- Donut -->
            <div class="col-12 col-lg-4 col-xxl-3">
                <div class="shadow-box big-padding h-100">
                    <h5 class="panel-title">{{ L("Status overview", "ภาพรวมสถานะ") }}</h5>
                    <div class="d-flex align-items-center gap-3 flex-wrap justify-content-center">
                        <div class="donut-wrap">
                            <svg viewBox="0 0 36 36" class="donut" role="img" :aria-label="L('Status overview', 'ภาพรวมสถานะ')">
                                <circle class="donut-ring" cx="18" cy="18" r="15.9155" fill="none" stroke-width="4" />
                                <circle
                                    v-for="seg in donutSegments"
                                    :key="seg.key"
                                    cx="18"
                                    cy="18"
                                    r="15.9155"
                                    fill="none"
                                    stroke-width="4"
                                    :style="{ stroke: seg.color }"
                                    :stroke-dasharray="seg.dash"
                                    :stroke-dashoffset="seg.offset"
                                />
                            </svg>
                            <div class="donut-center">
                                <div class="donut-num">{{ availabilityText }}</div>
                                <div class="donut-label">{{ L("Online", "ออนไลน์") }}</div>
                            </div>
                        </div>
                        <ul class="legend list-unstyled mb-0">
                            <li
                                v-for="k in kpis"
                                :key="k.key"
                                role="button"
                                tabindex="0"
                                @click="toggleStatus(k.key)"
                                @keydown.enter="toggleStatus(k.key)"
                            >
                                <span class="dot" :style="{ background: colors[k.key] }"></span>
                                <span class="legend-label">{{ k.label }}</span>
                                <span class="legend-count">{{ k.count }}</span>
                            </li>
                        </ul>
                    </div>
                </div>
            </div>

            <!-- Trend -->
            <div class="col-12 col-lg-8 col-xxl-5">
                <div class="shadow-box big-padding h-100">
                    <h5 class="panel-title">
                        {{ L("Status trend", "แนวโน้มสถานะ") }}
                        <small class="text-secondary">({{ L("last 2 hours", "2 ชั่วโมงล่าสุด") }})</small>
                    </h5>
                    <svg viewBox="0 0 400 130" class="trend" preserveAspectRatio="none" role="img">
                        <line x1="0" y1="110" x2="400" y2="110" class="axis" />
                        <line x1="0" y1="10" x2="400" y2="10" class="axis dashed" />
                        <g v-for="bar in trendBars" :key="bar.i">
                            <rect
                                v-for="seg in bar.segs"
                                :key="seg.key"
                                :x="bar.x"
                                :y="seg.y"
                                :width="bar.w"
                                :height="seg.h"
                                :style="{ fill: seg.color }"
                            />
                            <rect :x="bar.x" y="0" :width="bar.w" height="110" class="hit">
                                <title>{{ bar.title }}</title>
                            </rect>
                        </g>
                    </svg>
                    <div class="d-flex justify-content-between small text-secondary">
                        <span>{{ trendStartLabel }}</span>
                        <span>max {{ trend.max }}</span>
                        <span>{{ trendEndLabel }}</span>
                    </div>
                </div>
            </div>

            <!-- By group / Down now -->
            <div class="col-12 col-xxl-4">
                <div class="shadow-box big-padding h-100">
                    <template v-if="hasGroups">
                        <h5 class="panel-title">{{ L("By group", "ภาพรวมตามกลุ่ม") }}</h5>
                        <div class="group-list">
                            <div
                                v-for="g in byGroup"
                                :key="g.id === '' ? 'none' : g.id"
                                class="group-row"
                                role="button"
                                tabindex="0"
                                @click="g.id !== '' && (f.group = g.id)"
                                @keydown.enter="g.id !== '' && (f.group = g.id)"
                            >
                                <div class="group-name" :title="g.name">{{ g.name }}</div>
                                <div class="group-bar">
                                    <span
                                        v-for="seg in g.segs"
                                        :key="seg.key"
                                        :style="{ width: seg.pct + '%', background: seg.color }"
                                        :title="seg.label + ': ' + seg.count"
                                    ></span>
                                </div>
                                <div class="group-total">{{ g.total }}</div>
                            </div>
                        </div>
                    </template>
                    <template v-else>
                        <h5 class="panel-title">{{ L("Down now", "กำลังล่มอยู่") }}</h5>
                        <div v-if="downNow.length === 0" class="text-secondary">{{ L("No device is down", "ไม่มีอุปกรณ์ล่ม") }}</div>
                        <div v-for="r in downNow" :key="r.id" class="down-row" role="button" tabindex="0" @click="openSwitch(r.id)" @keydown.enter="openSwitch(r.id)">
                            <span class="led led-danger"></span>
                            <span class="down-name">{{ r.name }}</span>
                            <span class="text-secondary">{{ r.downFor }}</span>
                        </div>
                    </template>
                </div>
            </div>
        </div>

        <!-- Filters -->
        <div class="shadow-box big-padding mb-3">
            <div class="row g-2 align-items-end">
                <div class="col-12 col-md-6 col-xl-3">
                    <label class="form-label small mb-1">{{ L("Group", "กลุ่ม") }}</label>
                    <select v-model="f.group" class="form-select">
                        <option value="">{{ L("All groups", "ทุกกลุ่ม") }}</option>
                        <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.label }}</option>
                    </select>
                </div>
                <div class="col-12 col-md-6 col-xl-3">
                    <label class="form-label small mb-1">{{ L("Tag", "แท็ก") }}</label>
                    <select v-model="f.tag" class="form-select">
                        <option value="">{{ L("All tags", "ทุกแท็ก") }}</option>
                        <option v-for="t in tagOptions" :key="t" :value="t">{{ t }}</option>
                    </select>
                </div>
                <div class="col-12 col-md-6 col-xl-3">
                    <label class="form-label small mb-1">{{ L("Search name / IP", "ค้นหาชื่อ / IP") }}</label>
                    <input v-model="f.q" type="search" class="form-control" :placeholder="L('e.g. 192.168.200 or CORE', 'เช่น 192.168.200 หรือ CORE')" />
                </div>
                <div class="col-6 col-md-3 col-xl-1">
                    <label class="form-label small mb-1">{{ L("Sort", "เรียง") }}</label>
                    <select v-model="f.sort" class="form-select">
                        <option value="status">{{ L("Status", "สถานะ") }}</option>
                        <option value="name">{{ L("Name", "ชื่อ") }}</option>
                        <option value="ip">IP</option>
                    </select>
                </div>
                <div class="col-6 col-md-3 col-xl-2 d-flex gap-2">
                    <div class="btn-group flex-grow-1" role="group">
                        <button type="button" class="btn btn-normal" :class="{ active: f.view === 'tiles' }" @click="f.view = 'tiles'">
                            {{ L("Tiles", "การ์ด") }}
                        </button>
                        <button type="button" class="btn btn-normal" :class="{ active: f.view === 'table' }" @click="f.view = 'table'">
                            {{ L("Table", "ตาราง") }}
                        </button>
                    </div>
                </div>
            </div>
            <div v-if="isFiltered" class="mt-2">
                <button type="button" class="btn btn-sm btn-outline-secondary" @click="clearFilters">
                    {{ L("Clear filters", "ล้างตัวกรอง") }}
                </button>
            </div>
        </div>

        <!-- Empty state -->
        <div v-if="visibleRows.length === 0" class="shadow-box big-padding text-center text-secondary">
            {{ rows.length === 0 && !isFiltered ? L("No monitors yet", "ยังไม่มีมอนิเตอร์") : L("No device matches the filters", "ไม่พบอุปกรณ์ตามตัวกรอง") }}
        </div>

        <!-- Tiles -->
        <div v-else-if="f.view === 'tiles'" class="tile-grid">
            <div
                v-for="r in visibleRows"
                :key="r.id"
                class="tile shadow-box"
                :class="'st-' + r.statusKey"
                role="button"
                tabindex="0"
                @click="openSwitch(r.id)"
                @keydown.enter="openSwitch(r.id)"
            >
                <div class="tile-head">
                    <span class="led" :class="'led-' + r.color" :title="r.statusText"></span>
                    <div class="tile-title">
                        <div class="tile-name" :title="r.name">{{ r.name }}</div>
                        <div class="tile-ip">{{ r.host || "-" }}</div>
                    </div>
                    <Uptime :monitor="r.monitor" type="24" :pill="true" />
                </div>
                <div class="tile-meta">
                    <span :class="'text-' + r.color">{{ r.statusText }}</span>
                    <span v-if="r.statusKey === 'down' && r.downFor" class="text-secondary">· {{ r.downFor }}</span>
                    <span v-else-if="r.ping != null" class="text-secondary">· {{ r.ping }} ms</span>
                    <span v-if="r.groupName" class="group-chip ms-auto" :title="r.groupName">{{ r.groupName }}</span>
                </div>
                <div class="tile-bar"><HeartbeatBar size="small" :monitor-id="r.id" /></div>
                <div v-if="r.monitor.tags && r.monitor.tags.length" class="tile-tags">
                    <Tag v-for="tag in r.monitor.tags" :key="tag.id ?? tag.name" :item="tag" size="sm" />
                </div>
            </div>
        </div>

        <!-- Table -->
        <div v-else class="shadow-box table-shadow-box table-wrapper">
            <table class="table table-borderless table-hover align-middle">
                <thead>
                    <tr>
                        <th>{{ L("Status", "สถานะ") }}</th>
                        <th>{{ L("Name", "ชื่อ") }}</th>
                        <th>IP</th>
                        <th>{{ L("Group", "กลุ่ม") }}</th>
                        <th>{{ L("Tags", "แท็ก") }}</th>
                        <th>{{ L("Uptime 24h", "Uptime 24 ชม.") }}</th>
                        <th>{{ L("Latency", "หน่วงเวลา") }}</th>
                        <th class="bar-col">{{ L("History", "ประวัติ") }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="r in visibleRows" :key="r.id" class="clickable" @click="openSwitch(r.id)">
                        <td class="text-nowrap">
                            <span class="led me-2" :class="'led-' + r.color"></span>
                            <span :class="'text-' + r.color">{{ r.statusText }}</span>
                            <span v-if="r.statusKey === 'down' && r.downFor" class="text-secondary"> · {{ r.downFor }}</span>
                        </td>
                        <td>{{ r.name }}</td>
                        <td class="mono">{{ r.host || "-" }}</td>
                        <td>{{ r.groupName || "—" }}</td>
                        <td>
                            <Tag v-for="tag in r.monitor.tags || []" :key="tag.id ?? tag.name" :item="tag" size="sm" />
                        </td>
                        <td><Uptime :monitor="r.monitor" type="24" :pill="true" /></td>
                        <td>{{ r.ping != null ? r.ping + " ms" : "—" }}</td>
                        <td class="bar-col"><HeartbeatBar size="small" :monitor-id="r.id" /></td>
                    </tr>
                </tbody>
            </table>
        </div>
    </div>
</template>

<script>
import Tag from "../components/Tag.vue";
import HeartbeatBar from "../components/HeartbeatBar.vue";
import Uptime from "../components/Uptime.vue";
import NetworkBulkEdit from "../components/NetworkBulkEdit.vue";
import { UP, DOWN, PENDING, MAINTENANCE } from "../util.ts";

const TREND_BUCKETS = 40;
const TREND_STEP_MS = 3 * 60 * 1000; // 40 x 3 min = 2 hours
const STATUS_ORDER = { down: 0, pending: 1, maintenance: 2, unknown: 3, paused: 4, up: 5 };
const COLORS = {
    up: "var(--bs-primary, #5cdd8b)",
    down: "var(--bs-danger, #dc3545)",
    pending: "var(--bs-warning, #f8a306)",
    maintenance: "var(--bs-maintenance, #1747f5)",
    unknown: "#8a8f98",
    paused: "#555b65",
};
// bootstrap colour name used by the original UI for each state
const BS_COLOR = { up: "primary", down: "danger", pending: "warning", maintenance: "maintenance", unknown: "secondary", paused: "secondary" };
const VALID_STATUS = [ "all", "up", "down", "pending", "maintenance", "unknown", "paused" ];

/**
 * Parse a heartbeat time string (UTC, "YYYY-MM-DD HH:mm:ss[.SSS]") to epoch ms.
 * @param {string} t time string
 * @returns {number} epoch ms (NaN if invalid)
 */
function parseBeatTime(t) {
    if (!t) {
        return NaN;
    }
    const s = String(t).replace(" ", "T");
    return Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : s + "Z");
}

/**
 * Natural, case-insensitive compare (SW-2 before SW-10).
 * @param {string} a first
 * @param {string} b second
 * @returns {number} compare result
 */
function natural(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/**
 * IPv4 to number for sorting (non-IPv4 sorts last).
 * @param {string} ip address
 * @returns {number} sortable number
 */
function ipNum(ip) {
    const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip || "");
    return m ? ((+m[1] * 256 + +m[2]) * 256 + +m[3]) * 256 + +m[4] : Number.MAX_SAFE_INTEGER;
}

/**
 * Hostname from a URL, "" if not parsable.
 * @param {string} url url
 * @returns {string} hostname
 */
function hostFromUrl(url) {
    try {
        return url ? new URL(url).hostname : "";
    } catch {
        return "";
    }
}

export default {
    components: { Tag, HeartbeatBar, Uptime, NetworkBulkEdit },

    data() {
        return {
            f: this.parseQuery(this.$route.query),
            colors: COLORS,
            showBulk: false,
            trend: { buckets: [], max: 1, start: 0, end: 0 },
            timers: [],
        };
    },

    computed: {
        allMonitors() {
            return Object.values(this.$root.monitorList || {}).filter(Boolean);
        },

        /** Real devices = every monitor that is not a group */
        devices() {
            return this.allMonitors.filter((m) => m.type !== "group");
        },

        groupMonitors() {
            return this.allMonitors.filter((m) => m.type === "group");
        },

        hasGroups() {
            return this.groupMonitors.length > 0;
        },

        /** Group select options (nested groups indented) */
        groupOptions() {
            const byParent = {};
            for (const g of this.groupMonitors) {
                const key = g.parent == null ? "root" : g.parent;
                (byParent[key] = byParent[key] || []).push(g);
            }
            const out = [];
            const walk = (key, depth, seen) => {
                for (const g of (byParent[key] || []).slice().sort((a, b) => natural(a.name, b.name))) {
                    if (seen.has(g.id)) {
                        continue; // guard against cycles
                    }
                    seen.add(g.id);
                    out.push({ id: g.id, label: "\u00A0\u00A0".repeat(depth) + (depth ? "└ " : "") + g.name });
                    walk(g.id, depth + 1, seen);
                }
            };
            walk("root", 0, new Set());
            return out;
        },

        tagOptions() {
            const set = new Set();
            for (const m of this.devices) {
                for (const t of m.tags || []) {
                    if (t && t.name) {
                        set.add(t.name);
                    }
                }
            }
            return [ ...set ].sort(natural);
        },

        /** Set of device ids under the selected group (nested groups included), or null = no group filter */
        groupScope() {
            if (this.f.group === "" || this.f.group == null) {
                return null;
            }
            const children = {};
            for (const m of this.allMonitors) {
                if (m.parent != null) {
                    (children[m.parent] = children[m.parent] || []).push(m);
                }
            }
            const ids = new Set();
            const seen = new Set();
            const walk = (gid) => {
                if (seen.has(gid)) {
                    return;
                }
                seen.add(gid);
                for (const c of children[gid] || []) {
                    if (c.type === "group") {
                        walk(c.id);
                    } else {
                        ids.add(c.id);
                    }
                }
            };
            walk(this.f.group);
            return ids;
        },

        /** Devices in scope (group + tag + search), sorted. The status filter is NOT applied here, so counts stay meaningful. */
        rows() {
            const scope = this.groupScope;
            const q = String(this.f.q || "").trim().toLowerCase();
            const out = [];
            for (const m of this.devices) {
                if (scope && !scope.has(m.id)) {
                    continue;
                }
                if (this.f.tag && !(m.tags || []).some((t) => t.name === this.f.tag)) {
                    continue;
                }
                const row = this.buildRow(m);
                if (q && !row.search.includes(q)) {
                    continue;
                }
                out.push(row);
            }
            out.sort(this.comparator);
            return out;
        },

        visibleRows() {
            return this.f.status === "all" ? this.rows : this.rows.filter((r) => r.statusKey === this.f.status);
        },

        counts() {
            const c = { up: 0, down: 0, pending: 0, maintenance: 0, unknown: 0, paused: 0 };
            for (const r of this.rows) {
                c[r.statusKey]++;
            }
            return c;
        },

        kpis() {
            return [
                { key: "up", label: this.$t("Up") },
                { key: "down", label: this.$t("Down") },
                { key: "pending", label: this.$t("Pending") },
                { key: "maintenance", label: this.$t("Maintenance") },
                { key: "unknown", label: this.$t("Unknown") },
                { key: "paused", label: this.$t("pauseDashboardHome") },
            ].map((k) => ({ ...k, count: this.counts[k.key], color: BS_COLOR[k.key] }));
        },

        availabilityText() {
            const active = this.rows.length - this.counts.paused;
            return active > 0 ? Math.round((this.counts.up / active) * 100) + "%" : "—";
        },

        donutSegments() {
            const total = this.rows.length;
            if (total === 0) {
                return [];
            }
            const order = [ "down", "pending", "maintenance", "unknown", "paused", "up" ];
            let acc = 0;
            const out = [];
            for (const key of order) {
                const n = this.counts[key];
                if (n === 0) {
                    continue;
                }
                const pct = (n / total) * 100;
                out.push({ key, color: COLORS[key], dash: `${pct} ${100 - pct}`, offset: 25 - acc });
                acc += pct;
            }
            return out;
        },

        byGroup() {
            const map = new Map();
            for (const r of this.rows) {
                const k = r.parentId == null ? "" : r.parentId;
                if (!map.has(k)) {
                    map.set(k, { up: 0, down: 0, pending: 0, maintenance: 0, unknown: 0, paused: 0 });
                }
                map.get(k)[r.statusKey]++;
            }
            const order = [ "down", "pending", "maintenance", "unknown", "paused", "up" ];
            const labels = { up: this.$t("Up"), down: this.$t("Down"), pending: this.$t("Pending"), maintenance: this.$t("Maintenance"), unknown: this.$t("Unknown"), paused: this.$t("pauseDashboardHome") };
            const arr = [];
            for (const [ id, c ] of map) {
                const total = Object.values(c).reduce((a, b) => a + b, 0);
                const name = id === "" ? this.L("No group", "ไม่มีกลุ่ม") : (this.$root.monitorList[id] && this.$root.monitorList[id].name) || "?";
                arr.push({
                    id,
                    name,
                    total,
                    down: c.down,
                    segs: order.filter((k) => c[k] > 0).map((k) => ({ key: k, color: COLORS[k], count: c[k], label: labels[k], pct: (c[k] / total) * 100 })),
                });
            }
            return arr.sort((a, b) => b.down - a.down || natural(a.name, b.name));
        },

        downNow() {
            return this.rows.filter((r) => r.statusKey === "down").slice(0, 8);
        },

        trendBars() {
            const b = this.trend.buckets;
            if (!b.length) {
                return [];
            }
            const w = 400 / b.length;
            const H = 100; // drawable height (y 10..110)
            return b.map((bk, i) => {
                let y = 110;
                const segs = [];
                for (const key of [ "up", "maintenance", "pending", "down" ]) {
                    const h = (bk[key] / this.trend.max) * H;
                    if (h > 0) {
                        y -= h;
                        segs.push({ key, y, h, color: COLORS[key] });
                    }
                }
                const time = new Date(bk.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                return {
                    i,
                    x: i * w,
                    w: Math.max(w - 1, 1),
                    segs,
                    title: `${time}  ↑${bk.up}  ↓${bk.down}  ⚠${bk.pending}  🔧${bk.maintenance}`,
                };
            });
        },

        trendStartLabel() {
            return this.trend.start ? new Date(this.trend.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
        },

        trendEndLabel() {
            return this.trend.end ? new Date(this.trend.end).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
        },

        isFiltered() {
            return this.f.group !== "" || this.f.tag !== "" || this.f.q !== "" || this.f.status !== "all";
        },

        currentQuery() {
            const q = {};
            if (this.f.group !== "") {
                q.g = String(this.f.group);
            }
            if (this.f.tag) {
                q.t = this.f.tag;
            }
            if (this.f.status !== "all") {
                q.s = this.f.status;
            }
            if (this.f.q) {
                q.q = this.f.q;
            }
            if (this.f.sort !== "status") {
                q.o = this.f.sort;
            }
            if (this.f.view !== "tiles") {
                q.v = this.f.view;
            }
            return q;
        },

        scopeKey() {
            return this.rows.map((r) => r.id).join(",");
        },
    },

    watch: {
        f: {
            deep: true,
            handler() {
                const cur = JSON.stringify(this.currentQuery);
                const now = JSON.stringify(this.normalizeRouteQuery(this.$route.query));
                if (cur !== now) {
                    this.$router.replace({ path: this.$route.path, query: this.currentQuery });
                }
            },
        },

        // Menu link clicked while already on this page (query reset)
        "$route.query"(q) {
            const next = this.parseQuery(q);
            if (JSON.stringify(next) !== JSON.stringify(this.f)) {
                this.f = next;
            }
        },

        scopeKey() {
            this.$nextTick(() => this.refreshTrend());
        },
    },

    mounted() {
        this.refreshTrend();
        // Heartbeats may still be loading right after a page refresh
        this.timers.push(setTimeout(() => this.refreshTrend(), 2000));
        this.timers.push(setTimeout(() => this.refreshTrend(), 6000));
        this.timers.push(setInterval(() => this.refreshTrend(), 30000));
    },

    beforeUnmount() {
        for (const t of this.timers) {
            clearTimeout(t);
            clearInterval(t);
        }
        this.timers = [];
    },

    methods: {
        /**
         * Pick the Thai or English text depending on the UI language.
         * @param {string} en English text
         * @param {string} th Thai text
         * @returns {string} text
         */
        L(en, th) {
            const loc = (this.$i18n && this.$i18n.locale) || "en";
            return String(loc).toLowerCase().startsWith("th") ? th : en;
        },

        parseQuery(q) {
            q = q || {};
            const g = q.g !== undefined && q.g !== "" && !Number.isNaN(Number(q.g)) ? Number(q.g) : "";
            return {
                group: g,
                tag: typeof q.t === "string" ? q.t : "",
                status: VALID_STATUS.includes(q.s) ? q.s : "all",
                q: typeof q.q === "string" ? q.q : "",
                sort: [ "status", "name", "ip" ].includes(q.o) ? q.o : "status",
                view: q.v === "table" ? "table" : "tiles",
            };
        },

        normalizeRouteQuery(q) {
            const p = this.parseQuery(q);
            const out = {};
            if (p.group !== "") {
                out.g = String(p.group);
            }
            if (p.tag) {
                out.t = p.tag;
            }
            if (p.status !== "all") {
                out.s = p.status;
            }
            if (p.q) {
                out.q = p.q;
            }
            if (p.sort !== "status") {
                out.o = p.sort;
            }
            if (p.view !== "tiles") {
                out.v = p.view;
            }
            return out;
        },

        toggleStatus(key) {
            this.f.status = this.f.status === key ? "all" : key;
        },

        clearFilters() {
            this.f.group = "";
            this.f.tag = "";
            this.f.q = "";
            this.f.status = "all";
        },

        openSwitch(id) {
            this.$router.push({ path: "/network/" + id, query: this.currentQuery });
        },

        comparator(a, b) {
            if (this.f.sort === "name") {
                return natural(a.name, b.name);
            }
            if (this.f.sort === "ip") {
                return ipNum(a.host) - ipNum(b.host) || natural(a.name, b.name);
            }
            return STATUS_ORDER[a.statusKey] - STATUS_ORDER[b.statusKey] || natural(a.name, b.name);
        },

        /**
         * Build the display row of one monitor (status logic mirrors $root.stats / $root.statusList).
         * @param {object} m monitor
         * @returns {object} row
         */
        buildRow(m) {
            const beat = this.$root.lastHeartbeatList[m.id];
            let statusKey;
            if (!m.active) {
                statusKey = "paused";
            } else if (!beat) {
                statusKey = "unknown";
            } else if (beat.status === UP) {
                statusKey = "up";
            } else if (beat.status === DOWN) {
                statusKey = "down";
            } else if (beat.status === PENDING) {
                statusKey = "pending";
            } else if (beat.status === MAINTENANCE) {
                statusKey = "maintenance";
            } else {
                statusKey = "unknown";
            }

            const statusText = {
                up: this.$t("Up"),
                down: this.$t("Down"),
                pending: this.$t("Pending"),
                maintenance: this.$t("statusMaintenance"),
                unknown: this.$t("Unknown"),
                paused: this.$t("pauseDashboardHome"),
            }[statusKey];

            const parent = m.parent != null ? this.$root.monitorList[m.parent] : null;
            const host = m.hostname || hostFromUrl(m.url) || "";
            const groupName = parent ? parent.name : "";
            const tagNames = (m.tags || []).map((t) => t.name).join(" ");

            return {
                id: m.id,
                monitor: m,
                name: m.name || "",
                host,
                parentId: m.parent != null ? m.parent : null,
                groupName,
                statusKey,
                statusText,
                color: BS_COLOR[statusKey],
                ping: beat && beat.ping != null ? beat.ping : null,
                downFor: statusKey === "down" ? this.downDuration(m.id) : "",
                search: `${m.name} ${host} ${groupName} ${tagNames}`.toLowerCase(),
            };
        },

        /**
         * How long a monitor has been down, from the locally loaded heartbeats.
         * @param {number} id monitor id
         * @returns {string} e.g. "3h 12m" ("≥" when the whole loaded history is DOWN)
         */
        downDuration(id) {
            const list = this.$root.heartbeatList[id];
            if (!list || list.length === 0) {
                return "";
            }
            let i = list.length - 1;
            while (i >= 0 && list[i].status === DOWN) {
                i--;
            }
            const sinceBeat = list[i + 1];
            const since = sinceBeat ? parseBeatTime(sinceBeat.time) : NaN;
            if (Number.isNaN(since)) {
                return "";
            }
            const mins = Math.max(0, Math.floor((Date.now() - since) / 60000));
            const d = Math.floor(mins / 1440);
            const h = Math.floor((mins % 1440) / 60);
            const m = mins % 60;
            const u = { d: this.L("d", " วัน"), h: this.L("h", " ชม."), m: this.L("m", " นาที") };
            let txt;
            if (d > 0) {
                txt = `${d}${u.d} ${h}${u.h}`;
            } else if (h > 0) {
                txt = `${h}${u.h} ${m}${u.m}`;
            } else {
                txt = `${m}${u.m}`;
            }
            return (i < 0 ? "≥ " : "") + txt;
        },

        /**
         * Rebuild the 2-hour status trend from the heartbeats already in memory (no extra server load).
         * Not reactive on purpose: it runs every 30 s and when the filtered set changes.
         * @returns {void}
         */
        refreshTrend() {
            const end = Date.now();
            const start = end - TREND_BUCKETS * TREND_STEP_MS;
            const buckets = Array.from({ length: TREND_BUCKETS }, (_, i) => ({
                t: start + (i + 1) * TREND_STEP_MS,
                up: 0,
                down: 0,
                pending: 0,
                maintenance: 0,
            }));

            for (const r of this.rows) {
                if (r.statusKey === "paused") {
                    continue;
                }
                const list = this.$root.heartbeatList[r.id];
                if (!list || list.length === 0) {
                    continue;
                }
                const times = list.map((b) => parseBeatTime(b.time));
                let p = 0;
                let last = null;
                for (let i = 0; i < TREND_BUCKETS; i++) {
                    while (p < list.length && times[p] <= buckets[i].t) {
                        last = list[p];
                        p++;
                    }
                    if (!last) {
                        continue;
                    }
                    if (last.status === UP) {
                        buckets[i].up++;
                    } else if (last.status === DOWN) {
                        buckets[i].down++;
                    } else if (last.status === PENDING) {
                        buckets[i].pending++;
                    } else if (last.status === MAINTENANCE) {
                        buckets[i].maintenance++;
                    }
                }
            }

            const max = Math.max(1, ...buckets.map((b) => b.up + b.down + b.pending + b.maintenance));
            this.trend = { buckets, max, start, end };
        },
    },
};
</script>

<style scoped>
.network-dashboard {
    padding-left: 1.5rem;
    padding-right: 1.5rem;
    padding-bottom: 2rem;
}

.panel-title {
    font-weight: 600;
    margin-bottom: 1rem;
}

/* Selected view button (Tiles / Table) */
.btn-group .btn-normal.active {
    background-color: rgba(128, 128, 128, 0.35);
    border-color: rgba(128, 128, 128, 0.55);
}

/* KPI */
.kpi {
    border-radius: 12px;
    padding: 8px 4px;
    cursor: pointer;
    border: 2px solid transparent;
    transition: background-color 0.15s, border-color 0.15s;
}
.kpi:hover {
    background-color: rgba(128, 128, 128, 0.12);
}
.kpi.active {
    border-color: rgba(128, 128, 128, 0.55);
    background-color: rgba(128, 128, 128, 0.12);
}
.kpi-title {
    font-size: 1.1rem;
}
.num {
    font-size: 30px;
    font-weight: bold;
    display: block;
}

/* Donut */
.donut-wrap {
    position: relative;
    width: 150px;
    height: 150px;
    flex: 0 0 auto;
}
.donut {
    width: 100%;
    height: 100%;
}
.donut-ring {
    stroke: rgba(128, 128, 128, 0.2);
}
.donut-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    pointer-events: none;
}
.donut-num {
    font-size: 26px;
    font-weight: bold;
    line-height: 1;
}
.donut-label {
    font-size: 12px;
    opacity: 0.7;
}
.legend li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 6px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 14px;
}
.legend li:hover {
    background-color: rgba(128, 128, 128, 0.12);
}
.legend .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
}
.legend-label {
    min-width: 90px;
}
.legend-count {
    font-weight: 600;
    margin-left: auto;
}

/* Trend */
.trend {
    width: 100%;
    height: 150px;
    display: block;
}
.trend .axis {
    stroke: rgba(128, 128, 128, 0.35);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
}
.trend .dashed {
    stroke-dasharray: 3 3;
}
.trend .hit {
    fill: transparent;
}
.trend .hit:hover {
    fill: rgba(128, 128, 128, 0.15);
}

/* By group */
.group-list {
    max-height: 190px;
    overflow-y: auto;
}
.group-row {
    display: grid;
    grid-template-columns: minmax(80px, 1fr) 2fr 36px;
    align-items: center;
    gap: 10px;
    padding: 4px 6px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 14px;
}
.group-row:hover {
    background-color: rgba(128, 128, 128, 0.12);
}
.group-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.group-bar {
    display: flex;
    height: 12px;
    border-radius: 6px;
    overflow: hidden;
    background: rgba(128, 128, 128, 0.2);
}
.group-bar span {
    display: block;
    height: 100%;
}
.group-total {
    text-align: right;
    font-weight: 600;
}

.down-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 14px;
}
.down-row:hover {
    background-color: rgba(128, 128, 128, 0.12);
}
.down-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1 1 auto;
}

/* Status LED (colours follow the original theme: green / red / yellow / blue / grey) */
.led {
    --led: #8a8f98;
    display: inline-block;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    flex: 0 0 auto;
    background: var(--led);
    box-shadow: 0 0 8px var(--led);
}
.led-primary {
    --led: var(--bs-primary, #5cdd8b);
}
.led-danger {
    --led: var(--bs-danger, #dc3545);
    animation: led-pulse 1.6s infinite;
}
.led-warning {
    --led: var(--bs-warning, #f8a306);
}
.led-maintenance {
    --led: var(--bs-maintenance, #1747f5);
}
.led-secondary {
    --led: #8a8f98;
    box-shadow: none;
}
@keyframes led-pulse {
    0% {
        box-shadow: 0 0 0 0 rgba(220, 53, 69, 0.55);
    }
    70% {
        box-shadow: 0 0 0 9px rgba(220, 53, 69, 0);
    }
    100% {
        box-shadow: 0 0 0 0 rgba(220, 53, 69, 0);
    }
}
@media (prefers-reduced-motion: reduce) {
    .led-danger {
        animation: none;
    }
}

/* Tiles */
.tile-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 12px;
}
.tile {
    cursor: pointer;
    padding: 14px !important;
    border-left: 4px solid transparent;
    transition: transform 0.12s, box-shadow 0.12s;
    min-width: 0;
}
.tile:hover {
    transform: translateY(-2px);
}
.tile.st-down {
    border-left-color: var(--bs-danger, #dc3545);
}
.tile.st-pending {
    border-left-color: var(--bs-warning, #f8a306);
}
.tile.st-up {
    border-left-color: var(--bs-primary, #5cdd8b);
}
.tile.st-maintenance {
    border-left-color: var(--bs-maintenance, #1747f5);
}
.tile.st-paused,
.tile.st-unknown {
    border-left-color: #8a8f98;
}
.tile-head {
    display: flex;
    align-items: center;
    gap: 10px;
}
.tile-title {
    min-width: 0;
    flex: 1 1 auto;
}
.tile-name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.tile-ip,
.mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    opacity: 0.8;
}
.tile-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 8px 0;
    font-size: 13px;
}
.group-chip {
    max-width: 45%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 8px;
    border-radius: 10px;
    background: rgba(128, 128, 128, 0.18);
    font-size: 12px;
}
.tile-bar {
    width: 100%;
    overflow: hidden;
}
.tile-tags {
    margin-top: 6px;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}

/* Table */
.table-wrapper {
    overflow-x: auto;
}
.table-shadow-box {
    padding: 20px;
}
table {
    font-size: 14px;
}
tr.clickable {
    cursor: pointer;
}
.bar-col {
    min-width: 220px;
}
</style>
