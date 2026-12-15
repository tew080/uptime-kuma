<template>
    <div class="topo" :class="{ 'topo-immersive': fullPage }" ref="root">
        <div v-if="available === false" class="alert alert-warning" role="alert">
            {{
                L(
                    "The topology service did not answer. Install server/network-topology.js + network-topology-core.js and restart the Kuma service.",
                    "บริการแผนที่ฝั่ง server ไม่ตอบ ให้วางไฟล์ server/network-topology.js + network-topology-core.js แล้วรีสตาร์ท service Kuma"
                )
            }}
        </div>

        <!-- Data sources (hidden by default on the map page to free screen space) -->
        <details
            v-show="dataPanelVisible"
            class="shadow-box topo-data"
            :open="dataPanelOpen"
            @toggle="onDataPanelToggle"
        >
            <summary class="fw-semibold">
                {{ L("Map data", "ข้อมูลแผนที่") }}
                <span class="text-secondary fw-normal small ms-2">{{ sourceSummary }}</span>
                <span v-if="running" class="badge bg-primary ms-2"><span class="spinner-border spinner-border-sm topo-spin" aria-hidden="true"></span> {{ discShort }}</span>
            </summary>

            <div class="row g-2 mt-0">
                <!-- cfg -->
                <div class="col-lg-4">
                    <div class="topo-sec">{{ L("1. Nagios cfg (parents)", "1. Nagios cfg (parents)") }}</div>
                    <div class="text-secondary small">
                        {{ topo && topo.cfg ? cfgText : L("Not imported yet.", "ยังไม่ได้นำเข้า") }}
                    </div>
                    <div class="d-flex flex-wrap gap-1 align-items-center mt-1">
                        <label class="btn btn-sm btn-outline-secondary mb-0" :class="{ disabled: busy }">
                            {{ L("Import cfg file…", "นำเข้าไฟล์ cfg…") }}
                            <input type="file" accept=".cfg,.conf,.txt" class="d-none" :disabled="busy" @change="onCfgFile" />
                        </label>
                        <button v-if="topo && topo.cfg" type="button" class="btn btn-sm btn-outline-secondary" :disabled="busy" @click="clear('cfg')">
                            {{ L("Clear", "ล้าง") }}
                        </button>
                    </div>
                    <div v-if="cfgMsg" class="small mt-1" :class="cfgMsg.ok ? 'text-primary' : 'text-danger'">{{ cfgMsg.text }}</div>
                    <details v-if="topo && topo.cfg && topo.cfg.unresolved.length" class="small text-secondary mt-1">
                        <summary>{{ L("Unresolved parents", "parent ที่หาไม่พบ") }} ({{ topo.cfg.unresolvedCount }})</summary>
                        <ul class="mb-0 ps-3 topo-fail-list">
                            <li v-for="(u, i) in topo.cfg.unresolved.slice(0, 20)" :key="i">{{ u.host }} → {{ u.parent }} ({{ u.reason }})</li>
                            <li v-if="topo.cfg.unresolvedCount > 20">… +{{ topo.cfg.unresolvedCount - 20 }}</li>
                        </ul>
                    </details>
                </div>

                <!-- discovery -->
                <div class="col-lg-8">
                    <div class="topo-sec">{{ L("2. LLDP / CDP over SNMP", "2. LLDP / CDP ผ่าน SNMP") }}</div>
                    <div class="text-secondary small">
                        {{ topo && topo.discovery ? discoveryText : L("Not run yet.", "ยังไม่เคยรัน") }}
                    </div>
                    <div class="d-flex flex-wrap gap-1 align-items-center mt-1">
                        <input
                            v-model="community"
                            type="password"
                            autocomplete="new-password"
                            class="form-control form-control-sm topo-w-community"
                            placeholder="SNMP community"
                            aria-label="SNMP community"
                            :disabled="running"
                        />
                        <select v-model="version" class="form-select form-select-sm topo-w-version" aria-label="SNMP" :disabled="running">
                            <option value="2c">v2c</option>
                            <option value="1">v1</option>
                        </select>
                        <select v-model="scope" class="form-select form-select-sm topo-w-scope" :aria-label="L('Scope', 'ขอบเขต')" :disabled="running">
                            <option value="view">{{ L("Devices in this view", "อุปกรณ์ในมุมมองนี้") }} ({{ viewIps.length }})</option>
                            <option value="all">{{ L("All monitored IPv4", "ทุก IPv4 ที่ monitor") }}</option>
                        </select>
                        <button type="button" class="btn btn-sm btn-primary" :disabled="busy || running || !community" @click="startDiscovery">
                            <span v-if="running" class="spinner-border spinner-border-sm topo-spin" aria-hidden="true"></span>
                            {{ running ? L("Discovering…", "กำลังค้นพบ…") : L("Run discovery", "เริ่มค้นพบ") }}
                        </button>
                        <button v-if="running" type="button" class="btn btn-sm btn-outline-danger" @click="stopDiscovery">{{ L("Stop", "หยุด") }}</button>
                        <button v-if="topo && topo.discovery && !running" type="button" class="btn btn-sm btn-outline-secondary" :disabled="busy" @click="clear('discovery')">
                            {{ L("Clear", "ล้าง") }}
                        </button>
                    </div>
                    <div v-if="running" class="topo-running mt-2" role="status" aria-live="polite">
                        <div class="d-flex flex-wrap align-items-center gap-2">
                            <span class="spinner-border spinner-border-sm text-primary" aria-hidden="true"></span>
                            <b>{{ L("Working: searching LLDP/CDP neighbours", "กำลังทำงาน: ค้นหาเพื่อนบ้าน LLDP/CDP") }}</b>
                            <span v-if="progress.total">{{ progress.done }} / {{ progress.total }} · OK {{ progress.ok }} · {{ L("failed", "ล้มเหลว") }} {{ progress.failed }}</span>
                            <span v-else>{{ L("waiting for progress from the server…", "รอรายงานความคืบหน้าจาก server…") }}</span>
                            <span v-if="disc && disc.mine" class="ms-auto text-secondary">{{ elapsedText }}</span>
                        </div>
                        <div class="progress mt-1" style="height: 10px" role="progressbar">
                            <div class="progress-bar progress-bar-striped progress-bar-animated" :style="{ width: (progress.total ? Math.max(3, (progress.done / progress.total) * 100) : 100) + '%' }"></div>
                        </div>
                        <div v-if="discNote" class="small text-secondary mt-1">{{ discNote }}</div>
                        <div class="small text-secondary mt-1">{{ L("This can take several minutes. You can keep using the page.", "อาจใช้เวลาหลายนาที ใช้หน้านี้ต่อได้ตามปกติ") }}</div>
                    </div>
                    <div v-else-if="discDone" class="topo-running done mt-2" role="status">{{ discDone }}</div>
                    <div v-if="working" class="small mt-1 text-primary" role="status"><span class="spinner-border spinner-border-sm topo-spin" aria-hidden="true"></span> {{ working }}</div>
                    <div v-if="discMsg" class="small mt-1 text-danger">{{ discMsg }}</div>
                    <div class="text-secondary small mt-1">
                        {{ L("The community is only sent to the server for this run and is never stored.", "community ถูกส่งไปที่ server เฉพาะรอบนี้ และไม่ถูกบันทึก") }}
                    </div>
                    <details v-if="topo && topo.discovery && topo.discovery.failures.length" class="small text-secondary mt-1">
                        <summary>{{ L("Failed devices", "อุปกรณ์ที่ล้มเหลว") }} ({{ topo.discovery.failedCount }})</summary>
                        <ul class="mb-0 ps-3 topo-fail-list">
                            <li v-for="f in topo.discovery.failures.slice(0, 10)" :key="f.ip"><span class="mono">{{ f.ip }}</span>: {{ f.error }}</li>
                            <li v-if="topo.discovery.failedCount > 10">… +{{ topo.discovery.failedCount - 10 }}</li>
                        </ul>
                    </details>
                </div>

                <!-- Manual uplinks (add / draw them in the editor page, edit or remove them here) -->
                <div class="col-12">
                    <div class="d-flex flex-wrap gap-2 align-items-center">
                        <span class="topo-sec">{{ L("3. Manual uplinks", "3. เส้นเชื่อมที่กำหนดเอง") }} ({{ uplinks.length }})</span>
                        <input
                            v-if="uplinks.length"
                            v-model="uplinkFilter"
                            type="search"
                            class="form-control form-control-sm"
                            style="max-width: 200px"
                            :placeholder="L('Filter list…', 'กรองรายการ…')"
                        />
                        <router-link :to="{ path: '/network/map/edit', query: $route.query }" class="btn btn-sm btn-outline-primary py-0">
                            {{ L("Add / draw in editor", "เพิ่ม / วาดในหน้าแก้ไขผัง") }}
                        </router-link>
                        <span v-if="uplinks.length" class="small text-secondary ms-auto">{{ filteredUplinks.length }} {{ L("links", "รายการ") }}</span>
                    </div>
                    <div v-if="upMsg" class="small mt-1" :class="upMsg.ok === true ? 'text-primary' : upMsg.ok === 'warn' ? 'text-warning' : 'text-danger'">{{ upMsg.text }}</div>

                    <template v-if="uplinks.length">
                        <div class="table-responsive topo-uplink-table mt-1">
                            <table class="table table-sm table-hover mb-0">
                                <thead>
                                    <tr>
                                        <th style="width: 3rem">#</th>
                                        <th>{{ L("Parent", "แม่") }}</th>
                                        <th>{{ L("Child", "ลูก") }}</th>
                                        <th>{{ L("Ports (child ↔ parent)", "พอร์ต (ลูก ↔ แม่)") }}</th>
                                        <th>{{ L("Note", "หมายเหตุ") }}</th>
                                        <th></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr v-for="row in visibleUplinks" :key="row.u.id">
                                        <td class="text-secondary">{{ row.seq }}</td>
                                        <template v-if="editId === row.u.id">
                                            <td><input v-model="editForm.parentIp" class="form-control form-control-sm mono" list="topo-ip-list" :disabled="busy" /></td>
                                            <td><input v-model="editForm.childIp" class="form-control form-control-sm mono" list="topo-ip-list" :disabled="busy" /></td>
                                            <td class="text-nowrap">
                                                <input v-model="editForm.localPort" class="form-control form-control-sm d-inline-block topo-w-port" placeholder="gi1/0/24" :disabled="busy" />
                                                ↔
                                                <input v-model="editForm.parentPort" class="form-control form-control-sm d-inline-block topo-w-port" placeholder="gi1/0/5" :disabled="busy" />
                                            </td>
                                            <td><input v-model="editForm.note" class="form-control form-control-sm" :disabled="busy" @keydown.enter="saveEdit" /></td>
                                            <td class="text-end text-nowrap">
                                                <button type="button" class="btn btn-sm btn-primary py-0" :disabled="busy" @click="saveEdit">{{ L("Save", "บันทึก") }}</button>
                                                <button type="button" class="btn btn-sm btn-outline-secondary py-0" :disabled="busy" @click="cancelEdit">{{ L("Cancel", "ยกเลิก") }}</button>
                                            </td>
                                        </template>
                                        <template v-else>
                                            <td class="mono">{{ row.u.parentIp }} <span class="text-secondary">{{ nameOf(row.u.parentIp) }}</span></td>
                                            <td class="mono">{{ row.u.childIp }} <span class="text-secondary">{{ nameOf(row.u.childIp) }}</span></td>
                                            <td class="mono small">{{ row.u.localPort || "—" }} ↔ {{ row.u.parentPort || "—" }}</td>
                                            <td class="small">{{ row.u.note || "" }}</td>
                                            <td class="text-end text-nowrap">
                                                <button type="button" class="btn btn-sm btn-outline-secondary py-0" :disabled="busy || demoOn" @click="startEdit(row.u)">{{ L("Edit", "แก้ไข") }}</button>
                                                <button type="button" class="btn btn-sm btn-outline-danger py-0" :disabled="busy || demoOn" @click="deleteUplink(row.u.id)">{{ L("Remove", "ลบ") }}</button>
                                            </td>
                                        </template>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                        <datalist id="topo-ip-list">
                            <option v-for="n in rootChoices" :key="n.ip" :value="n.ip">{{ n.name }}</option>
                        </datalist>
                        <div v-if="filteredUplinks.length > 3" class="d-flex gap-2 align-items-center mt-1">
                            <button type="button" class="btn btn-sm btn-outline-secondary py-0" @click="uplinksExpanded = !uplinksExpanded">
                                {{ uplinksExpanded
                                    ? L("Show less", "ย่อ")
                                    : L("Show all", "ดูเพิ่มเติม") + ` (${filteredUplinks.length})` }}
                            </button>
                            <span class="small text-secondary">{{ L("Showing", "แสดง") }} {{ visibleUplinks.length }} / {{ filteredUplinks.length }}</span>
                        </div>
                    </template>
                    <div v-else class="text-secondary small mt-1">{{ L("No manual uplinks yet.", "ยังไม่มีเส้นเชื่อมที่กำหนดเอง") }}</div>
                </div>
            </div>
        </details>

        <!-- Map -->
        <div class="shadow-box topo-stage" :class="{ 'topo-full': fullPage }">
            <div class="topo-bar">
                <div class="topo-kpi">
                    <div class="avail" :class="'a-' + avail.tone" :title="L('Share of devices answering now: up ÷ (up + down + pending)', 'สัดส่วนอุปกรณ์ที่ตอบสนองตอนนี้: ปกติ ÷ (ปกติ + ล่ม + กำลังตรวจซ้ำ)')">
                        <b>{{ avail.text }}</b>
                        <span>{{ L("Online", "ออนไลน์") }}</span>
                    </div>
                    <button
                        v-for="s in statusSummary"
                        :key="s.id"
                        type="button"
                        class="chip"
                        :class="['c-' + s.id, { on: statusFilter === s.id, zero: !s.count }]"
                        :aria-pressed="statusFilter === s.id"
                        :disabled="!s.count"
                        @click="toggleFilter(s.id)"
                    >
                        <i>{{ s.mark }}</i>{{ L(s.en, s.th) }} <b>{{ s.count }}</b>
                    </button>
                </div>
                <form class="topo-search" @submit.prevent="runSearch">
                    <NetworkSearchBox v-model="search" :items="rootChoices" :invalid="searchMiss" :placeholder="L('Find name or IP…', 'ค้นหาชื่อหรือ IP…')" @pick="onSearchPick" />
                    <button type="submit" class="btn btn-sm btn-outline-secondary">{{ L("Find", "ค้นหา") }}</button>
                </form>
                <select v-model="rootIp" class="form-select form-select-sm topo-pick" :title="L('Root device', 'อุปกรณ์จุดเริ่มต้น')" :aria-label="L('Root device', 'อุปกรณ์จุดเริ่มต้น')">
                    <option value="">{{ L("Root: auto", "จุดเริ่มต้น: อัตโนมัติ") }}</option>
                    <option v-for="n in rootChoices" :key="n.ip" :value="n.ip">{{ n.name }}</option>
                </select>
                <select :value="theme" class="form-select form-select-sm topo-pick" :title="L('Map style', 'รูปแบบแผนที่')" :aria-label="L('Map style', 'รูปแบบแผนที่')" @change="setTheme($event.target.value)">
                    <option v-for="t in themes" :key="t.id" :value="t.id">{{ L(t.en, t.th) }}</option>
                </select>
                <div class="btn-group btn-group-sm" role="group">
                    <button type="button" class="btn btn-outline-secondary" @click="fitClick">{{ L("Fit", "พอดีจอ") }}</button>
                    <button type="button" class="btn btn-outline-secondary" :aria-label="L('Zoom in', 'ขยาย')" @click="zoomBy(1.25)">+</button>
                    <button type="button" class="btn btn-outline-secondary" :aria-label="L('Zoom out', 'ย่อ')" @click="zoomBy(0.8)">−</button>
                </div>
                <button
                    type="button"
                    class="btn btn-sm"
                    :class="showUnlinked ? 'btn-outline-secondary' : 'btn-primary'"
                    :aria-pressed="!showUnlinked"
                    :title="L('Hide every device with no links, including down ones (they stay in the Down list)', 'ซ่อนอุปกรณ์ที่ยังไม่มีเส้นเชื่อมทั้งหมด รวมตัวที่ล่ม (ยังดูได้ในรายการ “ล่ม”)')"
                    @click="showUnlinked = !showUnlinked; userMoved = false"
                >
                    {{ showUnlinked ? L("Hide unlinked", "ซ่อนที่ยังไม่จัด") : L("Show unlinked", "แสดงที่ยังไม่จัด") }}
                </button>
                <button
                    v-if="hasSavedPos"
                    type="button"
                    class="btn btn-sm"
                    :class="useSaved ? 'btn-primary' : 'btn-outline-secondary'"
                    :aria-pressed="useSaved"
                    :title="L('Use the device positions you arranged in the editor (off = automatic layout)', 'ใช้ตำแหน่งอุปกรณ์ที่จัดไว้ในหน้าแก้ไขผัง (ปิด = จัดอัตโนมัติ)')"
                    @click="toggleSavedPos"
                >
                    {{ L("Saved positions", "ตำแหน่งที่จัดไว้") }}
                </button>
                <button type="button" class="btn btn-sm" :class="animate ? 'btn-primary' : 'btn-outline-secondary'" :aria-pressed="animate" :title="L('Decorative moving dots (not traffic)', 'จุดวิ่งตกแต่ง (ไม่ใช่ทราฟฟิก)')" @click="toggleAnimate">
                    {{ L("Animation", "อนิเมชั่น") }}
                </button>
                <button v-if="fullPage" type="button" class="btn btn-sm btn-outline-secondary" @click="toggleBrowserFullscreen">
                    {{ isFs ? L("Exit full screen", "ออกจากเต็มจอ") : L("Full screen", "เต็มจอ") }}
                </button>
                <button v-if="fullPage" type="button" class="btn btn-sm" :class="dataPanelOpen ? 'btn-primary' : 'btn-outline-secondary'" :aria-pressed="dataPanelOpen" :title="L('Import cfg, run LLDP/CDP discovery, manage manual uplinks', 'นำเข้า cfg, ค้นพบ LLDP/CDP, จัดการเส้นที่กำหนดเอง')" @click="toggleDataPanel">
                    {{ L("Auto map", "แผนที่อัตโนมัติ") }}
                </button>
                <button
                    v-if="fullPage"
                    type="button"
                    class="btn btn-sm btn-outline-danger"
                    :disabled="busy || running || !hasAuto"
                    :title="L('Remove cfg parents and LLDP/CDP links (manual uplinks are kept)', 'ลบ parents จาก cfg และเส้น LLDP/CDP (เส้นที่กำหนดเองจะยังอยู่)')"
                    @click="clearAuto"
                >
                    {{ L("Clear auto map", "ล้างแผนที่อัตโนมัติ") }}
                </button>
                <!-- === TOPOLOGY_DEMO begin (removable) === -->
                <button
                    v-if="!fullPage || dataPanelOpen || demoOn"
                    type="button"
                    class="btn btn-sm"
                    :class="demoOn ? 'btn-warning' : 'btn-outline-secondary'"
                    :title="L('Synthetic ~300 switches for map stress test (local only, not saved)', 'จำลองสวิตช์ ~300 ตัวทดสอบแผนที่ (เฉพาะเครื่องนี้ ไม่บันทึก)')"
                    @click="toggleDemo"
                >
                    {{ demoOn ? L("Exit demo map", "ปิดแผนที่จำลอง") : L("Demo map (~300)", "ทดสอบแผนที่ (~300)") }}
                </button>
                <span v-if="demoOn" class="badge bg-warning text-dark">{{ L("DEMO", "จำลอง") }} {{ demoMeta }}</span>
                <!-- === TOPOLOGY_DEMO end === -->
            </div>
            <div class="topo-meta small text-secondary">
                <span>{{ graphNodes.length }} {{ L("devices", "อุปกรณ์") }} · {{ drawEdges.length }} {{ L("links", "เส้นเชื่อม") }}</span>
                <span v-if="unlinkedCount">· {{ unlinkedCount }} {{ L("unlinked", "ยังไม่จัด") }}</span>
                <span v-if="hiddenUnlinkedCount">· {{ hiddenUnlinkedCount }} {{ L("unlinked hidden", "ซ่อนที่ยังไม่จัด") }}</span>
                <span v-if="hiddenDownCount" class="text-danger">· {{ L("down among hidden:", "ในที่ซ่อนมีตัวล่ม") }} {{ hiddenDownCount }}</span>
                <span v-if="hiddenEdges">· {{ hiddenEdges }} {{ L("outside this view", "อยู่นอกมุมมองนี้") }}</span>
                <span v-if="running" class="text-primary fw-semibold">· <span class="spinner-border spinner-border-sm topo-spin" aria-hidden="true"></span> {{ discShort }}</span>
                <span v-if="searchMiss" class="text-danger">· {{ L("Not found", "ไม่พบ") }}</span>
                <span v-if="cleanLinks.invalid" class="text-danger">· {{ cleanLinks.invalid }} {{ L("invalid links ignored", "เส้นข้อมูลเสีย ไม่นำมาแสดง") }}</span>
                <span v-if="lastDataText" class="ms-auto">{{ L("Latest check", "ตรวจล่าสุด") }} {{ lastDataText }}</span>
            </div>

            <div class="topo-body">
                <div ref="wrap" class="topo-canvas" :class="['t-cyber', { still: !animate, stale: stale, moving: moving }]">
                    <div class="ambient" aria-hidden="true">
                        <i v-for="p in particles" :key="p.id" :style="p.style"></i>
                    </div>
                    <svg
                        width="100%"
                        height="100%"
                        role="img"
                        :aria-label="L('Network topology map', 'แผนที่โครงข่าย')"
                        :style="{ '--z': lineScale }"
                        @pointerdown="onDown"
                        @pointermove="onMove"
                        @pointerup="onUp"
                        @pointercancel="onUp"
                        @wheel.prevent="onWheel"
                    >
                        <g :transform="`translate(${view.x},${view.y}) scale(${view.k})`">
                            <g class="decor">
                                <path v-for="(d, i) in decorPaths" :key="theme + i" :d="d" />
                            </g>
                            <g class="edges">
                                <template v-for="e in drawEdges" :key="e.key">
                                    <!-- colour picked in the editor: a coloured band under the link, so status colour / dashes on top stay readable -->
                                    <path v-if="e.color" :d="e.d" class="edge-tint" :class="{ dim: e.dim }" :style="{ stroke: e.color }" />
                                    <path
                                        :d="e.d"
                                        class="edge"
                                        :class="['e-' + e.state, { down: e.down, sel: e.sel, dim: e.dim, tree: e.tree }]"
                                        :style="e.style"
                                    >
                                        <title>{{ e.title }}</title>
                                    </path>
                                </template>
                            </g>
                            <g v-if="animate" class="pulses">
                                <path v-for="p in pulses" :key="p.key" :d="p.d" pathLength="100" class="pulse" :class="{ sel: p.sel }" :style="p.style" />
                            </g>
                            <g>
                                <g
                                    v-for="n in drawNodes"
                                    :key="n.ip"
                                    class="node"
                                    :class="['s-' + n.status, { sel: n.ip === selectedIp, dim: n.dim, card: n.card, hub: n.hub, beat: n.beat, linked: n.linked, unlinked: !n.linked }]"
                                    :transform="`translate(${n.x},${n.y})`"
                                    tabindex="0"
                                    role="button"
                                    :aria-label="n.name + ' ' + n.ip"
                                    @pointerdown.stop
                                    @click.stop="select(n.ip)"
                                    @dblclick.stop="openDetails(n)"
                                    @keydown.enter="select(n.ip)"
                                >
                                    <circle v-if="n.status === 'down' && rippleIps.has(n.ip)" class="ripple" :r="n.r + 3" />
                                    <circle v-if="n.status === 'down' && rippleIps.has(n.ip)" class="ripple late" :r="n.r + 3" />
                                    <circle v-if="n.ip === selectedIp && !n.card" class="sel-ring" :r="n.r + 10" />
                                    <rect v-else-if="n.ip === selectedIp" class="sel-ring run" x="-60" y="-21" width="120" height="42" rx="13" />
                                    <g class="pop" :style="n.style" :transform="n.card ? `scale(${cardScales.get(n.ip) || 1})` : null">
                                        <template v-if="n.card">
                                            <rect class="body" x="-54" y="-15" width="108" height="30" rx="7" />
                                            <circle class="led" cx="-42" cy="0" r="6.5" />
                                            <text class="mark" x="-42" y="3" text-anchor="middle">{{ n.mark }}</text>
                                            <text class="card-text" x="-32" y="4">{{ n.short }}</text>
                                        </template>
                                        <template v-else-if="!n.card">
                                            <circle class="halo" :r="n.r + 6" />
                                            
                                            <circle class="body" :r="n.r" />
                                            <text v-if="n.mark" class="mark" y="4" text-anchor="middle">{{ n.mark }}</text>
                                            <circle v-else class="core" cx="-2.5" cy="-2.5" r="2.2" />
                                        </template>
                                    </g>
                                    <g
                                        v-if="tagOf(n)"
                                        class="tag"
                                        :class="{ down: tagOf(n).down, strong: tagOf(n).strong }"
                                        :transform="`translate(0,${tagOf(n).y0}) scale(${tagOf(n).s})`"
                                    >
                                        <rect :x="-tagOf(n).w / 2" y="0" :width="tagOf(n).w" :height="tagOf(n).h" :rx="tagOf(n).h / 2" />
                                        <circle class="tag-led" :cx="-tagOf(n).w / 2 + tagOf(n).h * 0.55" :cy="tagOf(n).h / 2" :r="tagOf(n).h * 0.22" />
                                        <text :x="-tagOf(n).w / 2 + tagOf(n).h * 0.95" :y="tagOf(n).ty" :style="{ fontSize: tagOf(n).fs + 'px' }">{{ tagOf(n).text }}</text>
                                    </g>
                                    <title>{{ n.name }} · {{ n.ip }}{{ n.downFor ? " · " + n.downFor : "" }}</title>
                                </g>
                            </g>
                        </g>
                    </svg>
                    <div class="legend">
                        <button type="button" class="legend-toggle" :aria-expanded="showLegend" @click="showLegend = !showLegend">
                            {{ L("Legend", "สัญลักษณ์") }}
                            <span class="legend-caret">{{ showLegend ? "▾" : "▸" }}</span>
                        </button>
                        <div v-if="showLegend" class="legend-body">
                            <span><i class="lg lg-confirmed"></i>{{ L("confirmed (manual / cfg + LLDP/CDP)", "ยืนยัน (มือ / cfg + LLDP/CDP)") }}</span>
                            <span><i class="lg lg-discovered"></i>{{ L("discovered only", "พบจาก LLDP/CDP อย่างเดียว") }}</span>
                            <span><i class="lg lg-cfg-only"></i>{{ L("cfg only", "มีใน cfg อย่างเดียว") }}</span>
                            <span><i class="lg lg-cfg-mismatch"></i>{{ L("cfg not seen by LLDP/CDP", "cfg แต่ LLDP/CDP ไม่เห็น") }}</span>
                            <span><i class="lg lg-down"></i>{{ L("next to a down device (link itself is not tested)", "ต่อกับอุปกรณ์ที่ล่ม (ไม่ได้ตรวจตัวสาย)") }}</span>
                            <span><i class="lg lg-linked"></i>{{ L("has a link (manual / cfg / discovery)", "มีเส้นเชื่อมแล้ว (มือ / cfg / discovery)") }}</span>
                            <span><i class="lg lg-unlinked"></i>{{ L("not linked yet", "ยังไม่ได้จัดเส้นเชื่อม") }}</span>
                            <span v-if="hasTint"><i class="lg lg-tint"></i>{{ L("coloured band = colour chosen in the editor (status colour stays on top)", "แถบสีใต้เส้น = สีที่เลือกในหน้าแก้ไข (สีสถานะยังอยู่บนสุด)") }}</span>
                            <span v-if="animate">{{ L("Moving dots are decoration, not traffic", "จุดวิ่งเป็นอนิเมชั่น ไม่ใช่ปริมาณทราฟฟิก") }}</span>
                        </div>
                    </div>
                    <div class="banners">
                        <div v-if="stale" class="banner bad" role="alert">{{ L("Disconnected from server: statuses shown may be out of date", "ขาดการเชื่อมต่อกับ server: สถานะที่เห็นอาจเป็นข้อมูลเก่า") }}</div>
                        <div v-if="demoOn" class="banner demo">{{ L("DEMO DATA: not your real network", "ข้อมูลจำลอง: ไม่ใช่เครือข่ายจริง") }}</div>
                    </div>
                    <div v-if="downNodes.length && !selected" class="down-list">
                        <button type="button" class="head" :aria-expanded="showDownList" @click="showDownList = !showDownList">
                            ✕ {{ L("Down", "ล่ม") }} {{ downNodes.length }} <span>{{ showDownList ? "▾" : "▸" }}</span>
                        </button>
                        <ul v-if="showDownList">
                            <li v-for="n in downNodes" :key="n.ip">
                                <button type="button" @click="focusNode(n.ip)">
                                    <span class="nm">{{ n.name }}</span>
                                    <span class="du">{{ n.downFor }}</span>
                                    <span class="ip">{{ n.ip }}</span>
                                </button>
                            </li>
                        </ul>
                    </div>
                    <div v-if="graphNodes.length === 0" class="topo-empty">{{ L("No device with an IPv4 address in this view.", "ไม่มีอุปกรณ์ที่มี IPv4 ในมุมมองนี้") }}</div>
                    <div v-else-if="available === null && !demoOn" class="topo-empty">{{ L("Loading links…", "กำลังโหลดเส้นเชื่อม…") }}</div>
                    <div v-else-if="drawEdges.length === 0" class="topo-empty">
                        {{ L("No links yet: import the cfg or run a discovery.", "ยังไม่มีเส้นเชื่อม: นำเข้า cfg หรือรันการค้นพบ") }}
                    </div>
                </div>

                <aside v-if="selected || !fullPage" class="topo-side">
                    <template v-if="selected">
                        <button type="button" class="btn btn-sm btn-link p-0 float-end text-secondary text-decoration-none" :aria-label="L('Close', 'ปิด')" @click="selectedIp = ''">✕</button>
                        <h5 class="mb-1">{{ selected.name }}</h5>
                        <div class="mono small">{{ selected.ip }}</div>
                        <div class="mt-1">
                            <span class="dot" :class="'s-' + selected.status">●</span>
                            {{ selected.statusText }}
                            <span v-if="selected.downFor" class="text-danger"> · {{ selected.downFor }}</span>
                        </div>
                        <ul v-if="selected.monitors.length > 1" class="list-unstyled small mt-2 mb-0">
                            <li v-for="m in selected.monitors" :key="m.id"><span class="dot" :class="'s-' + m.status">●</span> {{ m.name }}: {{ statusName(m.status) }}</li>
                        </ul>
                        <button type="button" class="btn btn-sm btn-outline-secondary mt-2" @click="openDetails(selected)">{{ L("Open details", "เปิดรายละเอียด") }}</button>
                        <h6 class="mt-3">{{ L("Links", "เส้นเชื่อม") }} ({{ selectedLinks.length }})</h6>
                        <ul class="list-unstyled small mb-0">
                            <li v-for="l in selectedLinks" :key="l.ip" class="mb-2">
                                <a href="#" class="text-decoration-none" @click.prevent="select(l.ip)">{{ l.name }}</a>
                                <div class="text-secondary">
                                    {{ l.state }} · {{ l.sources.join(" + ") }}
                                    <span v-if="l.upstream"> · {{ L("upstream", "ต้นทาง") }}</span>
                                </div>
                                <div v-for="(p, i) in l.ports" :key="i" class="mono text-secondary">{{ p }}</div>
                            </li>
                        </ul>
                    </template>
                    <p v-else class="text-secondary small mb-0">
                        {{ L("Click a device to see its links. Double-click opens its details. Drag to pan, scroll to zoom.", "คลิกอุปกรณ์เพื่อดูเส้นเชื่อม ดับเบิลคลิกเพื่อเปิดรายละเอียด ลากเพื่อเลื่อน ใช้ล้อเมาส์เพื่อซูม") }}
                    </p>
                </aside>
            </div>
        </div>
    </div>
