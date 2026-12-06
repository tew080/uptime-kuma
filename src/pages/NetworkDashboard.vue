<template>
    <div class="network-dashboard container-fluid">
        <!-- Title -->
        <div class="d-flex flex-wrap align-items-end justify-content-between mb-3 gap-2">
            <h1 class="mb-0">{{ L("Network Dashboard", "แดชบอร์ดเครือข่าย") }}</h1>
            <div class="text-secondary small d-flex flex-wrap align-items-center gap-2">
                <span class="live-pill" :class="'live-' + liveState.key" :title="liveState.title">
                    <span class="led" :class="'led-' + liveState.led"></span>{{ liveState.label }}
                </span>
                <span class="ms-2">
                    {{ L(`Showing ${visibleRows.length} of ${rows.length} devices`, `แสดง ${visibleRows.length} จาก ${rows.length} อุปกรณ์`) }}
                </span>
                <router-link to="/add" class="btn btn-primary ms-3">
                    <font-awesome-icon icon="plus" />
                    {{ $t("Add New Monitor") }}
                </router-link>
                <div class="dropdown ms-2">
                    <button class="btn btn-outline-secondary dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                        {{ L("More actions", "ตัวเลือกอื่น") }}
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end">
                        <li>
                            <router-link :to="{ path: '/add', query: { mode: 'bulk' } }" class="dropdown-item">
                                {{ L("Add several monitors", "เพิ่มหลายมอนิเตอร์พร้อมกัน") }}
                            </router-link>
                        </li>
                        <li>
                            <button type="button" class="dropdown-item" @click="openBulk(null)">
                                {{ L("Edit settings in bulk", "แก้ไขการตั้งค่าหลายอุปกรณ์พร้อมกัน") }}
                            </button>
                        </li>
                    </ul>
                </div>
            </div>
        </div>

        <NetworkBulkEdit
            v-if="showBulk"
            :group-options="groupOptions"
            :tag-options="tagOptions"
            :initial-group="bulkIds ? '' : f.group"
            :initial-tag="bulkIds ? '' : f.tag"
            :ids="bulkIds"
            @close="showBulk = false"
        />

        <!-- Connection / data freshness -->
        <div v-if="liveState.key !== 'live'" class="alert alert-warning d-flex align-items-center gap-2 py-2" role="alert">
            <span class="led" :class="'led-' + liveState.led"></span>
            <div>{{ liveState.detail }}</div>
        </div>

        <!-- Correlated outage: many devices down at once usually means the monitoring side / uplink, not the devices -->
        <div v-if="massOutage" class="alert alert-danger d-flex flex-wrap align-items-center gap-2 py-2" role="alert">
            <div class="flex-grow-1">
                <strong>{{ L("Probably a monitoring-server or uplink problem, not the devices", "น่าจะเป็นปัญหาที่เซิร์ฟเวอร์มอนิเตอร์หรือ uplink ไม่ใช่ที่ตัวอุปกรณ์") }}</strong>
                <div class="small">
                    {{
                        L(
                            `${counts.down} of ${activeCount} devices (${downPct}%) went down at the same time in this view. Check the network connection and gateway of the Kuma server before checking devices one by one.`,
                            `อุปกรณ์ล่มพร้อมกัน ${counts.down} จาก ${activeCount} (${downPct}%) ในมุมมองนี้ ให้ตรวจการเชื่อมต่อเครือข่ายและ gateway ของเซิร์ฟเวอร์ Kuma ก่อน แล้วค่อยตรวจทีละอุปกรณ์`
                        )
                    }}
                </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline-secondary" @click="outageExpanded = !outageExpanded">
                {{ outageExpanded ? L("Hide per-device alerts", "ซ่อนรายการแจ้งเตือนรายอุปกรณ์") : L("Show per-device alerts", "แสดงรายการแจ้งเตือนรายอุปกรณ์") }}
            </button>
        </div>

        <!-- KPI cards (same figures as the original Quick Stats, scoped to the current group / tag filter) -->
        <div class="shadow-box big-padding mb-3 has-info">
            <InfoTip class="nd-info-corner" :title="info.status.title" :text="info.status.text" :label="L('Explanation', 'คำอธิบาย')" />
            <div class="headline" :class="'headline-' + headline.tone" role="status">
                <span class="led" :class="'led-' + headline.led"></span>
                <span>{{ headline.text }}</span>
            </div>
            <div class="row g-2 text-center">
                <div v-for="k in kpis" :key="k.key" class="col-6 col-md-4 col-xl-2">
                    <div
                        class="kpi"
                        :class="{ active: f.status === k.key }"
                        role="button"
                        tabindex="0"
                        :title="L('Click to show only this status in the list below', 'คลิกเพื่อแสดงเฉพาะสถานะนี้ในรายการด้านล่าง')"
                        @click="toggleStatus(k.key)"
                        @keydown.enter="toggleStatus(k.key)"
                    >
                        <h3 class="kpi-title">{{ k.label }}</h3>
                        <span class="num" :class="k.count > 0 ? 'text-' + k.color : 'text-secondary'">{{ k.count }}</span>
                    </div>
                </div>
            </div>

            <!-- Insight KPIs: availability / latency / MTTR / events -->
            <div class="insight-wrap">
                <div class="row g-2 text-center">
                    <div v-for="c in insightCards" :key="c.key" class="col-6 col-xl-3">
                        <div class="insight">
                            <InfoTip class="nd-info-corner nd-info-sm" :title="c.title" :text="c.help" :label="L('Explanation', 'คำอธิบาย')" />
                            <div class="insight-title">{{ c.title }}</div>
                            <div class="insight-value">{{ c.value }}<small v-if="c.unit" class="insight-unit">{{ c.unit }}</small></div>
                            <svg v-if="c.spark" viewBox="0 0 100 24" preserveAspectRatio="none" class="spark" aria-hidden="true">
                                <path :d="c.spark" />
                            </svg>
                            <div class="insight-sub" :class="c.subClass">{{ c.sub }}</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Active alerts (always visible) -->
        <div class="shadow-box big-padding mb-3 has-info">
            <InfoTip class="nd-info-corner" :title="info.alerts.title" :text="info.alerts.text" :label="L('Explanation', 'คำอธิบาย')" />
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2 info-gap">
                <h5 class="panel-title mb-0">
                    {{ L("Active alerts", "การแจ้งเตือนที่กำลังเกิดขึ้น") }}
                    <span class="badge rounded-pill ms-1" :class="alerts.length ? 'bg-danger' : 'bg-secondary'">{{ alerts.length }}</span>
                    <small v-if="acksAvailable && (alerts.length || ackedRows.length)" class="text-secondary fw-normal ms-2">
                        {{ unackedCount }} {{ L("unacknowledged", "ยังไม่รับทราบ") }} · {{ ackedRows.length }} {{ L("acknowledged", "รับทราบแล้ว") }}
                    </small>
                </h5>
                <div class="d-flex flex-wrap align-items-center gap-2">
                    <div v-if="acksAvailable" class="btn-group btn-group-sm" role="group" :aria-label="L('Alert view', 'มุมมองการแจ้งเตือน')">
                        <button type="button" class="btn btn-normal" :class="{ active: alertFilter === 'all' }" @click="alertFilter = 'all'">
                            {{ L("All", "ทั้งหมด") }} ({{ alerts.length }})
                        </button>
                        <button type="button" class="btn btn-normal" :class="{ active: alertFilter === 'unacked' }" @click="alertFilter = 'unacked'">
                            {{ L("Unacknowledged", "ยังไม่รับทราบ") }} ({{ unackedCount }})
                        </button>
                        <button type="button" class="btn btn-normal" :class="{ active: alertFilter === 'acked' }" @click="alertFilter = 'acked'">
                            🔕 {{ L("Acknowledged", "รับทราบแล้ว") }} ({{ ackedRows.length }})
                        </button>
                    </div>
                    <template v-if="alertFilter === 'acked' ? ackedRows.length > 0 : alerts.length > 0 && !alertsCollapsed">
                        <button v-if="alertsView.length > alertLimit" type="button" class="btn btn-sm btn-outline-secondary" @click="alertsExpanded = !alertsExpanded">
                            {{ alertsExpanded ? L("Show fewer", "แสดงน้อยลง") : L("Show all", "แสดงทั้งหมด") + " (" + alertsView.length + ")" }}
                        </button>
                        <button v-if="alertFilter !== 'acked'" type="button" class="btn btn-sm btn-outline-secondary" :class="{ active: f.status === 'down' }" @click="toggleStatus('down')">
                            {{ L("Show only down devices below", "แสดงเฉพาะอุปกรณ์ที่ล่มในรายการด้านล่าง") }}
                        </button>
                    </template>
                </div>
            </div>
            <div v-if="alertFilter !== 'acked' && alerts.length === 0" class="text-secondary d-flex align-items-center gap-2">
                <span class="led led-primary"></span>{{ L("No device is down or retrying right now", "ขณะนี้ไม่มีอุปกรณ์ที่ล่มหรือกำลังตรวจซ้ำ") }}
            </div>
            <div v-else-if="alertFilter !== 'acked' && alertsCollapsed" class="text-secondary d-flex flex-wrap align-items-center gap-2">
                <span>{{ L("Per-device alerts are hidden because many devices are down at once.", "ซ่อนรายการแจ้งเตือนรายอุปกรณ์ไว้ เพราะอุปกรณ์ล่มพร้อมกันจำนวนมาก") }}</span>
                <button type="button" class="btn btn-sm btn-outline-secondary" @click="outageExpanded = true">{{ L("Show per-device alerts", "แสดงรายการแจ้งเตือนรายอุปกรณ์") }}</button>
            </div>
            <div v-else class="alert-grid" :class="{ wide: alertFilter === 'acked' }">
                <div v-if="shownAlerts.length === 0" class="text-secondary">
                    {{ alertFilter === "acked" ? L("No device has been acknowledged yet", "ยังไม่มีอุปกรณ์ที่ถูกกดรับทราบ") : L("All current alerts have been acknowledged", "การแจ้งเตือนที่ค้างอยู่ทั้งหมดถูกรับทราบแล้ว") }}
                </div>
                <div
                    v-for="r in shownAlerts"
                    :key="r.id"
                    class="alert-row"
                    role="button"
                    tabindex="0"
                    :title="alertFilter === 'acked' ? ackTitle(r.id) : ''"
                    @click="openSwitch(r.id)"
                    @keydown.enter="openSwitch(r.id)"
                >
                    <span class="led" :class="'led-' + r.color"></span>
                    <span class="alert-name" :title="r.name">{{ r.displayName }}</span>
                    <span class="mono">{{ r.host }}</span>
                    <span v-if="flapOf(r.id)" class="badge bg-warning text-dark flap" :title="flapTitle(r.id)">⚡{{ flapOf(r.id) }}</span>
                    <span v-if="alertFilter !== 'acked' && ackOf(r.id)" class="badge ack-chip" :title="ackTitle(r.id)">🔕 {{ ackOf(r.id).ackedBy }}</span>
                    <span class="text-secondary ms-auto text-nowrap">
                        {{ alertFilter === "acked" ? ackSummary(r.id) : r.statusKey === "down" ? r.downFor : r.statusText }}
                    </span>
                </div>
            </div>
        </div>

        <!-- Overview charts -->
        <div class="row g-3 mb-3">
            <!-- Trend -->
            <div class="col-12 col-lg-7 col-xl-8">
                <div class="shadow-box big-padding h-100 has-info">
                    <InfoTip class="nd-info-corner" :title="info.trend.title" :text="info.trend.text" :label="L('Explanation', 'คำอธิบาย')" />
                    <h5 class="panel-title">
                        {{ L("Devices by status over time", "จำนวนอุปกรณ์ตามสถานะย้อนหลัง") }}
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
                        <span>{{ L(`Top of chart = ${trend.max} devices`, `ขอบบนของกราฟ = ${trend.max} อุปกรณ์`) }}</span>
                        <span>{{ trendEndLabel }}</span>
                    </div>
                </div>
            </div>

            <!-- By site (tag) / group -->
            <div class="col-12 col-lg-5 col-xl-4">
                <div class="shadow-box big-padding h-100 has-info">
                    <InfoTip class="nd-info-corner" :title="info.breakdown.title" :text="info.breakdown.text" :label="L('Explanation', 'คำอธิบาย')" />
                    <div class="d-flex align-items-center justify-content-between mb-3 gap-2 info-gap">
                        <h5 class="panel-title mb-0">
                            {{ bdMode === "group" ? L("By group", "ภาพรวมตามกลุ่ม") : L("By site / tag", "ภาพรวมตามไซต์ / แท็ก") }}
                        </h5>
                        <div v-if="hasGroups" class="btn-group btn-group-sm" role="group">
                            <button type="button" class="btn btn-normal" :class="{ active: bdMode === 'tag' }" @click="breakdownMode = 'tag'">
                                {{ L("Tag", "แท็ก") }}
                            </button>
                            <button type="button" class="btn btn-normal" :class="{ active: bdMode === 'group' }" @click="breakdownMode = 'group'">
                                {{ L("Group", "กลุ่ม") }}
                            </button>
                        </div>
                    </div>
                    <div v-if="breakdownRows.length === 0" class="text-secondary">{{ L("No devices in this view", "ไม่มีอุปกรณ์ในมุมมองนี้") }}</div>
                    <div class="group-list">
                        <div
                            v-for="g in breakdownRows"
                            :key="g.key"
                            class="group-row"
                            role="button"
                            tabindex="0"
                            @click="pickBreakdown(g)"
                            @keydown.enter="pickBreakdown(g)"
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
                            <div class="group-total" :title="g.down > 0 ? g.down + ' / ' + g.total : String(g.total)">
                                <span v-if="g.down > 0" class="text-danger">{{ g.down }}/</span>{{ g.total }}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Performance & reliability summaries -->
        <div class="row g-3 mb-3">
            <div class="col-12 col-lg-4">
                <div class="shadow-box big-padding h-100 has-info">
                    <InfoTip class="nd-info-corner" :title="info.latency.title" :text="info.latency.text" :label="L('Explanation', 'คำอธิบาย')" />
                    <h5 class="panel-title">{{ L("Latency distribution", "การกระจายของความหน่วง") }}</h5>
                    <div v-if="latencyTotal === 0" class="text-secondary">{{ L("No online device has a ping value yet", "ยังไม่มีอุปกรณ์ออนไลน์ที่มีค่า ping") }}</div>
                    <div v-else>
                        <div v-for="b in latencyBuckets" :key="b.label" class="hist-row">
                            <span class="hist-label">{{ b.label }} ms</span>
                            <span class="hist-track"><span class="hist-fill" :style="{ width: b.pct + '%', background: b.color }"></span></span>
                            <span class="hist-n">{{ b.n }}</span>
                        </div>
                    </div>
                </div>
            </div>

            <div class="col-12 col-md-6 col-lg-4">
                <div class="shadow-box big-padding h-100 has-info">
                    <InfoTip class="nd-info-corner" :title="info.slowest.title" :text="info.slowest.text" :label="L('Explanation', 'คำอธิบาย')" />
                    <h5 class="panel-title">{{ L("Highest latency", "อุปกรณ์ที่ตอบสนองช้าที่สุด") }}</h5>
                    <div v-if="slowest.length === 0" class="text-secondary">{{ L("No online device has a ping value yet", "ยังไม่มีอุปกรณ์ออนไลน์ที่มีค่า ping") }}</div>
                    <div
                        v-for="r in slowest"
                        :key="r.id"
                        class="rank-row"
                        role="button"
                        tabindex="0"
                        @click="openSwitch(r.id)"
                        @keydown.enter="openSwitch(r.id)"
                    >
                        <span class="rank-name" :title="r.name">{{ r.displayName }}</span>
                        <span class="rank-track"><span class="rank-fill" :style="{ width: r.pct + '%', background: r.color }"></span></span>
                        <span class="rank-val">{{ r.ping }} ms</span>
                    </div>
                </div>
            </div>

            <div class="col-12 col-md-6 col-lg-4">
                <div class="shadow-box big-padding h-100 has-info">
                    <InfoTip class="nd-info-corner" :title="info.reliable.title" :text="info.reliable.text" :label="L('Explanation', 'คำอธิบาย')" />
                    <h5 class="panel-title">{{ L("Lowest uptime (24 h)", "Uptime ต่ำสุด (24 ชม.)") }}</h5>
                    <div v-if="leastReliable.length === 0" class="text-secondary d-flex align-items-center gap-2">
                        <span class="led led-primary"></span>{{ L("Every device has 99.99% uptime or better over 24 h", "ทุกอุปกรณ์มี uptime 24 ชม. ตั้งแต่ 99.99% ขึ้นไป") }}
                    </div>
                    <div
                        v-for="r in leastReliable"
                        :key="r.id"
                        class="rank-row plain"
                        role="button"
                        tabindex="0"
                        @click="openSwitch(r.id)"
                        @keydown.enter="openSwitch(r.id)"
                    >
                        <span class="rank-name" :title="r.name">{{ r.displayName }}</span>
                        <span class="rank-flag"><span v-if="r.flap" class="badge bg-warning text-dark flap" :title="flapTitle(r.id)">⚡{{ r.flap }}/h</span></span>
                        <span class="rank-val" :class="r.cls">{{ r.text }}</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Filters -->
        <div class="shadow-box big-padding mb-3 has-info">
            <InfoTip class="nd-info-corner" :title="info.filters.title" :text="info.filters.text" :label="L('Explanation', 'คำอธิบาย')" />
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
                    <label class="form-label small mb-1">{{ L("Sort by", "เรียงตาม") }}</label>
                    <select v-model="f.sort" class="form-select">
                        <option value="status">{{ L("Status", "สถานะ") }}</option>
                        <option value="name">{{ L("Name", "ชื่อ") }}</option>
                        <option value="ip">IP</option>
                        <option value="group">{{ L("Group", "กลุ่ม") }}</option>
                        <option value="uptime">Uptime 24h</option>
                        <option value="latency">{{ L("Latency", "ความหน่วง") }}</option>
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
            <div class="d-flex flex-wrap align-items-center gap-2 mt-2">
                <button v-if="isFiltered" type="button" class="btn btn-sm btn-outline-secondary" @click="clearFilters">
                    {{ L("Clear filters", "ล้างตัวกรอง") }}
                </button>
                <div class="btn-group btn-group-sm ms-auto" role="group" :aria-label="L('Density', 'ความหนาแน่น')">
                    <button type="button" class="btn btn-normal" :class="{ active: f.density === 'comfortable' }" @click="f.density = 'comfortable'">
                        {{ L("Comfortable", "ปกติ") }}
                    </button>
                    <button type="button" class="btn btn-normal" :class="{ active: f.density === 'compact' }" @click="f.density = 'compact'">
                        {{ L("Compact", "กะทัดรัด") }}
                    </button>
                </div>
                <div class="btn-group btn-group-sm" role="group" :aria-label="L('Export', 'ส่งออก')">
                    <button
                        type="button"
                        class="btn btn-outline-secondary"
                        :disabled="visibleRows.length === 0"
                        @click="exportCsv"
                    >
                        {{ L("Export CSV", "ส่งออก CSV") }}
                    </button>
                    <button
                        type="button"
                        class="btn btn-outline-secondary"
                        :disabled="visibleRows.length === 0 || xlsxExporting"
                        @click="exportXlsx"
                    >
                        <span
                            v-if="xlsxExporting"
                            class="spinner-border spinner-border-sm me-1"
                            role="status"
                            aria-hidden="true"
                        ></span>
                        {{ L("Export Excel", "ส่งออก Excel") }}
                    </button>
                </div>
            </div>
        </div>

        <!-- Empty state -->
        <div v-if="visibleRows.length === 0" class="shadow-box big-padding text-center text-secondary">
            {{ rows.length === 0 && !isFiltered ? L("No monitors yet. Add a device to start monitoring.", "ยังไม่มีมอนิเตอร์ เพิ่มอุปกรณ์เพื่อเริ่มตรวจสอบ") : L("No device matches the filters. Try clearing them.", "ไม่พบอุปกรณ์ที่ตรงกับตัวกรอง ลองล้างตัวกรอง") }}
        </div>

        <!-- Tiles -->
        <div v-else-if="f.view === 'tiles'" class="tile-grid" :class="{ compact: f.density === 'compact' }">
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
                        <div class="tile-name" :title="r.name">{{ r.displayName }}</div>
                        <div class="tile-ip">{{ r.host || "-" }}</div>
                    </div>
                    <Uptime :monitor="r.monitor" type="24" :pill="true" />
                </div>
                <div class="tile-meta">
                    <span :class="'text-' + r.color">{{ r.statusText }}</span>
                    <span v-if="r.statusKey === 'down' && r.downFor" class="text-secondary">· {{ r.downFor }}</span>
                    <span v-else-if="r.ping != null" class="text-secondary">· {{ r.ping }} ms</span>
                    <span v-if="flapOf(r.id)" class="badge bg-warning text-dark flap" :title="flapTitle(r.id)">⚡{{ flapOf(r.id) }}/h</span>
                    <span v-if="ackOf(r.id)" class="badge ack-chip" :title="ackTitle(r.id)">🔕 {{ ackOf(r.id).ackedBy }}</span>
                    <span v-if="r.groupName" class="group-chip ms-auto" :title="r.groupName">{{ r.groupName }}</span>
                </div>
                <div class="tile-bar"><HeartbeatBar size="small" :monitor-id="r.id" /></div>
                <div v-if="r.tags.length" class="tile-tags">
                    <Tag v-for="tag in r.tags" :key="tag.id ?? tag.name" :item="tag" size="sm" />
                </div>
            </div>
        </div>

        <!-- Table -->
        <template v-else>
            <div v-if="selectedRows.length" class="shadow-box big-padding mb-2 bulk-bar">
                <span class="fw-semibold">{{ L(`${selectedRows.length} selected`, `เลือกแล้ว ${selectedRows.length} รายการ`) }}</span>
                <button type="button" class="btn btn-sm btn-outline-secondary" :disabled="bulkBusy || pausable.length === 0" @click="bulkPauseResume(true)">
                    {{ L("Pause monitoring", "หยุดตรวจสอบชั่วคราว") }} ({{ pausable.length }})
                </button>
                <button type="button" class="btn btn-sm btn-outline-secondary" :disabled="bulkBusy || resumable.length === 0" @click="bulkPauseResume(false)">
                    {{ L("Resume monitoring", "เริ่มตรวจสอบต่อ") }} ({{ resumable.length }})
                </button>
                <button type="button" class="btn btn-sm btn-primary" :disabled="bulkBusy" @click="openBulk(selectedRows.map((r) => r.id))">
                    {{ L("Edit settings…", "แก้ไขการตั้งค่า…") }}
                </button>
                <span v-if="bulkBusy" class="text-secondary small">{{ bulkProgress }}</span>
                <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" :disabled="bulkBusy" @click="selected = {}">
                    {{ L("Clear selection", "ล้างการเลือก") }}
                </button>
            </div>
            <div class="shadow-box table-shadow-box table-wrapper">
                <table class="table table-borderless table-hover align-middle" :class="{ 'table-sm': f.density === 'compact' }">
                    <thead>
                        <tr>
                            <th class="sel-col">
                                <input
                                    type="checkbox"
                                    class="form-check-input"
                                    :checked="allVisibleSelected"
                                    :indeterminate.prop="someVisibleSelected && !allVisibleSelected"
                                    :aria-label="L('Select all', 'เลือกทั้งหมด')"
                                    @change="toggleAll($event.target.checked)"
                                />
                            </th>
                            <th
                                v-for="c in columns"
                                :key="c.key"
                                :class="[c.cls, { sortable: !!c.sort }]"
                                :aria-sort="c.sort && f.sort === c.sort ? (f.dir === 'desc' ? 'descending' : 'ascending') : null"
                                @click="c.sort && setSort(c.sort)"
                            >
                                {{ c.label }}<span v-if="c.sort && f.sort === c.sort" class="sort-arrow">{{ f.dir === "desc" ? "▼" : "▲" }}</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="r in visibleRows" :key="r.id" class="clickable" :class="{ selected: selected[r.id] }" @click="openSwitch(r.id)">
                            <td class="sel-col" @click.stop>
                                <input
                                    type="checkbox"
                                    class="form-check-input"
                                    :checked="!!selected[r.id]"
                                    :aria-label="r.name"
                                    @change="toggleOne(r.id, $event.target.checked)"
                                />
                            </td>
                            <td class="text-nowrap">
                                <span class="led me-2" :class="'led-' + r.color"></span>
                                <span :class="'text-' + r.color">{{ r.statusText }}</span>
                                <span v-if="r.statusKey === 'down' && r.downFor" class="text-secondary"> · {{ r.downFor }}</span>
                                <span v-if="flapOf(r.id)" class="badge bg-warning text-dark flap ms-1" :title="flapTitle(r.id)">⚡{{ flapOf(r.id) }}/h</span>
                                <span v-if="ackOf(r.id)" class="badge ack-chip ms-1" :title="ackTitle(r.id)">🔕 {{ ackOf(r.id).ackedBy }}</span>
                            </td>
                            <td :title="r.name">{{ r.displayName }}</td>
                            <td class="mono">{{ r.host || "-" }}</td>
                            <td>{{ r.groupName || "—" }}</td>
                            <td>
                                <Tag v-for="tag in r.tags" :key="tag.id ?? tag.name" :item="tag" size="sm" />
                            </td>
                            <td><Uptime :monitor="r.monitor" type="24" :pill="true" /></td>
                            <td>{{ r.ping != null ? r.ping + " ms" : "—" }}</td>
                            <td class="bar-col"><HeartbeatBar size="small" :monitor-id="r.id" /></td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </template>
    </div>
