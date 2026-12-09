<template>
    <div class="bulk-add">
        <!-- ===================== STEP 1: form ===================== -->
        <template v-if="step === 'form'">
            <div class="shadow-box big-padding mb-3">
                <h4 class="mb-1">{{ L("Devices to add", "รายการอุปกรณ์ที่จะเพิ่ม") }}</h4>
                <p class="text-secondary small mb-2">
                    {{
                        L(
                            "Paste or load: Nagios `define host { host_name / address / alias / hostgroups }` blocks, or one device per line (IP, name IP, name,IP,alias,hostgroups) or an IP range like 192.168.200.10-50.",
                            "วางหรือโหลดไฟล์: บล็อก Nagios `define host { host_name / address / alias / hostgroups }` หรือบรรทัดละ 1 อุปกรณ์ (IP, ชื่อ IP, ชื่อ,IP,alias,hostgroups) หรือช่วง IP เช่น 192.168.200.10-50"
                        )
                    }}
                </p>
                <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
                    <label class="btn btn-sm btn-outline-secondary mb-0">
                        {{ L("Load file…", "โหลดไฟล์…") }}
                        <input type="file" accept=".cfg,.conf,.txt,.csv,.tsv" class="d-none" @change="onFile" />
                    </label>
                    <button type="button" class="btn btn-sm btn-outline-secondary" @click="insertExample">{{ L("Example", "ตัวอย่าง") }}</button>
                    <button v-if="text" type="button" class="btn btn-sm btn-outline-secondary" @click="text = ''">{{ L("Clear", "ล้าง") }}</button>
                    <span class="text-secondary small ms-auto">
                        {{ parsed.hosts.length }} {{ L("devices", "อุปกรณ์") }}
                        <span v-if="parsed.errors.length" class="text-danger"> · {{ parsed.errors.length }} {{ L("invalid", "ไม่ถูกต้อง") }}</span>
                    </span>
                </div>
                <div class="code-editor form-control p-0">
                    <div class="gutter" aria-hidden="true">
                        <div ref="gutterInner" class="gutter-inner">
                            <div v-for="n in lineCount" :key="n" class="ln" :class="{ bad: badLines.has(n) }">{{ n }}</div>
                        </div>
                    </div>
                    <div class="code-area">
                        <div class="hl" aria-hidden="true">
                            <div ref="hlInner" class="hl-inner">
                                <div v-for="n in lineCount" :key="n" class="hl-line" :class="{ bad: badLines.has(n) }"></div>
                            </div>
                        </div>
                        <textarea
                            ref="ta"
                            v-model="text"
                            class="code-ta mono"
                            wrap="off"
                            spellcheck="false"
                            :aria-label="L('Devices to add', 'รายการอุปกรณ์ที่จะเพิ่ม')"
                            :placeholder="'192.168.200.11\nSW-FL1-01 192.168.200.12\nSW-FL1-02,192.168.200.13,ชั้น 1 ห้อง IDF,switches\n192.168.200.20-30'"
                            @scroll="syncScroll"
                        ></textarea>
                    </div>
                </div>
                <div v-if="parsed.skipped" class="text-secondary small mt-1">
                    {{ L(`${parsed.skipped} template block(s) skipped (register 0 / no address).`, `ข้าม template ${parsed.skipped} บล็อก (register 0 / ไม่มี address)`) }}
                </div>
                <ul v-if="parsed.errors.length" class="small mt-2 mb-0 ps-3 err-list">
                    <li v-for="(e, i) in parsed.errors.slice(0, 8)" :key="i">
                        <button type="button" class="btn btn-link btn-sm p-0 text-danger text-start" :title="L('Go to this line', 'ไปที่บรรทัดนี้')" @click="jumpTo(e.from)">
                            {{ errorText(e) }}
                        </button>
                    </li>
                    <li v-if="parsed.errors.length > 8" class="text-danger">… +{{ parsed.errors.length - 8 }}</li>
                </ul>
            </div>

            <!-- Prefix rules + default types -->
            <div class="shadow-box big-padding mb-3">
                <h4 class="mb-1">{{ L("Rules by IP prefix", "กฎตามวง IP (prefix)") }}</h4>
                <p class="text-secondary small mb-2">
                    {{
                        L(
                            "The first rule whose prefix matches the device IP wins. Empty cells fall back to the defaults below.",
                            "กฎแรกที่ prefix ตรงกับ IP ของอุปกรณ์จะถูกใช้ ช่องที่เว้นว่างจะใช้ค่าเริ่มต้นด้านล่าง"
                        )
                    }}
                </p>
                <div class="table-responsive">
                    <table class="table table-sm align-middle mb-2">
                        <thead>
                            <tr>
                                <th>{{ L("IP prefix", "IP prefix") }}</th>
                                <th>{{ L("Group", "กลุ่ม") }}</th>
                                <th>{{ L("Tags (comma)", "แท็ก (คั่นด้วย ,)") }}</th>
                                <th>{{ L("Types", "ชนิด") }}</th>
                                <th>{{ L("SNMP community", "SNMP community") }}</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="(r, i) in cfg.rules" :key="i">
                                <td><input v-model.trim="r.prefix" class="form-control form-control-sm" placeholder="192.168.200." /></td>
                                <td><input v-model.trim="r.group" class="form-control form-control-sm" :placeholder="L('(default)', '(ค่าเริ่มต้น)')" /></td>
                                <td><input v-model.trim="r.tags" class="form-control form-control-sm" placeholder="switch,access" /></td>
                                <td class="type-cell">
                                    <TypePicker v-model="r.types" :placeholder="L('+ Add type…', '+ เพิ่มชนิด…')" :empty-label="L('(default)', '(ค่าเริ่มต้น)')" :label="L('Monitor type', 'ชนิด monitor')" />
                                </td>
                                <td><input v-model="r.community" type="password" autocomplete="off" class="form-control form-control-sm" :placeholder="L('(default)', '(ค่าเริ่มต้น)')" /></td>
                                <td>
                                    <button type="button" class="btn btn-sm btn-outline-secondary" :aria-label="L('Remove rule', 'ลบกฎ')" @click="cfg.rules.splice(i, 1)">✕</button>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <button type="button" class="btn btn-sm btn-outline-secondary" @click="cfg.rules.push({ prefix: '', group: '', tags: '', types: '', community: '' })">
                    + {{ L("Add rule", "เพิ่มกฎ") }}
                </button>
                <label class="form-check mt-2 mb-0">
                    <input v-model="cfg.onlyMatching" type="checkbox" class="form-check-input" />
                    <span class="form-check-label small">
                        {{ L("Only add devices whose IP matches a rule prefix (ignore all other IPs)", "เพิ่มเฉพาะอุปกรณ์ที่ IP ตรงกับ prefix ของกฎ (ข้าม IP อื่นทั้งหมด)") }}
                    </span>
                </label>
                <div class="row g-2 mt-2">
                    <div class="col-md-4">
                        <label class="form-label small mb-1">{{ L("Default monitor types", "ชนิด monitor เริ่มต้น") }}</label>
                        <TypePicker v-model="cfg.defaultTypes" :placeholder="L('+ Add type…', '+ เพิ่มชนิด…')" empty-label="(Ping)" :label="L('Monitor type', 'ชนิด monitor')" />
                        <div class="form-text">
                            {{ L("Several types = one monitor of each type per device. For types that are not tied to an IP (Docker, Push, databases…) use {name} / {ip} in the preset text fields.", "เลือกหลายชนิด = สร้างทุกชนิดให้แต่ละอุปกรณ์ ชนิดที่ไม่ผูกกับ IP (Docker, Push, ฐานข้อมูล ฯลฯ) ให้ใช้ {name} / {ip} ในช่องข้อความของพรีเซ็ต") }}
                        </div>
                    </div>
                </div>
            </div>

            <!-- Group / tags / names -->
            <div class="shadow-box big-padding mb-3">
                <h4 class="mb-2">{{ L("Group, tags and names", "กลุ่ม แท็ก และชื่อ") }}</h4>
                <div class="row g-2">
                    <div class="col-md-4">
                        <label class="form-label small mb-1">{{ L("Group by (when no rule gives a group)", "จัดกลุ่มตาม (เมื่อกฎไม่ได้กำหนดกลุ่ม)") }}</label>
                        <select v-model="cfg.groupBy" class="form-select form-select-sm">
                            <option value="none">{{ L("No group", "ไม่จัดกลุ่ม") }}</option>
                            <option value="hostgroups">hostgroups</option>
                            <option value="name_prefix">{{ L("Name prefix (before - or _)", "ส่วนหน้าชื่อ (ก่อน - หรือ _)") }}</option>
                            <option value="ip_prefix">{{ L("First 3 IP octets", "3 ชุดแรกของ IP") }}</option>
                            <option value="fixed">{{ L("One fixed group", "กลุ่มเดียวตายตัว") }}</option>
                        </select>
                    </div>
                    <div v-if="cfg.groupBy === 'fixed'" class="col-md-4">
                        <label class="form-label small mb-1">{{ L("Group name (existing or new)", "ชื่อกลุ่ม (ที่มีอยู่หรือสร้างใหม่)") }}</label>
                        <input v-model.trim="cfg.fixedGroup" class="form-control form-control-sm" list="bulk-add-groups" />
                        <datalist id="bulk-add-groups">
                            <option v-for="g in existingGroupNames" :key="g" :value="g"></option>
                        </datalist>
                    </div>
                    <div v-else-if="cfg.groupBy !== 'none'" class="col-md-4">
                        <label class="form-label small mb-1">{{ L("Group name format", "รูปแบบชื่อกลุ่ม") }}</label>
                        <input v-model.trim="cfg.groupFormat" class="form-control form-control-sm mono" placeholder="{group}" />
                    </div>
                    <div class="col-md-4">
                        <label class="form-label small mb-1">{{ L("Tag colour (new tags)", "สีแท็ก (แท็กที่สร้างใหม่)") }}</label>
                        <input v-model="cfg.tagColor" type="color" class="form-control form-control-color" />
                    </div>
                    <div class="col-md-6">
                        <label class="form-label small mb-1">{{ L("Tags for every device", "แท็กที่ติดให้ทุกอุปกรณ์") }}</label>
                        <input v-model.trim="cfg.tagFormats" class="form-control form-control-sm mono" placeholder="{hostgroups},{name_prefix}" />
                    </div>
                    <div class="col-md-6">
                        <label class="form-label small mb-1">{{ L("Name format", "รูปแบบชื่อ") }}</label>
                        <input v-model.trim="cfg.nameFormat" class="form-control form-control-sm mono" placeholder="{name} ({ip})" />
                    </div>
                    <div class="col-12">
                        <label class="form-label small mb-1">{{ L("Description format", "รูปแบบคำอธิบาย") }}</label>
                        <input v-model.trim="cfg.descFormat" class="form-control form-control-sm mono" placeholder="{alias} | group: {hostgroups}" />
                        <div class="form-text">
                            {{ L("Variables", "ตัวแปร") }}: {name} {ip} {alias} {hostgroups} {name_prefix} {ip_prefix} {type} {TYPE}
                        </div>
                    </div>
                </div>
            </div>

            <!-- Presets (one panel per type that is used; the fields come from the same schema as the bulk-edit dialog) -->
            <div class="shadow-box big-padding mb-3">
                <h4 class="mb-1">{{ L("Monitor presets", "พรีเซ็ต monitor") }}</h4>
                <p class="text-secondary small mb-3">
                    {{
                        L(
                            "The fields follow the monitor type. In text fields {name} is the device name and {ip} / {hostname} its address, so every device gets its own value.",
                            "ช่องตั้งค่าเปลี่ยนตามประเภท monitor ในช่องข้อความใช้ {name} = ชื่ออุปกรณ์ และ {ip} / {hostname} = ที่อยู่ เพื่อให้แต่ละอุปกรณ์ได้ค่าของตัวเอง"
                        )
                    }}
                </p>
                <div v-for="t in usedTypes" :key="t" class="preset-panel mb-3">
                    <h5>{{ typeLabel(t) }}</h5>
                    <div class="row g-2">
                        <div v-for="d in visibleFields(t)" :key="t + d.key" :class="fieldCol(d)">
                            <label v-if="d.input === 'bool'" class="form-check mt-3 mb-0">
                                <input v-model="cfg.presets[t][d.key]" type="checkbox" class="form-check-input" />
                                <span class="form-check-label small">{{ d.label }}</span>
                            </label>
                            <template v-else>
                                <label class="form-label small mb-1">{{ d.label }}</label>
                                <select v-if="d.input === 'select'" v-model="cfg.presets[t][d.key]" class="form-select form-select-sm">
                                    <option v-for="[ value, name ] in optionsFor(d)" :key="String(value)" :value="value">{{ name }}</option>
                                </select>
                                <textarea v-else-if="d.input === 'textarea'" v-model="cfg.presets[t][d.key]" rows="3" class="form-control form-control-sm mono"></textarea>
                                <input
                                    v-else-if="d.input === 'number'"
                                    v-model.number="cfg.presets[t][d.key]"
                                    type="number"
                                    :min="d.min"
                                    :max="d.max"
                                    class="form-control form-control-sm"
                                />
                                <input
                                    v-else
                                    v-model="cfg.presets[t][d.key]"
                                    :type="d.input === 'password' ? 'password' : 'text'"
                                    autocomplete="new-password"
                                    class="form-control form-control-sm"
                                    :class="{ mono: d.input !== 'password' }"
                                />
                            </template>
                        </div>
                    </div>
                    <div v-if="t === 'snmp'" class="form-text">{{ L("The SNMP community of a prefix rule overrides this one.", "SNMP community ของกฎ prefix จะใช้แทนค่านี้") }}</div>
                </div>
                <p class="text-secondary small mb-0">
                    {{
                        L(
                            "Passwords, keys, headers, bodies and connection strings are never saved in the browser; the other settings are remembered.",
                            "รหัสผ่าน คีย์ headers body และ connection string จะไม่ถูกบันทึกไว้ในเบราว์เซอร์ ส่วนค่าอื่นจะถูกจำไว้"
                        )
                    }}
                </p>
            </div>

            <!-- Notifications -->
            <div class="shadow-box big-padding mb-3">
                <h4 class="mb-2">{{ L("Notifications", "การแจ้งเตือน") }}</h4>
                <div v-if="notificationList.length === 0" class="text-secondary small">{{ L("No notification configured.", "ยังไม่มีการแจ้งเตือน") }}</div>
                <label v-for="n in notificationList" :key="n.id" class="form-check">
                    <input v-model="notificationIds" type="checkbox" class="form-check-input" :value="n.id" />
                    <span class="form-check-label">{{ n.name }}</span>
                </label>
            </div>

            <div v-if="error" class="alert alert-danger" role="alert">{{ error }}</div>
            <button type="button" class="btn btn-primary" :disabled="parsed.hosts.length === 0" @click="makePlan">
                {{ L("Check the list (dry-run)", "ตรวจสอบรายการ (dry-run)") }}
            </button>
        </template>

        <!-- ===================== STEP 2: preview ===================== -->
        <template v-else-if="step === 'preview'">
            <div class="shadow-box big-padding mb-3">
                <h4 class="mb-2">{{ L("Preview", "ตัวอย่างก่อนเพิ่ม") }}</h4>
                <div class="d-flex flex-wrap gap-2 mb-3">
                    <span class="badge bg-primary fs-6">{{ L("To add", "จะเพิ่ม") }}: {{ toAdd.length }}</span>
                    <span class="badge bg-secondary fs-6">{{ L("Already exist (skipped)", "มีอยู่แล้ว (ข้าม)") }}: {{ existingCount }}</span>
                    <span v-if="plan.filtered" class="badge bg-warning text-dark fs-6">{{ L("Outside rule prefixes (ignored)", "นอก prefix ของกฎ (ไม่นำมา)") }}: {{ plan.filtered }}</span>
                    <span v-if="plan.dupSkipped" class="badge bg-secondary fs-6">{{ L("Duplicate lines", "บรรทัดซ้ำ") }}: {{ plan.dupSkipped }}</span>
                    <span v-if="parsed.errors.length" class="badge bg-danger fs-6">{{ L("Invalid", "ไม่ถูกต้อง") }}: {{ parsed.errors.length }}</span>
                    <span v-if="newGroups.length" class="badge bg-info text-dark fs-6">{{ L("New groups", "กลุ่มใหม่") }}: {{ newGroups.join(", ") }}</span>
                    <span v-if="newTags.length" class="badge bg-info text-dark fs-6">{{ L("New tags", "แท็กใหม่") }}: {{ newTags.length }}</span>
                </div>
                <div v-if="plan.dupReplaced.length" class="alert alert-warning py-2 small">
                    {{ L("Same IP twice with different data: the later line is used.", "IP ซ้ำแต่ข้อมูลต่างกัน: ใช้บรรทัดหลัง") }}
                    <div v-for="(d, i) in plan.dupReplaced.slice(0, 5)" :key="i">{{ d }}</div>
                </div>
                <div class="table-responsive preview-wrap">
                    <table class="table table-sm table-hover align-middle mb-0">
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>{{ L("Result", "ผล") }}</th>
                                <th>{{ L("Name", "ชื่อ") }}</th>
                                <th>IP / {{ L("target", "เป้าหมาย") }}</th>
                                <th>{{ L("Type", "ชนิด") }}</th>
                                <th>{{ L("Group", "กลุ่ม") }}</th>
                                <th>{{ L("Tags", "แท็ก") }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="(it, i) in plan.items" :key="i + it.key" :class="{ 'text-secondary': it.status !== 'new' }">
                                <td>{{ i + 1 }}</td>
                                <td>
                                    <span class="badge" :class="it.status === 'new' ? 'bg-primary' : 'bg-secondary'">
                                        {{ it.status === "new" ? L("ADD", "เพิ่ม") : L("SKIP", "ข้าม") }}
                                    </span>
                                    <div v-if="it.why" class="small">{{ whyText(it.why) }}</div>
                                </td>
                                <td>{{ it.name }}</td>
                                <td class="mono">
                                    {{ it.host.ip }}
                                    <div v-if="it.target !== it.host.ip" class="text-secondary small">{{ it.target }}</div>
                                </td>
                                <td>{{ typeLabel(it.type) }}</td>
                                <td>{{ it.group || "—" }}</td>
                                <td>{{ it.tags.join(", ") || "—" }}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
            <div class="d-flex flex-wrap gap-2">
                <button type="button" class="btn btn-outline-secondary" @click="step = 'form'">← {{ L("Back", "กลับไปแก้") }}</button>
                <button type="button" class="btn btn-primary" :disabled="toAdd.length === 0" @click="run">
                    {{ L("Add", "เพิ่ม") }} {{ toAdd.length }} {{ L("monitors", "มอนิเตอร์") }}
                </button>
            </div>
        </template>

        <!-- ===================== STEP 3: running / done ===================== -->
        <template v-else>
            <div class="shadow-box big-padding mb-3">
                <h4 class="mb-2">{{ step === "running" ? L("Adding…", "กำลังเพิ่ม…") : L("Finished", "เสร็จสิ้น") }}</h4>
                <div class="progress mb-2" role="progressbar" :aria-valuenow="done" aria-valuemin="0" :aria-valuemax="toAdd.length">
                    <div class="progress-bar" :style="{ width: (toAdd.length ? (done / toAdd.length) * 100 : 0) + '%' }">{{ done }} / {{ toAdd.length }}</div>
                </div>
                <p v-if="step === 'running'" class="text-secondary small mb-2">{{ current }}</p>
                <p class="mb-2">
                    <span class="text-primary">{{ L("Added", "เพิ่มแล้ว") }}: {{ saved }}</span>
                    ·
                    <span :class="failed ? 'text-danger' : 'text-secondary'">{{ L("Failed", "ล้มเหลว") }}: {{ failed }}</span>
                    <span v-if="stopped"> · {{ L("Stopped by you", "หยุดโดยผู้ใช้") }}</span>
                </p>
                <ul v-if="failures.length" class="small text-danger ps-3">
                    <li v-for="(f, i) in failures.slice(0, 30)" :key="i">{{ f.name }} ({{ f.ip }}, {{ typeLabel(f.type) }}): {{ f.detail }}</li>
                    <li v-if="failures.length > 30">… +{{ failures.length - 30 }}</li>
                </ul>
                <div class="d-flex flex-wrap gap-2">
                    <button v-if="step === 'running'" type="button" class="btn btn-outline-danger" :disabled="stopRequested" @click="stopRequested = true">
                        {{ L("Stop after the current one", "หยุดหลังตัวที่กำลังทำ") }}
                    </button>
                    <template v-else>
                        <router-link to="/network" class="btn btn-primary">{{ L("Open the network dashboard", "ไปที่แดชบอร์ดเครือข่าย") }}</router-link>
                        <button type="button" class="btn btn-outline-secondary" @click="downloadResult">{{ L("Download result (CSV)", "ดาวน์โหลดผล (CSV)") }}</button>
                        <button v-if="failed || stopped" type="button" class="btn btn-outline-secondary" @click="makePlan">
                            {{ L("Re-check (retry the rest)", "ตรวจใหม่ (ลองส่วนที่เหลือ)") }}
                        </button>
                        <button type="button" class="btn btn-outline-secondary" @click="reset">{{ L("New batch", "ชุดใหม่") }}</button>
                    </template>
                </div>
                <p v-if="step === 'done' && (failed || stopped)" class="text-secondary small mt-2 mb-0">
                    {{ L("Devices that were already created are skipped when you re-check, so nothing is duplicated.", "อุปกรณ์ที่สร้างไปแล้วจะถูกข้ามตอนตรวจใหม่ จึงไม่เกิดรายการซ้ำ") }}
                </p>
            </div>
        </template>
    </div>
</template>

<script>
import { h } from "vue";
import { MIN_INTERVAL_SECOND } from "../util.ts";
import { timeDurationFormatter } from "../util-frontend";
import { TYPE_GROUPS, FIELDS, REQUIRED, isVisible } from "./network-bulk-schema.js";

const STORE_KEY = "networkBulkAddSettings";
const SOCKET_TIMEOUT_MS = 60000;
const MAX_HOSTS = 2000;
const MAX_RANGE = 1024;

/** Every monitor type of the system (same list and labels as the single form): [value, label, group] */
const TYPE_LIST = TYPE_GROUPS.flatMap(([ group, types ]) => types.map(([ value, label ]) => [ value, label, group ]));

/** Fields that never go to localStorage (secrets / credentials) */
const SECRET_KEYS = [ "tlsCert", "tlsKey", "tlsCa", "sshPrivateKey", "databaseConnectionString", "headers", "body", "grpcProtobuf", "grpcBody" ];
const isSecretField = (key) => SECRET_KEYS.includes(key) || FIELDS.some((f) => f.key === key && f.input === "password");

/** What this tool changes compared with the schema defaults (values from the .env of main.py + sane per-type ports) */
const COMMON_OVERRIDE = { interval: 60, maxretries: 3, retryInterval: 60, resendInterval: 2 };
const ADD_OVERRIDES = {
    ping: { timeout: 48, ping_count: 1, ping_numeric: true, packetSize: 56, ping_per_request_timeout: 2 },
    snmp: { timeout: 5, port: 161, radiusPassword: "public", snmpOid: "1.3.6.1.4.1.9.6.1.101", snmpVersion: "2c", jsonPath: "$", jsonPathOperator: "==", expectedValue: "" },
    port: { port: 22 },
    dns: { hostname: "example.com", dns_resolve_server: "{ip}", dns_resolve_type: "A", port: 53 },
    ntp: { port: 123, interval: 300 },
    radius: { port: 1812 },
    sftp: { port: 22 },
    smtp: { port: 25 },
    "sip-options": { port: 5060 },
    "websocket-upgrade": { url: "ws://{hostname}", accepted_statuscodes: "1000" },
    docker: { docker_container: "{name}" },
    "system-service": { system_service_name: "{name}" },
    pm2: { system_service_name: "{name}" },
};

/**
 * @returns {object} presets per monitor type: { type: { fieldKey: value } }
 */
function defaultPresets() {
    const out = {};
    for (const [ t ] of TYPE_LIST) {
        const P = {};
        for (const f of FIELDS) {
            if ((!f.types || f.types.includes(t)) && f.def !== undefined) {
                P[f.key] = f.def;
            }
        }
        out[t] = Object.assign(P, COMMON_OVERRIDE, ADD_OVERRIDES[t] || {});
    }
    return out;
}

/**
 * Random push token
 * @param {number} length length
 * @returns {string} token
 */
function randomToken(length) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    return Array.from(crypto.getRandomValues(new Uint32Array(length)), (n) => chars[n % chars.length]).join("");
}