</template>

<script>
import { markRaw } from "vue";
import NetworkSearchBox from "./NetworkSearchBox.vue";
// === TOPOLOGY_DEMO begin (removable) ===
import { buildTopologyDemo } from "../utils/NetworkTopologyDemo.js";
// === TOPOLOGY_DEMO end ===

const CALL_TIMEOUT_MS = 15000;
const DISCOVERY_QUIET_MS = 90000; // no progress and no "running" for this long: stop showing it as working
const MAX_CFG_BYTES = 900 * 1024; // socket.io default maxHttpBufferSize is 1 MB: a bigger message would drop the connection
const THEME_KEY = "networkMapTheme";
const ANIMATE_KEY = "networkMapAnimate";
const SAVED_POS_KEY = "networkMapUseSaved";
const MAX_PULSES = 48; // every moving dot is repainted each frame: a few are enough to show the flow
const MAX_LABELS = 140;
const RIPPLE_MAX = 40; // only the longest-down devices pulse: hundreds of infinite animations stall the browser

// <pure>
const GAP = 38; // minimum centre-to-centre distance in world units. Positions are never shrunk: the camera zooms instead.
const CARD_W = 108;
const CARD_H = 30;
const LEVEL = 124;
const RING = 84;
// "up" ranks above unknown / paused: a paused extra monitor must not hide that the device is answering
const STATUS_RANK = { down: 0, pending: 1, maintenance: 2, up: 3, unknown: 4, paused: 5 };
const STATUSES = [
    { id: "down", en: "Down", th: "ล่ม", mark: "✕" },
    { id: "pending", en: "Pending", th: "กำลังตรวจซ้ำ", mark: "!" },
    { id: "maintenance", en: "Maintenance", th: "ซ่อมบำรุง", mark: "M" },
    { id: "up", en: "Up", th: "ปกติ", mark: "" },
    { id: "unknown", en: "No data", th: "ไม่มีข้อมูล", mark: "?" },
    { id: "paused", en: "Paused", th: "หยุดตรวจ", mark: "‖" },
];
const LINK_STATES = [ "confirmed", "discovered", "cfg-only", "cfg-mismatch" ];