</template>

<script>
import Tag from "../components/Tag.vue";
import HeartbeatBar from "../components/HeartbeatBar.vue";
import Uptime from "../components/Uptime.vue";
import NetworkBulkEdit from "../components/NetworkBulkEdit.vue";
import { h } from "vue";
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
const OUTAGE_RATIO = 0.5; // >= 50% of active devices down at once => likely monitoring-side / uplink failure
const OUTAGE_MIN_DEVICES = 5; // never flag tiny scopes
const FLAP_WINDOW_MS = 60 * 60 * 1000;
const FLAP_MIN = 4; // UP<->DOWN transitions inside the window to count as unstable
const ALERT_LIMIT = 12;
const NOW_TICK_MS = 10000;
const DENSITY_KEY = "networkDashboardDensity";
const SORT_KEYS = [ "status", "name", "ip", "group", "uptime", "latency" ];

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

/**
 * Remove a trailing "(192.168.x.x)" from a device name (the IP is shown on its own line).
 * @param {string} name device name
 * @returns {string} name without the trailing IP
 */
function stripIp(name) {
    return String(name).replace(/\s*[([]\s*\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\s*[)\]]\s*$/, "").trim();
}

/**
 * Drop redundant singular/plural duplicates ("switch" + "switches"), keeping the shorter name. Tags with a value are never dropped.
 * @param {object[]} tags monitor tags
 * @returns {object[]} tags without near-duplicates
 */