// <pure>
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * @param {string} s text
 * @returns {boolean} true for a valid dotted IPv4
 */
function validIp(s) {
    const m = IPV4.exec(s);
    return !!m && m.slice(1).every((x) => Number(x) <= 255);
}

/**
 * @param {string} s text
 * @returns {boolean} true for a valid IPv4 or a plausible host name
 */
function validHost(s) {
    if (/^[\d.]+$/.test(s)) {
        return validIp(s);
    }
    return /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(s);
}

/** Which monitor properties identify "the same monitor" (duplicate check); [] = identified by name only */
const IDENTITY = {
    http: [ "url" ], keyword: [ "url" ], "json-query": [ "url" ], "real-browser": [ "url" ], "websocket-upgrade": [ "url" ],
    port: [ "hostname", "port" ], ping: [ "hostname" ], dns: [ "dns_resolve_server", "hostname" ], steam: [ "hostname", "port" ], gamedig: [ "hostname", "port" ],
    mqtt: [ "hostname", "port", "mqttTopic" ], radius: [ "hostname", "port" ], "tailscale-ping": [ "hostname" ], smtp: [ "hostname", "port" ], snmp: [ "hostname", "port" ],
    "sip-options": [ "hostname", "port" ], sftp: [ "hostname", "port" ], ntp: [ "hostname", "port" ], globalping: [ "hostname", "url", "location" ],
    docker: [ "docker_host", "docker_container" ], "system-service": [ "system_service_name" ], pm2: [ "system_service_name" ],
    "grpc-keyword": [ "grpcUrl" ], "kafka-producer": [ "kafkaProducerBrokers", "kafkaProducerTopic" ], rabbitmq: [ "rabbitmqNodes" ],
    sqlserver: [ "databaseConnectionString" ], mongodb: [ "databaseConnectionString" ], mysql: [ "databaseConnectionString" ],
    oracledb: [ "databaseConnectionString" ], postgres: [ "databaseConnectionString" ], redis: [ "databaseConnectionString" ],
    push: [], manual: [],
};