/** @returns {boolean} true for a dotted IPv4 address with every part in 0..255 */
function isIpv4(s) {
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split(".").every((x) => Number(x) <= 255);
}

/** Shorten in the middle: device names usually differ at the end (floor, number). */
/** True when two screen boxes overlap (a 2px margin keeps them apart) */
function boxesHit(a, b) {
    return a.l < b.r + 2 && b.l < a.r + 2 && a.t < b.b + 2 && b.t < a.b + 2;
}

function shortName(name, max) {
    const s = String(name);
    if (s.length <= max) {
        return s;
    }
    const tail = Math.floor((max - 1) / 2);
    return s.slice(0, max - 1 - tail) + "…" + s.slice(s.length - tail);
}

/**
 * Drop broken links and merge duplicates of the same IP pair (whichever direction), so bad data cannot break the drawing.
 * @param {any[]} raw links from the server
 * @returns {{edges:object[], invalid:number}} clean links and the number rejected
 */
function sanitizeEdges(raw) {
    const out = new Map();
    let invalid = 0;
    for (const e of Array.isArray(raw) ? raw : []) {
        const a = String(e?.a ?? "").trim();
        const b = String(e?.b ?? "").trim();
        if (!a || !b || a === b) {
            invalid++;
            continue;
        }
        const key = edgeKey(a, b);
        if (!out.has(key)) {
            const parent = String(e.parent ?? "").trim();
            out.set(key, {
                a,
                b,
                parent: parent === a || parent === b ? parent : null,
                state: LINK_STATES.includes(e.state) ? e.state : "discovered",
                sources: [],
                ports: [],
            });
        }
        const link = out.get(key);
        for (const s of Array.isArray(e.sources) ? e.sources : []) {
            if (!link.sources.includes(s)) {
                link.sources.push(s);
            }
        }
        for (const p of Array.isArray(e.ports) ? e.ports : []) {
            const port = link.a === a ? { aPort: p?.aPort, bPort: p?.bPort } : { aPort: p?.bPort, bPort: p?.aPort };
            if (!link.ports.some((q) => q.aPort === port.aPort && q.bPort === port.bPort)) {
                link.ports.push(port);
            }
        }
    }
    return { edges: [ ...out.values() ], invalid };
}

const THEMES = [
    { id: "cyber", en: "Enterprise", th: "มาตรฐาน" },
    { id: "tree", en: "Hierarchy", th: "ลำดับชั้น" },
    { id: "web", en: "Radial", th: "รัศมี" },
    { id: "neural", en: "Mesh", th: "โครงข่าย" },
];

const THEME_IDS = THEMES.map((t) => t.id);

/** Any saved / unknown id (e.g. the old "standard") falls back to the standard layout instead of an unhandled one. */
function themeOf(id) {
    return THEME_IDS.includes(id) ? id : "cyber";
}

/**
 * @param {string[]} statuses status keys of the monitors that share one IP
 * @returns {string} the most severe status
 */
function worstStatus(statuses) {
    return statuses.slice().sort((a, b) => (STATUS_RANK[a] ?? 9) - (STATUS_RANK[b] ?? 9))[0] || "unknown";
}

/** Stable 0..1 hash from a string (animation delays / jitter). */
function hash01(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10000) / 10000;
}

const edgeKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Spanning tree of one component that keeps every drawn parent above its child.
 * Links without a direction (LLDP/CDP) only attach devices that have no drawn parent.
 */
function directedTree(members, adj, manualParents, cfgParent, cmp) {
    const level = new Map();
    const levelOf = (ip) => {
        if (!level.has(ip)) {
            level.set(ip, 0);
            level.set(ip, Math.max(0, ...(manualParents.get(ip) || []).map((p) => levelOf(p) + 1)));
        }
        return level.get(ip);
    };
    // several drawn parents: the device hangs under the deepest one
    const main = new Map([ ...manualParents ].map(([ c, ups ]) => [ c, ups.reduce((a, b) => (levelOf(b) > levelOf(a) ? b : a)) ]));
    const topOf = (ip, stop) => {
        const seen = new Set();
        while (main.has(ip) && !stop.has(main.get(ip)) && !seen.has(ip)) {
            seen.add(ip);
            ip = main.get(ip);
        }
        return ip;
    };
    const size = new Map();
    for (const ip of members) {
        if (main.has(ip)) {
            const top = topOf(ip, new Map());
            size.set(top, (size.get(top) || 0) + 1);
        }
    }
    const root = members.slice().sort((a, b) => (main.has(a) ? 1 : 0) - (main.has(b) ? 1 : 0)
        || (size.get(b) || 0) - (size.get(a) || 0)
        || (cfgParent.has(a) ? 1 : 0) - (cfgParent.has(b) ? 1 : 0)
        || adj.get(b).size - adj.get(a).size || cmp(a, b))[0];

    const depth = new Map([ [ root, 0 ] ]);
    const order = [ root ];
    const parentOf = new Map();
    let row = [ root ];
    while (order.length < members.length) {
        const next = new Map();
        for (const u of row) {
            for (const v of adj.get(u)) {
                if (!depth.has(v) && (!main.has(v) || main.get(v) === u)) {
                    next.set(v, [ ...(next.get(v) || []), u ]);
                }
            }
        }
        if (!next.size) {
            // only reachable through one of its own children: bring in the top of that drawn tree
            for (const u of order) {
                const v = [ ...adj.get(u) ].sort(cmp).find((x) => !depth.has(x));
                if (v) {
                    next.set(topOf(v, depth), [ u ]);
                    break;
                }
            }
        }
        if (!next.size) {
            break;
        }
        row = [ ...next.keys() ].sort(cmp);
        for (const v of row) {
            const pref = next.get(v).filter((u) => cfgParent.get(v)?.has(u));
            const up = (pref.length ? pref : next.get(v)).sort((a, b) => adj.get(b).size - adj.get(a).size || cmp(a, b))[0];
            depth.set(v, depth.get(up) + 1);
            parentOf.set(v, up);
            order.push(v);
        }
    }
    order.sort((a, b) => depth.get(a) - depth.get(b));
    const children = new Map(order.map((x) => [ x, [] ]));
    for (const [ v, up ] of parentOf) {
        children.get(up).push(v);
    }
    for (const list of children.values()) {
        list.sort(cmp);
    }
    return { root, order, depth, children, parentOf };
}

/**
 * Split the graph into connected components and build a spanning tree (by uplink) for each.
 * @param {string[]} ips
 * @param {{a:string,b:string,parent?:string|null}[]} edges
 * @param {string} rootIp preferred root
 * @param {(ip:string)=>string} nameOf
 */
function buildForest(ips, edges, rootIp, nameOf) {
    const all = [ ...new Set(ips) ];
    const adj = new Map(all.map((ip) => [ ip, new Set() ]));
    const cfgParent = new Map();
    const manualParents = new Map(); // child -> parents drawn by the user: these decide who is on top
    for (const e of edges) {
        if (!adj.has(e.a) || !adj.has(e.b) || e.a === e.b) {
            continue;
        }
        if (e.manual && e.parent) {
            const child = e.parent === e.a ? e.b : e.a;
            manualParents.set(child, [ ...(manualParents.get(child) || []), e.parent ]);
        }
        adj.get(e.a).add(e.b);
        adj.get(e.b).add(e.a);
        if (e.parent) {
            const child = e.parent === e.a ? e.b : e.a;
            if (!cfgParent.has(child)) {
                cfgParent.set(child, new Set());
            }
            cfgParent.get(child).add(e.parent);
        }
    }
    const cmp = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);
    const connected = all.filter((ip) => adj.get(ip).size > 0).sort(cmp);
    const orphans = all.filter((ip) => adj.get(ip).size === 0).sort(cmp);

    const seen = new Set();
    const comps = [];
    for (const start of connected) {
        if (seen.has(start)) {
            continue;
        }
        const members = [ start ];
        seen.add(start);
        for (let i = 0; i < members.length; i++) {
            for (const v of adj.get(members[i])) {
                if (!seen.has(v)) {
                    seen.add(v);
                    members.push(v);
                }
            }
        }
        // a root picked by the user wins over the drawn direction
        if (!(rootIp && members.includes(rootIp)) && members.some((ip) => manualParents.has(ip))) {
            comps.push(directedTree(members, adj, manualParents, cfgParent, cmp));
            continue;
        }
        const root = rootIp && members.includes(rootIp)
            ? rootIp
            : members.slice().sort((a, b) => (cfgParent.has(a) ? 1 : 0) - (cfgParent.has(b) ? 1 : 0) || adj.get(b).size - adj.get(a).size || cmp(a, b))[0];

        const depth = new Map([ [ root, 0 ] ]);
        const order = [ root ];
        for (let i = 0; i < order.length; i++) {
            for (const v of [ ...adj.get(order[i]) ].sort(cmp)) {
                if (!depth.has(v)) {
                    depth.set(v, depth.get(order[i]) + 1);
                    order.push(v);
                }
            }
        }
        const children = new Map(order.map((x) => [ x, [] ]));
        const parentOf = new Map();
        for (const v of order.slice(1)) {
            const up = [ ...adj.get(v) ].filter((u) => depth.get(u) === depth.get(v) - 1);
            const pref = up.filter((u) => cfgParent.get(v)?.has(u));
            const pool = (pref.length ? pref : up).sort((a, b) => adj.get(b).size - adj.get(a).size || cmp(a, b));
            children.get(pool[0]).push(v);
            parentOf.set(v, pool[0]);
        }
        for (const list of children.values()) {
            list.sort(cmp);
        }
        comps.push({ root, order, depth, children, parentOf });
    }
    comps.sort((x, y) => Number(y.depth.has(rootIp)) - Number(x.depth.has(rootIp)) || y.order.length - x.order.length || cmp(x.root, y.root));
    return { comps, orphans, adj };
}

/**
 * Radial (spider web) layout of one component. Every branch owns its own angular sector.
 * @param {object} c component from buildForest
 * @param {number} rows rows used to stack leaf devices
 * @param {number} stretch horizontal stretch for wide screens (>= 1)
 */
function radialLayout(c, rows, stretch) {
    const { root, order, depth, children } = c;
    const isLeaf = (v) => children.get(v).length === 0;
    const weight = new Map();
    const leafSlots = new Map();
    for (let i = order.length - 1; i >= 0; i--) {
        const v = order[i];
        const leaves = children.get(v).filter(isLeaf).length;
        leafSlots.set(v, Math.ceil(leaves / rows));
        const inner = children.get(v).filter((x) => !isLeaf(x)).reduce((s, x) => s + weight.get(x), 0);
        weight.set(v, Math.max(1, inner + leafSlots.get(v)));
    }
    const slot = (Math.PI * 2) / Math.max(weight.get(root), 8);

    // smallest sector weight per ring decides how far out that ring must be
    const minW = [];
    for (const v of order) {
        if (!isLeaf(v)) {
            const d = depth.get(v);
            minW[d] = Math.min(minW[d] ?? Infinity, weight.get(v));
            if (leafSlots.get(v)) {
                minW[d + 1] = 1;
            }
        }
    }
    const radius = [ 0 ];
    const maxDepth = depth.get(order[order.length - 1]);
    for (let d = 1; d <= maxDepth; d++) {
        radius[d] = Math.max(radius[d - 1] + RING, GAP / Math.min(Math.PI, (minW[d] ?? 1) * slot));
    }

    const pos = new Map([ [ root, { x: 0, y: 0 } ] ]);
    const sector = new Map([ [ root, [ -Math.PI / 2, Math.PI * 1.5 ] ] ]);
    const at = (angle, r) => ({ x: Math.cos(angle) * r * stretch, y: Math.sin(angle) * r });
    for (const v of order) {
        if (isLeaf(v)) {
            continue;
        }
        const [ from, to ] = sector.get(v);
        const inner = children.get(v).filter((x) => !isLeaf(x));
        const leaves = children.get(v).filter(isLeaf);
        const cols = leafSlots.get(v);
        const total = inner.reduce((s, x) => s + weight.get(x), 0) + cols;
        const unit = (to - from) / total;
        let a = from;
        const placeLeaves = () => {
            const d = depth.get(v) + 1;
            leaves.forEach((leaf, i) => {
                const angle = a + ((i % cols) + 0.5) * unit;
                pos.set(leaf, at(angle, radius[d] + Math.floor(i / cols) * GAP));
            });
            a += cols * unit;
        };
        // keep the leaf fan in the middle of the sector, branches on both sides
        const mid = Math.ceil(inner.length / 2);
        inner.forEach((x, i) => {
            if (i === mid && leaves.length) {
                placeLeaves();
            }
            const span = weight.get(x) * unit;
            sector.set(x, [ a, a + span ]);
            pos.set(x, at(a + span / 2, radius[depth.get(x)]));
            a += span;
        });
        if (leaves.length && mid >= inner.length) {
            placeLeaves();
        }
    }
    return { pos, radius: radius[maxDepth] || RING };
}

/**
 * Top-down tree of one component. Hubs are cards, leaf devices hang below as a compact cluster.
 * With two tiers, sibling access hubs alternate between an upper and a lower row to halve the width.
 * @param {object} c component
 * @param {number} cols columns of a leaf cluster
 * @param {number} tiers 1 or 2
 */
function treeLayout(c, cols, tiers, stagger = true) {
    const { root, order, children } = c;
    const isLeaf = (v) => v !== root && children.get(v).length === 0;
    const isAccessHub = (v) => !isLeaf(v) && children.get(v).every(isLeaf);
    const clusterW = (n) => Math.min(cols, n) * GAP + GAP / 2;
    const clusterH = (n) => Math.ceil(n / cols) * GAP;
    const width = new Map();
    const blocks = new Map();
    for (let i = order.length - 1; i >= 0; i--) {
        const v = order[i];
        if (isLeaf(v)) {
            continue;
        }
        const inner = children.get(v).filter((x) => !isLeaf(x));
        const leaves = children.get(v).filter(isLeaf);
        const access = inner.filter(isAccessHub);
        const stacked = tiers === 2 && access.length >= 4 ? access : [];
        const list = inner.filter((x) => !stacked.includes(x)).map((x) => ({ node: x, w: width.get(x) }));
        if (stacked.length) {
            const step = Math.max(...stacked.map((x) => width.get(x))) + 14;
            list.push({ stacked, step, w: ((stacked.length + 1) / 2) * step - 14 });
        }
        if (leaves.length) {
            list.splice(Math.ceil(list.length / 2), 0, { leaves, w: clusterW(leaves.length) });
        }
        blocks.set(v, list);
        width.set(v, Math.max(CARD_W + 18, list.reduce((s, b) => s + b.w + 14, 0)));
    }

    const pos = new Map();
    const left = new Map([ [ root, 0 ] ]);
    const top = new Map([ [ root, 0 ] ]);
    const via = new Map();
    for (const v of order) {
        if (isLeaf(v)) {
            continue;
        }
        const list = blocks.get(v);
        const used = list.reduce((s, b) => s + b.w + 14, 0);
        let x = left.get(v) + (width.get(v) - used) / 2 + 7;
        const y = top.get(v);
        pos.set(v, { x: left.get(v) + width.get(v) / 2, y, card: true, via: via.get(v) });
        for (const b of list) {
            if (b.node) {
                left.set(b.node, x);
                top.set(b.node, y + LEVEL);
            } else if (b.stacked) {
                const upperH = Math.max(...b.stacked.filter((_, i) => i % 2 === 0).map((h) => clusterH(children.get(h).length)));
                b.stacked.forEach((hub, i) => {
                    left.set(hub, x + (i * b.step) / 2 + (b.step - 14 - width.get(hub)) / 2);
                    top.set(hub, y + LEVEL + (i % 2) * (upperH + 100));
                    if (i % 2) {
                        via.set(hub, y + LEVEL);
                    }
                });
            } else {
                const n = Math.min(cols, b.leaves.length);
                b.leaves.forEach((leaf, i) => {
                    const row = Math.floor(i / n);
                    pos.set(leaf, { x: x + ((i % n) + 0.5) * GAP + (stagger ? (row % 2) * (GAP / 2) : GAP / 4), y: y + 76 + row * GAP });
                });
            }
            x += b.w + 14;
        }
    }
    return { pos };
}

