<template>
    <div class="bulk-overlay" @keydown.esc="close">
        <div class="bulk-panel shadow-box big-padding" role="dialog" aria-modal="true">
            <div class="d-flex justify-content-between align-items-center mb-3">
                <h4 class="mb-0">{{ L("Bulk settings (Ping)", "ตั้งค่าแบบกลุ่ม (Ping)") }}</h4>
                <button type="button" class="btn btn-normal" :disabled="step === 'running'" @click="close">✕</button>
            </div>

            <!-- Step 1: form -->
            <template v-if="step === 'form'">
                <div class="row g-2 mb-2">
                    <div class="col-md-6">
                        <label class="form-label">{{ L("Group", "กลุ่ม") }}</label>
                        <select v-model="sel.group" class="form-select">
                            <option value="">{{ L("All groups", "ทุกกลุ่ม") }}</option>
                            <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.label }}</option>
                        </select>
                    </div>
                    <div class="col-md-6">
                        <label class="form-label">{{ L("Tag", "แท็ก") }}</label>
                        <select v-model="sel.tag" class="form-select">
                            <option value="">{{ L("All tags", "ทุกแท็ก") }}</option>
                            <option v-for="t in tagOptions" :key="t" :value="t">{{ t }}</option>
                        </select>
                    </div>
                </div>
                <p class="fw-bold">{{ L("Target devices", "อุปกรณ์เป้าหมาย") }}: {{ targets.length }}</p>
                <p class="text-secondary small">
                    {{ L("Only ticked fields are changed.", "แก้เฉพาะช่องที่ติ๊กเท่านั้น") }}
                </p>

                <div class="row g-3">
                    <div v-for="d in numberFields" :key="d.key" class="col-md-6">
                        <label class="form-check">
                            <input v-model="use[d.key]" type="checkbox" class="form-check-input" />
                            <span class="form-check-label">{{ L(d.en, d.th) }}</span>
                        </label>
                        <input v-model="val[d.key]" type="number" step="1" :min="d.min" :max="d.max" class="form-control" :disabled="!use[d.key]" />
                    </div>

                    <div v-for="d in boolFields" :key="d.key" class="col-md-6">
                        <label class="form-check">
                            <input v-model="use[d.key]" type="checkbox" class="form-check-input" />
                            <span class="form-check-label">{{ L(d.en, d.th) }}</span>
                        </label>
                        <div class="form-check form-switch ms-4">
                            <input v-model="val[d.key]" type="checkbox" class="form-check-input" :disabled="!use[d.key]" />
                            <span>{{ val[d.key] ? L("On", "เปิด") : L("Off", "ปิด") }}</span>
                        </div>
                    </div>

                    <div class="col-md-6">
                        <label class="form-check">
                            <input v-model="use.parent" type="checkbox" class="form-check-input" />
                            <span class="form-check-label">{{ L("Move to monitor group", "ย้ายเข้ากลุ่มมอนิเตอร์") }}</span>
                        </label>
                        <select v-model="val.parent" class="form-select" :disabled="!use.parent">
                            <option :value="null">{{ L("No group", "ไม่มีกลุ่ม") }}</option>
                            <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.label }}</option>
                        </select>
                    </div>

                    <div class="col-md-6">
                        <label class="form-check">
                            <input v-model="use.description" type="checkbox" class="form-check-input" />
                            <span class="form-check-label">{{ L("Description (replaces)", "รายละเอียด (เขียนทับ)") }}</span>
                        </label>
                        <input v-model="val.description" type="text" class="form-control" :disabled="!use.description" />
                    </div>

                    <div class="col-md-6">
                        <div class="fw-bold">{{ L("Add notifications", "เพิ่มการแจ้งเตือน") }}</div>
                        <label v-for="n in $root.notificationList" :key="n.id" class="form-check">
                            <input v-model="notificationIds" type="checkbox" class="form-check-input" :value="n.id" />
                            <span class="form-check-label">{{ n.name }}</span>
                        </label>
                    </div>

                    <div class="col-md-6">
                        <div class="fw-bold">{{ L("Add tags", "เพิ่มแท็ก") }}</div>
                        <div class="tag-list">
                            <label v-for="t in allTags" :key="t.id" class="form-check">
                                <input v-model="tagIds" type="checkbox" class="form-check-input" :value="t.id" />
                                <span class="form-check-label">{{ t.name }}</span>
                            </label>
                        </div>
                    </div>
                </div>

                <div v-if="error" class="alert alert-danger mt-3 mb-0">{{ error }}</div>
                <div class="text-end mt-3">
                    <button type="button" class="btn btn-primary" @click="review">{{ L("Review", "ตรวจสอบก่อนบันทึก") }}</button>
                </div>
            </template>

            <!-- Step 2: confirm -->
            <template v-else-if="step === 'confirm'">
                <p class="fw-bold">{{ L("Devices to change", "อุปกรณ์ที่จะแก้") }}: {{ pending.length }} / {{ targets.length }}</p>
                <ul class="name-list small">
                    <li v-for="p in pending" :key="p.id">{{ p.name }}</li>
                </ul>
                <div v-if="lowInterval" class="alert alert-warning">
                    {{ L("Interval below 20 seconds increases server load.", "ช่วงเวลาต่ำกว่า 20 วินาทีจะเพิ่มภาระเครื่อง") }}
                </div>
                <p class="small text-secondary">
                    {{ L("Each saved monitor restarts. Keep this page open until finished.", "มอนิเตอร์ที่บันทึกจะเริ่มทำงานใหม่ อย่าปิดหรือเปลี่ยนหน้าจนกว่าจะเสร็จ") }}
                </p>
                <div class="d-flex justify-content-end gap-2">
                    <button type="button" class="btn btn-normal" @click="step = 'form'">{{ L("Back", "กลับ") }}</button>
                    <button type="button" class="btn btn-primary" @click="run">{{ L("Confirm and save", "ยืนยันบันทึก") }}</button>
                </div>
            </template>

            <!-- Step 3: progress / result -->
            <template v-else>
                <div class="progress mb-2">
                    <div class="progress-bar" :style="{ width: (pending.length ? (done / pending.length) * 100 : 0) + '%' }"></div>
                </div>
                <p>
                    {{ done }} / {{ pending.length }} · {{ L("saved", "สำเร็จ") }} {{ saved }} ·
                    {{ L("unchanged", "ไม่ต้องแก้") }} {{ skipped }} · {{ L("failed", "ล้มเหลว") }} {{ failures.length }}
                </p>
                <ul class="name-list small text-danger">
                    <li v-for="f in failures" :key="f.id">{{ f.name }}: {{ f.msg }}</li>
                </ul>
                <div class="text-end">
                    <button v-if="step === 'running'" type="button" class="btn btn-danger" :disabled="stopRequested" @click="stopRequested = true">
                        {{ L("Stop", "หยุด") }}
                    </button>
                    <button v-else type="button" class="btn btn-primary" @click="close">{{ L("Close", "ปิด") }}</button>
                </div>
            </template>
        </div>
    </div>