/**
 * @param {*} v value
 * @returns {boolean} true for undefined / null / "" / [] / a bare "http://"
 */
function isEmpty(v) {
    return v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || v === "http://" || v === "https://";
}

/**
 * @param {object} obj object
 * @param {string} key "a" or "a.b"
 * @returns {*} value
 */
function getPath(obj, key) {
    return key.split(".").reduce((x, k) => x?.[k], obj);
}

/**
 * @param {object} obj object (changed)
 * @param {string} key "a" or "a.b"
 * @param {*} value value
 * @returns {void}
 */
function setPath(obj, key, value) {
    const [ head, tail ] = key.split(".");
    obj[head] = tail ? { ...(obj[head] || {}), [tail]: value } : value;
}

/**
 * @param {object} m monitor (or payload)
 * @returns {string} "type|n:name"
 */
function nameKey(m) {
    return `${m.type}|n:${String(m.name ?? "").trim().toLowerCase()}`;
}

/**
 * Key of what a monitor points at (same type + same address = same monitor); works for payloads and for monitors from the list.
 * @param {object} m monitor (or payload)
 * @returns {string} key
 */
function identityOf(m) {
    const lc = (v) => (Array.isArray(v) ? v.map(lc).join(",") : String(v ?? "").trim().toLowerCase());
    const keys = IDENTITY[m.type] || [];
    const parts = keys.map((k) => lc(m[k]));
    return keys.length && parts.some(Boolean) ? `${m.type}|${parts.join("|")}` : nameKey(m);
}