/** Push overlapping nodes apart using a spatial grid. */
function separateNodes(pos, minDist = GAP) {
    const nodes = [ ...pos.values() ];
    for (let iter = 0; iter < 40; iter++) {
        const grid = new Map();
        let moved = false;
        for (let i = 0; i < nodes.length; i++) {
            const a = nodes[i];
            const cx = Math.floor(a.x / minDist);
            const cy = Math.floor(a.y / minDist);
            for (let gx = cx - 1; gx <= cx + 1; gx++) {
                for (let gy = cy - 1; gy <= cy + 1; gy++) {
                    for (const b of grid.get(`${gx},${gy}`) || []) {
                        let dx = a.x - b.x;
                        let dy = a.y - b.y;
                        let d = Math.hypot(dx, dy);
                        if (d >= minDist - 0.5) {
                            continue;
                        }
                        if (d < 0.01) {
                            dx = Math.cos(i);
                            dy = Math.sin(i);
                            d = 1;
                        }
                        const push = (minDist - d) / d / 2;
                        a.x += dx * push;
                        a.y += dy * push;
                        b.x -= dx * push;
                        b.y -= dy * push;
                        moved = true;
                    }
                }
            }
            const key = `${cx},${cy}`;
            if (!grid.has(key)) {
                grid.set(key, []);
            }
            grid.get(key).push(a);
        }
        if (!moved) {
            break;
        }
    }
}

/**
 * Pushes apart device cards and leaf dots whose real footprints overlap.
 * Cards are wide rectangles, so a point-distance check (separateNodes) lets them sit on top of each other.
 * Only x moves: a row stays a row, and links are redrawn from the final positions.
 */
function separateBoxes(pos, passes = 40) {
    const GAP_X = 10;
    const items = [ ...pos.values() ].map((p) => ({
        p,
        hw: (p.card ? CARD_W + 8 : GAP * 0.6) / 2,
        hh: (p.card ? CARD_H + 8 : GAP * 0.6) / 2,
    }));
    const reach = CARD_W + 8 + GAP_X; // widest possible pair distance that can still overlap
    for (let pass = 0; pass < passes; pass++) {
        items.sort((a, b) => a.p.x - b.p.x);
        let moved = false;
        for (let i = 0; i < items.length; i++) {
            const a = items[i];
            for (let j = i + 1; j < items.length; j++) {
                const b = items[j];
                const dx = b.p.x - a.p.x;
                if (dx > reach) {
                    break; // sorted by x: nothing further right can overlap a
                }
                const dy = Math.abs(b.p.y - a.p.y);
                const need = a.hw + b.hw + GAP_X;
                if (dx < need && dy < a.hh + b.hh) {
                    const push = (need - dx) / 2;
                    a.p.x -= push;
                    b.p.x += push;
                    moved = true;
                }
            }
        }
        if (!moved) {
            break;
        }
    }
}

/** Organic force-directed layout (neural net), seeded from the radial layout so it is deterministic. */
function neuralLayout(c, adj, aspect) {
    const { pos } = radialLayout(c, 4, aspect);
    const ids = c.order;
    const p = ids.map((id) => pos.get(id));
    const index = new Map(ids.map((id, i) => [ id, i ]));
    const links = [];
    for (const a of ids) {
        for (const b of adj.get(a)) {
            if (a < b) {
                links.push([ index.get(a), index.get(b) ]);
            }
        }
    }
    const k = GAP * 1.25;
    const steps = ids.length > 700 ? 60 : 180;
    for (let step = 0; step < steps; step++) {
        const move = p.map((q) => ({ x: (-q.x * 0.02) / aspect, y: -q.y * 0.02 * aspect }));
        for (let i = 0; i < p.length; i++) {
            for (let j = i + 1; j < p.length; j++) {
                const dx = p[i].x - p[j].x;
                const dy = p[i].y - p[j].y;
                const d2 = dx * dx + dy * dy || 1;
                if (d2 < k * k * 25) {
                    const f = (k * k) / d2;
                    move[i].x += dx * f;
                    move[i].y += dy * f;
                    move[j].x -= dx * f;
                    move[j].y -= dy * f;
                }
            }
        }
        for (const [ i, j ] of links) {
            const dx = p[i].x - p[j].x;
            const dy = p[i].y - p[j].y;
            const f = (Math.hypot(dx, dy) / k) * 0.35;
            move[i].x -= dx * f;
            move[i].y -= dy * f;
            move[j].x += dx * f;
            move[j].y += dy * f;
        }
        const heat = 30 * (1 - step / steps) + 1;
        p.forEach((q, i) => {
            const len = Math.hypot(move[i].x, move[i].y) || 1;
            q.x += (move[i].x / len) * Math.min(len, heat);
            q.y += (move[i].y / len) * Math.min(len, heat);
        });
    }
    // widen to the shape of the screen (only ever moves nodes further apart)
    const b = boundsOf(pos.values());
    const widen = Math.min(1.9, Math.max(1, aspect / ((b.maxX - b.minX) / (b.maxY - b.minY))));
    for (const q of pos.values()) {
        q.x *= widen;
    }
    separateNodes(pos, GAP);
    return { pos };
}

function boundsOf(points) {
    const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const p of points) {
        const half = p.card ? CARD_W / 2 : 14;
        b.minX = Math.min(b.minX, p.x - half);
        b.maxX = Math.max(b.maxX, p.x + half);
        b.minY = Math.min(b.minY, p.y - 18);
        b.maxY = Math.max(b.maxY, p.y + 26);
    }
    return b.minX === Infinity ? { minX: 0, minY: 0, maxX: 0, maxY: 0 } : b;
}

/** Place the components in rows so the whole picture has roughly the shape of the screen. */
function packComponents(parts, orphans, aspect) {
    const boxes = parts.map((part) => ({ part, b: boundsOf(part.pos.values()) }));
    const margin = GAP * 2;
    const area = boxes.reduce((s, x) => s + (x.b.maxX - x.b.minX + margin) * (x.b.maxY - x.b.minY + margin), 0);
    const limit = Math.max(Math.sqrt(area * aspect), ...boxes.map((x) => x.b.maxX - x.b.minX), 0);
    const pos = new Map();
    const webs = [];
    let x = 0;
    let y = 0;
    let rowH = 0;
    for (const { part, b } of boxes) {
        const w = b.maxX - b.minX;
        if (x > 0 && x + w > limit) {
            x = 0;
            y += rowH + margin;
            rowH = 0;
        }
        const dx = x - b.minX;
        const dy = y - b.minY;
        for (const [ ip, p ] of part.pos) {
            pos.set(ip, { ...p, x: p.x + dx, y: p.y + dy, via: p.via === undefined ? undefined : p.via + dy });
        }
        if (part.web) {
            webs.push({ ...part.web, cx: part.web.cx + dx, cy: part.web.cy + dy });
        }
        x += w + margin;
        rowH = Math.max(rowH, b.maxY - b.minY);
    }
    let orphanY = 0;
    if (orphans.length) {
        const linked = boundsOf(pos.values());
        const linkedW = pos.size ? linked.maxX - linked.minX : 0;
        const top = pos.size ? linked.maxY - linked.minY + GAP * 2 : 0;
        // the column count that lets the whole picture be shown at the largest zoom, so the screen width is used
        let cols = 1;
        let best = 0;
        for (let c = 1; c <= orphans.length; c++) {
            const score = Math.min(aspect / Math.max(linkedW, c * GAP), 1 / (top + Math.ceil(orphans.length / c) * GAP));
            if (score > best) {
                best = score;
                cols = c;
            }
        }
        const x0 = pos.size ? (linked.minX + linked.maxX - cols * GAP) / 2 : 0; // centred under the linked devices
        orphanY = pos.size ? linked.maxY + GAP * 2 : 0;
        orphans.forEach((ip, i) => {
            pos.set(ip, { x: x0 + ((i % cols) + 0.5) * GAP, y: orphanY + Math.floor(i / cols) * GAP });
        });
    }
    return { pos, webs, orphanY };
}

/**
 * @param {string} theme web | tree | neural
 * @param {string[]} ips
 * @param {{a:string,b:string,parent?:string|null}[]} edges
 * @param {string} rootIp
 * @param {(ip:string)=>string} nameOf
 * @param {{w:number,h:number}} viewport
 */
function buildLayout(theme, ips, edges, rootIp, nameOf = (x) => x, viewport = { w: 1200, h: 700 }, fixed = null) {
    const forest = buildForest(ips, edges, rootIp, nameOf);
    const aspect = Math.min(3, Math.max(0.6, viewport.w / Math.max(viewport.h, 1)));
    const stretch = Math.min(2, Math.max(1, aspect));

    const assemble = (param) => {
        const parts = forest.comps.map((c) => {
            if (theme === "tree") {
                return treeLayout(c, ...param);
            }
            if (theme === "cyber") {
                return treeLayout(c, ...param, false);
            }
            if (theme === "neural") {
                return neuralLayout(c, forest.adj, stretch);
            }
            const r = radialLayout(c, param, stretch);
            separateNodes(r.pos, GAP);
            if (c.order.length >= 6) {
                r.web = { cx: 0, cy: 0, rx: (r.radius + GAP * 2) * stretch, ry: r.radius + GAP * 2 };
            }
            return r;
        });
        const packed = packComponents(parts, forest.orphans, aspect);
        if (theme === "tree" || theme === "cyber") {
            separateBoxes(packed.pos);
        }
        return packed;
    };

    // try several cluster shapes and keep the one that can be shown at the largest zoom
    const params = theme === "tree" || theme === "cyber" ? [ 2, 3, 4, 6, 10, 16, 24 ].flatMap((cols) => [[ cols, 1 ], [ cols, 2 ]]) : theme === "web" ? [ 2, 3, 4, 5 ] : [ 0 ];
    let best = null;
    for (const param of params) {
        const res = assemble(param);
        const bounds = boundsOf(res.pos.values());
        const score = Math.min(viewport.w / (bounds.maxX - bounds.minX || 1), viewport.h / (bounds.maxY - bounds.minY || 1));
        if (!best || score > best.score) {
            best = { ...res, bounds, score };
        }
    }

    const tree = new Set();
    const parentOf = new Map();
    for (const c of forest.comps) {
        for (const [ child, parent ] of c.parentOf) {
            tree.add(edgeKey(child, parent));
            parentOf.set(child, parent);
        }
    }
    for (const c of forest.comps) {
        for (const [ ip, level ] of c.depth) {
            best.pos.get(ip).level = level;
        }
    }

    // positions dragged in the editor win; the devices without one keep their automatic shape as a block under them
    let webs = best.webs;
    let bounds = best.bounds;
    if (fixed && fixed.size) {
        const placed = [];
        const rest = [];
        for (const [ ip, p ] of best.pos) {
            const f = fixed.get(ip);
            if (f) {
                p.x = f.x;
                p.y = f.y;
                placed.push(p);
            } else {
                rest.push(p);
            }
        }
        if (placed.length && rest.length) {
            const pb = boundsOf(placed);
            const rb = boundsOf(rest);
            const dx = pb.minX - rb.minX;
            const dy = pb.maxY + GAP * 3 - rb.minY;
            for (const p of rest) {
                p.x += dx;
                p.y += dy;
            }
        }
        if (placed.length) {
            webs = []; // the radial rings no longer match the moved devices
            bounds = boundsOf(best.pos.values());
        }
    }
    return { theme, pos: best.pos, webs, orphanY: best.orphanY, bounds, orphans: forest.orphans, tree, parentOf };
}

/** SVG path of one link, drawn from the upstream end (p1) to the downstream end (p2). */
function edgePath(theme, p1, p2, isTree) {
    const f = (n) => Math.round(n * 10) / 10;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    if (theme === "cyber" && isTree) {
        // circuit-board routing: shared bus under the parent, then straight lines that stay between devices
        const y1 = p1.y + (p1.card ? CARD_H / 2 : 0);
        const bus = y1 + 24;
        if (p2.card) {
            return `M${f(p1.x)} ${f(y1)}V${f(bus)}H${f(p2.x)}V${f(p2.y - CARD_H / 2)}`;
        }
        const lane = p2.x - GAP / 2;
        return `M${f(p1.x)} ${f(y1)}V${f(bus)}H${f(lane)}V${f(p2.y)}H${f(p2.x)}`;
    }
    if (theme === "tree" && isTree) {
        const y1 = p1.y + (p1.card ? CARD_H / 2 : 0);
        const y2 = p2.y - (p2.card ? CARD_H / 2 : 0);
        if (p2.via !== undefined) {
            const yv = p2.via - CARD_H;
            const half = (yv - y1) * 0.55;
            return `M${f(p1.x)} ${f(y1)}C${f(p1.x)} ${f(y1 + half)} ${f(p2.x)} ${f(yv - half)} ${f(p2.x)} ${f(yv)}L${f(p2.x)} ${f(y2)}`;
        }
        const bend = (y2 - y1) * 0.55;
        return `M${f(p1.x)} ${f(y1)}C${f(p1.x)} ${f(y1 + bend)} ${f(p2.x)} ${f(y2 - bend)} ${f(p2.x)} ${f(y2)}`;
    }
    const bend = theme === "web" ? (isTree ? 0.07 : 0.16) : theme === "neural" ? (isTree ? 0.03 : 0.1) : 0.18;
    return `M${f(p1.x)} ${f(p1.y)}Q${f(mx - dy * bend)} ${f(my + dx * bend)} ${f(p2.x)} ${f(p2.y)}`;
}

/** Decorative spider web behind a radial component: spokes plus sagging rings. */
function webPath({ cx, cy, rx, ry }) {
    const spokes = 18;
    const f = (n) => Math.round(n);
    const pt = (i, s) => {
        const a = (i / spokes) * Math.PI * 2 + (i % 2) * 0.05;
        return [ cx + Math.cos(a) * rx * s, cy + Math.sin(a) * ry * s ];
    };
    let d = "";
    for (let i = 0; i < spokes; i++) {
        const [ x, y ] = pt(i, 1.1);
        d += `M${f(cx)} ${f(cy)}L${f(x)} ${f(y)}`;
    }
    for (let ring = 1; ring <= 8; ring++) {
        const s = Math.pow(ring / 8, 0.9);
        for (let i = 0; i < spokes; i++) {
            const a = pt(i, s);
            const b = pt(i + 1, s);
            const q = [ cx + ((a[0] + b[0]) / 2 - cx) * 0.9, cy + ((a[1] + b[1]) / 2 - cy) * 0.9 ];
            d += `M${f(a[0])} ${f(a[1])}Q${f(q[0])} ${f(q[1])} ${f(b[0])} ${f(b[1])}`;
        }
    }
    return d;
}

/** Faint background "dendrites" between close neurons (decoration only, not real links). */
function dendritePath(pos) {
    const list = [ ...pos.values() ];
    let d = "";
    list.forEach((a, i) => {
        const near = [];
        for (let j = i + 1; j < list.length; j++) {
            const dist = Math.hypot(list[j].x - a.x, list[j].y - a.y);
            if (dist < GAP * 2.2) {
                near.push([ dist, list[j] ]);
            }
        }
        near.sort((x, y) => x[0] - y[0]);
        for (const [ , b ] of near.slice(0, 2)) {
            d += `M${Math.round(a.x)} ${Math.round(a.y)}L${Math.round(b.x)} ${Math.round(b.y)}`;
        }
    });
    return d;
}


/** Coarse role from device name (Cisco hierarchical campus model: core / distribution / access / endpoint). */
function deviceRole(name, ip) {
    const s = `${name || ""} ${ip || ""}`.toUpperCase();
    if (/\b(CORE|ROUTER|BORDER|FW|FIREWALL|GATEWAY)\b/.test(s)) {
        return "core";
    }
    if (/\b(DIST|DISTRIBUTION|AGG|AGGREGATION|L3)\b/.test(s)) {
        return "distribution";
    }
    if (/(CCTV|DVR|NVR|CAMERA|\bCAM\b|FACE\s*-?\s*SCAN|FACE-SCAN|PRINTER|\bPC[-_]|PHONE|\bAP[-_]|WAP|ENDPOINT)/.test(s)) {
        return "endpoint";
    }
    if (/\b(SW|SWITCH|ACC|ACCESS)\b/.test(s)) {
        return "access";
    }
    return "unknown";
}

const ROLE_RANK = { core: 0, distribution: 1, access: 2, endpoint: 3, unknown: 2 };