</template>

<script>
import {
    MIN_INTERVAL_SECOND,
    PING_PACKET_SIZE_MIN,
    PING_PACKET_SIZE_MAX,
    PING_GLOBAL_TIMEOUT_MIN,
    PING_GLOBAL_TIMEOUT_MAX,
    PING_COUNT_MIN,
    PING_COUNT_MAX,
    PING_PER_REQUEST_TIMEOUT_MIN,
    PING_PER_REQUEST_TIMEOUT_MAX,
} from "../util.ts";

const SOCKET_TIMEOUT_MS = 30000;
const PAUSE_BETWEEN_SAVES_MS = 300; // each save restarts a monitor; do not restart all at once

const NUMBER_FIELDS = [
    { key: "interval", en: "Interval (s)", th: "ช่วงเวลาทดสอบ (วินาที)", def: 60, min: MIN_INTERVAL_SECOND },
    { key: "maxretries", en: "Retries", th: "จำนวนครั้งที่ลองใหม่", def: 3, min: 0 },
    { key: "retryInterval", en: "Retry interval (s)", th: "ช่วงห่างลองใหม่ (วินาที)", def: 60, min: MIN_INTERVAL_SECOND },
    { key: "timeout", en: "Global timeout (s)", th: "Global Timeout (วินาที)", def: 48, min: PING_GLOBAL_TIMEOUT_MIN, max: PING_GLOBAL_TIMEOUT_MAX },
    { key: "resendInterval", en: "Resend every X down (0 = off)", th: "ส่งแจ้งเตือนซ้ำทุก X ครั้ง (0 = ปิด)", def: 2, min: 0 },
    { key: "ping_count", en: "Max packets", th: "Max Packets", def: 1, min: PING_COUNT_MIN, max: PING_COUNT_MAX },
    { key: "packetSize", en: "Packet size", th: "ขนาด Packet", def: 56, min: PING_PACKET_SIZE_MIN, max: PING_PACKET_SIZE_MAX },
    { key: "ping_per_request_timeout", en: "Per-ping timeout (s)", th: "Per-Ping Timeout (วินาที)", def: 2, min: PING_PER_REQUEST_TIMEOUT_MIN, max: PING_PER_REQUEST_TIMEOUT_MAX },
];