/**
 * @param {object[]} monitors monitors from the list
 * @returns {Set<string>} identity + name keys of every comparable monitor
 */
function existingKeysOf(monitors) {
    const s = new Set();
    for (const m of monitors) {
        if (m && m.type && TYPE_LIST.some((x) => x[0] === m.type)) {
            s.add(identityOf(m));
            s.add(nameKey(m));
        }
    }
    return s;
}

/**
 * Short, secret-free text of the target of a monitor (never the connection string).
 * @param {object} view monitor-like object
 * @returns {string} text
 */
function targetText(view) {
    const host = view.hostname ? view.hostname + (view.port ? ":" + view.port : "") : "";
    return String(view.url || view.grpcUrl || host || view.docker_container || view.system_service_name || view.name || "");
}

/**
 * {name} / {hostname} / {ip} in a preset value (as in the bulk-edit dialog)
 * @param {string} str text
 * @param {object} vars { name, hostname }
 * @returns {string} text
 */
function subst(str, vars) {
    return str.replace(/\{(name|hostname|ip)\}/g, (_, k) => (k === "name" ? vars.name : vars.hostname) || "");
}

/**
 * The monitor properties produced by a preset for one device: only fields that belong to the type, are visible
 * for the preset and have a value; numbers / bools / lists converted, {name} {ip} substituted (not in passwords).
 * @param {{FIELDS: object[], isVisible: Function}} S schema
 * @param {string} type monitor type
 * @param {object} P preset values
 * @param {{name: string, hostname: string}} vars device
 * @param {string} community SNMP community of the matching rule ("" = use the preset)
 * @returns {object} { "key": value }
 */
function resolveFields(S, type, P, vars, community) {
    const out = {};
    const ctx = { type, ...P };
    for (const f of S.FIELDS) {
        if (f.key === "description" || !(f.key in P) || !S.isVisible(f, ctx)) {
            continue;
        }
        let v = P[f.key];
        if (v === undefined || v === "" || (v === null && f.input !== "select")) {
            continue;
        }
        if (f.input === "number") {
            v = Number(v);
            if (!Number.isFinite(v)) {
                continue;
            }
        } else if (f.input === "bool") {
            v = !!v;
        } else if (f.input === "list") {
            v = String(v).split(",").map((x) => x.trim()).filter(Boolean).map((x) => subst(x, vars));
        } else if (f.input !== "password" && typeof v === "string") {
            v = subst(v, vars);
        }
        out[f.key] = v;
    }
    if (type === "snmp" && community) {
        out.radiusPassword = community;
    }
    return out;
}

/**
 * Nagios "define host { ... }" blocks (same rules as main.py parse_cfg). Templates (`register 0`, or no
 * host_name and no address) are skipped silently; a block with only one of host_name / address is an error.
 * @param {string} text file text
 * @returns {{hosts: object[], errors: object[], skipped: number}} hosts, errors (with 1-based line range) and skipped templates
 */