/**
 * Soft/hard checks for a parent→child uplink (hierarchical design).
 * Hard issues should block; soft issues are warnings only.
 */
function validateUplink(parentIp, childIp, parentName, childName, existing) {
    const hard = [];
    const soft = [];
    if (!parentIp || !childIp) {
        hard.push("missing_ip");
    }
    if (parentIp === childIp) {
        hard.push("self");
    }
    // duplicate pair
    if ((existing || []).some((u) => u.parentIp === parentIp && u.childIp === childIp)) {
        hard.push("duplicate");
    }
    // cycle: child already reaches parent walking parent→child edges
    const childrenOf = new Map();
    for (const u of existing || []) {
        if (!childrenOf.has(u.parentIp)) {
            childrenOf.set(u.parentIp, []);
        }
        childrenOf.get(u.parentIp).push(u.childIp);
    }
    if (!childrenOf.has(parentIp)) {
        childrenOf.set(parentIp, []);
    }
    // tentative
    const seen = new Set();
    const stack = [ childIp ];
    while (stack.length) {
        const x = stack.pop();
        if (x === parentIp) {
            hard.push("cycle");
            break;
        }
        if (seen.has(x)) {
            continue;
        }
        seen.add(x);
        for (const y of childrenOf.get(x) || []) {
            stack.push(y);
        }
    }
    const pr = deviceRole(parentName, parentIp);
    const cr = deviceRole(childName, childIp);
    if (pr !== "unknown" && cr !== "unknown" && ROLE_RANK[pr] > ROLE_RANK[cr]) {
        soft.push("inverted_hierarchy");
    }
    if (pr === "endpoint" && (cr === "access" || cr === "distribution" || cr === "core")) {
        soft.push("endpoint_parent");
    }
    if (pr === "access" && cr === "core") {
        soft.push("access_over_core");
    }
    // opposite direction already stored
    if ((existing || []).some((u) => u.parentIp === childIp && u.childIp === parentIp)) {
        soft.push("reverse_exists");
    }
    return { hard, soft, parentRole: pr, childRole: cr };
}

// </pure>

function readPref(key, fallback) {
    try {
        return window.localStorage.getItem(key) || fallback;
    } catch {
        return fallback;
    }
}

function writePref(key, value) {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // storage blocked: the choice lasts for this visit only
    }
}