const BOOL_FIELDS = [
    { key: "ackEnabled", en: "Telegram Acknowledge stops resend", th: "ปุ่ม Acknowledge ใน Telegram หยุดการส่งซ้ำ", def: true },
    { key: "ping_numeric", en: "Numeric output", th: "Numeric Output", def: true },
    { key: "domainExpiryNotification", en: "Domain expiry notification", th: "Domain Name Expiry Notification", def: false },
    { key: "upsideDown", en: "Upside down mode", th: "โหมดสลับ", def: false },
];

/**
 * Work out what must change on one monitor. Pure function: does not modify its inputs.
 * @param {object} monitor current monitor
 * @param {object} spec { values, notificationIds, tagIds }
 * @returns {{patch: object, addTagIds: number[], changed: boolean}} plan
 */
function planChanges(monitor, spec) {
    const patch = {};
    for (const [ key, value ] of Object.entries(spec.values)) {
        if ((monitor[key] ?? null) !== value) {
            patch[key] = value;
        }
    }
    const have = monitor.notificationIDList || {};
    const missing = spec.notificationIds.filter((id) => !have[id]);
    if (missing.length) {
        // server replaces the whole list, so send existing + new
        patch.notificationIDList = { ...have };
        for (const id of missing) {
            patch.notificationIDList[id] = true;
        }
    }
    const haveTags = new Set((monitor.tags || []).map((t) => t.tag_id));
    const addTagIds = spec.tagIds.filter((id) => !haveTags.has(id));
    return { patch, addTagIds, changed: Object.keys(patch).length > 0 || addTagIds.length > 0 };
}

/**
 * Cross-field rules of a ping monitor (same as the edit form and server validation).
 * @param {object} m monitor after the patch
 * @returns {string} "" if valid, otherwise "timeout" or "interval:<minimum>"
 */
function pingRuleError(m) {
    if (m.timeout && m.ping_per_request_timeout && m.timeout < m.ping_per_request_timeout) {
        return "timeout";
    }
    const worst = Math.min(m.timeout || Infinity, (m.ping_count || 0) * (m.ping_per_request_timeout || 0));
    const minimum = Math.max(MIN_INTERVAL_SECOND, Number.isFinite(worst) ? Math.ceil(worst * 1.1) : 0);
    return m.interval < minimum ? "interval:" + minimum : "";
}