function parseCfgText(text) {
    const hosts = [];
    const errors = [];
    let skipped = 0;
    const re = /define\s+host\s*\{([\s\S]*?)\}/gi;
    let m;
    while ((m = re.exec(text))) {
        const lineStart = text.lastIndexOf("\n", m.index - 1) + 1;
        if (/^\s*[#;]/.test(text.slice(lineStart, m.index))) {
            continue; // "define host {" inside a comment
        }
        const from = text.slice(0, m.index).split("\n").length;
        const to = from + m[0].split("\n").length - 1;
        const d = {};
        for (const raw of m[1].split(/\r?\n/)) {
            const line = raw.split(";")[0].trim();
            if (!line) {
                continue;
            }
            const mm = /^(\S+)\s+(.*)$/.exec(line);
            if (mm) {
                d[mm[1].toLowerCase()] = mm[2].trim();
            }
        }
        if (d.register === "0" || (!d.host_name && !d.address)) {
            skipped++;
        } else if (!d.host_name || !d.address) {
            errors.push({ code: "missing", from, to, text: (d.host_name || d.address).slice(0, 60) });
        } else if (!validHost(d.address)) {
            errors.push({ code: "badaddr", from, to, text: d.address });
        } else {
            hosts.push({ name: d.host_name, ip: d.address, alias: d.alias || "", hostgroups: d.hostgroups || "" });
        }
    }
    return { hosts, errors, skipped };
}

/**
 * One device per line: "IP", "name IP", "name,IP,alias,hostgroups" (tab / comma / spaces) or an IP range.
 * @param {string} text list text
 * @returns {{hosts: object[], errors: object[], skipped: number}} hosts + errors
 */
function parseLines(text) {
    const hosts = [];
    const errors = [];
    text.split(/\r?\n/).forEach((raw, i) => {
        const line = raw.trim();
        if (!line || line.startsWith("#") || line.startsWith(";")) {
            return;
        }
        const range = /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.)(\d{1,3})\s*-\s*(\d{1,3})$/.exec(line);
        if (range) {
            const a = Number(range[2]);
            const b = Number(range[3]);
            if (!validIp(range[1] + "0") || a > b || b > 255 || b - a + 1 > MAX_RANGE) {
                errors.push({ code: "range", from: i + 1, to: i + 1, text: line });
                return;
            }
            for (let k = a; k <= b; k++) {
                hosts.push({ name: range[1] + k, ip: range[1] + k, alias: "", hostgroups: "" });
            }
            return;
        }
        const cols = (/[\t,]/.test(line) ? line.split(/\t|,/) : line.split(/\s+/)).map((s) => s.trim());
        const idx = cols.findIndex(validIp);
        if (idx < 0 && cols.some((c) => /^(ip|ip_?address|address|host_?name|hostname|name)$/i.test(c))) {
            return; // header row
        }
        let address;
        let others;
        if (idx >= 0) {
            address = cols[idx];
            others = cols.filter((_, j) => j !== idx);
        } else if (cols.length === 1) {
            address = cols[0];
            others = [];
        } else {
            address = cols[1];
            others = [ cols[0], ...cols.slice(2) ];
        }
        if (!validHost(address)) {
            errors.push({ code: "badaddr", from: i + 1, to: i + 1, text: address });
            return;
        }
        hosts.push({ name: others[0] || address, ip: address, alias: others[1] || "", hostgroups: others[2] || "" });
    });
    return { hosts, errors, skipped: 0 };
}

/**
 * @param {string} text input text
 * @returns {{hosts: object[], errors: object[], skipped: number}} parsed devices, invalid lines/blocks, skipped templates
 */
function parseHosts(text) {
    const src = String(text || "").replace(/^\uFEFF/, "");
    return /define\s+host\s*\{/i.test(src) ? parseCfgText(src) : parseLines(src);
}

/**
 * '192.168.200' -> '192.168.200.' (same as main.py normalize_prefix)
 * @param {string} p prefix
 * @returns {string} normalised prefix
 */
function normPrefix(p) {
    p = String(p || "").trim();
    return p && !p.endsWith(".") && p.split(".").length - 1 < 3 ? p + "." : p;
}

/**
 * Replace {key} with vars[key]; unknown keys stay untouched.
 * @param {string} tpl template
 * @param {object} vars variables
 * @returns {string} text
 */
function fill(tpl, vars) {
    return String(tpl || "").replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? "") : m));
}

/**
 * @param {string} str "ping,snmp"
 * @returns {string[]} known types, unique, in order
 */
function parseTypes(str) {
    const out = [];
    for (const x of String(str || "").split(",")) {
        const t = x.trim().toLowerCase();
        if (TYPE_LIST.some((x) => x[0] === t) && !out.includes(t)) {
            out.push(t);
        }
    }
    return out;
}

/**
 * @param {string} ip address
 * @returns {number} sortable number (host names last)
 */
function ipKey(ip) {
    const m = IPV4.exec(ip);
    return m ? ((+m[1] * 256 + +m[2]) * 256 + +m[3]) * 256 + +m[4] : Number.MAX_SAFE_INTEGER;
}

/**
 * Turn the devices + settings into the list of monitors to create (same rules as main.py: prefix rule > group-by,
 * prefix tags + tag formats, name / description formats, types per prefix) with the properties of every preset resolved.
 * @param {object[]} hosts parsed devices
 * @param {object} cfg settings (cfg.presets[type] = preset values)
 * @param {Set<string>} existing keys of the monitors that already exist (existingKeysOf)
 * @param {{FIELDS: object[], isVisible: Function}} S schema
 * @returns {{items: object[], dupSkipped: number, dupReplaced: string[], filtered: number}} plan
 */