export default {
    components: { NetworkSearchBox },

    props: {
        /** Device rows of the dashboard (the current group / tag / search scope) */
        rows: { type: Array, default: () => [] },
        /** Use almost the full viewport height (for /network/map) */
        fullPage: { type: Boolean, default: false },
    },

    data() {
        return {
            available: null, // null = asking, false = the server module is missing
            topo: null,
            progress: { total: 0, done: 0, ok: 0, failed: 0 },
            community: "",
            version: "2c",
            scope: "view",
            busy: false,
            cfgMsg: null,
            discMsg: "",
            disc: null, // a discovery run being followed: { startedAt, lastSignal, prevFinished, sawRunning, mine }
            discElapsed: 0,
            discNote: "",
            discDone: "",
            discTimer: null,
            working: "", // other slow actions (import / clear)
            /* manageOpen removed: use dataPanelOpen */
            dataPanelOpen: false,
            rootIp: "",
            selectedIp: "",
            size: { w: 900, h: 560 },
            view: { x: 20, y: 20, k: 1 },
            drag: null,
            moved: false,
            userMoved: false,
            handlers: null,
            ro: null,
            editId: "", // id of the manual uplink being edited in the list ("" = none)
            editForm: { childIp: "", parentIp: "", localPort: "", parentPort: "", note: "" },
            uplinkFilter: "",
            uplinksExpanded: false,
            showUnlinked: false,
            upMsg: null,
            
            isFs: false,
            // === TOPOLOGY_DEMO begin (removable) ===
            demoOn: false,
            demoPack: null, // { rows, edges, uplinks, meta }
            // === TOPOLOGY_DEMO end ===
            theme: themeOf(readPref(THEME_KEY, "cyber")),
            animate: readPref(ANIMATE_KEY, "0") === "1",
            useSaved: readPref(SAVED_POS_KEY, "1") === "1", // use the positions dragged in the editor
            layoutStore: {}, // ip -> {x,y} last stored by the editor
            layout: markRaw(buildLayout("web", [], [], "")),
            moving: false, // dragging / zooming: effects pause so the map follows the pointer
            search: "",
            searchMiss: false,
            statusFilter: "",
            showLegend: false,
            showDownList: true,
        };
    },

    computed: {
        /** One node per IPv4 monitor host (several monitors of one device are merged; the worst status wins) */
        /** Data panel is always available on the dashboard tab; on full-page map only when opened. */
        dataPanelVisible() {
            return !this.fullPage || this.dataPanelOpen;
        },

        /** Larger screens get larger tags (in map units, so they also follow the zoom) */
        labelScale() {
            const w = this.size.w;
            return w >= 1900 ? 1.35 : w >= 1400 ? 1.15 : 1;
        },

        /**
         * Display scale of every hub card. Zoomed out, a hub is enlarged on screen so it stays readable,
         * but never so far that it reaches a neighbouring hub (the layout's own spacing sets the limit).
         */
        cardScales() {
            const k = this.view.k;
            const want = Math.min(3, Math.max(1, 0.8 / k));
            const cards = this.drawNodes.filter((n) => n.card);
            const out = new Map();
            for (const a of cards) {
                let cap = want;
                for (const b of cards) {
                    if (a === b) {
                        continue;
                    }
                    const dx = Math.abs(b.x - a.x);
                    const dy = Math.abs(b.y - a.y);
                    if (dy < 30 && dx > 0) {
                        cap = Math.min(cap, (dx - 8) / 108); // side by side: the widths must fit between centres
                    }
                    if (dx < 108 && dy > 0) {
                        cap = Math.min(cap, (dy - 8) / 30); // one above the other: the heights must fit
                    }
                }
                out.set(a.ip, Math.max(1, cap));
            }
            return out;
        },

        /** Tag of each device, keyed by IP, for the device's own group */
        labelMap() {
            return new Map(this.labels.map((l) => [ l.key, l ]));
        },

        graphNodes() {
            // === TOPOLOGY_DEMO begin (removable) ===
            const sourceRows = this.demoOn && this.demoPack ? this.demoPack.rows : this.rows;
            // === TOPOLOGY_DEMO end ===
            const m = new Map();
            for (const r of sourceRows) {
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
                // several monitors down on one device: show the longest outage
                const rep = n.rows.filter((r) => known(r) === status).sort((a, b) => (b.downMs || 0) - (a.downMs || 0))[0];
                return {
                    ip: n.ip,
                    id: rep.id,
                    name: rep.displayName || rep.name || n.ip,
                    status,
                    downFor: status === "down" ? (rep.downFor || "") : "",
                    downMs: status === "down" ? (rep.downMs || 0) : 0,
                    monitors: n.rows.map((r) => ({ id: r.id, name: r.displayName || r.name, status: known(r) })),
                };
            });
        },

        nodeByIp() {
            return new Map(this.graphNodes.map((n) => [ n.ip, n ]));
        },

        viewIps() {
            return this.graphNodes.map((n) => n.ip);
        },

        /**
         * IPs sent to the layout engine.
         * "Hide unlinked" hides every device with no link, whatever its status; down ones stay in the Down list.
         */
        mapIps() {
            if (this.showUnlinked) {
                return this.viewIps;
            }
            const keep = this.linkedIps;
            // the root and the device picked from the Down list or the search are still drawn
            return this.viewIps.filter((ip) => keep.has(ip) || ip === this.rootIp || ip === this.selectedIp);
        },

        /** All links after validation */
        cleanLinks() {
            // === TOPOLOGY_DEMO begin (removable) ===
            if (this.demoOn && this.demoPack) {
                return sanitizeEdges(this.demoPack.edges);
            }
            // === TOPOLOGY_DEMO end ===
            return sanitizeEdges(this.topo?.edges);
        },

        /** Links whose both ends are devices of this view */
        graphEdges() {
            // mark the parent → child direction the user drew: the tree layout keeps it
            const drawn = new Map(this.uplinks.map((u) => [ edgeKey(u.parentIp, u.childIp), u.parentIp ]));
            return this.cleanLinks.edges
                .filter((e) => this.nodeByIp.has(e.a) && this.nodeByIp.has(e.b))
                .map((e) => (drawn.has(edgeKey(e.a, e.b)) ? { ...e, parent: drawn.get(edgeKey(e.a, e.b)), manual: true } : e));
        },

        hiddenEdges() {
            return this.cleanLinks.edges.length - this.graphEdges.length;
        },

        /** Live data cannot be trusted while the socket is down */
        stale() {
            return !this.demoOn && this.$root?.socket?.connected === false;
        },

        statusSummary() {
            return STATUSES.map((s) => ({ ...s, count: this.graphNodes.filter((n) => n.status === s.id).length }))
                .filter((s) => s.count > 0 || s.id === "down" || s.id === "up");
        },

        /** Share of answering devices; never rounds up to 100% while something is down */
        avail() {
            const n = (id) => this.statusSummary.find((s) => s.id === id)?.count || 0;
            const up = n("up");
            const total = up + n("down") + n("pending");
            if (!total) {
                return { text: "—", tone: "none" };
            }
            const pct = (up / total) * 100;
            const text = (pct === 100 ? "100" : Math.min(99.9, Math.floor(pct * 10) / 10).toFixed(1)) + "%";
            return { text, tone: pct === 100 ? "ok" : pct >= 95 ? "warn" : "bad" };
        },

        downNodes() {
            return this.graphNodes.filter((n) => n.status === "down").sort((a, b) => b.downMs - a.downMs || a.name.localeCompare(b.name, undefined, { numeric: true }));
        },

        lastDataText() {
            const newest = this.demoOn ? 0 : this.rows.reduce((m, r) => Math.max(m, r.lastBeatMs || 0), 0);
            return newest ? new Date(newest).toLocaleTimeString([], { hour12: false }) : "";
        },

        // === TOPOLOGY_DEMO begin (removable) ===
        demoMeta() {
            const m = this.demoPack?.meta;
            if (!m) {
                return "";
            }
            return `${m.cores}C/${m.dist}D/${m.access}A · ${m.edgeCount} links`;
        },
        // === TOPOLOGY_DEMO end ===

        themes() {
            return THEMES;
        },

        /** Changes only when the structure changes, so heartbeats do not recompute the layout */
        structureKey() {
            const ips = this.mapIps.slice().sort().join(",");
            const links = this.graphEdges.map((e) => `${e.a}>${e.b}>${e.parent || ""}${e.manual ? "!" : ""}`).sort().join(",");
            const shape = Math.round((this.size.w / this.size.h) * 4) / 4;
            return `${this.theme}|${this.rootIp}|${this.showUnlinked}|${shape}|${ips}|${links}|${this.fixedKey}`;
        },

        /** Positions from the editor that apply to the devices on the map (empty when switched off) */
        fixedPos() {
            const m = new Map();
            if (!this.useSaved || this.demoOn) {
                return m;
            }
            for (const ip of this.mapIps) {
                const p = this.layoutStore[ip];
                if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
                    m.set(ip, { x: p.x, y: p.y });
                }
            }
            return m;
        },

        fixedKey() {
            let k = "";
            for (const [ ip, p ] of this.fixedPos) {
                k += `${ip}:${Math.round(p.x)},${Math.round(p.y)};`;
            }
            return k;
        },

        /** Is there any editor position for a device on the map? (shows the on / off button) */
        hasSavedPos() {
            return this.mapIps.some((ip) => this.layoutStore[ip]);
        },

        rootChoices() {
            return this.graphNodes.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        },

        degree() {
            const m = new Map();
            for (const e of this.graphEdges) {
                m.set(e.a, (m.get(e.a) || 0) + 1);
                m.set(e.b, (m.get(e.b) || 0) + 1);
            }
            return m;
        },

        neighbours() {
            const set = new Set();
            for (const e of this.graphEdges) {
                if (e.a === this.selectedIp) {
                    set.add(e.b);
                } else if (e.b === this.selectedIp) {
                    set.add(e.a);
                }
            }
            return set;
        },

        drawNodes() {
            const focus = this.selectedIp;
            return this.graphNodes
                .filter((n) => this.layout.pos.has(n.ip))
                .map((n) => {
                    const p = this.layout.pos.get(n.ip);
                    const deg = this.degree.get(n.ip) || 0;
                    const info = STATUSES.find((s) => s.id === n.status);
                    const filtered = !!this.statusFilter && n.status !== this.statusFilter;
                    const linked = this.linkedIps.has(n.ip);
                    return {
                        ...n,
                        ...p,
                        hub: deg >= 4,
                        // a few steady devices breathe softly: life on the map without animating every node
                        beat: n.status === "up" && linked && hash01(`${n.ip}-beat`) < 0.04,
                        linked,
                        r: (this.theme === "tree" || this.theme === "cyber" ? 9.5 : p.level === 0 ? 16 : Math.min(14, 7.5 + Math.sqrt(deg) * (deg >= 4 ? 1.6 : 1))) + (n.status === "down" ? 2 : 0),
                        mark: info.mark,
                        statusText: this.L(info.en, info.th),
                        short: shortName(n.name, 13),
                        dim: focus ? n.ip !== focus && !this.neighbours.has(n.ip) : filtered,
                        style: { "--d": `${(hash01(n.ip) * 0.6).toFixed(2)}s` },
                    };
                });
        },

        /** Colour chosen in the editor, by link (manual uplinks only) */
        tintOf() {
            const m = new Map();
            for (const u of this.uplinks) {
                if (u && u.color && /^#[0-9a-f]{6}$/i.test(u.color)) {
                    m.set(edgeKey(u.parentIp, u.childIp), u.color);
                }
            }
            return m;
        },

        hasTint() {
            return this.drawEdges.some((e) => e.color);
        },

        drawEdges() {
            const out = [];
            const { pos, tree, parentOf, theme } = this.layout;
            const focus = this.selectedIp;
            for (const e of this.graphEdges) {
                const na = this.nodeByIp.get(e.a);
                const nb = this.nodeByIp.get(e.b);
                let from = e.a;
                let to = e.b;
                const isTree = tree.has(edgeKey(e.a, e.b));
                // draw from the upstream end so the signals flow downstream
                if (isTree ? parentOf.get(e.a) === e.b : pos.get(e.a)?.y > pos.get(e.b)?.y) {
                    from = e.b;
                    to = e.a;
                }
                const p1 = pos.get(from);
                const p2 = pos.get(to);
                if (!p1 || !p2) {
                    continue;
                }
                const sel = !!focus && (focus === e.a || focus === e.b);
                const unmatched = !!this.statusFilter && na.status !== this.statusFilter && nb.status !== this.statusFilter;
                const ports = e.ports.map((p) => `${na.name} ${p.aPort || "?"} ↔ ${nb.name} ${p.bPort || "?"}`);
                out.push({
                    key: edgeKey(e.a, e.b),
                    color: this.tintOf.get(edgeKey(e.a, e.b)) || "",
                    d: edgePath(theme, p1, p2, isTree),
                    state: e.state,
                    down: na.status === "down" || nb.status === "down",
                    sel,
                    dim: focus ? !sel : unmatched,
                    live: na.status === "up" && nb.status === "up",
                    tree: isTree,
                    // thicker branches near the trunk (tree theme)
                    style: { "--branch": `${Math.max(1.6, 5 - (p1.y / LEVEL) * 1.5).toFixed(1)}px` },
                    title: [ `${na.name} — ${nb.name}`, `${e.state} (${e.sources.join(" + ")})`, ...ports ].join("\n"),
                });
            }
            // draw dim edges first, then normal, selected last (on top)
            out.sort((a, b) => Number(a.dim) - Number(b.dim) || Number(a.sel) - Number(b.sel));
            return out;
        },

        /** The devices that pulse: the longest-down ones only, so the map stays smooth with many down devices */
        rippleIps() {
            return new Set(this.downNodes.slice(0, RIPPLE_MAX).map((n) => n.ip));
        },

        /** Moving dots (decoration, not traffic): only where both ends are up, tree links first */
        pulses() {
            const healthy = this.stale ? [] : this.drawEdges.filter((e) => e.live && !e.dim);
            const chosen = this.selectedIp ? healthy.filter((e) => e.sel) : healthy.filter((e) => e.tree);
            const step = Math.max(1, Math.ceil(chosen.length / MAX_PULSES));
            return chosen
                .filter((e, i) => i % step === 0)
                .map((e) => {
                    const h = hash01(e.key);
                    return { key: e.key, d: e.d, sel: e.sel, style: { "--t": `${(2.4 + h * 2.2).toFixed(2)}s`, "--d": `${(-h * 5).toFixed(2)}s` } };
                });
        },

        decorPaths() {
            if (this.layout.theme === "web") {
                return this.layout.webs.map(webPath);
            }
            if (this.layout.theme === "neural") {
                return [ dendritePath(this.layout.pos) ];
            }
            return [];
        },

        particles() {
            const count = 0; // enterprise visual: no ambient particles for any layout
            return Array.from({ length: count }, (_, i) => {
                const r = (k) => hash01(`${k}-${i}`);
                return {
                    id: i,
                    style: {
                        left: `${(r("x") * 100).toFixed(1)}%`,
                        top: `${(r("y") * 100).toFixed(1)}%`,
                        "--s": `${(2 + r("s") * 3).toFixed(1)}px`,
                        "--t": `${(3 + r("t") * 4).toFixed(1)}s`,
                        "--d": `${(-r("d") * 20).toFixed(1)}s`,
                    },
                };
            });
        },

        /** Keeps lines visible when the map is zoomed far out */
        lineScale() {
            // steps of 0.1: a smaller change would restyle every line for nothing
            return (Math.round(Math.min(3, Math.max(1, 0.9 / this.view.k)) * 10) / 10).toFixed(1);
        },

        /**
         * Name tags placed by priority. A tag is only kept when it covers no device and no other tag on screen.
         * Tags keep a readable size when the map is zoomed out, and show more of the name when zoomed in.
         */
        labels() {
            const { k, x, y } = this.view;
            const focus = this.selectedIp;
            const everyone = this.graphNodes.length <= 40 || k >= 1.25;
            const scale = this.labelScale;
            const charW = 6.4 * scale; // map units
            const h = Math.round(17 * scale); // map units
            const fs = 11 * scale; // map units
            const s = Math.min(3, Math.max(1, 0.8 / k)); // grows when zoomed out so it stays readable
            const maxLabels = Math.round(MAX_LABELS * scale * scale);
            const list = [];
            for (const n of this.drawNodes) {
                if (n.dim || n.card) {
                    continue; // a hub already carries its own name
                }
                const down = n.status === "down";
                let rank = 4;
                if (n.ip === focus) {
                    rank = 0;
                } else if (focus) {
                    rank = 1;
                } else if (down) {
                    rank = 2;
                } else if (n.hub || n.card) {
                    rank = 3;
                }
                if (rank < 4 || everyone) {
                    list.push({ n, rank, down, deg: this.degree.get(n.ip) || 0 });
                }
            }
            list.sort((a, b) => a.rank - b.rank || (a.n.level ?? 9) - (b.n.level ?? 9) || b.deg - a.deg);

            // footprint of every device on screen: a tag must not cover one of them
            const devices = this.drawNodes.map((n) => {
                const cx = n.x * k + x;
                const cy = n.y * k + y;
                if (n.card) {
                    const cs = this.cardScales.get(n.ip) || 1;
                    return { ip: n.ip, l: cx - 54 * k * cs, r: cx + 54 * k * cs, t: cy - 15 * k * cs, b: cy + 15 * k * cs };
                }
                const rr = Math.max((n.r || 6) * k, 3);
                return { ip: n.ip, l: cx - rr, r: cx + rr, t: cy - rr, b: cy + rr };
            });

            const out = [];
            const placed = [];
            for (const { n, rank, down } of list) {
                // more of the name when zoomed in (e.g. the IP suffix 200.143)
                const name = shortName(n.name, k >= 1.3 ? 32 : k >= 0.95 ? 24 : 16);
                const text = down && n.downFor ? `${name} · ${n.downFor}` : name;
                const padL = h * 0.95; // room for the status LED on the left
                const w = text.length * charW + 14 + padL; // map units
                const y0 = n.r + 3; // map units, below the device
                const sx = n.x * k + x;
                const top = n.y * k + y + y0 * k;
                const sw = w * k * s;
                const sh = h * k * s;
                const box = { l: sx - sw / 2, r: sx + sw / 2, t: top, b: top + sh };
                if (box.r < 0 || box.l > this.size.w || box.b < 0 || box.t > this.size.h) {
                    continue;
                }
                if (rank > 0) {
                    const hitsDevice = devices.some((d) => d.ip !== n.ip && boxesHit(box, d));
                    const hitsTag = placed.some((b) => boxesHit(box, b));
                    if (hitsDevice || hitsTag) {
                        continue;
                    }
                }
                placed.push(box);
                out.push({ key: n.ip, w, h, fs, ty: h - 5 * scale, y0, s, text, down, strong: rank === 0 });
                if (out.length >= maxLabels) {
                    break;
                }
            }
            return out;
        },

        selected() {
            return this.drawNodes.find((n) => n.ip === this.selectedIp) || null;
        },

        selectedLinks() {
            const ip = this.selectedIp;
            return this.graphEdges
                .filter((e) => e.a === ip || e.b === ip)
                .map((e) => {
                    const other = e.a === ip ? e.b : e.a;
                    return {
                        ip: other,
                        name: this.nodeByIp.get(other).name,
                        state: e.state,
                        sources: e.sources,
                        upstream: e.parent === other,
                        ports: e.ports.map((p) => `${(e.a === ip ? p.aPort : p.bPort) || "?"} ↔ ${(e.a === ip ? p.bPort : p.aPort) || "?"}`),
                    };
                });
        },

        running() {
            return !!this.disc || !!this.topo?.running;
        },

        sourceSummary() {
            const t = this.topo;
            if (!t) {
                return "";
            }
            const c = t.counts;
            const m = (t.uplinks || []).length;
            return `cfg: ${t.cfg ? t.cfg.edgeCount : "—"} · LLDP/CDP: ${t.discovery ? t.discovery.okCount + "/" + t.discovery.deviceCount : "—"} · manual: ${m} · ${this.L("links", "เส้นเชื่อม")}: ${t.edges.length} (ok ${c.confirmed} +${c.discovered} cfg ${c["cfg-only"]} mismatch ${c["cfg-mismatch"]})`;
        },

        uplinks() {
            // === TOPOLOGY_DEMO begin (removable) ===
            if (this.demoOn && this.demoPack) {
                return this.demoPack.uplinks || [];
            }
            // === TOPOLOGY_DEMO end ===
            return (this.topo && this.topo.uplinks) || [];
        },

        unlinkedCount() {
            let n = 0;
            const keep = this.linkedIps;
            for (const ip of this.viewIps) {
                if (!keep.has(ip)) {
                    n++;
                }
            }
            return n;
        },

        /** Unlinked devices that are currently hidden */
        hiddenUnlinkedCount() {
            const shown = new Set(this.mapIps);
            return this.graphNodes.filter((n) => !shown.has(n.ip)).length;
        },

        hiddenDownCount() {
            const shown = new Set(this.mapIps);
            return this.downNodes.filter((n) => !shown.has(n.ip)).length;
        },

        linkedIps() {
            const s = new Set();
            for (const e of this.graphEdges) {
                s.add(e.a);
                s.add(e.b);
            }
            for (const u of this.uplinks) {
                if (u.childIp) {
                    s.add(u.childIp);
                }
                if (u.parentIp) {
                    s.add(u.parentIp);
                }
            }
            return s;
        },

        /** Something the auto map (cfg import / LLDP-CDP discovery) can clear */
        hasAuto() {
            return !!(this.topo && (this.topo.cfg || this.topo.discovery));
        },

        filteredUplinks() {
            const q = String(this.uplinkFilter || "").trim().toLowerCase();
            let list = this.uplinks || [];
            if (q) {
                list = list.filter((u) =>
                    String(u.childIp || "").includes(q)
                    || String(u.parentIp || "").includes(q)
                    || String(u.note || "").toLowerCase().includes(q)
                    || String(this.nameOf(u.childIp) || "").toLowerCase().includes(q)
                    || String(this.nameOf(u.parentIp) || "").toLowerCase().includes(q)
                );
            }
            return list;
        },

        /** Numbered rows (1 = oldest saved order in list). Collapsed to 3 unless expanded. */
        visibleUplinks() {
            const all = this.filteredUplinks || [];
            // stable sequence from full uplinks list order
            const seqOf = new Map((this.uplinks || []).map((u, i) => [ u.id, i + 1 ]));
            const rows = all.map((u) => ({ u, seq: seqOf.get(u.id) || 0 }));
            if (this.uplinksExpanded || rows.length <= 3) {
                return rows;
            }
            return rows.slice(0, 3);
        },


        cfgText() {
            const c = this.topo.cfg;
            return this.L(
                `Imported ${this.when(c.importedAt)}: ${c.hostCount} hosts, ${c.edgeCount} parent links, ${c.unresolvedCount} unresolved${c.cycles ? ", " + c.cycles + " cycle(s)" : ""}.`,
                `นำเข้าเมื่อ ${this.when(c.importedAt)}: ${c.hostCount} hosts, ${c.edgeCount} parents, ไม่พบ parent ${c.unresolvedCount}${c.cycles ? ", วนลูป " + c.cycles : ""}`
            );
        },

        discShort() {
            const n = this.progress.total ? ` ${this.progress.done}/${this.progress.total}` : "…";
            return this.L("Discovering", "กำลังค้นพบ") + n;
        },

        elapsedText() {
            const s = this.discElapsed;
            return `${this.L("elapsed", "ผ่านไป")} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
        },

        discoveryText() {
            const d = this.topo.discovery;
            return this.L(
                `Last run ${this.when(d.finishedAt)} (SNMP ${d.version}): ${d.okCount} answered, ${d.failedCount} failed, ${d.noNeighborCount} without LLDP/CDP neighbours, ${d.unresolvedCount} neighbours not matched to a monitor.`,
                `รอบล่าสุด ${this.when(d.finishedAt)} (SNMP ${d.version}): ตอบ ${d.okCount}, ล้มเหลว ${d.failedCount}, ไม่มีเพื่อนบ้าน LLDP/CDP ${d.noNeighborCount}, จับคู่กับ monitor ไม่ได้ ${d.unresolvedCount}`
            );
        },
    },

    watch: {
        nodeByIp(map) {
            if (this.selectedIp && !map.has(this.selectedIp)) {
                this.selectedIp = "";
            }
            if (this.rootIp && !map.has(this.rootIp)) {
                this.rootIp = "";
            }
            if (this.statusFilter && ![ ...map.values() ].some((n) => n.status === this.statusFilter)) {
                this.statusFilter = "";
            }
        },
        structureKey() {
            this.relayout();
        },
        topo: {
            immediate: true,
            handler(t) {
                if (t && t.layout && typeof t.layout === "object") {
                    this.layoutStore = t.layout;
                }
                this.checkDiscovery(t);
            },
        },
        // a new theme or root re-frames the map even after the user has panned or zoomed
        search() {
            this.searchMiss = false;
        },
        theme() {
            this.userMoved = false;
        },
        rootIp() {
            this.userMoved = false;
        },
        "$root.socket.connected"(connected) {
            if (connected) {
                this.load();
            }
        },
    },

    mounted() {
        this.handlers = {
            topology: (t) => {
                if (t && typeof t === "object") {
                    this.topo = t;
                    this.available = true;
                }
            },
            topologyProgress: (p) => {
                this.progress = p || this.progress;
                const finished = this.progress.total > 0 && this.progress.done >= this.progress.total;
                if (this.disc) {
                    this.disc.lastSignal = Date.now();
                    if (finished) {
                        this.load();
                    }
                } else if (this.progress.total > 0 && !finished) {
                    this.trackDiscovery(false); // a run started elsewhere
                }
            },
        };
        try {
            const s = this.$root.getSocket();
            for (const [ ev, fn ] of Object.entries(this.handlers)) {
                s.on(ev, fn);
            }
        } catch {
            // socket not ready: load() below / the reconnect watcher will sync
        }
        this.load();
        if (typeof ResizeObserver !== "undefined") {
            this.ro = new ResizeObserver(() => {
                this.measure();
                if (!this.userMoved) {
                    this.fit();
                }
            });
            this.ro.observe(this.$refs.wrap);
        }
        this.measure();
        this.relayout();
        this._onFs = () => {
            this.isFs = !!document.fullscreenElement;
            this.$nextTick(() => {
                this.measure();
                if (!this.userMoved) {
                    this.fit();
                }
            });
        };
        document.addEventListener("fullscreenchange", this._onFs);
    },

    beforeUnmount() {
        try {
            const s = this.$root.getSocket();
            for (const [ ev, fn ] of Object.entries(this.handlers || {})) {
                s.off(ev, fn);
            }
        } catch {
            // ignore
        }
        this.ro?.disconnect();
        clearTimeout(this.movingTimer);
        clearInterval(this.discTimer);
        document.removeEventListener("fullscreenchange", this._onFs);
    },

    methods: {
        L(en, th) {
            return String(this.$i18n?.locale || "en").toLowerCase().startsWith("th") ? th : en;
        },

        when(iso) {
            const d = new Date(iso);
            return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
        },

        /**
         * Socket request with timeout.
         * @param {string} event event
         * @param {...any} args arguments
         * @returns {Promise<object>} response (ok = true)
         */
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

        async load() {
            try {
                const res = await this.call("getTopology");
                this.topo = res.topology;
                this.available = true;
            } catch {
                if (this.available === null) {
                    this.available = false;
                }
            }
        },

        async onCfgFile(e) {
            const file = e.target.files && e.target.files[0];
            e.target.value = "";
            if (!file) {
                return;
            }
            this.cfgMsg = null;
            if (file.size > MAX_CFG_BYTES) {
                this.cfgMsg = { ok: false, text: this.L("File is larger than 900 KB.", "ไฟล์ใหญ่กว่า 900 KB") };
                return;
            }
            this.busy = true;
            this.working = this.L("Importing cfg…", "กำลังนำเข้าไฟล์ cfg…");
            try {
                const res = await this.call("importTopologyCfg", await file.text());
                const s = res.summary;
                this.cfgMsg = { ok: true, text: this.L(`${s.hostCount} hosts, ${s.edgeCount} parent links imported.`, `นำเข้า ${s.hostCount} hosts, ${s.edgeCount} parents สำเร็จ`) };
            } catch (err) {
                this.cfgMsg = { ok: false, text: err.message };
            } finally {
                this.working = "";
                this.busy = false;
            }
        },

        /**
         * Follow a run until the server reports its result, whatever the start call answers.
         * @param {boolean} mine true when started with the button here
         * @returns {void}
         */
        trackDiscovery(mine) {
            if (this.disc) {
                return;
            }
            this.disc = {
                startedAt: Date.now(),
                lastSignal: Date.now(),
                prevFinished: this.topo?.discovery?.finishedAt || null,
                sawRunning: false,
                mine,
            };
            this.discElapsed = 0;
            this.discNote = "";
            this.discDone = "";
            clearInterval(this.discTimer);
            this.discTimer = setInterval(() => this.tickDiscovery(), 1000);
        },

        endDiscovery(text) {
            clearInterval(this.discTimer);
            this.disc = null;
            this.discNote = "";
            this.discDone = text;
        },

        tickDiscovery() {
            if (!this.disc) {
                return;
            }
            this.discElapsed = Math.floor((Date.now() - this.disc.startedAt) / 1000);
            if (this.discElapsed % 5 === 0) {
                this.load();
            }
            if (this.topo?.running !== true && Date.now() - this.disc.lastSignal > DISCOVERY_QUIET_MS) {
                this.endDiscovery(this.L("No more status from the server. Check the “Last run” line for the result.", "ไม่ได้รับสถานะจาก server แล้ว ให้ดูผลที่บรรทัด “รอบล่าสุด”"));
            }
        },

        /** @param {object} t topology from the server */
        checkDiscovery(t) {
            if (!t) {
                return;
            }
            if (t.running === true) {
                this.trackDiscovery(false);
                this.disc.sawRunning = true;
                this.disc.lastSignal = Date.now();
                return;
            }
            if (!this.disc) {
                return;
            }
            const d = t.discovery;
            if (d?.finishedAt && d.finishedAt !== this.disc.prevFinished) {
                this.endDiscovery(this.L(`✓ Discovery finished: ${d.okCount} answered, ${d.failedCount} failed.`, `✓ ค้นพบเสร็จแล้ว: ตอบ ${d.okCount}, ล้มเหลว ${d.failedCount}`));
            } else if (this.disc.sawRunning && t.running === false) {
                this.endDiscovery(this.L("Discovery ended.", "การค้นพบสิ้นสุดแล้ว"));
            }
        },

        async startDiscovery() {
            if (this.running) {
                return;
            }
            this.discMsg = "";
            this.progress = { total: 0, done: 0, ok: 0, failed: 0 };
            this.trackDiscovery(true); // show "working" at once, before the server answers
            try {
                await this.call("runTopologyDiscovery", {
                    community: this.community,
                    version: this.version,
                    ips: this.scope === "view" ? this.viewIps : null,
                });
                this.load();
            } catch (err) {
                if (/already in progress/i.test(err.message) && this.disc) {
                    this.disc.mine = false;
                    this.discNote = this.L("A run was already in progress: showing its status.", "มีรอบที่กำลังทำงานอยู่แล้ว กำลังติดตามสถานะของรอบนั้น (ไม่ต้องกดซ้ำ)");
                } else if (err.message === "no reply") {
                    this.discNote = this.L("The server has not answered yet, still watching.", "server ยังไม่ตอบกลับ กำลังติดตามสถานะต่อ");
                } else {
                    this.endDiscovery("");
                    this.discMsg = err.message;
                }
            }
        },

        async stopDiscovery() {
            try {
                await this.call("stopTopologyDiscovery");
                this.endDiscovery(this.L("Discovery stopped.", "หยุดการค้นพบแล้ว"));
                this.load();
            } catch (err) {
                this.discMsg = err.message;
            }
        },

        async clear(what) {
            if (!window.confirm(this.L("Remove these map data?", "ลบข้อมูลแผนที่ส่วนนี้?"))) {
                return;
            }
            this.working = this.L("Clearing…", "กำลังล้างข้อมูล…");
            try {
                await this.call("clearTopology", what);
                this.discDone = this.L("✓ Cleared.", "✓ ล้างข้อมูลแล้ว");
            } catch (err) {
                this.discMsg = err.message;
            } finally {
                this.working = "";
            }
        },

        nameOf(ip) {
            return this.nodeByIp.get(ip)?.name || "";
        },


        toggleDataPanel() {
            this.dataPanelOpen = !this.dataPanelOpen;
        },

        onDataPanelToggle(e) {
            // Keep Vue state in sync with the native <details> open flag
            this.dataPanelOpen = !!(e && e.target && e.target.open);
        },

        /** Remove everything the auto map produced (cfg parents + LLDP/CDP links); manual uplinks stay. */
        async clearAuto() {
            if (this.busy || this.running || !this.hasAuto) {
                return;
            }
            if (!window.confirm(this.L("Clear the auto map (cfg parents + LLDP/CDP links)? Manual uplinks are kept.", "ล้างแผนที่อัตโนมัติ (parents จาก cfg + เส้น LLDP/CDP)? เส้นที่กำหนดเองจะยังอยู่"))) {
                return;
            }
            this.busy = true;
            this.working = this.L("Clearing…", "กำลังล้างข้อมูล…");
            try {
                await this.call("clearTopology", "auto");
                this.cfgMsg = null;
                this.discMsg = "";
            } catch (err) {
                this.dataPanelOpen = true;
                this.discMsg = err.message;
            } finally {
                this.working = "";
                this.busy = false;
            }
        },

        /** Picking a device from the suggestion list searches at once. */
        onSearchPick(n) {
            this.search = n.ip;
            this.runSearch();
        },

        startEdit(u) {
            this.upMsg = null;
            this.editId = u.id;
            this.editForm = { parentIp: u.parentIp, childIp: u.childIp, localPort: u.localPort || "", parentPort: u.parentPort || "", note: u.note || "" };
        },

        cancelEdit() {
            this.editId = "";
        },

        async saveEdit() {
            if (this.busy || !this.editId) {
                return;
            }
            this.upMsg = null;
            const parentIp = String(this.editForm.parentIp || "").trim();
            const childIp = String(this.editForm.childIp || "").trim();
            const check = validateUplink(
                parentIp,
                childIp,
                this.nameOf(parentIp),
                this.nameOf(childIp),
                this.uplinks.filter((u) => u.id !== this.editId)
            );
            const hardText = {
                missing_ip: this.L("Parent and child IP are required.", "ต้องระบุ IP แม่และลูก"),
                self: this.L("Parent and child cannot be the same device.", "แม่กับลูกต้องไม่ใช่อุปกรณ์เดียวกัน"),
                duplicate: this.L("This parent → child link already exists.", "มีเส้นแม่ → ลูกคู่นี้แล้ว"),
                cycle: this.L("This link would create a cycle (child already leads back to parent).", "เส้นนี้จะทำให้เกิดวงจร (ลูกชี้กลับไปหาแม่ได้)"),
            };
            if (check.hard.length) {
                this.upMsg = { ok: false, text: check.hard.map((k) => hardText[k] || k).join(" ") };
                return;
            }
            const softText = {
                inverted_hierarchy: this.L("Warning: hierarchy looks inverted vs campus model (access → distribution → core).", "คำเตือน: ลำดับชั้นดูกลับด้านจากแบบ campus (access → distribution → core)"),
                endpoint_parent: this.L("Warning: parent looks like an endpoint (camera/DVR/PC).", "คำเตือน: แม่ดูเป็น endpoint (กล้อง/DVR/PC)"),
                access_over_core: this.L("Warning: access device as parent of core/router is unusual.", "คำเตือน: ให้อุปกรณ์ access เป็นแม่ของ core/router ไม่ตรงแบบมาตรฐาน"),
                reverse_exists: this.L("Warning: the opposite direction is already saved.", "คำเตือน: มีเส้นทิศตรงข้ามบันทึกไว้แล้ว"),
            };
            this.busy = true;
            try {
                await this.call("updateTopologyUplink", this.editId, { ...this.editForm, parentIp, childIp });
                const warns = (check.soft || []).map((k) => softText[k] || k);
                const text = this.L("Uplink updated.", "แก้ไขเส้นเชื่อมแล้ว") + (warns.length ? " — " + warns.join(" ") : "");
                this.upMsg = { ok: warns.length ? "warn" : true, text };
                this.editId = "";
            } catch (err) {
                this.upMsg = { ok: false, text: err.message };
            } finally {
                this.busy = false;
            }
        },

        async deleteUplink(id) {
            if (!window.confirm(this.L("Remove this uplink?", "ลบเส้นเชื่อมนี้?"))) {
                return;
            }
            this.busy = true;
            try {
                await this.call("removeTopologyUplink", id);
                if (this.editId === id) {
                    this.editId = "";
                }
            } catch (err) {
                this.upMsg = { ok: false, text: err.message };
            } finally {
                this.busy = false;
            }
        },

        // === TOPOLOGY_DEMO begin (removable) ===
        toggleDemo() {
            if (this.demoOn) {
                this.demoOn = false;
                this.demoPack = null;
                this.rootIp = "";
                this.selectedIp = "";
                this.userMoved = false;
                return;
            }
            this.demoPack = buildTopologyDemo(300);
            this.demoOn = true;
            this.rootIp = "";
            this.selectedIp = "";
            this.userMoved = false;
        },
        // === TOPOLOGY_DEMO end ===

        // ── view ──
        relayout() {
            const name = (ip) => this.nodeByIp.get(ip)?.name || ip;
            this.layout = markRaw(buildLayout(themeOf(this.theme), this.mapIps, this.graphEdges, this.rootIp, name, this.size, this.fixedPos));
            if (!this.userMoved) {
                this.fit();
            }
        },

        toggleFilter(id) {
            this.selectedIp = "";
            this.statusFilter = this.statusFilter === id ? "" : id;
        },

        /** Select a device and bring it to the middle of the screen */
        focusNode(ip) {
            const p = this.layout.pos.get(ip);
            if (!p) {
                // hidden device: selecting it puts it on the map, centre it once the layout is redone
                if (this.selectedIp !== ip && this.nodeByIp.has(ip)) {
                    this.userMoved = true;
                    this.selectedIp = ip;
                    this.$nextTick(() => this.layout.pos.has(ip) && this.focusNode(ip));
                }
                return;
            }
            this.statusFilter = "";
            this.selectedIp = ip;
            this.userMoved = true;
            const k = Math.max(this.view.k, 1.1);
            // leave room for the details panel on the right
            const cx = (this.size.w - (this.fullPage && this.size.w > 700 ? 290 : 0)) / 2;
            this.view = { k, x: cx - p.x * k, y: this.size.h / 2 - p.y * k };
        },

        runSearch() {
            const q = this.search.trim().toLowerCase();
            if (!q) {
                return;
            }
            const list = this.rootChoices;
            const hit = list.find((n) => n.ip === q || n.name.toLowerCase() === q)
                || list.find((n) => n.name.toLowerCase().includes(q) || n.ip.includes(q) || n.monitors.some((m) => String(m.name).toLowerCase().includes(q)));
            this.searchMiss = !hit;
            if (hit) {
                this.focusNode(hit.ip);
            }
        },

        statusName(id) {
            const s = STATUSES.find((x) => x.id === id);
            return s ? this.L(s.en, s.th) : id;
        },

        setTheme(id) {
            this.theme = themeOf(id);
            writePref(THEME_KEY, this.theme);
        },

        toggleSavedPos() {
            this.useSaved = !this.useSaved;
            writePref(SAVED_POS_KEY, this.useSaved ? "1" : "0");
            this.userMoved = false;
        },

        toggleAnimate() {
            this.animate = !this.animate;
            writePref(ANIMATE_KEY, this.animate ? "1" : "0");
        },

        /** The name tag of a device, or null when this device's tag is hidden at the current zoom */
        tagOf(n) {
            return this.labelMap.get(n.ip) || null;
        },

        measure() {
            const el = this.$refs.wrap;
            if (el && el.clientWidth > 0 && el.clientHeight > 0) {
                const { clientWidth: w, clientHeight: h } = el;
                if (w !== this.size.w || h !== this.size.h) {
                    this.size = { w, h };
                }
            }
        },

        /** Zoom and centre the camera on the whole map (node positions are never squeezed) */
        fit() {
            const b = this.layout.bounds;
            const pad = 28;
            const bw = Math.max(b.maxX - b.minX, 1);
            const bh = Math.max(b.maxY - b.minY, 1);
            const right = this.size.w > 700 && this.downNodes.length ? 240 : 0;
            const top = this.demoOn || this.stale ? 30 : 0;
            const w = this.size.w - right;
            const h = this.size.h - top;
            const k = Math.max(0.03, Math.min(1.5, (w - pad * 2) / bw, (h - pad * 2) / bh));
            this.view = { k, x: w / 2 - ((b.minX + b.maxX) / 2) * k, y: top + h / 2 - ((b.minY + b.maxY) / 2) * k };
        },

        fitClick() {
            this.userMoved = false;
            this.measure();
            this.fit();
        },

        zoomBy(f, cx = this.size.w / 2, cy = this.size.h / 2) {
            this.userMoved = true;
            const k = Math.min(Math.max(this.view.k * f, 0.03), 3);
            const r = k / this.view.k;
            this.view = { k, x: cx - (cx - this.view.x) * r, y: cy - (cy - this.view.y) * r };
        },

        onWheel(e) {
            const rect = e.currentTarget.getBoundingClientRect();
            this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
            this.moving = true;
            clearTimeout(this.movingTimer);
            this.movingTimer = setTimeout(() => (this.moving = false), 160);
        },

        onDown(e) {
            if (e.button !== undefined && e.button !== 0) {
                return;
            }
            this.drag = { sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
            this.moved = false;
            e.currentTarget.setPointerCapture?.(e.pointerId);
        },

        onMove(e) {
            if (!this.drag) {
                return;
            }
            const dx = e.clientX - this.drag.sx;
            const dy = e.clientY - this.drag.sy;
            if (Math.abs(dx) + Math.abs(dy) > 3) {
                this.moved = true;
                this.userMoved = true;
                this.moving = true;
            }
            this.view = { ...this.view, x: this.drag.vx + dx, y: this.drag.vy + dy };
        },

        onUp() {
            if (this.drag && !this.moved) {
                this.selectedIp = ""; // click on the background clears the selection
            }
            this.drag = null;
            this.moving = false;
        },

        toggleBrowserFullscreen() {
            const el = this.$refs.root || this.$el;
            if (!document.fullscreenElement) {
                el?.requestFullscreen?.()?.then(() => {
                    this.isFs = true;
                    this.$nextTick(() => {
                        this.measure();
                        if (!this.userMoved) {
                            this.fit();
                        }
                    });
                }).catch(() => {});
            } else {
                document.exitFullscreen?.()?.then(() => {
                    this.isFs = false;
                    this.$nextTick(() => this.measure());
                }).catch(() => {});
            }
        },

        select(ip) {
            this.selectedIp = this.selectedIp === ip ? "" : ip;
        },

        openDetails(n) {
            // === TOPOLOGY_DEMO begin (removable) ===
            if (this.demoOn) {
                return; // synthetic ids are not real monitors
            }
            // === TOPOLOGY_DEMO end ===
            this.$router.push({ path: `/network/${n.id}` });
        },
    },
};
</script>

<style scoped>
.mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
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
.topo-immersive {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}
.topo-immersive:fullscreen {
    height: 100vh;
    background: var(--bs-body-bg, #fff);
    padding: 8px;
    box-sizing: border-box;
}
.topo-immersive .topo-data {
    flex: 0 1 auto;
    max-height: 45%;
    overflow: auto;
    margin-bottom: 8px !important;
    padding: 10px 12px !important;
}
.topo-stage {
    padding: 12px;
    position: relative;
    z-index: 1;
}
.topo-running {
    border: 2px solid var(--bs-primary, #5cdd8b);
    border-radius: 10px;
    padding: 8px 12px;
    background: rgba(92, 221, 139, 0.12);
}
.topo-running.done {
    border-width: 1px;
    font-weight: 600;
}
.topo-spin {
    width: 0.8rem;
    height: 0.8rem;
    vertical-align: -1px;
}
.topo-data {
    position: relative;
    z-index: 2;
}
.topo-stage.topo-full {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    padding: 8px;
    margin: 0;
}
.topo-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
}
.topo-kpi {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.topo-pick {
    width: auto;
    max-width: 170px;
}
.topo-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 6px;
    margin-bottom: 8px;
}
.avail {
    display: flex;
    flex-direction: column;
    margin-right: 6px;
    padding-right: 12px;
    border-right: 1px solid rgba(128, 128, 128, 0.35);
    line-height: 1.05;
}
.avail b {
    font-size: 22px;
    font-variant-numeric: tabular-nums;
}
.avail span {
    font-size: 10.5px;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    opacity: 0.7;
}
.avail.a-ok b {
    color: #1fae60;
}
.avail.a-warn b {
    color: #e69500;
}
.avail.a-bad b {
    color: #e0364a;
}
.legend {
    position: absolute;
    left: 10px;
    bottom: 10px;
    z-index: 5;
    max-width: min(340px, calc(100% - 20px));
    padding: 6px 10px;
    border: 1px solid var(--chip-line);
    border-radius: 8px;
    background: var(--chip);
    color: var(--ink);
    font-size: 12px;
    pointer-events: auto;
}
.legend-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
}
.legend-caret {
    opacity: 0.7;
}
.legend-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 6px;
}
.legend .lg-confirmed,
.legend .lg-discovered,
.legend .lg-cfg-only {
    color: var(--edge-main);
}
.lg {
    display: inline-block;
    width: 26px;
    height: 0;
    margin-right: 6px;
    vertical-align: middle;
    border-top: 3px solid currentColor;
}
.lg-discovered {
    border-top-style: dashed;
}
.lg-cfg-only {
    border-top-style: dotted;
}
.lg-cfg-mismatch {
    border-top-style: dashed;
    color: #f8a306;
}
.lg-tint {
    height: 3px;
    border-top: 0;
    background: var(--edge-main);
    box-shadow: 0 0 0 3px rgba(147, 51, 234, 0.45);
}
.topo-body {
    display: flex;
    gap: 12px;
}
.topo-full .topo-body {
    flex: 1 1 auto;
    min-height: 0;
}

/* ── canvas and themes ── */
.topo-canvas {
    --edge: rgba(205, 220, 245, 0.34);
    --edge-main: rgba(225, 236, 255, 0.72);
    --pulse: #bfe9ff;
    --decor: rgba(190, 210, 240, 0.18);
    --ink: #e8f0ff;
    --chip: rgba(10, 14, 24, 0.84);
    --chip-line: rgba(180, 200, 235, 0.28);
    --sel: #6fd3ff;
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    height: 68vh;
    min-height: 420px;
    overflow: hidden;
    border-radius: 10px;
    cursor: grab;
    touch-action: none;
    color: var(--ink);
    contain: layout paint; /* whatever moves inside never makes the browser repaint the page around it */
}
.topo-canvas.t-web {
    background: radial-gradient(ellipse at 50% 45%, #141b2b 0%, #070a12 60%, #000 100%);
}
.topo-canvas.t-tree {
    --edge: rgba(150, 112, 62, 0.42);
    --edge-main: #a8844f;
    --pulse: #46b83a;
    --decor: rgba(120, 160, 80, 0.16);
    --ink: #3a2f1d;
    --chip: rgba(255, 253, 246, 0.94);
    --chip-line: rgba(168, 132, 79, 0.55);
    --sel: #1f6fe0;
    background: linear-gradient(180deg, #fdfcf4 0%, #f3f6e6 70%, #e4eed3 100%);
}
.topo-canvas.t-neural {
    --edge: rgba(150, 190, 235, 0.3);
    --edge-main: rgba(65, 195, 245, 0.8);
    --pulse: #fff2c4;
    --decor: rgba(90, 160, 220, 0.14);
    --ink: #e4f4ff;
    --chip: rgba(6, 26, 50, 0.88);
    --chip-line: rgba(70, 180, 240, 0.45);
    --sel: #ffd166;
    background: radial-gradient(ellipse at 50% 50%, #123a68 0%, #0a2142 55%, #051228 100%);
}
.topo-full .topo-canvas {
    height: auto;
    min-height: 0;
}
.topo-canvas:active {
    cursor: grabbing;
}
.topo-canvas svg {
    position: absolute;
    inset: 0;
    display: block;
    user-select: none;
}
.topo-empty {
    position: absolute;
    left: 0;
    right: 0;
    top: 12px;
    text-align: center;
    pointer-events: none;
    opacity: 0.75;
}
.topo-side {
    flex: 0 0 280px;
    max-height: 68vh;
    overflow: auto;
}
.topo-full .topo-side {
    max-height: none;
    align-self: stretch;
}

/* ── ambient particles ── */
.ambient {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
}
.ambient i {
    position: absolute;
    width: var(--s);
    height: var(--s);
    border-radius: 50%;
    background: var(--pulse);
    opacity: 0.12;
    animation: twinkle var(--t) ease-in-out var(--d) infinite;
}
.t-tree .ambient i {
    width: calc(var(--s) * 3.2);
    height: calc(var(--s) * 2);
    border-radius: 100% 0;
    background: #7cbf4a;
    top: -20px !important;
    opacity: 0;
    animation: leaf-fall calc(var(--t) * 3.5) linear var(--d) infinite;
}
@keyframes twinkle {
    50% {
        opacity: 0.75;
        transform: scale(1.5);
    }
}
@keyframes leaf-fall {
    0% {
        opacity: 0;
        transform: translate(0, 0) rotate(0);
    }
    10%,
    85% {
        opacity: 0.55;
    }
    100% {
        opacity: 0;
        transform: translate(90px, 90vh) rotate(540deg);
    }
}

/* ── decoration ── */
.decor path {
    fill: none;
    stroke: var(--decor);
    stroke-width: calc(1px * var(--z));
    pointer-events: none;
}
.t-web .decor path {
    animation: silk 6s ease-in-out infinite;
}
@keyframes silk {
    50% {
        opacity: 0.55;
    }
}

/* ── links ── */
.edge {
    fill: none;
    stroke: var(--edge);
    stroke-width: calc(1.2px * var(--z));
    stroke-linecap: round;
}
.edge.tree {
    stroke: var(--edge-main);
    stroke-width: calc(1.6px * var(--z));
}
.t-tree .edge.tree {
    stroke-width: calc(var(--branch, 2px) * var(--z));
}
.edge.e-discovered {
    stroke-dasharray: 7 4;
}
.edge.e-cfg-only {
    stroke-dasharray: 2 5;
}
.edge.e-cfg-mismatch {
    stroke: #f8a306;
    stroke-dasharray: 7 4;
}
.edge-tint {
    fill: none;
    stroke-width: calc(6px * var(--z));
    stroke-linecap: round;
    opacity: 0.55;
    pointer-events: none;
}
.edge-tint.dim {
    opacity: 0.06;
}
.edge.down {
    stroke: #ff4d5e;
    animation: alarm 1s ease-in-out infinite;
}
.edge.dim {
    opacity: 0.08;
    animation: none;
}
.edge.sel {
    stroke: var(--sel);
    stroke-width: calc(3.2px * var(--z));
}
.edge.sel.down {
    stroke: #ff4d5e;
}
@keyframes alarm {
    0%,
    100% {
        opacity: 1;
    }
    50% {
        opacity: 0.2;
    }
}

/* signals travelling from the uplink to the device */
.pulses {
    pointer-events: none;
}
.pulse {
    fill: none;
    stroke: var(--pulse);
    stroke-width: calc(3px * var(--z));
    stroke-linecap: round;
    stroke-dasharray: 3 200;
    stroke-dashoffset: 3;
    animation: travel var(--t, 3s) linear var(--d, 0s) infinite;
}
.t-neural .pulse {
    stroke-width: calc(4px * var(--z));
}
.pulse.sel {
    stroke-width: calc(5px * var(--z));
}
@keyframes travel {
    0% {
        stroke-dashoffset: 3;
    }
    70%,
    100% {
        stroke-dashoffset: -103;
    }
}

/* ── nodes ── */
.node {
    --c: #98a1b0;
    cursor: pointer;
    outline: none;
}
.node.s-up {
    --c: #4ee08a;
}
.node.s-down {
    --c: #ff4d5e;
}
.node.s-pending {
    --c: #ffae1f;
}
.node.s-maintenance {
    --c: #4d78ff;
}
.node .body {
    fill: var(--c);
    stroke: rgba(0, 0, 0, 0.4);
    stroke-width: 1.2;
}
.node .halo {
    fill: var(--c);
    opacity: 0.16;
}
.node .core {
    fill: #fff;
    opacity: 0.75;
    pointer-events: none;
}
.t-neural .node .halo {
    opacity: 0.22;
    animation: breathe 3.2s ease-in-out var(--d, 0s) infinite;
}
.t-neural .node .body {
    stroke: none;
}
.t-neural .node.hub .body {
    stroke: #dff6ff;
    stroke-width: 2;
}
.t-tree .node .halo {
    opacity: 0;
}
.node .leaf {
    fill: #8cc765;
    opacity: 0.85;
}
.node.card .body {
    fill: #fffdf6;
    stroke: #b3925c;
    stroke-width: 1.6;
}
.node.card.s-down .body {
    fill: #ffe6e8;
    stroke: #ff4d5e;
}
.node .led {
    fill: var(--c);
    stroke: rgba(0, 0, 0, 0.3);
}
.node .card-text {
    fill: #3a2f1d;
    font-size: 11px;
    font-weight: 600;
    pointer-events: none;
}
@keyframes breathe {
    50% {
        opacity: 0.45;
        transform: scale(1.2);
    }
}
.ripple {
    fill: none;
    stroke: #ff4d5e;
    stroke-width: 2;
    opacity: 0;
    pointer-events: none;
    animation: ripple 2s ease-out infinite;
}
.ripple.late {
    animation-delay: 1s;
}
.card .ripple {
    display: none;
}
@keyframes ripple {
    0% {
        opacity: 0.9;
        transform: scale(0.7);
    }
    100% {
        opacity: 0;
        transform: scale(2.8);
    }
}
.topo-canvas .node:hover .body,
.topo-canvas .node.sel .body,
.topo-canvas .node:focus-visible .body {
    stroke: var(--sel);
    stroke-width: 3.5;
}
.node.dim {
    opacity: 0.18;
}

/* ── tags: the name badge that belongs to a device (drawn inside the device, so it zooms with it) ── */
.tag {
    pointer-events: none;
}
.tag rect {
    fill: var(--chip);
    stroke: var(--chip-line);
    stroke-width: 1;
}
.tag text {
    fill: var(--ink);
    font-size: 11px;
}
.tag .tag-led {
    fill: var(--c, #98a1b0);
    stroke: none;
}
.tag.strong text {
    font-weight: 700;
}
.tag.down rect {
    stroke: #ff4d5e;
}

/* animation switched off */
.topo-canvas.still *,
.topo-canvas.still .node {
    animation: none !important;
    transition: none !important;
}
.topo-canvas.still .ambient {
    display: none;
}
/* dragging or zooming: everything holds still for a moment, so the map follows the pointer */
.topo-canvas.moving * {
    animation-play-state: paused !important;
}

/* ── effects: a few elements only, no filters / blur / blend modes ── */
.sel-ring {
    fill: none;
    stroke: var(--sel);
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-dasharray: 4 7;
    pointer-events: none;
    animation: spin 8s linear infinite;
}
.sel-ring.run {
    animation: dash-run 1.2s linear infinite;
}
@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}
@keyframes dash-run {
    to {
        stroke-dashoffset: -22;
    }
}
.t-cyber .node.card.s-down .body {
    animation: card-alarm 1.6s ease-in-out infinite;
}
@keyframes card-alarm {
    50% {
        stroke-opacity: 0.3;
    }
}
.t-cyber .node.s-down .halo {
    opacity: 0.34;
}
.topo-canvas .node:hover .halo,
.topo-canvas .node.sel .halo {
    opacity: 0.4;
}
.t-cyber .node.beat .halo {
    animation: breathe 3.6s ease-in-out var(--d, 0s) infinite;
}
.edge.sel:not(.down) {
    stroke-dasharray: 9 6;
    animation: flow 1.1s linear infinite;
}
@keyframes flow {
    to {
        stroke-dashoffset: -30;
    }
}
/* the Animation button switches every blinking / moving effect (red ripple, red links, green pulse) */

@media (max-width: 991px) {
    .topo-body {
        flex-direction: column;
    }
    .topo-side {
        flex-basis: auto;
        max-height: none;
    }
    .topo-full .topo-canvas {
        min-height: 55vh;
    }
    .topo-full .topo-side {
        max-height: 40vh;
    }
}

/* full page: the details panel floats over the map, so selecting a device never resizes or re-arranges it */
.topo-full .topo-body {
    position: relative;
}
.topo-full .topo-side {
    position: absolute;
    top: 8px;
    right: 8px;
    bottom: 8px;
    width: 280px;
    padding: 12px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.96);
    color: #212529;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.35);
}
.dark .topo-full .topo-side {
    background: rgba(13, 17, 23, 0.95);
    color: #d5dae0;
}
@media (max-width: 991px) {
    .topo-full .topo-side {
        top: auto;
        left: 8px;
        width: auto;
        max-height: 45%;
    }
}

/* ── status summary and search ── */
.topo-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
}
.chip {
    --c: #98a1b0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 10px 2px 4px;
    border: 1px solid var(--c);
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font-size: 13px;
}
.chip i {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--c);
    color: #06101a;
    font: 800 11px/18px sans-serif;
    text-align: center;
}
.chip b {
    font-size: 15px;
}
.chip.on {
    box-shadow: 0 0 0 3px var(--c);
}
.chip.zero {
    opacity: 0.5;
}
.c-down {
    --c: #ff4d5e;
}
.c-pending {
    --c: #ffae1f;
}
.c-maintenance {
    --c: #4d78ff;
}
.c-up {
    --c: #35d07a;
}
.topo-search {
    display: flex;
    gap: 4px;
    margin: 0 0 0 auto;
}
.topo-search .nsb {
    width: 200px;
}
.lg-down {
    color: #ff4d5e;
}

.node .mark {
    fill: #06101a;
    font-size: 11px;
    font-weight: 800;
    pointer-events: none;
}
.node.s-down .mark,
.node.s-maintenance .mark {
    fill: #fff;
}

/* ── enterprise (id "cyber"): follows the app's light / dark mode, calm unless something is wrong ── */
.topo-body {
    background-color: #f8fafc;
}
.dark .topo-body {
    background-color: #0b1220;
}
.topo-canvas.t-cyber {
    --edge: rgba(71, 85, 105, 0.4);
    --edge-main: rgba(51, 65, 85, 0.72);
    --pulse: #2563eb;
    --ink: #0f172a;
    --chip: rgba(255, 255, 255, 0.96);
    --chip-line: rgba(100, 116, 139, 0.45);
    --sel: #2563eb;
    --card-bg: #fff;
    --card-line: #94a3b8;
    --card-ink: #0f172a;
    --card-down-bg: #fee2e2;
    --ring: #fff;
    --dl-bg: #fff;
    --dl-ink: #0f172a;
    --dl-line: rgba(15, 23, 42, 0.1);
    background-color: #f8fafc;
    background-image: radial-gradient(rgba(100, 116, 139, 0.25) 1px, transparent 1px);
    background-size: 22px 22px;
}
.dark .topo-canvas.t-cyber {
    --edge: rgba(148, 163, 184, 0.34);
    --edge-main: rgba(186, 200, 222, 0.7);
    --pulse: #7dd3fc;
    --ink: #e5edf8;
    --chip: rgba(15, 23, 42, 0.92);
    --chip-line: rgba(148, 163, 184, 0.35);
    --sel: #60a5fa;
    --card-bg: #162032;
    --card-line: #3b4a63;
    --card-ink: #e5edf8;
    --card-down-bg: #4a1620;
    --ring: #0b1220;
    --dl-bg: rgba(15, 23, 42, 0.96);
    --dl-ink: #e5edf8;
    --dl-line: rgba(255, 255, 255, 0.08);
    background-color: #0b1220;
    background-image: radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px);
}
.t-cyber .edge {
    stroke-linejoin: round;
}
.t-cyber .node .body {
    stroke: var(--ring);
    stroke-width: 2;
}
.t-cyber .node.card .body {
    fill: var(--card-bg);
    stroke: var(--card-line);
    stroke-width: 1.2;
}
.t-cyber .node.card.s-down .body {
    fill: var(--card-down-bg);
    stroke: #ef4444;
    stroke-width: 2.2;
}
.t-cyber .node.card.s-pending .body {
    stroke: #f59e0b;
    stroke-width: 2;
}
.t-cyber .node.card.s-maintenance .body {
    stroke: #3b82f6;
    stroke-width: 2;
}
.topo-canvas.t-cyber .node:hover .body,
.topo-canvas.t-cyber .node.sel .body,
.topo-canvas.t-cyber .node:focus-visible .body {
    stroke: var(--sel);
    stroke-width: 3.5;
}
.t-cyber .node .card-text {
    fill: var(--card-ink);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}

/* ── warnings and the down list ── */
.banners {
    position: absolute;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: max-content;
    max-width: 90%;
    pointer-events: none;
}
.banner {
    padding: 4px 14px;
    border-radius: 6px;
    font-weight: 700;
    font-size: 13px;
    text-align: center;
}
.banner.bad {
    background: #b3172b;
    color: #fff;
}
.banner.demo {
    background: #ffc53d;
    color: #231a00;
}
.topo-canvas.stale svg {
    opacity: 0.65;
}
.topo-canvas.stale .ripple,
.topo-canvas.stale .halo,
.topo-canvas.stale .edge,
.topo-canvas.stale .decor path,
.topo-canvas.stale .ambient i {
    animation: none !important;
}
.down-list {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 230px;
    max-height: calc(100% - 16px);
    display: flex;
    flex-direction: column;
    border: 1px solid #ff4d5e;
    border-radius: 8px;
    overflow: hidden;
    background: var(--dl-bg, rgba(20, 6, 12, 0.93));
    color: var(--dl-ink, #fff);
    font-size: 12px;
    cursor: default;
}
.down-list button {
    width: 100%;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
}
.down-list .head {
    display: flex;
    justify-content: space-between;
    padding: 5px 10px;
    background: #b3172b;
    font-weight: 700;
}
.down-list ul {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow: auto;
    touch-action: pan-y;
}
.down-list li button {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0 8px;
    padding: 4px 10px;
    border-top: 1px solid var(--dl-line, rgba(255, 255, 255, 0.1));
}
.down-list li button:hover,
.down-list li button:focus-visible {
    background: rgba(255, 77, 94, 0.25);
}
.down-list .nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
}
.down-list .ip {
    opacity: 0.65;
    font-family: ui-monospace, Menlo, Consolas, monospace;
}
@media (max-width: 700px) {
    .down-list {
        width: 170px;
        max-height: 45%;
    }
}

.topo-uplink-table {
    max-height: 240px;
    overflow: auto;
}
.topo-data {
    padding: 8px 12px !important;
    margin-bottom: 6px;
}
.topo-data > summary {
    cursor: pointer;
}
.topo-sec {
    font-weight: 600;
    font-size: 14px;
}
.topo-w-community {
    width: 150px;
}
.topo-w-version {
    width: 80px;
}
.topo-w-scope {
    width: 210px;
}
.topo-w-port {
    width: 105px;
}
.topo-fail-list {
    max-height: 110px;
    overflow: auto;
}
.node.unlinked .body {
    stroke-dasharray: 3 2;
    opacity: 0.72;
}
.node.unlinked .halo {
    opacity: 0.05;
}
.node.linked:not(.unlinked) .body {
    stroke-width: 2.2;
}
.lg-linked {
    border-top-color: #2563eb;
}
.lg-unlinked {
    border-top-style: dashed;
    border-top-color: #94a3b8;
}

/* large monitors: the status panels scale up so they can be read from across the room */
@media (min-width: 1400px) {
    .down-list {
        width: 280px;
        font-size: 14px;
    }
    .banner {
        font-size: 15px;
    }
}
</style>