function dedupeTags(tags) {
    const list = (tags || []).filter((t) => t && t.name);
    const stem = (t) => String(t.name).toLowerCase().replace(/(es|s)$/, "");
    const best = new Map();
    for (const t of list) {
        if (t.value) {
            continue;
        }
        const k = stem(t);
        const cur = best.get(k);
        if (!cur || String(t.name).length < String(cur.name).length) {
            best.set(k, t);
        }
    }
    return list.filter((t) => t.value || best.get(stem(t)) === t);
}

/**
 * One CSV cell: quoting + neutralise spreadsheet formula injection.
 * @param {*} v value
 * @returns {string} escaped cell
 */
function csvCell(v) {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) {
        s = "'" + s;
    }
    return /[",\r\n]/.test(s) ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s;
}

/**
 * SVG path for a sparkline in a 100 x 24 box (null values break the line).
 * @param {(number|null)[]} series values
 * @param {number} [min] fixed lower bound
 * @param {number} [max] fixed upper bound
 * @returns {string} path "d" ("" when fewer than 2 points)
 */
function sparkPath(series, min, max) {
    const vals = series.filter((v) => v != null);
    if (vals.length < 2) {
        return "";
    }
    const lo = min != null ? min : Math.min(...vals);
    const hi = max != null ? max : Math.max(...vals);
    const n = Math.max(series.length - 1, 1);
    let d = "";
    let pen = false;
    series.forEach((v, i) => {
        if (v == null) {
            pen = false;
            return;
        }
        const y = hi === lo ? 12 : 22 - ((v - lo) / (hi - lo)) * 20;
        d += (pen ? "L" : "M") + ((i / n) * 100).toFixed(1) + " " + y.toFixed(1) + " ";
        pen = true;
    });
    return d.trim();
}

/**
 * Difference between the average of the second half and the first half of a series.
 * @param {(number|null)[]} series values
 * @returns {number|null} delta (null when a half has no data)
 */