function buildItems(hosts, cfg, existing, S) {
    const byIp = new Map();
    let dupSkipped = 0;
    const dupReplaced = [];
    for (const h of hosts) {
        const k = h.ip.toLowerCase();
        const o = byIp.get(k);
        if (o) {
            if (o.name === h.name && o.alias === h.alias && o.hostgroups === h.hostgroups) {
                dupSkipped++;
            } else {
                dupReplaced.push(`${o.name} → ${h.name} (${h.ip})`);
            }
        }
        byIp.set(k, h);
    }
    const rules = (cfg.rules || []).map((r) => ({ ...r, p: normPrefix(r.prefix) })).filter((r) => r.p);
    let list = [ ...byIp.values() ].sort((a, b) => ipKey(a.ip) - ipKey(b.ip) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    // "Only add devices that match a rule": hosts outside every rule prefix are dropped from the plan
    let filtered = 0;
    if (cfg.onlyMatching && rules.length) {
        const before = list.length;
        list = list.filter((h) => rules.some((r) => h.ip.startsWith(r.p)));
        filtered = before - list.length;
    }
    const defaultTypes = parseTypes(cfg.defaultTypes);
    const formats = String(cfg.tagFormats || "").split(",").map((s) => s.trim()).filter(Boolean);
    const items = [];
    const seen = new Set();

    for (const h of list) {
        const rule = rules.find((r) => h.ip.startsWith(r.p)) || null;
        const types = (rule && parseTypes(rule.types).length ? parseTypes(rule.types) : defaultTypes);
        const useTypes = types.length ? types : [ "ping" ];
        const v = {
            name: h.name,
            ip: h.ip,
            alias: h.alias,
            hostgroups: h.hostgroups,
            name_prefix: h.name === h.ip ? "" : h.name.split(/[-_]/)[0], // IP-only lines have no name prefix
            ip_prefix: h.ip.split(".").slice(0, 3).join("."),
        };

        let group = rule && String(rule.group || "").trim() ? String(rule.group).trim() : null;
        if (!group) {
            if (cfg.groupBy === "fixed") {
                group = String(cfg.fixedGroup || "").trim() || null;
            } else if (cfg.groupBy && cfg.groupBy !== "none") {
                const key = v[cfg.groupBy];
                group = key ? fill(cfg.groupFormat || "{group}", { ...v, group: key }).trim() || null : null;
            }
        }

        const tags = [];
        const addTag = (t) => {
            t = String(t).trim();
            if (t && !tags.includes(t)) {
                tags.push(t);
            }
        };
        if (rule) {
            String(rule.tags || "").split(",").forEach(addTag);
        }
        for (const f of formats) {
            fill(f, v).split(",").forEach(addTag);
        }

        for (const type of useTypes) {
            const label = (TYPE_LIST.find((x) => x[0] === type) || [ type, type ])[1];
            let tpl = cfg.nameFormat || "{name} ({ip})";
            if (useTypes.length > 1 && !/\{type\}|\{TYPE\}|\{LABEL\}/.test(tpl)) {
                tpl += " [{LABEL}]";
            }
            const tv = { ...v, type, TYPE: type.toUpperCase(), LABEL: label };
            let name = fill(tpl, tv);
            if (h.name === h.ip) {
                name = name.split(`${h.ip} (${h.ip})`).join(h.ip);
            }
            name = name.trim() || h.ip;

            const values = resolveFields(S, type, (cfg.presets || {})[type] || {}, { name: h.name, hostname: h.ip }, rule && rule.community ? rule.community : "");
            const view = { type, name };
            for (const [ k, val ] of Object.entries(values)) {
                setPath(view, k, val);
            }
            const key = identityOf(view);
            let status = "new";
            let why = "";
            if (existing.has(key)) {
                status = "exists";
                why = "address";
            } else if (existing.has(nameKey(view))) {
                status = "exists";
                why = "name";
            } else if (seen.has(key)) {
                status = "exists";
                why = "dup";
            }
            if (status === "new") {
                seen.add(key);
            }
            items.push({
                key,
                host: h,
                target: targetText(view),
                type,
                name,
                description: fill(cfg.descFormat, tv).trim().replace(/^\|\s*/, ""),
                group,
                tags,
                community: rule && rule.community ? rule.community : "",
                values,
                view,
                status,
                why,
            });
        }
    }
    return { items, dupSkipped, dupReplaced, filtered };
}

/**
 * @param {*} v value
 * @returns {string} one CSV cell (quoted; spreadsheet formulas neutralised)
 */
function csvCell(v) {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) {
        s = "'" + s;
    }
    return /[",\r\n]/.test(s) ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s;
}
// </pure>

/**
 * Default settings (taken from the .env of main.py).
 * @returns {object} settings
 */
function defaultCfg() {
    return {
        defaultTypes: "ping",
        onlyMatching: true,
        rules: [ { prefix: "192.168.200.", group: "Switch", tags: "switch", types: "ping", community: "" } ],
        groupBy: "hostgroups",
        fixedGroup: "",
        groupFormat: "{group}",
        tagFormats: "{hostgroups},{name_prefix}",
        tagColor: "#ba68c8",
        nameFormat: "{name} ({ip})",
        descFormat: "{alias} | group: {hostgroups}",
        presets: defaultPresets(),
    };
}

/**
 * Select + chips to choose one or more monitor types (same grouped list as the single form).
 * Rendered with h(); its CSS is the non-scoped <style> block at the bottom.
 */
const TypePicker = {
    props: {
        modelValue: { type: String, default: "" },
        placeholder: { type: String, default: "+" },
        emptyLabel: { type: String, default: "" },
        label: { type: String, default: "" },
    },
    emits: [ "update:modelValue" ],
    computed: {
        list() {
            return parseTypes(this.modelValue);
        },
    },
    methods: {
        emitList(list) {
            this.$emit("update:modelValue", list.join(","));
        },
        add(e) {
            const v = e.target.value;
            e.target.value = "";
            if (v && !this.list.includes(v)) {
                this.emitList([ ...this.list, v ]);
            }
        },
        remove(t) {
            this.emitList(this.list.filter((x) => x !== t));
        },
    },
    render() {
        const label = (t) => (TYPE_LIST.find((x) => x[0] === t) || [ t, t ])[1];
        const groups = [ ...new Set(TYPE_LIST.map((x) => x[2])) ];
        return h("div", { class: "nba-type-picker" }, [
            ...this.list.map((t) =>
                h("span", { class: "badge bg-secondary nba-chip", key: t }, [
                    label(t),
                    h("button", { type: "button", class: "nba-chip-x", "aria-label": "remove " + label(t), onClick: () => this.remove(t) }, "×"),
                ])
            ),
            !this.list.length && this.emptyLabel ? h("span", { class: "text-secondary small" }, this.emptyLabel) : null,
            h("select", { class: "form-select form-select-sm nba-add", "aria-label": this.label || this.placeholder, onChange: this.add }, [
                h("option", { value: "" }, this.placeholder),
                ...groups.map((g) =>
                    h("optgroup", { label: g }, TYPE_LIST.filter((x) => x[2] === g).map((x) => h("option", { value: x[0], disabled: this.list.includes(x[0]) }, x[1])))
                ),
            ]),
        ]);
    },
};

export default {
    components: { TypePicker },

    props: {
        /** The same defaults EditMonitor uses for a new monitor (so the payload has exactly the same shape) */
        baseMonitor: { type: Object, required: true },
    },

    data() {
        const notificationIds = (this.$root.notificationList || []).filter((n) => n.isDefault === true).map((n) => n.id);
        return {
            step: "form",
            text: "",
            cfg: this.loadCfg(),
            notificationIds,
            allTags: [],
            error: "",
            plan: { items: [], dupSkipped: 0, dupReplaced: [], filtered: 0 },
            done: 0,
            saved: 0,
            failed: 0,
            failures: [],
            results: [],
            current: "",
            stopRequested: false,
            stopped: false,
            gone: false,
            LH: 20,
        };
    },

    computed: {
        parsed() {
            return parseHosts(this.text);
        },

        notificationList() {
            return this.$root.notificationList || [];
        },

        lineCount() {
            return this.text.split("\n").length;
        },

        /** 1-based line numbers that belong to an invalid line / define host block */
        badLines() {
            const s = new Set();
            for (const e of this.parsed.errors) {
                for (let n = e.from; n <= e.to; n++) {
                    s.add(n);
                }
            }
            return s;
        },

        /** Types that appear in the default types or in a rule: each gets a preset panel */
        usedTypes() {
            const out = [];
            for (const t of [ ...parseTypes(this.cfg.defaultTypes), ...this.cfg.rules.flatMap((r) => parseTypes(r.types)) ]) {
                if (!out.includes(t)) {
                    out.push(t);
                }
            }
            return out.length ? out : [ "ping" ];
        },

        existingGroupNames() {
            return Object.values(this.$root.monitorList || {})
                .filter((m) => m && m.type === "group")
                .map((m) => m.name);
        },

        toAdd() {
            return this.plan.items.filter((i) => i.status === "new");
        },

        existingCount() {
            return this.plan.items.filter((i) => i.status !== "new").length;
        },

        newGroups() {
            const have = new Set(this.existingGroupNames);
            return [ ...new Set(this.toAdd.map((i) => i.group).filter((g) => g && !have.has(g))) ];
        },

        newTags() {
            const have = new Set(this.allTags.map((t) => t.name));
            return [ ...new Set(this.toAdd.flatMap((i) => i.tags).filter((t) => !have.has(t))) ];
        },
    },

    watch: {
        text() {
            this.$nextTick(() => this.syncScroll());
        },
        cfg: {
            deep: true,
            handler() {
                this.saveCfg();
            },
        },
    },

    mounted() {
        this.call("getTags")
            .then((res) => (this.allTags = res.tags || []))
            .catch(() => {
                // tags are re-read when the plan is built
            });
        window.addEventListener("beforeunload", this.warnUnload);
    },

    beforeUnmount() {
        this.gone = true;
        this.stopRequested = true;
        window.removeEventListener("beforeunload", this.warnUnload);
    },

    methods: {
        L(en, th) {
            return String(this.$i18n?.locale || "en").toLowerCase().startsWith("th") ? th : en;
        },

        warnUnload(event) {
            if (this.step === "running") {
                event.preventDefault();
                event.returnValue = "";
            }
        },

        /**
         * Socket request with timeout.
         * @param {string} event socket event
         * @param {...any} args arguments
         * @returns {Promise<object>} server response (ok = true)
         */
        call(event, ...args) {
            return new Promise((resolve, reject) => {
                this.$root.getSocket().timeout(SOCKET_TIMEOUT_MS).emit(event, ...args, (err, res) => {
                    if (err) {
                        reject(new Error(this.L("No reply from the server (it may still have been created: re-check)", "เซิร์ฟเวอร์ไม่ตอบ (อาจสร้างไปแล้ว ให้ตรวจใหม่)")));
                    } else if (!res?.ok) {
                        reject(new Error(res?.msg || "error"));
                    } else {
                        resolve(res);
                    }
                });
            });
        },

        loadCfg() {
            const d = defaultCfg();
            try {
                const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
                if (!s || typeof s !== "object") {
                    return d;
                }
                for (const k of [ "defaultTypes", "groupBy", "fixedGroup", "groupFormat", "tagFormats", "tagColor", "nameFormat", "descFormat" ]) {
                    if (typeof s[k] === "string") {
                        d[k] = s[k];
                    }
                }
                if (typeof s.onlyMatching === "boolean") {
                    d.onlyMatching = s.onlyMatching;
                }
                for (const [ t ] of TYPE_LIST) {
                    Object.assign(d.presets[t], (s.presets && s.presets[t]) || {});
                }
                if (Array.isArray(s.rules)) {
                    d.rules = s.rules.map((r) => ({
                        prefix: String(r.prefix || ""),
                        group: String(r.group || ""),
                        tags: String(r.tags || ""),
                        types: String(r.types || ""),
                        community: "",
                    }));
                }
            } catch {
                // unreadable / unavailable storage: use the defaults
            }
            return d;
        },

        /** Remember the settings (never the SNMP community strings) */
        saveCfg() {
            try {
                const s = JSON.parse(JSON.stringify(this.cfg));
                s.rules.forEach((r) => (r.community = ""));
                for (const t of Object.keys(s.presets)) {
                    for (const k of Object.keys(s.presets[t])) {
                        if (isSecretField(k)) {
                            delete s.presets[t][k]; // secrets are never kept in the browser
                        }
                    }
                }
                localStorage.setItem(STORE_KEY, JSON.stringify(s));
            } catch {
                // storage unavailable / full: settings just are not remembered
            }
        },

        async onFile(e) {
            const file = e.target.files && e.target.files[0];
            e.target.value = "";
            if (!file) {
                return;
            }
            if (file.size > 5 * 1024 * 1024) {
                this.error = this.L("File is larger than 5 MB.", "ไฟล์ใหญ่กว่า 5 MB");
                return;
            }
            this.error = "";
            this.text = await file.text();
        },

        insertExample() {
            this.text = "define host {\n    host_name   SW-FL1-01\n    alias       Floor 1 IDF\n    address     192.168.200.11\n    hostgroups  switches\n}\n\n"
                + "SW-FL1-02,192.168.200.12,Floor 1 IDF 2,switches\n192.168.200.20-22\n";
        },

        whyText(why) {
            return why === "name"
                ? this.L("same name already exists", "มีชื่อนี้อยู่แล้ว")
                : why === "dup"
                    ? this.L("same address as another row", "ที่อยู่ซ้ำกับแถวอื่น")
                    : this.L("already exists (same address)", "มีอยู่แล้ว (ที่อยู่เดียวกัน)");
        },

        typeLabel(t) {
            return (TYPE_LIST.find((x) => x[0] === t) || [ t, t ])[1];
        },

        /** Keep the line-number gutter and the red bands aligned with the textarea scroll */
        syncScroll() {
            const ta = this.$refs.ta;
            if (!ta) {
                return;
            }
            const y = `translateY(${-ta.scrollTop}px)`;
            for (const r of [ "gutterInner", "hlInner" ]) {
                if (this.$refs[r]) {
                    this.$refs[r].style.transform = y;
                }
            }
        },

        /** Select the given 1-based line in the textarea and scroll it into view */
        jumpTo(line) {
            const ta = this.$refs.ta;
            if (!ta) {
                return;
            }
            const lines = this.text.split("\n");
            let pos = 0;
            for (let i = 0; i < line - 1 && i < lines.length; i++) {
                pos += lines[i].length + 1;
            }
            ta.focus();
            ta.setSelectionRange(pos, pos + (lines[line - 1] || "").length);
            ta.scrollTop = Math.max(0, (line - 3) * this.LH);
            this.syncScroll();
        },

        errorText(e) {
            const where = `${this.L("line", "บรรทัด")} ${e.from === e.to ? e.from : e.from + "–" + e.to}: `;
            if (e.code === "missing") {
                return `${where}${this.L("define host without host_name / address", "define host ที่ไม่มี host_name / address")} ${e.text}`;
            }
            if (e.code === "range") {
                return `${where}${this.L("invalid IP range", "ช่วง IP ไม่ถูกต้อง")} ${e.text}`;
            }
            return `${where}${this.L("invalid IP / host name", "IP / ชื่อโฮสต์ไม่ถูกต้อง")} ${e.text}`;
        },

        /** Fields of the preset panel of a type (the same schema as the bulk-edit dialog) */
        visibleFields(t) {
            const ctx = { type: t, ...this.cfg.presets[t] };
            return FIELDS.filter((d) => d.key !== "description" && isVisible(d, ctx));
        },

        optionsFor(d) {
            const sources = {
                proxy: () => (this.$root.proxyList || []).map((p) => [ p.id, `${p.protocol}://${p.host}:${p.port}` ]),
                docker: () => (this.$root.dockerHostList || []).map((h) => [ h.id, h.name ]),
                browser: () => (this.$root.remoteBrowserList || []).map((b) => [ b.id, b.name ]),
            };
            return d.source ? [ [ null, "-" ], ...sources[d.source]() ] : d.options;
        },

        fieldCol(d) {
            if (d.input === "textarea" || d.input === "list" || d.json) {
                return "col-12";
            }
            return d.input === "bool" ? "col-6 col-md-4" : d.input === "number" || d.input === "select" ? "col-6 col-md-3" : "col-md-6";
        },

        /** Validate the presets of the types that are actually used (same rules as the single form) */
        presetError(types) {
            const min = MIN_INTERVAL_SECOND;
            for (const t of types) {
                const p = this.cfg.presets[t];
                const label = this.typeLabel(t);
                for (const d of this.visibleFields(t)) {
                    const v = p[d.key];
                    if (d.input === "number" && v !== undefined && v !== "") {
                        const n = Number(v);
                        if (!Number.isFinite(n) || (d.min !== undefined && n < d.min) || (d.max !== undefined && n > d.max)) {
                            return `${label}: ${d.label} ${this.L("is out of range", "อยู่นอกช่วงที่กำหนด")}`;
                        }
                    }
                    if (d.json && typeof v === "string" && v.trim()) {
                        try {
                            JSON.parse(v);
                        } catch {
                            return `${label}: ${d.label} ${this.L("is not valid JSON", "ไม่ใช่ JSON ที่ถูกต้อง")}`;
                        }
                    }
                }
                if (Number(p.interval) < min || Number(p.retryInterval) < min) {
                    return `${label}: ${this.L("interval must be at least", "ช่วงเวลาทดสอบต้องไม่น้อยกว่า")} ${min}`;
                }
                if (t === "ping") {
                    if (Number(p.timeout) < Number(p.ping_per_request_timeout)) {
                        return `${label}: ${this.L("global timeout is below the per-ping timeout", "Global Timeout น้อยกว่า Per-Ping Timeout")}`;
                    }
                    const worst = Math.min(Number(p.timeout), Number(p.ping_count) * Number(p.ping_per_request_timeout));
                    const need = Math.max(min, Math.ceil(worst * 1.1));
                    if (Number(p.interval) < need) {
                        return `${label}: ${this.L("interval must be at least", "ช่วงเวลาทดสอบต้องไม่น้อยกว่า")} ${need}`;
                    }
                }
            }
            return "";
        },

        /** Settings the type cannot work without (REQUIRED of the schema), checked on the first new device of each type */
        requiredError(items) {
            const done = new Set();
            for (const it of items.filter((i) => i.status === "new")) {
                if (done.has(it.type)) {
                    continue;
                }
                done.add(it.type);
                const missing = (REQUIRED[it.type] || []).filter((k) => isEmpty(getPath(it.view, k)));
                if (missing.length) {
                    const names = missing.map((k) => FIELDS.find((d) => d.key === k)?.label || k);
                    return `${this.typeLabel(it.type)}: ${this.L("fill in", "กรอก")} ${names.join(", ")}`;
                }
            }
            return "";
        },

        /** Build the dry-run plan (nothing is changed on the server) */
        async makePlan() {
            this.error = "";
            if (this.parsed.hosts.length > MAX_HOSTS) {
                this.error = this.L(`At most ${MAX_HOSTS} devices per batch.`, `เพิ่มได้ครั้งละไม่เกิน ${MAX_HOSTS} อุปกรณ์`);
                this.step = "form";
                return;
            }
            try {
                const res = await this.call("getTags");
                this.allTags = res.tags || [];
            } catch {
                // keep the tags we already have
            }
            const existing = existingKeysOf(Object.values(this.$root.monitorList || {}));
            const plan = buildItems(this.parsed.hosts, this.cfg, existing, { FIELDS, isVisible });
            const used = [ ...new Set(plan.items.filter((i) => i.status === "new").map((i) => i.type)) ];
            const err = this.presetError(used) || this.requiredError(plan.items);
            if (err) {
                this.error = err;
                this.step = "form";
                return;
            }
            if (plan.items.length === 0) {
                this.error = plan.filtered
                    ? this.L("No device matches any rule prefix.", "ไม่มีอุปกรณ์ที่ IP ตรงกับ prefix ของกฎเลย")
                    : this.L("No valid device found in the text.", "ไม่พบอุปกรณ์ที่ใช้ได้ในข้อความ");
                this.step = "form";
                return;
            }
            this.plan = plan;
            this.step = "preview";
        },

        buildPayload(it, groupIds) {
            const p = JSON.parse(JSON.stringify(this.baseMonitor));
            Object.assign(p, {
                type: it.type,
                name: it.name,
                description: it.description,
                parent: it.group ? groupIds[it.group] ?? null : null,
                notificationIDList: Object.fromEntries(this.notificationIds.map((id) => [ id, true ])),
                conditions: [],
            });
            for (const [ k, v ] of Object.entries(it.values)) {
                setPath(p, k, v);
            }
            if (it.type === "push") {
                p.pushToken = randomToken(32); // every push monitor needs its own token
            }
            if ("humanReadableInterval" in p) {
                p.humanReadableInterval = timeDurationFormatter.secondsToHumanReadableFormat(p.interval);
            }
            return p;
        },

        /** Create the missing groups and tags once, only after the user confirmed */
        async prepare() {
            const groupIds = {};
            for (const m of Object.values(this.$root.monitorList || {})) {
                if (m && m.type === "group" && !(m.name in groupIds)) {
                    groupIds[m.name] = m.id;
                }
            }
            for (const name of this.newGroups) {
                const res = await this.call("add", {
                    type: "group",
                    name,
                    parent: null,
                    interval: 60,
                    retryInterval: 60,
                    resendInterval: 0,
                    maxretries: 0,
                    accepted_statuscodes: [ "200-299" ],
                    notificationIDList: {},
                    conditions: [],
                    kafkaProducerBrokers: [],
                    kafkaProducerSaslOptions: { mechanism: "None" },
                    rabbitmqNodes: [],
                    active: true,
                });
                groupIds[name] = res.monitorID;
            }
            const tagIds = {};
            for (const t of this.allTags) {
                tagIds[t.name] = t.id;
            }
            for (const name of this.newTags) {
                const res = await this.call("addTag", { name, color: this.cfg.tagColor });
                tagIds[name] = res.tag.id;
            }
            return { groupIds, tagIds };
        },

        async run() {
            if (this.step !== "preview" || this.toAdd.length === 0) {
                return;
            }
            this.step = "running";
            this.done = this.saved = this.failed = 0;
            this.failures = [];
            this.results = [];
            this.stopRequested = false;
            this.stopped = false;

            let ids;
            try {
                ids = await this.prepare();
            } catch (e) {
                this.error = e.message;
                this.step = "preview";
                return;
            }

            const todo = this.toAdd.slice();
            for (const it of todo) {
                if (this.stopRequested || this.gone) {
                    this.stopped = true;
                    break;
                }
                this.current = `${it.name} (${it.host.ip})`;
                let status = "ADDED";
                let detail = "";
                try {
                    const res = await this.call("add", this.buildPayload(it, ids.groupIds));
                    this.saved++;
                    for (const tn of it.tags) {
                        try {
                            await this.call("addMonitorTag", ids.tagIds[tn], res.monitorID, "");
                        } catch (te) {
                            status = "ADDED-TAG-FAILED";
                            detail = te.message;
                        }
                    }
                } catch (e) {
                    status = "FAILED";
                    detail = e.message;
                    this.failed++;
                    this.failures.push({ name: it.name, ip: it.host.ip, type: it.type, detail });
                }
                this.results.push({ it, status, detail });
                this.done++;
            }
            this.step = "done";
        },

        reset() {
            this.step = "form";
            this.text = "";
            this.error = "";
            this.plan = { items: [], dupSkipped: 0, dupReplaced: [] };
        },

        downloadResult() {
            const rows = [ [ "Result", "Name", "IP", "Type", "Group", "Tags", "Detail" ] ];
            for (const it of this.plan.items.filter((i) => i.status !== "new")) {
                rows.push([ "SKIP (exists)", it.name, it.target, it.type, it.group || "", it.tags.join(" | "), "" ]);
            }
            for (const r of this.results) {
                rows.push([ r.status, r.it.name, r.it.target, r.it.type, r.it.group || "", r.it.tags.join(" | "), r.detail ]);
            }
            const blob = new Blob([ "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") ], { type: "text/csv;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `bulk-add-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
    },
};
</script>

<style scoped>
.code-editor {
    position: relative;
    display: flex;
    height: 340px;
    overflow: hidden;
    font-size: 13px;
    line-height: 20px;
}
.gutter {
    flex: 0 0 auto;
    min-width: 46px;
    overflow: hidden;
    border-right: 1px solid rgba(128, 128, 128, 0.35);
    background: rgba(128, 128, 128, 0.1);
    text-align: right;
    user-select: none;
}
.gutter-inner,
.hl-inner {
    padding-top: 6px;
    will-change: transform;
}
.ln {
    height: 20px;
    padding: 0 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: rgba(128, 128, 128, 0.9);
}
.ln.bad {
    background: rgba(220, 53, 69, 0.9);
    color: #fff;
}
.code-area {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
}
.hl {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
}
.hl-line {
    height: 20px;
}
.hl-line.bad {
    background: rgba(220, 53, 69, 0.2);
}
.code-ta {
    position: relative;
    z-index: 1;
    display: block;
    width: 100%;
    height: 100%;
    padding: 6px 8px;
    border: 0;
    outline: 0;
    resize: none;
    overflow: auto;
    white-space: pre;
    background: transparent;
    color: inherit;
    font-size: 13px;
    line-height: 20px;
}
.code-editor:focus-within {
    border-color: #86b7fe;
    box-shadow: 0 0 0 0.2rem rgba(13, 110, 253, 0.15);
}
.preset-panel + .preset-panel {
    padding-top: 12px;
    border-top: 1px solid rgba(128, 128, 128, 0.25);
}
.err-list {
    max-height: 140px;
    overflow: auto;
}
.type-cell {
    min-width: 220px;
}
.mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.preview-wrap {
    max-height: 420px;
    overflow: auto;
}
.preview-wrap thead th {
    position: sticky;
    top: 0;
    z-index: 2;
    background-color: inherit;
}
.preview-wrap table,
.preview-wrap thead,
.preview-wrap thead tr {
    background-color: inherit;
}
</style>

<!-- Not scoped: TypePicker is rendered by an h() function component -->
<style>
.nba-type-picker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
}
.nba-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: normal;
}
.nba-chip-x {
    padding: 0 2px;
    border: 0;
    background: transparent;
    color: inherit;
    line-height: 1;
    cursor: pointer;
    opacity: 0.8;
}
.nba-chip-x:hover {
    opacity: 1;
}
.nba-add {
    width: auto;
    min-width: 130px;
    flex: 0 1 160px;
}
</style>