export default {
    props: {
        groupOptions: { type: Array, required: true },
        tagOptions: { type: Array, required: true },
        initialGroup: { type: [ Number, String ], default: "" },
        initialTag: { type: String, default: "" },
    },
    emits: [ "close" ],

    data() {
        const use = { parent: false, description: false };
        const val = { parent: null, description: "" };
        for (const d of [ ...NUMBER_FIELDS, ...BOOL_FIELDS ]) {
            use[d.key] = false;
            val[d.key] = d.def;
        }
        return {
            numberFields: NUMBER_FIELDS,
            boolFields: BOOL_FIELDS,
            sel: { group: this.initialGroup, tag: this.initialTag },
            use,
            val,
            notificationIds: [],
            tagIds: [],
            allTags: [],
            step: "form",
            error: "",
            spec: null,
            pending: [],
            done: 0,
            saved: 0,
            skipped: 0,
            failures: [],
            stopRequested: false,
        };
    },

    computed: {
        /** Ping monitors matching group (nested included) AND tag */
        targets() {
            const list = this.$root.monitorList;
            const inGroup = (m) => {
                const seen = new Set();
                let p = m.parent;
                while (p != null && !seen.has(p)) {
                    if (p === this.sel.group) {
                        return true;
                    }
                    seen.add(p);
                    p = list[p]?.parent;
                }
                return false;
            };
            return Object.values(list)
                .filter((m) => m && m.type === "ping")
                .filter((m) => this.sel.group === "" || inGroup(m))
                .filter((m) => !this.sel.tag || (m.tags || []).some((t) => t.name === this.sel.tag))
                .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        },

        lowInterval() {
            const v = this.spec?.values || {};
            return v.interval < 20 || v.retryInterval < 20;
        },
    },

    mounted() {
        this.call("getTags")
            .then((res) => (this.allTags = res.tags))
            .catch((e) => (this.error = e.message));
        window.addEventListener("beforeunload", this.warnUnload);
    },

    beforeUnmount() {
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

        close() {
            if (this.step !== "running") {
                this.$emit("close");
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
                        reject(new Error(this.L("No reply, check this monitor", "เซิร์ฟเวอร์ไม่ตอบ ให้ตรวจมอนิเตอร์นี้")));
                    } else if (!res?.ok) {
                        reject(new Error(res?.msg || "error"));
                    } else {
                        resolve(res);
                    }
                });
            });
        },

        ruleText(code) {
            if (code === "timeout") {
                return this.L("Global timeout is below per-ping timeout", "Global Timeout น้อยกว่า Per-Ping Timeout");
            }
            return this.L("Interval must be at least ", "ช่วงเวลาทดสอบต้องไม่น้อยกว่า ") + code.split(":")[1];
        },

        review() {
            this.error = "";
            const values = {};
            for (const d of NUMBER_FIELDS) {
                if (!this.use[d.key]) {
                    continue;
                }
                const raw = this.val[d.key];
                const n = Number(raw);
                if (raw === "" || !Number.isInteger(n) || n < d.min || (d.max !== undefined && n > d.max)) {
                    this.error = `${this.L(d.en, d.th)}: ${d.min} - ${d.max ?? "∞"}`;
                    return;
                }
                values[d.key] = n;
            }
            for (const d of BOOL_FIELDS) {
                if (this.use[d.key]) {
                    values[d.key] = Boolean(this.val[d.key]);
                }
            }
            if (this.use.parent) {
                values.parent = this.val.parent;
            }
            if (this.use.description) {
                values.description = this.val.description;
            }
            const spec = { values, notificationIds: [ ...this.notificationIds ], tagIds: [ ...this.tagIds ] };
            if (!Object.keys(values).length && !spec.notificationIds.length && !spec.tagIds.length) {
                this.error = this.L("Nothing selected", "ยังไม่ได้เลือกค่าที่จะแก้");
                return;
            }

            const changing = this.targets.filter((m) => planChanges(m, spec).changed);
            if (!changing.length) {
                this.error = this.L("No device needs a change", "ไม่มีอุปกรณ์ที่ต้องแก้");
                return;
            }
            const timingKeys = [ "interval", "timeout", "ping_count", "ping_per_request_timeout" ];
            if (timingKeys.some((k) => k in values)) {
                for (const m of changing) {
                    const code = pingRuleError({ ...m, ...values });
                    if (code) {
                        this.error = `${m.name}: ${this.ruleText(code)}`;
                        return;
                    }
                }
            }
            this.spec = spec;
            // snapshot: the live list changes while saving (e.g. moving groups)
            this.pending = changing.map((m) => ({ id: m.id, name: m.name }));
            this.step = "confirm";
        },

        async run() {
            if (this.step !== "confirm") {
                return;
            }
            this.step = "running";
            this.done = this.saved = this.skipped = 0;
            this.failures = [];
            this.stopRequested = false;

            for (const item of this.pending) {
                if (this.stopRequested) {
                    break;
                }
                if (!this.$root.socket.connected) {
                    this.failures.push({ ...item, msg: this.L("Disconnected, stopped here", "การเชื่อมต่อหลุด หยุดที่ตัวนี้") });
                    break;
                }
                try {
                    // always start from fresh server data: editMonitor overwrites every field
                    const { monitor } = await this.call("getMonitor", item.id);
                    const plan = planChanges(monitor, this.spec);
                    if (!plan.changed) {
                        this.skipped++;
                    } else {
                        if (Object.keys(plan.patch).length) {
                            await this.call("editMonitor", { ...monitor, ...plan.patch });
                            if ("ackEnabled" in plan.patch) {
                                const check = await this.call("getMonitor", item.id);
                                if (check.monitor.ackEnabled !== plan.patch.ackEnabled) {
                                    throw new Error(this.L("Acknowledge not saved: update server.js and restart", "ค่า Acknowledge ไม่ถูกบันทึก: อัปเดต server.js แล้วรีสตาร์ต"));
                                }
                            }
                        }
                        for (const tagId of plan.addTagIds) {
                            await this.call("addMonitorTag", tagId, item.id, "");
                        }
                        this.saved++;
                        await new Promise((resolve) => setTimeout(resolve, PAUSE_BETWEEN_SAVES_MS));
                    }
                } catch (e) {
                    this.failures.push({ ...item, msg: e.message });
                }
                this.done++;
            }
            this.step = "done";
        },
    },
};
</script>

<style scoped>
.bulk-overlay {
    position: fixed;
    inset: 0;
    z-index: 1050;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    overflow-y: auto;
    padding: 24px 12px;
    background: rgba(0, 0, 0, 0.55);
}
.bulk-panel {
    width: 100%;
    max-width: 760px;
    background-color: var(--bs-body-bg, #fff);
}
.name-list,
.tag-list {
    max-height: 220px;
    overflow-y: auto;
}
</style>