function halfDelta(series) {
    const mid = Math.floor(series.length / 2);
    const avg = (arr) => {
        const v = arr.filter((x) => x != null);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const a = avg(series.slice(0, mid));
    const b = avg(series.slice(mid));
    return a == null || b == null ? null : b - a;
}

/**
 * Small "i" explanation bubble: opens on hover / focus / click (click pins it; click outside or Esc closes).
 * Rendered with h() so no template compiler is needed; its CSS is the non-scoped <style> block at the bottom.
 */
const InfoTip = {
    props: {
        title: { type: String, default: "" },
        text: { type: String, default: "" },
        label: { type: String, default: "Info" },
    },
    data() {
        return { pinned: false, hover: false };
    },
    computed: {
        open() {
            return this.pinned || this.hover;
        },
    },
    watch: {
        pinned(v) {
            if (v) {
                document.addEventListener("click", this.onDocClick, true);
                document.addEventListener("keydown", this.onKey);
            } else {
                this.unbind();
            }
        },
    },
    beforeUnmount() {
        this.unbind();
    },
    methods: {
        unbind() {
            document.removeEventListener("click", this.onDocClick, true);
            document.removeEventListener("keydown", this.onKey);
        },
        onDocClick(e) {
            if (this.$el && !this.$el.contains(e.target)) {
                this.pinned = false;
            }
        },
        onKey(e) {
            if (e.key === "Escape") {
                this.pinned = false;
                this.hover = false;
            }
        },
    },
    render() {
        return h("span", { class: "nd-info", onMouseenter: () => (this.hover = true), onMouseleave: () => (this.hover = false) }, [
            h("button", {
                type: "button",
                class: "nd-info-btn",
                "aria-label": this.label,
                "aria-expanded": String(this.open),
                onFocus: () => (this.hover = true),
                onBlur: () => (this.hover = false),
                onClick: (e) => {
                    e.stopPropagation();
                    this.pinned = !this.pinned;
                },
            }, "i"),
            this.open
                ? h("div", { class: "nd-info-pop", role: "tooltip" }, [
                    this.title ? h("strong", { class: "d-block mb-1" }, this.title) : null,
                    h("div", { style: "white-space: pre-line" }, this.text),
                ])
                : null,
        ]);
    },
};

export default {
    components: { Tag, HeartbeatBar, Uptime, NetworkBulkEdit, InfoTip },

    data() {
        return {
            f: this.parseQuery(this.$route.query),
            colors: COLORS,
            showBulk: false,
            trend: { buckets: [], max: 1, start: 0, end: 0 },
            timers: [],
            now: Date.now(),
            gone: false,
            breakdownMode: "tag",
            outageExpanded: false,
            alertsExpanded: false,
            alertLimit: ALERT_LIMIT,
            selected: {},
            bulkIds: null,
            acks: {},
            acksAvailable: false,
            ackHandler: null,
            alertFilter: "all",
            bulkBusy: false,
            bulkProgress: "",
            insight: { flap: {}, events: 0, mttrMs: null, resolvedN: 0 },
            xlsxExporting: false,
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

        /** Status names (Pending = check failed, still retrying, not yet counted as down) */
        statusLabels() {
            return {
                up: this.$t("Up"),
                down: this.$t("Down"),
                pending: this.L("Pending (retrying)", "รอยืนยัน (ตรวจซ้ำ)"),
                maintenance: this.$t("Maintenance"),
                unknown: this.$t("Unknown"),
                paused: this.$t("pauseDashboardHome"),
            };
        },

        kpis() {
            return [ "up", "down", "pending", "maintenance", "unknown", "paused" ].map((key) => ({
                key,
                label: this.statusLabels[key],
                count: this.counts[key],
                color: BS_COLOR[key],
            }));
        },

        availabilityText() {
            const active = this.rows.length - this.counts.paused;
            return active > 0 ? Math.round((this.counts.up / active) * 100) + "%" : "—";
        },

        /** One-sentence health summary shown at the top of the KPI card */
        headline() {
            const c = this.counts;
            const act = this.activeCount;
            if (this.rows.length === 0) {
                return { tone: "idle", led: "secondary", text: this.L("No devices in this view", "ไม่มีอุปกรณ์ในมุมมองนี้") };
            }
            if (act === 0) {
                return { tone: "idle", led: "secondary", text: this.L("All devices in this view are paused, nothing is being monitored", "อุปกรณ์ทั้งหมดในมุมมองนี้ถูกหยุดชั่วคราว ไม่มีการตรวจสอบ") };
            }
            const flapN = Object.keys(this.insight.flap).length;
            if (c.down > 0) {
                let worst = null;
                for (const r of this.rows) {
                    if (r.statusKey === "down" && (!worst || r.downMins > worst.downMins)) {
                        worst = r;
                    }
                }
                let text = this.L(`${c.down} of ${act} devices are down`, `ล่ม ${c.down} จาก ${act} อุปกรณ์`);
                if (worst && worst.downFor) {
                    text += this.L(` · longest: ${worst.displayName} (${worst.downFor})`, ` · นานสุด: ${worst.displayName} (${worst.downFor})`);
                }
                return { tone: "bad", led: "danger", text };
            }
            const parts = [];
            if (c.pending > 0) {
                parts.push(this.L(`${c.pending} retrying a failed check`, `${c.pending} อุปกรณ์กำลังตรวจซ้ำหลังพบความผิดปกติ`));
            }
            if (flapN > 0) {
                parts.push(this.L(`${flapN} flapping between up and down in the last hour`, `${flapN} อุปกรณ์สลับขึ้น-ลงบ่อยใน 1 ชม.ที่ผ่านมา`));
            }
            if (parts.length) {
                return { tone: "warn", led: "warning", text: this.L("Worth checking: ", "ควรตรวจดู: ") + parts.join(" · ") };
            }
            return {
                tone: "ok",
                led: "primary",
                text: this.L(`All normal · ${c.up} of ${act} devices online`, `ปกติทั้งหมด · ออนไลน์ ${c.up} จาก ${act} อุปกรณ์`),
            };
        },

        /** Histogram of the current ping of online devices */
        latencyBuckets() {
            const edges = [ 10, 50, 100, 200 ];
            const labels = [ "< 10", "10–50", "50–100", "100–200", "≥ 200" ];
            const colors = [ COLORS.up, COLORS.up, COLORS.up, COLORS.pending, COLORS.down ];
            const n = [ 0, 0, 0, 0, 0 ];
            for (const r of this.rows) {
                if (r.statusKey === "up" && r.ping != null) {
                    const i = edges.findIndex((e) => r.ping < e);
                    n[i === -1 ? edges.length : i]++;
                }
            }
            const max = Math.max(1, ...n);
            return labels.map((label, i) => ({ label, n: n[i], pct: (n[i] / max) * 100, color: colors[i] }));
        },

        latencyTotal() {
            return this.latencyBuckets.reduce((a, b) => a + b.n, 0);
        },

        /** Top 5 slowest online devices */
        slowest() {
            const list = this.rows
                .filter((r) => r.statusKey === "up" && r.ping != null)
                .sort((a, b) => b.ping - a.ping || natural(a.name, b.name))
                .slice(0, 5);
            const max = list.length ? Math.max(list[0].ping, 1) : 1;
            return list.map((r) => ({
                id: r.id,
                name: r.name,
                displayName: r.displayName,
                ping: r.ping,
                pct: Math.max(4, (r.ping / max) * 100),
                color: r.ping >= 200 ? COLORS.down : r.ping >= 100 ? COLORS.pending : COLORS.up,
            }));
        },

        /** Top 5 devices with the lowest 24 h uptime (only those below 99.99%) */
        leastReliable() {
            return this.rows
                .filter((r) => r.statusKey !== "paused" && r.uptime != null && r.uptime < 0.9999)
                .sort((a, b) => a.uptime - b.uptime || natural(a.name, b.name))
                .slice(0, 5)
                .map((r) => ({
                    id: r.id,
                    name: r.name,
                    displayName: r.displayName,
                    flap: this.flapOf(r.id),
                    text: (r.uptime * 100).toFixed(r.uptime >= 0.995 ? 2 : 1) + "%",
                    cls: r.uptime < 0.95 ? "text-danger" : "text-warning",
                }));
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
            const labels = this.statusLabels;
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
                    title: `${time} ↑${bk.up} ↓${bk.down} ⚠${bk.pending} 🔧${bk.maintenance}`,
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
            if (this.f.dir === "desc") {
                q.r = "desc";
            }
            if (this.f.view !== "tiles") {
                q.v = this.f.view;
            }
            if (this.f.density === "compact") {
                q.d = "compact";
            }
            return q;
        },

        scopeKey() {
            return this.rows.map((r) => r.id).join(",");
        },

        activeCount() {
            return this.rows.length - this.counts.paused;
        },

        downPct() {
            return this.activeCount > 0 ? Math.round((this.counts.down / this.activeCount) * 100) : 0;
        },

        massOutage() {
            return this.activeCount >= OUTAGE_MIN_DEVICES && this.counts.down / this.activeCount >= OUTAGE_RATIO;
        },

        alertsCollapsed() {
            return this.massOutage && !this.outageExpanded;
        },

        /** Down first (longest outage first), then pending */
        alerts() {
            const list = this.rows.filter((r) => r.statusKey === "down" || r.statusKey === "pending");
            return list.sort((a, b) => (a.statusKey === b.statusKey ? 0 : a.statusKey === "down" ? -1 : 1) || (this.ackOf(a.id) ? 1 : 0) - (this.ackOf(b.id) ? 1 : 0) || b.downMins - a.downMins || natural(a.name, b.name));
        },

        /** Devices (in the current filter scope) with a Telegram acknowledgement, newest first */
        ackedRows() {
            return this.rows
                .filter((r) => this.ackOf(r.id))
                .sort((a, b) => Date.parse(this.ackOf(b.id).ackedAt) - Date.parse(this.ackOf(a.id).ackedAt));
        },

        alertsView() {
            if (this.alertFilter === "acked") {
                return this.ackedRows;
            }
            return this.alertFilter === "unacked" ? this.alerts.filter((r) => !this.ackOf(r.id)) : this.alerts;
        },

        /** Texts of the "i" bubbles */
        info() {
            const L = (en, th) => this.L(en, th);
            return {
                status: {
                    title: L("Device status", "สถานะอุปกรณ์"),
                    text: L(
                        "Number of devices per status for the current group / tag / search filter (group monitors are not counted).\nPending = a check failed and is being retried, so the device is not counted as down yet.\nClick a status to show only those devices in the list below; click again to clear.",
                        "จำนวนอุปกรณ์ในแต่ละสถานะ ตามตัวกรองกลุ่ม/แท็ก/คำค้นที่เลือก (ไม่นับมอนิเตอร์ประเภท group)\nรอยืนยัน = ตรวจพบความผิดปกติและกำลังตรวจซ้ำ ยังไม่นับว่าล่ม\nคลิกที่สถานะเพื่อแสดงเฉพาะอุปกรณ์นั้นในรายการด้านล่าง คลิกซ้ำเพื่อล้าง"
                    ),
                },
                latency: {
                    title: L("Latency distribution", "การกระจายของความหน่วง"),
                    text: L(
                        "Number of online devices per ping range, using the latest ping of each device.\nMost devices should be in the green bars; amber = 100-200 ms, red = 200 ms or more.",
                        "จำนวนอุปกรณ์ออนไลน์ในแต่ละช่วง ping โดยใช้ค่า ping ล่าสุดของแต่ละอุปกรณ์\nส่วนใหญ่ควรอยู่ในแท่งสีเขียว สีเหลือง = 100-200 ms สีแดง = ตั้งแต่ 200 ms ขึ้นไป"
                    ),
                },
                slowest: {
                    title: L("Highest latency", "อุปกรณ์ที่ตอบสนองช้าที่สุด"),
                    text: L(
                        "The 5 online devices with the highest latest ping. Click a row to open the device.",
                        "อุปกรณ์ออนไลน์ 5 อันดับแรกที่มี ping ล่าสุดสูงสุด คลิกแถวเพื่อเปิดดูอุปกรณ์"
                    ),
                },
                reliable: {
                    title: L("Lowest uptime (24 h)", "Uptime ต่ำสุด (24 ชม.)"),
                    text: L(
                        "The 5 devices with the lowest uptime over the last 24 hours (only those below 99.99%). Click a row to open the device.\n⚡ = switched between UP and DOWN several times in the last hour.",
                        "อุปกรณ์ 5 อันดับแรกที่มี uptime ต่ำสุดใน 24 ชม.ที่ผ่านมา (เฉพาะที่ต่ำกว่า 99.99%) คลิกแถวเพื่อเปิดดูอุปกรณ์\n⚡ = สลับระหว่าง UP กับ DOWN หลายครั้งใน 1 ชม.ที่ผ่านมา"
                    ),
                },
                trend: {
                    title: L("Devices by status over time", "จำนวนอุปกรณ์ตามสถานะย้อนหลัง"),
                    text: L(
                        "How many devices were in each status over the last 2 hours (40 bars, 3 minutes each). The top of the chart equals the number of devices in the current view.\nBuilt from the heartbeats already loaded in the browser, with no extra database query. Hover a bar for the numbers.",
                        "จำนวนอุปกรณ์ในแต่ละสถานะย้อนหลัง 2 ชม. (40 แท่ง แท่งละ 3 นาที) ขอบบนของกราฟเท่ากับจำนวนอุปกรณ์ในมุมมองปัจจุบัน\nคำนวณจากประวัติ heartbeat ที่เบราว์เซอร์โหลดไว้แล้ว ไม่ได้ดึงข้อมูลจากฐานข้อมูลเพิ่ม เลื่อนเมาส์บนแท่งเพื่อดูตัวเลข"
                    ),
                },
                breakdown: {
                    title: L("By site / tag / group", "ภาพรวมตามไซต์ / แท็ก / กลุ่ม"),
                    text: L(
                        "Per tag (used as site) or per group. The number is down / total.\nA device with several tags is counted under each tag. Click a row to filter the list.",
                        "แยกตามแท็ก (ใช้เป็นไซต์) หรือกลุ่ม ตัวเลขคือ ล่ม/ทั้งหมด\nอุปกรณ์ที่มีหลายแท็กถูกนับทุกแท็ก คลิกแถวเพื่อกรองรายการ"
                    ),
                },
                alerts: {
                    title: L("Active alerts", "การแจ้งเตือนที่กำลังเกิดขึ้น"),
                    text: L(
                        "Devices that are down or retrying a failed check, unacknowledged first, then the longest outage.\nAcknowledged = the Acknowledge button was pressed in Telegram (valid 7 days, or until the device is UP again). Cancel it in Telegram; the status here follows automatically.\nDuring a wide-scale outage the individual rows are hidden until you show them.",
                        "อุปกรณ์ที่ล่มหรือกำลังตรวจซ้ำ เรียงที่ยังไม่รับทราบก่อน แล้วล่มนานสุด\nรับทราบ = กดปุ่มรับทราบใน Telegram (มีอายุ 7 วัน หรือจนอุปกรณ์กลับมา UP) ยกเลิกได้ใน Telegram และสถานะที่นี่จะเปลี่ยนตามอัตโนมัติ\nถ้าล่มพร้อมกันเป็นวงกว้าง รายตัวจะถูกซ่อนจนกดแสดง"
                    ),
                },
                filters: {
                    title: L("Filters and view", "ตัวกรองและมุมมอง"),
                    text: L(
                        "Filter the device list below by group, tag, search (name or IP), status and sort order.\nThe filters live in the URL so the link can be shared; the density is remembered in this browser.",
                        "กรองรายการอุปกรณ์ด้านล่างตามกลุ่ม แท็ก คำค้น (ชื่อหรือ IP) สถานะ และการเรียง\nค่าตัวกรองอยู่ใน URL จึงแชร์ลิงก์ได้ ส่วนความหนาแน่นจะถูกจำไว้ในเบราว์เซอร์"
                    ),
                },
            };
        },

        shownAlerts() {
            return this.alertsExpanded ? this.alertsView : this.alertsView.slice(0, ALERT_LIMIT);
        },

        unackedCount() {
            return this.alerts.filter((r) => !this.ackOf(r.id)).length;
        },

        /** Newest heartbeat over ALL active devices (global freshness, independent of filters) */
        lastBeatAt() {
            let max = null;
            for (const m of this.devices) {
                if (!m.active) {
                    continue;
                }
                const b = this.$root.lastHeartbeatList[m.id];
                const t = b ? parseBeatTime(b.time) : NaN;
                if (!Number.isNaN(t) && (max === null || t > max)) {
                    max = t;
                }
            }
            return max;
        },

        staleLimitMs() {
            let maxInterval = 60;
            for (const m of this.devices) {
                if (m.active && m.interval > maxInterval) {
                    maxInterval = m.interval;
                }
            }
            return Math.max(120000, 3000 * maxInterval);
        },

        liveState() {
            const sock = this.$root.socket;
            const fmt = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
            if (sock && !sock.connected && !sock.firstConnect) {
                return {
                    key: "offline",
                    led: "danger",
                    label: this.L("Server disconnected", "ขาดการเชื่อมต่อกับเซิร์ฟเวอร์"),
                    title: "",
                    detail: this.L(
                        "Lost connection to the Kuma server. The data below has stopped updating and may be out of date.",
                        "ขาดการเชื่อมต่อกับเซิร์ฟเวอร์ Kuma ข้อมูลด้านล่างหยุดอัปเดตและอาจไม่ตรงกับสถานะจริง"
                    ),
                };
            }
            const last = this.lastBeatAt;
            if (last != null && this.now - last > this.staleLimitMs) {
                const age = this.fmtMins(Math.floor((this.now - last) / 60000));
                return {
                    key: "stale",
                    led: "warning",
                    label: this.L("Data not updating", "ข้อมูลไม่อัปเดต") + " · " + age,
                    title: "",
                    detail: this.L(
                        `No new heartbeat for ${age}. The monitoring server may have stalled, so do not rely on the figures below.`,
                        `ไม่มี heartbeat ใหม่เข้ามานาน ${age} เซิร์ฟเวอร์มอนิเตอร์อาจหยุดทำงาน จึงไม่ควรใช้ตัวเลขด้านล่างเป็นข้อมูลตัดสินใจ`
                    ),
                };
            }
            return {
                key: "live",
                led: "primary",
                label: last != null ? this.L("Live", "ข้อมูลสด") + " · " + fmt(last) : "Live",
                title: this.L("Time of the latest heartbeat received", "เวลาของ heartbeat ล่าสุดที่ได้รับ"),
                detail: "",
            };
        },

        /** Per-tag breakdown (a device with several tags is counted under each of them) */
        byTag() {
            const map = new Map();
            for (const r of this.rows) {
                const names = [ ...new Set((r.monitor.tags || []).map((t) => t && t.name).filter(Boolean)) ];
                for (const k of names.length ? names : [ "" ]) {
                    if (!map.has(k)) {
                        map.set(k, { up: 0, down: 0, pending: 0, maintenance: 0, unknown: 0, paused: 0 });
                    }
                    map.get(k)[r.statusKey]++;
                }
            }
            const arr = [];
            for (const [ tagName, c ] of map) {
                const total = Object.values(c).reduce((a, b) => a + b, 0);
                arr.push({
                    key: "t:" + tagName,
                    tagName,
                    name: tagName === "" ? this.L("No tag", "ไม่มีแท็ก") : tagName,
                    total,
                    down: c.down,
                    segs: this.makeSegs(c, total),
                });
            }
            return arr.sort((a, b) => b.down - a.down || natural(a.name, b.name));
        },

        bdMode() {
            return this.hasGroups ? this.breakdownMode : "tag";
        },

        breakdownRows() {
            return this.bdMode === "group" ? this.byGroup.map((g) => ({ ...g, key: "g:" + (g.id === "" ? "none" : g.id) })) : this.byTag;
        },

        availSeries() {
            return this.trend.buckets.map((b) => {
                const t = b.up + b.down + b.pending + b.maintenance;
                return t > 0 ? (b.up / t) * 100 : null;
            });
        },

        pingSeries() {
            return this.trend.buckets.map((b) => (b.pingN > 0 ? b.pingSum / b.pingN : null));
        },

        avgPing() {
            let sum = 0;
            let n = 0;
            for (const r of this.rows) {
                if (r.statusKey === "up" && r.ping != null) {
                    sum += r.ping;
                    n++;
                }
            }
            return n > 0 ? sum / n : null;
        },

        insightCards() {
            const vs = this.L(" vs previous hour", " เทียบกับ 1 ชม. ก่อนหน้า");
            const delta = (d, unit, goodWhenUp) => {
                if (d == null) {
                    return { text: "—", cls: "text-secondary" };
                }
                const flat = Math.abs(d) < 0.05;
                return {
                    text: (flat ? "▬ " : d > 0 ? "▲ " : "▼ ") + Math.abs(d).toFixed(1) + unit + vs,
                    cls: flat ? "text-secondary" : d > 0 === goodWhenUp ? "text-primary" : "text-danger",
                };
            };
            const a = delta(halfDelta(this.availSeries), " pp", true);
            const p = delta(halfDelta(this.pingSeries), " ms", false);
            const ap = this.avgPing;
            const ins = this.insight;
            const flapCount = Object.keys(ins.flap).length;
            return [
                {
                    key: "avail",
                    help: this.L(
                        "Online devices ÷ devices that are not paused.\nThe small graph shows the last 2 hours. The line below compares the last hour with the previous hour (pp = percentage points).",
                        "อุปกรณ์ที่ออนไลน์ ÷ อุปกรณ์ที่ไม่ได้หยุดชั่วคราว\nกราฟเล็กแสดง 2 ชม.ที่ผ่านมา บรรทัดล่างเทียบชั่วโมงล่าสุดกับชั่วโมงก่อนหน้า (pp = percentage points)"
                    ),
                    title: this.L("Availability", "ความพร้อมใช้งาน"),
                    value: this.availabilityText,
                    unit: "",
                    spark: sparkPath(this.availSeries, 0, 100),
                    sub: a.text,
                    subClass: a.cls,
                },
                {
                    key: "latency",
                    help: this.L(
                        "Average ping of the devices that are online right now.\nThe arrow compares the last hour with the previous hour; red = slower.",
                        "ค่าเฉลี่ย ping ของอุปกรณ์ที่ออนไลน์อยู่ตอนนี้\nลูกศรเทียบชั่วโมงล่าสุดกับชั่วโมงก่อนหน้า สีแดง = ช้าลง"
                    ),
                    title: this.L("Avg latency", "ความหน่วงเฉลี่ย"),
                    value: ap == null ? "—" : ap < 10 ? ap.toFixed(1) : String(Math.round(ap)),
                    unit: ap == null ? "" : "ms",
                    spark: sparkPath(this.pingSeries),
                    sub: p.text,
                    subClass: p.cls,
                },
                {
                    key: "mttr",
                    help: this.L(
                        "Mean Time To Recover: average time from going down to coming back.\nBuilt from the heartbeats loaded in the browser (about 100 per device) and only counts incidents whose start was seen, so it is not a real SLA figure.",
                        "Mean Time To Recover: เวลาเฉลี่ยตั้งแต่ล่มจนกลับมา\nคำนวณจากประวัติ heartbeat ที่โหลดในเบราว์เซอร์ (ราว 100 ครั้งต่ออุปกรณ์) นับเฉพาะเหตุการณ์ที่เห็นจุดเริ่มต้น จึงไม่ใช่ค่า SLA จริง"
                    ),
                    title: this.L("Avg recovery time (MTTR)", "เวลากู้คืนเฉลี่ย (MTTR)"),
                    value: ins.mttrMs == null ? "—" : this.fmtMins(Math.floor(ins.mttrMs / 60000)),
                    unit: "",
                    spark: "",
                    sub: ins.resolvedN > 0
                        ? this.L(`from ${ins.resolvedN} recovered outages (loaded history)`, `จากเหตุการณ์ล่มที่กลับมาปกติ ${ins.resolvedN} ครั้ง (ประวัติที่โหลดไว้)`)
                        : this.L("No recovered outage in the loaded history", "ยังไม่พบเหตุการณ์ล่มที่กลับมาปกติในประวัติที่โหลดไว้"),
                    subClass: "text-secondary",
                },
                {
                    key: "events",
                    help: this.L(
                        "Number of times a device switched between UP and DOWN in the last hour.\nA device that switches 4 or more times per hour is flapping (see the ⚡ badge).",
                        "จำนวนครั้งที่อุปกรณ์สลับระหว่าง UP กับ DOWN ใน 1 ชม.ที่ผ่านมา\nอุปกรณ์ที่สลับตั้งแต่ 4 ครั้งต่อชั่วโมงถือว่าสลับขึ้น-ลงบ่อย (ดูป้าย ⚡)"
                    ),
                    title: this.L("Up/down changes (1 h)", "จำนวนครั้งที่สถานะสลับ (1 ชม.)"),
                    value: String(ins.events),
                    unit: "",
                    spark: "",
                    sub: this.L(`${flapCount} flapping devices`, `${flapCount} อุปกรณ์สลับขึ้น-ลงบ่อย`),
                    subClass: flapCount > 0 ? "text-warning" : "text-secondary",
                },
            ];
        },

        columns() {
            return [
                { key: "status", label: this.L("Status", "สถานะ"), sort: "status" },
                { key: "name", label: this.L("Name", "ชื่อ"), sort: "name" },
                { key: "ip", label: "IP", sort: "ip" },
                { key: "group", label: this.L("Group", "กลุ่ม"), sort: "group" },
                { key: "tags", label: this.L("Tags", "แท็ก") },
                { key: "uptime", label: this.L("Uptime 24h", "Uptime 24 ชม."), sort: "uptime" },
                { key: "latency", label: this.L("Latency", "ความหน่วง"), sort: "latency" },
                { key: "history", label: this.L("Recent checks", "ผลตรวจล่าสุด"), cls: "bar-col" },
            ];
        },

        /** Selection only counts rows that are currently visible in the table (never act on hidden rows) */
        selectedRows() {
            return this.f.view === "table" ? this.visibleRows.filter((r) => this.selected[r.id]) : [];
        },

        allVisibleSelected() {
            return this.visibleRows.length > 0 && this.visibleRows.every((r) => this.selected[r.id]);
        },

        someVisibleSelected() {
            return this.visibleRows.some((r) => this.selected[r.id]);
        },

        pausable() {
            return this.selectedRows.filter((r) => r.statusKey !== "paused");
        },

        resumable() {
            return this.selectedRows.filter((r) => r.statusKey === "paused");
        },
    },

    watch: {
        f: {
            deep: true,
            handler() {
                this.saveDensity();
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

        // Re-sync the ack snapshot after a socket reconnect (pushes sent while offline were missed)
        "$root.socket.connected"(connected) {
            if (connected) {
                this.fetchAcks();
            }
        },
    },

    mounted() {
        this.refreshTrend();
        // Heartbeats may still be loading right after a page refresh
        this.timers.push(setTimeout(() => this.refreshTrend(), 2000));
        this.timers.push(setTimeout(() => this.refreshTrend(), 6000));
        this.timers.push(setInterval(() => this.refreshTrend(), 30000));
        this.timers.push(setInterval(() => {
            this.now = Date.now();
        }, NOW_TICK_MS));

        this.ackHandler = (payload) => {
            if (payload && typeof payload === "object") {
                this.acks = payload;
                this.acksAvailable = true;
            }
        };
        try {
            this.$root.getSocket().on("telegramAcks", this.ackHandler);
        } catch {
            // socket not ready: the fetch below / the reconnect watcher will sync later
        }
        this.fetchAcks();
        // safety net: if a server push is ever missed, the list heals within a minute
        this.timers.push(setInterval(() => this.fetchAcks(), 60000));
    },

    beforeUnmount() {
        this.gone = true;
        try {
            this.$root.getSocket().off("telegramAcks", this.ackHandler);
        } catch {
            // ignore
        }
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
                sort: SORT_KEYS.includes(q.o) ? q.o : "status",
                dir: q.r === "desc" ? "desc" : "asc",
                view: q.v === "table" ? "table" : "tiles",
                density: q.d === "compact" || q.d === "comfortable" ? q.d : this.loadDensity(),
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
            if (p.dir === "desc") {
                out.r = "desc";
            }
            if (p.view !== "tiles") {
                out.v = p.view;
            }
            if (p.density === "compact") {
                out.d = "compact";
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
            const dir = this.f.dir === "desc" ? -1 : 1;
            // null values always sort last, regardless of direction
            const num = (x, y) => (x == null || y == null ? (x == null) - (y == null) : (x - y) * dir);
            let c;
            switch (this.f.sort) {
                case "name":
                    c = natural(a.name, b.name) * dir;
                    break;
                case "ip":
                    c = (ipNum(a.host) - ipNum(b.host)) * dir;
                    break;
                case "group":
                    c = natural(a.groupName, b.groupName) * dir;
                    break;
                case "uptime":
                    c = num(a.uptime, b.uptime);
                    break;
                case "latency":
                    c = num(a.ping, b.ping);
                    break;
                default:
                    c = (STATUS_ORDER[a.statusKey] - STATUS_ORDER[b.statusKey]) * dir;
            }
            return c || natural(a.name, b.name);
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

            const statusText = this.statusLabels[statusKey];

            const parent = m.parent != null ? this.$root.monitorList[m.parent] : null;
            const host = m.hostname || hostFromUrl(m.url) || "";
            const groupName = parent ? parent.name : "";
            const tagNames = (m.tags || []).map((t) => t.name).join(" ");

            const di = statusKey === "down" ? this.downInfo(m.id) : null;

            return {
                id: m.id,
                monitor: m,
                name: m.name || "",
                displayName: stripIp(m.name || "") || m.name || "",
                tags: dedupeTags(m.tags),
                uptime: this.uptimeOf(m.id),
                host,
                parentId: m.parent != null ? m.parent : null,
                groupName,
                statusKey,
                statusText,
                color: BS_COLOR[statusKey],
                ping: beat && beat.ping != null ? beat.ping : null,
                downFor: di ? di.text : "",
                downMins: di ? di.mins : 0,
                search: `${m.name} ${host} ${groupName} ${tagNames}`.toLowerCase(),
            };
        },

        /**
         * How long a monitor has been down, from the locally loaded heartbeats.
         * @param {number} id monitor id
         * @returns {{text: string, mins: number}} text e.g. "3h 12m" ("≥" when the whole loaded history is DOWN)
         */
        downInfo(id) {
            const list = this.$root.heartbeatList[id];
            if (!list || list.length === 0) {
                return { text: "", mins: 0 };
            }
            let i = list.length - 1;
            while (i >= 0 && list[i].status === DOWN) {
                i--;
            }
            const sinceBeat = list[i + 1];
            const since = sinceBeat ? parseBeatTime(sinceBeat.time) : NaN;
            if (Number.isNaN(since)) {
                return { text: "", mins: 0 };
            }
            const mins = Math.max(0, Math.floor((Date.now() - since) / 60000));
            return { text: (i < 0 ? "≥ " : "") + this.fmtMins(mins), mins };
        },

        /**
         * Format minutes as "2d 16h" / "3h 12m" / "5m" (localised units).
         * @param {number} mins minutes
         * @returns {string} text
         */
        fmtMins(mins) {
            const u = { d: this.L("d", " วัน"), h: this.L("h", " ชม."), m: this.L("m", " นาที") };
            if (mins < 1) {
                return "<1" + u.m;
            }
            const d = Math.floor(mins / 1440);
            const h = Math.floor((mins % 1440) / 60);
            const m = mins % 60;
            if (d > 0) {
                return `${d}${u.d} ${h}${u.h}`;
            }
            return h > 0 ? `${h}${u.h} ${m}${u.m}` : `${m}${u.m}`;
        },

        /**
         * Latest 24 h uptime (0..1) of a monitor, null when not loaded yet.
         * @param {number} id monitor id
         * @returns {number|null} uptime ratio
         */
        uptimeOf(id) {
            const u = this.$root.uptimeList && this.$root.uptimeList[id + "_24"];
            return typeof u === "number" ? u : null;
        },

        /**
         * Rebuild the 2-hour status trend + latency series + incident / flapping stats from the heartbeats already in memory
         * (no extra server load). Not reactive on purpose: it runs every 30 s and when the filtered set changes.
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
                pingSum: 0,
                pingN: 0,
            }));
            const flapSince = end - FLAP_WINDOW_MS;
            const flap = {};
            let events = 0;
            let resolvedMs = 0;
            let resolvedN = 0;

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
                        if (last.ping != null) {
                            buckets[i].pingSum += last.ping;
                            buckets[i].pingN++;
                        }
                    } else if (last.status === DOWN) {
                        buckets[i].down++;
                    } else if (last.status === PENDING) {
                        buckets[i].pending++;
                    } else if (last.status === MAINTENANCE) {
                        buckets[i].maintenance++;
                    }
                }

                // UP<->DOWN transitions (PENDING / MAINTENANCE ignored): flapping + resolved incident durations.
                // An incident only counts when its start was observed (history must not begin inside the outage).
                let prev = null;
                let downStart = NaN;
                let n = 0;
                for (let k = 0; k < list.length; k++) {
                    const s = list[k].status;
                    if (s !== UP && s !== DOWN) {
                        continue;
                    }
                    const tk = times[k];
                    if (prev !== null && s !== prev) {
                        if (tk >= flapSince) {
                            n++;
                        }
                        if (s === DOWN) {
                            downStart = tk;
                        } else if (!Number.isNaN(downStart) && !Number.isNaN(tk) && tk >= downStart) {
                            resolvedMs += tk - downStart;
                            resolvedN++;
                            downStart = NaN;
                        }
                    }
                    prev = s;
                }
                events += n;
                if (n >= FLAP_MIN) {
                    flap[r.id] = n;
                }
            }

            const max = Math.max(1, ...buckets.map((b) => b.up + b.down + b.pending + b.maintenance));
            this.trend = { buckets, max, start, end };
            this.insight = { flap, events, mttrMs: resolvedN > 0 ? resolvedMs / resolvedN : null, resolvedN };
        },

        /**
         * Open the bulk-settings dialog for the whole filter (ids = null) or for a table selection.
         * @param {number[]|null} ids monitor ids, null = no restriction
         * @returns {void}
         */
        openBulk(ids) {
            this.bulkIds = ids && ids.length ? ids.slice() : null;
            this.showBulk = true;
        },

        /**
         * Load the Telegram acknowledge snapshot. A server without the API never answers: the timeout
         * leaves the feature hidden (acksAvailable stays false) instead of showing errors.
         * @returns {void}
         */
        fetchAcks() {
            let sock;
            try {
                sock = this.$root.getSocket();
            } catch {
                return;
            }
            sock.timeout(5000).emit("getTelegramAcks", (err, res) => {
                if (this.gone || err || !res || !res.ok) {
                    return;
                }
                this.acks = res.acks || {};
                this.acksAvailable = true;
            });
        },

        ackOf(id) {
            return this.acks[id] || null;
        },

        ackTitle(id) {
            const a = this.ackOf(id);
            if (!a) {
                return "";
            }
            const when = new Date(a.ackedAt).toLocaleString();
            const left = Date.parse(a.expiresAt) - Date.now();
            const tail = left > 0
                ? this.L(`expires in ${this.fmtMins(Math.floor(left / 60000))}`, `หมดอายุใน ${this.fmtMins(Math.floor(left / 60000))}`)
                : this.L("expired (cleanup pending)", "หมดอายุแล้ว (รอระบบเคลียร์)");
            return this.L(`Acknowledged via Telegram by ${a.ackedBy} at ${when} · ${tail}`, `รับทราบผ่าน Telegram โดย ${a.ackedBy} เมื่อ ${when} · ${tail}`);
        },

        /**
         * One-line acknowledge summary for the "acknowledged" list: who, when, time left.
         * @param {number} id monitor id
         * @returns {string} text
         */
        ackSummary(id) {
            const a = this.ackOf(id);
            if (!a) {
                return "";
            }
            const when = new Date(a.ackedAt).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
            const left = Date.parse(a.expiresAt) - Date.now();
            const tail = left > 0
                ? this.L(`${this.fmtMins(Math.floor(left / 60000))} left`, `เหลือ ${this.fmtMins(Math.floor(left / 60000))}`)
                : this.L("expired", "หมดอายุ");
            return `🔕 ${a.ackedBy} · ${when} · ${tail}`;
        },

        flapOf(id) {
            return this.insight.flap[id] || 0;
        },

        flapTitle(id) {
            return this.L(
                `Flapping: switched between UP and DOWN ${this.flapOf(id)} times in the last hour`,
                `สลับขึ้น-ลงบ่อย: สถานะสลับระหว่าง UP กับ DOWN ${this.flapOf(id)} ครั้งใน 1 ชม.ที่ผ่านมา`
            );
        },

        makeSegs(c, total) {
            const order = [ "down", "pending", "maintenance", "unknown", "paused", "up" ];
            const labels = this.statusLabels;
            return order.filter((k) => c[k] > 0).map((k) => ({ key: k, color: COLORS[k], count: c[k], label: labels[k], pct: (c[k] / total) * 100 }));
        },

        pickBreakdown(g) {
            if (this.bdMode === "group") {
                if (g.id !== "") {
                    this.f.group = g.id;
                }
            } else if (g.tagName) {
                this.f.tag = g.tagName;
            }
        },

        setSort(key) {
            if (this.f.sort === key) {
                this.f.dir = this.f.dir === "desc" ? "asc" : "desc";
            } else {
                this.f.sort = key;
                this.f.dir = "asc";
            }
        },

        loadDensity() {
            try {
                return localStorage.getItem(DENSITY_KEY) === "compact" ? "compact" : "comfortable";
            } catch {
                return "comfortable";
            }
        },

        saveDensity() {
            try {
                localStorage.setItem(DENSITY_KEY, this.f.density);
            } catch {
                // storage unavailable (private mode / quota): density just is not remembered
            }
        },

        toggleOne(id, checked) {
            if (checked) {
                this.selected[id] = true;
            } else {
                delete this.selected[id];
            }
        },

        toggleAll(checked) {
            for (const r of this.visibleRows) {
                this.toggleOne(r.id, checked);
            }
        },

        /**
         * socket.emit(event, id) as a promise that always resolves (10 s timeout, never throws).
         * @param {string} event socket event
         * @param {number} id monitor id
         * @returns {Promise<object>} server response or {ok:false}
         */
        emitAsync(event, id) {
            return new Promise((resolve) => {
                let done = false;
                const finish = (res) => {
                    if (!done) {
                        done = true;
                        clearTimeout(to);
                        resolve(res && typeof res === "object" ? res : { ok: false });
                    }
                };
                const to = setTimeout(() => finish({ ok: false, msg: "timeout" }), 10000);
                try {
                    this.$root.getSocket().emit(event, id, finish);
                } catch {
                    finish({ ok: false });
                }
            });
        },

        /**
         * Pause / resume the selected + visible devices one by one (sequential: no burst on the server).
         * @param {boolean} pause true = pause, false = resume
         * @returns {Promise<void>}
         */
        async bulkPauseResume(pause) {
            const targets = (pause ? this.pausable : this.resumable).slice();
            if (this.bulkBusy || targets.length === 0) {
                return;
            }
            const q = pause
                ? this.L(`Pause monitoring for ${targets.length} devices?`, `หยุดตรวจสอบ ${targets.length} อุปกรณ์ชั่วคราว?`)
                : this.L(`Resume monitoring for ${targets.length} devices?`, `เริ่มตรวจสอบ ${targets.length} อุปกรณ์ต่อ?`);
            if (!window.confirm(q)) {
                return;
            }
            this.bulkBusy = true;
            let ok = 0;
            let fail = 0;
            for (let i = 0; i < targets.length && !this.gone; i++) {
                this.bulkProgress = `${i + 1} / ${targets.length}`;
                const res = await this.emitAsync(pause ? "pauseMonitor" : "resumeMonitor", targets[i].id);
                if (res.ok) {
                    ok++;
                } else {
                    fail++;
                }
            }
            this.bulkBusy = false;
            this.bulkProgress = "";
            if (this.gone) {
                return;
            }
            this.selected = {};
            const msg = this.L(`Done: ${ok} succeeded, ${fail} failed`, `เสร็จสิ้น: สำเร็จ ${ok} ล้มเหลว ${fail}`);
            if (fail > 0) {
                this.$root.toastError(msg);
            } else {
                this.$root.toastSuccess(msg);
            }
        },

        /**
         * File timestamp in YYYYMMDD-HHMMSS format (local time).
         * @returns {string} stamp
         */
        stampNow() {
            const d = new Date();
            const p = (n) => String(n).padStart(2, "0");
            return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
        },

        /**
         * ISO 8601 (UTC) string from a heartbeat time string; "" when not parsable.
         * @param {string|undefined} t heartbeat time
         * @returns {string} ISO string or ""
         */
        beatIso(t) {
            if (!t) {
                return "";
            }
            const s = String(t).replace(" ", "T");
            const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : s + "Z");
            return Number.isNaN(ms) ? "" : new Date(ms).toISOString();
        },

        /**
         * Load an external script once; resolves immediately when the src is already present.
         * @param {string} src script URL
         * @returns {Promise<void>}
         */
        loadScript(src) {
            return new Promise((resolve, reject) => {
                if (document.querySelector(`script[src="${src}"]`)) {
                    resolve();
                    return;
                }
                const el = document.createElement("script");
                el.src = src;
                el.onload = resolve;
                el.onerror = () => reject(new Error("Failed to load: " + src));
                document.head.appendChild(el);
            });
        },

        /**
         * Download the currently visible rows as CSV (UTF-8 BOM so Excel reads Thai correctly).
         * @returns {void}
         */
        exportCsv() {
            const head = [ "Status", "Name", "IP", "Group", "Tags", "Uptime 24h (%)", "Latency (ms)", "Down for" ];
            const lines = [ head.map(csvCell).join(",") ];
            for (const r of this.visibleRows) {
                const tags = (r.monitor.tags || []).map((t) => (t.value ? `${t.name}:${t.value}` : t.name)).join(" | ");
                lines.push([
                    r.statusText,
                    r.name,
                    r.host,
                    r.groupName,
                    tags,
                    r.uptime != null ? (r.uptime * 100).toFixed(2) : "",
                    r.ping != null ? r.ping : "",
                    r.downFor,
                ].map(csvCell).join(","));
            }
            const blob = new Blob([ "\uFEFF" + lines.join("\r\n") ], { type: "text/csv;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `network-${this.stampNow()}.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        },

        /**
         * Download a formatted Excel workbook (.xlsx) with three sheets:
         *   1. Summary  — report metadata + KPI snapshot + performance metrics
         *   2. Devices  — full device inventory (all visible rows)
         *   3. Alerts   — active alerts only (down / pending)
         *
         * Uses SheetJS Community Edition loaded from cdnjs on first call.
         * Columns that carry numbers (Uptime %, Latency, Down for min) are written
         * as actual numbers so Excel formulas and sorting work correctly.
         * All timestamps follow ISO 8601 (UTC).
         * @returns {Promise<void>}
         */
        async exportXlsx() {
            if (this.xlsxExporting) {
                return;
            }
            this.xlsxExporting = true;
            try {
                await this.loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
                const XLSX = window.XLSX;

                const wb = XLSX.utils.book_new();
                wb.Props = {
                    Title: "Network Infrastructure Report",
                    Subject: "Device Status",
                    Author: "Uptime Kuma for SRTH",
                    CreatedDate: new Date(),
                };

                // ── Helper ──────────────────────────────────────────────────
                const tags = (r) =>
                    (r.monitor.tags || []).map((t) => (t.value ? `${t.name}:${t.value}` : t.name)).join(" | ");

                const scopeParts = [
                    this.f.group
                        ? `Group: ${(this.$root.monitorList[this.f.group] || {}).name || this.f.group}`
                        : null,
                    this.f.tag ? `Tag: ${this.f.tag}` : null,
                    this.f.q ? `Search: "${this.f.q}"` : null,
                    this.f.status !== "all" ? `Status filter: ${this.f.status}` : null,
                ].filter(Boolean);
                const scopeLabel = scopeParts.length ? scopeParts.join(" | ") : "All devices";

                const ic = this.insightCards;
                const avail   = ic.find((c) => c.key === "avail");
                const latency = ic.find((c) => c.key === "latency");
                const mttr    = ic.find((c) => c.key === "mttr");
                const events  = ic.find((c) => c.key === "events");

                // ── Sheet 1 : Summary ────────────────────────────────────────
                const total = this.rows.length;
                const summaryAoa = [
                    // Report header
                    [ "Network Infrastructure Report — SRTH" ],
                    [],
                    [ "Generated (UTC)",      new Date().toISOString() ],
                    [ "Scope",                scopeLabel ],
                    [ "Devices shown",        this.visibleRows.length ],
                    [ "Total in scope",       total ],
                    [],
                    // Status summary
                    [ "STATUS SUMMARY" ],
                    [ "Status", "Count", "Share (%)" ],
                    ...this.kpis.map((k) => [
                        k.label,
                        k.count,
                        total > 0 ? +(( k.count / total ) * 100).toFixed(1) : 0,
                    ]),
                    [ "Total", total, 100 ],
                    [],
                    // Performance metrics
                    [ "PERFORMANCE METRICS (current view)" ],
                    [ "Metric", "Value", "Unit", "Trend vs previous hour" ],
                    [ "Availability",  avail?.value  ?? "—", "",   avail?.sub   ?? "" ],
                    [ "Avg latency",   latency?.value === "—" ? "—" : Number(latency?.value ?? "0"),
                      latency?.unit ?? "ms",  latency?.sub  ?? "" ],
                    [ "MTTR",          mttr?.value   ?? "—", "",   mttr?.sub    ?? "" ],
                    [ "Events (1 h)",  Number(events?.value ?? 0), "", events?.sub ?? "" ],
                ];
                const sumWs = XLSX.utils.aoa_to_sheet(summaryAoa);
                sumWs["!cols"] = [ { wch: 34 }, { wch: 22 }, { wch: 12 }, { wch: 38 } ];
                XLSX.utils.book_append_sheet(wb, sumWs, this.L("Summary", "สรุป"));

                // ── Sheet 2 : Device Inventory ───────────────────────────────
                const devHeader = [
                    "#",
                    "Status",
                    "Status Code",
                    "Name",
                    "IP Address",
                    "Group",
                    "Tags",
                    "Uptime 24h (%)",
                    "Latency (ms)",
                    "Down for (min)",
                    "Down for",
                    "Last Heartbeat (UTC ISO 8601)",
                    "Acknowledged by",
                ];
                const devAoa = [ devHeader ];
                this.visibleRows.forEach((r, i) => {
                    const beat = this.$root.lastHeartbeatList[r.id];
                    const ack  = this.ackOf(r.id);
                    devAoa.push([
                        i + 1,
                        r.statusText,
                        r.statusKey.toUpperCase(),
                        r.name,
                        r.host || "",
                        r.groupName || "",
                        tags(r),
                        r.uptime != null ? +(r.uptime * 100).toFixed(2) : "",
                        r.ping    != null ? r.ping : "",
                        r.downMins > 0   ? r.downMins : "",
                        r.downFor || "",
                        this.beatIso(beat && beat.time),
                        ack ? ack.ackedBy : "",
                    ]);
                });
                const devWs = XLSX.utils.aoa_to_sheet(devAoa);
                devWs["!cols"] = [
                    { wch: 5  },  // #
                    { wch: 14 },  // Status
                    { wch: 14 },  // Status Code
                    { wch: 38 },  // Name
                    { wch: 18 },  // IP Address
                    { wch: 22 },  // Group
                    { wch: 32 },  // Tags
                    { wch: 15 },  // Uptime 24h (%)
                    { wch: 14 },  // Latency (ms)
                    { wch: 15 },  // Down for (min)
                    { wch: 14 },  // Down for (text)
                    { wch: 30 },  // Last Heartbeat
                    { wch: 22 },  // Acknowledged by
                ];
                devWs["!freeze"] = { xSplit: 0, ySplit: 1 };
                XLSX.utils.book_append_sheet(wb, devWs, this.L("Devices", "อุปกรณ์"));

                // ── Sheet 3 : Active Alerts ──────────────────────────────────
                const alertHeader = [
                    "Priority",
                    "Status Code",
                    "Name",
                    "IP Address",
                    "Group",
                    "Tags",
                    "Down for (min)",
                    "Down for",
                    "Flap count (1 h)",
                    "Acknowledged by",
                    "Ack expires (UTC ISO 8601)",
                    "Last Heartbeat (UTC ISO 8601)",
                ];
                const alertAoa = [ alertHeader ];
                this.alerts.forEach((r, i) => {
                    const beat = this.$root.lastHeartbeatList[r.id];
                    const ack  = this.ackOf(r.id);
                    alertAoa.push([
                        i + 1,
                        r.statusKey.toUpperCase(),
                        r.name,
                        r.host || "",
                        r.groupName || "",
                        tags(r),
                        r.downMins > 0 ? r.downMins : "",
                        r.downFor || "",
                        this.flapOf(r.id) || "",
                        ack ? ack.ackedBy : "",
                        ack ? new Date(ack.expiresAt).toISOString() : "",
                        this.beatIso(beat && beat.time),
                    ]);
                });
                const alertWs = XLSX.utils.aoa_to_sheet(alertAoa);
                alertWs["!cols"] = [
                    { wch: 10 },  // Priority
                    { wch: 14 },  // Status Code
                    { wch: 38 },  // Name
                    { wch: 18 },  // IP Address
                    { wch: 22 },  // Group
                    { wch: 32 },  // Tags
                    { wch: 15 },  // Down for (min)
                    { wch: 14 },  // Down for (text)
                    { wch: 18 },  // Flap count
                    { wch: 22 },  // Acknowledged by
                    { wch: 30 },  // Ack expires
                    { wch: 30 },  // Last Heartbeat
                ];
                alertWs["!freeze"] = { xSplit: 0, ySplit: 1 };
                XLSX.utils.book_append_sheet(wb, alertWs, this.L("Alerts", "การแจ้งเตือน"));

                // ── Download ─────────────────────────────────────────────────
                XLSX.writeFile(wb, `network-report-${this.stampNow()}.xlsx`);
            } catch (err) {
                console.error("Excel export failed:", err);
                try {
                    this.$root.toastError(this.L("Excel export failed", "ส่งออก Excel ไม่สำเร็จ"));
                } catch {
                    // root not available
                }
            } finally {
                this.xlsxExporting = false;
            }
        },
    },
};
</script>

<style scoped>
.network-dashboard {
    padding: 0 1.5rem 2rem;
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
    font-size: 1.875rem;
    font-weight: bold;
    display: block;
}

/* Health headline */
.headline {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
    padding: 10px 40px 10px 14px;
    border-left: 4px solid #8a8f98;
    border-radius: 10px;
    background: rgba(128, 128, 128, 0.08);
    font-size: 16px;
    font-weight: 600;
}
.headline-ok {
    border-left-color: var(--bs-primary, #5cdd8b);
}
.headline-warn {
    border-left-color: var(--bs-warning, #f8a306);
}
.headline-bad {
    border-left-color: var(--bs-danger, #dc3545);
    background: rgba(220, 53, 69, 0.1);
}

/* Latency histogram + rankings */
.hist-row,
.rank-row {
    display: grid;
    align-items: center;
    gap: 8px;
    font-size: 14px;
}
.hist-row {
    grid-template-columns: 84px minmax(0, 1fr) 32px;
    padding: 4px 0;
}
.hist-label {
    white-space: nowrap;
    opacity: 0.75;
}
.hist-n,
.rank-val {
    font-weight: 600;
    text-align: right;
    white-space: nowrap;
}
.hist-track,
.rank-track {
    display: block;
    height: 10px;
    overflow: hidden;
    border-radius: 5px;
    background: rgba(128, 128, 128, 0.15);
}
.hist-fill,
.rank-fill {
    display: block;
    height: 100%;
    border-radius: 5px;
}
.rank-row {
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) auto;
    padding: 5px 6px;
    border-radius: 6px;
    cursor: pointer;
}
.rank-row.plain {
    grid-template-columns: minmax(0, 1fr) auto auto;
}
.rank-row:hover {
    background-color: rgba(128, 128, 128, 0.12);
}
.rank-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    grid-template-columns: minmax(80px, 1fr) 2fr 64px;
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

/* Compact density */
.tile-grid.compact {
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 8px;
}
.compact .tile {
    padding: 8px 10px !important;
}
.compact .tile-bar,
.compact .tile-tags {
    display: none;
}
.compact .tile-meta {
    margin: 4px 0 0;
}

/* Live indicator */
.live-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 2px 10px;
    border-radius: 12px;
    background: rgba(128, 128, 128, 0.15);
    font-size: 12px;
    white-space: nowrap;
}
.live-pill .led {
    width: 10px;
    height: 10px;
}

/* Insight KPIs */
.insight-wrap {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid rgba(128, 128, 128, 0.25);
}
.insight {
    height: 100%;
    border-radius: 12px;
    padding: 8px 10px;
    background: rgba(128, 128, 128, 0.07);
}
.insight-title {
    font-size: 13px;
    opacity: 0.75;
}
.insight-value {
    font-size: 26px;
    font-weight: bold;
    line-height: 1.2;
}
.insight-unit {
    margin-left: 4px;
    font-size: 13px;
    font-weight: normal;
    opacity: 0.7;
}
.insight-sub {
    min-height: 16px;
    font-size: 12px;
}
.spark {
    display: block;
    width: 100%;
    height: 24px;
    opacity: 0.75;
}
.spark path {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
}

/* Active alerts */
.alert-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 4px 12px;
    max-height: 320px;
    overflow-y: auto;
}
.alert-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 4px 8px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 14px;
}
.alert-row:hover {
    background-color: rgba(128, 128, 128, 0.12);
}
.alert-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.flap {
    font-size: 11px;
}
.has-info,
.insight {
    position: relative;
}
.info-gap {
    padding-right: 30px;
}
.alert-grid.wide {
    grid-template-columns: repeat(auto-fill, minmax(460px, 1fr));
}
.ack-chip {
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    font-weight: normal;
    background-color: rgba(128, 128, 128, 0.3);
    color: inherit;
}

/* Bulk bar + selectable / sortable table */
.bulk-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}
.sel-col {
    width: 36px;
}
th.sortable {
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
}
.sort-arrow {
    margin-left: 4px;
    font-size: 10px;
}
tr.selected > td {
    background-color: rgba(128, 128, 128, 0.12);
}
table,
thead,
thead tr {
    background-color: inherit;
}
thead th {
    position: sticky;
    top: 0;
    z-index: 2;
    background-color: inherit;
}

/* Table */
.table-wrapper {
    overflow: auto;
    max-height: 75vh;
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

<!-- Not scoped: InfoTip is rendered by an h() function component, so scoped attributes would not reach its inner nodes -->
<style>
.nd-info-corner {
    position: absolute;
    top: 8px;
    right: 10px;
    z-index: 5;
}
.nd-info-corner.nd-info-sm {
    top: 4px;
    right: 6px;
}
.nd-info {
    display: inline-block;
    text-align: left;
}
.nd-info-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 1px solid rgba(128, 128, 128, 0.6);
    border-radius: 50%;
    background: transparent;
    color: inherit;
    font: italic 700 12px/1 Georgia, "Times New Roman", serif;
    opacity: 0.65;
    cursor: pointer;
}
.nd-info-btn:hover,
.nd-info-btn:focus-visible {
    opacity: 1;
    background: rgba(128, 128, 128, 0.2);
}
.nd-info-pop {
    position: absolute;
    top: 26px;
    right: 0;
    z-index: 1000;
    width: 300px;
    max-width: 80vw;
    padding: 10px 12px;
    border: 1px solid rgba(128, 128, 128, 0.4);
    border-radius: 8px;
    background: #fff;
    color: #212529;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
    font-size: 13px;
    font-style: normal;
    font-weight: normal;
    line-height: 1.45;
    text-align: left;
}
.dark .nd-info-pop {
    background: #1b2230;
    color: #e5e7eb;
}
</style>