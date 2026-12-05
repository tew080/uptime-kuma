<template>
    <div class="bulk-overlay" @keydown.esc="close">
        <div class="bulk-panel shadow-box big-padding" role="dialog" aria-modal="true">
            <div class="d-flex justify-content-between align-items-center mb-3">
                <h4 class="mb-0">{{ L("Bulk settings", "ตั้งค่าแบบกลุ่ม") }}</h4>
                <button type="button" class="btn btn-normal" :disabled="step === 'running'" @click="close">✕</button>
            </div>

            <!-- Step 1: form -->
            <template v-if="step === 'form'">
                <div class="row g-2 mb-2">
                    <div class="col-md-4">
                        <label class="form-label">{{ L("Group", "กลุ่ม") }}</label>
                        <select v-model="sel.group" class="form-select">
                            <option value="">{{ L("All groups", "ทุกกลุ่ม") }}</option>
                            <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.label }}</option>
                        </select>
                    </div>
                    <div class="col-md-4">
                        <label class="form-label">{{ L("Tag", "แท็ก") }}</label>
                        <select v-model="sel.tag" class="form-select">
                            <option value="">{{ L("All tags", "ทุกแท็ก") }}</option>
                            <option v-for="t in tagOptions" :key="t" :value="t">{{ t }}</option>
                        </select>
                    </div>
                    <div class="col-md-4">
                        <label class="form-label">{{ L("Current type", "ประเภทปัจจุบัน") }}</label>
                        <select v-model="sel.type" class="form-select">
                            <option value="">{{ L("All types", "ทุกประเภท") }}</option>
                            <option v-for="t in existingTypes" :key="t" :value="t">{{ typeName(t) }}</option>
                        </select>
                    </div>
                </div>
                <p class="fw-bold">{{ L("Target devices", "อุปกรณ์เป้าหมาย") }}: {{ targets.length }}</p>
                <p v-if="ids" class="text-secondary small">
                    {{ L(`Limited to the ${ids.length} devices selected in the table; the filters above narrow them further.`, `จำกัดเฉพาะ ${ids.length} รายการที่เลือกจากตาราง ตัวกรองด้านบนจะกรองเพิ่มจากรายการนี้`) }}
                </p>

                <label class="form-label">{{ L("Change monitor type to", "เปลี่ยนประเภทมอนิเตอร์เป็น") }}</label>
                <select v-model="newType" class="form-select mb-2">
                    <option value="">{{ L("Do not change", "ไม่เปลี่ยน") }}</option>
                    <optgroup v-for="[ title, types ] in typeGroups" :key="title" :label="title">
                        <option v-for="[ value, name ] in types" :key="value" :value="value">{{ name }}</option>
                    </optgroup>
                </select>
                <p class="text-secondary small">
                    {{ L("Only ticked fields are changed.", "แก้เฉพาะช่องที่ติ๊กเท่านั้น") }}
                    <span v-if="!formType">{{ L("Pick one type to see its own settings.", "เลือกประเภทเดียวเพื่อดูค่าตั้งเฉพาะประเภท") }}</span>
                    <span v-else>{{ L("Text fields accept {hostname} and {name}.", "ช่องข้อความใช้ {hostname} และ {name} ได้") }}</span>
                </p>

                <div class="row g-3">
                    <div v-for="d in visibleFields" :key="d.key" :class="d.input === 'textarea' ? 'col-12' : 'col-md-6'">
                        <label class="form-check">
                            <input v-model="use[d.key]" type="checkbox" class="form-check-input" />
                            <span class="form-check-label">{{ d.label }}</span>
                        </label>
                        <div v-if="d.input === 'bool'" class="form-check form-switch ms-4">
                            <input v-model="val[d.key]" type="checkbox" class="form-check-input" :disabled="!use[d.key]" />
                            <span>{{ val[d.key] ? L("On", "เปิด") : L("Off", "ปิด") }}</span>
                        </div>
                        <select v-else-if="d.input === 'select'" v-model="val[d.key]" class="form-select" :disabled="!use[d.key]">
                            <option v-for="[ value, name ] in optionsFor(d)" :key="String(value)" :value="value">{{ name }}</option>
                        </select>
                        <textarea v-else-if="d.input === 'textarea'" v-model="val[d.key]" class="form-control" rows="3" :disabled="!use[d.key]"></textarea>
                        <input
                            v-else
                            v-model="val[d.key]"
                            :type="d.input === 'list' ? 'text' : d.input"
                            :min="d.min"
                            :max="d.max"
                            class="form-control"
                            autocomplete="new-password"
                            :disabled="!use[d.key]"
                        />
                    </div>

                    <!-- Monitor group -->
                    <div class="col-12">
                        <label class="form-label fw-bold">{{ L("Monitor group", "กลุ่มมอนิเตอร์") }}</label>
                        <div class="input-group">
                            <select v-model="parentChoice" class="form-select">
                                <option value="keep">{{ L("Do not change", "ไม่เปลี่ยน") }}</option>
                                <option value="none">{{ L("Remove from group", "เอาออกจากกลุ่ม") }}</option>
                                <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.label }}</option>
                                <option v-if="newGroupName" value="new">{{ L("New: ", "ใหม่: ") }}{{ newGroupName }}</option>
                            </select>
                            <button type="button" class="btn btn-outline-primary" :title="L('New group', 'สร้างกลุ่มใหม่')" @click="showNewGroup = !showNewGroup">+</button>
                        </div>
                        <div v-if="showNewGroup" class="input-group mt-2">
                            <input v-model="groupDraft" class="form-control" :placeholder="L('New group name', 'ชื่อกลุ่มใหม่')" @keydown.enter.prevent="addGroupDraft" />
                            <button type="button" class="btn btn-primary" @click="addGroupDraft">{{ L("Add", "เพิ่ม") }}</button>
                        </div>
                    </div>

                    <!-- Tags -->
                    <div class="col-12">
                        <label class="form-label fw-bold">{{ L("Tags on target devices (× = remove)", "แท็กของอุปกรณ์เป้าหมาย (× = ลบออก)") }}</label>
                        <div class="chips">
                            <button
                                v-for="t in targetTags"
                                :key="t.id"
                                type="button"
                                class="chip"
                                :class="{ removing: removeTagIds.includes(t.id) }"
                                :style="{ backgroundColor: t.color }"
                                @click="toggleRemoveTag(t.id)"
                            >
                                {{ t.name }} ({{ t.count }}) {{ removeTagIds.includes(t.id) ? "↺" : "×" }}
                            </button>
                            <span v-if="!targetTags.length" class="text-secondary small">-</span>
                        </div>

                        <label class="form-label fw-bold mt-2">{{ L("Tags to add", "แท็กที่จะเพิ่ม") }}</label>
                        <div class="chips mb-2">
                            <button v-for="(t, i) in tagsToAdd" :key="t.name" type="button" class="chip" :style="{ backgroundColor: t.color }" @click="tagsToAdd.splice(i, 1)">
                                {{ t.name }} ×
                            </button>
                        </div>
                        <select class="form-select mb-2" value="" @change="pickTag">
                            <option value="">+ {{ L("Choose existing tag", "เลือกแท็กที่มีอยู่") }}</option>
                            <option v-for="t in allTags" :key="t.id" :value="t.id">{{ t.name }}</option>
                        </select>
                        <div class="input-group">
                            <input v-model="tagDraft.name" class="form-control" maxlength="255" :placeholder="L('New tag name', 'ชื่อแท็กใหม่')" @keydown.enter.prevent="addTagDraft" />
                            <input v-model="tagDraft.color" type="color" class="form-control form-control-color" />
                            <button type="button" class="btn btn-primary" @click="addTagDraft">{{ L("Add", "เพิ่ม") }}</button>
                        </div>
                    </div>

                    <div class="col-12">
                        <div class="fw-bold">{{ L("Add notifications", "เพิ่มการแจ้งเตือน") }}</div>
                        <label v-for="n in $root.notificationList" :key="n.id" class="form-check">
                            <input v-model="notificationIds" type="checkbox" class="form-check-input" :value="n.id" />
                            <span class="form-check-label">{{ n.name }}</span>
                        </label>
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
                <ul class="small">
                    <li v-for="line in summary" :key="line">{{ line }}</li>
                </ul>
                <div v-if="spec.type" class="alert alert-danger">
                    {{ L("The monitor type will change. Try one device first.", "จะเปลี่ยนประเภทมอนิเตอร์ ควรลองกับอุปกรณ์เดียวก่อน") }}
                </div>
                <div v-if="sameAddress" class="alert alert-warning">
                    {{ L("Every device will get the same address.", "อุปกรณ์ทุกตัวจะได้ที่อยู่ (Hostname / URL) เดียวกัน") }}
                </div>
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
import { MIN_INTERVAL_SECOND } from "../util.ts";
import { TYPE_GROUPS, FIELDS, planChanges, isVisible } from "./network-bulk-schema.js";

const SOCKET_TIMEOUT_MS = 30000;
const PAUSE_BETWEEN_SAVES_MS = 300; // each save restarts a monitor; do not restart all at once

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
        /** Optional: restrict the targets to these monitor ids (selection made on the dashboard table) */
        ids: { type: Array, default: null },
    },
    emits: [ "close" ],

    data() {
        const use = {};
        const val = {};
        for (const d of FIELDS) {
            use[d.key] = false;
            val[d.key] = d.def !== undefined ? d.def : d.input === "select" ? d.options?.[0][0] ?? null : "";
        }
        return {
            typeGroups: TYPE_GROUPS,
            sel: { group: this.initialGroup, tag: this.initialTag, type: "" },
            newType: "",
            use,
            val,
            parentChoice: "keep",
            showNewGroup: false,
            groupDraft: "",
            newGroupName: "",
            notificationIds: [],
            tagsToAdd: [],
            removeTagIds: [],
            tagDraft: { name: "", color: "#4B5563" },
            allTags: [],
            step: "form",
            error: "",
            spec: null,
            summary: [],
            sameAddress: false,
            pending: [],
            done: 0,
            saved: 0,
            skipped: 0,
            failures: [],
            stopRequested: false,
        };
    },

    computed: {
        existingTypes() {
            return [ ...new Set(Object.values(this.$root.monitorList).map((m) => m.type)) ].filter((t) => t !== "group").sort();
        },

        idSet() {
            return this.ids ? new Set(this.ids) : null;
        },

        /** Monitors (not groups) matching group (nested included) AND tag AND type (AND the optional id selection) */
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
                .filter((m) => m && m.type !== "group")
                .filter((m) => !this.idSet || this.idSet.has(m.id))
                .filter((m) => this.sel.group === "" || inGroup(m))
                .filter((m) => !this.sel.tag || (m.tags || []).some((t) => t.name === this.sel.tag))
                .filter((m) => !this.sel.type || m.type === this.sel.type)
                .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        },

        /** The type whose settings are shown: the new type, else the single type of the targets */
        formType() {
            if (this.newType) {
                return this.newType;
            }
            const types = new Set(this.targets.map((m) => m.type));
            return types.size === 1 ? [ ...types ][0] : "";
        },

        visibleFields() {
            const ctx = { ...(this.targets[0] || {}), type: this.formType };
            for (const d of FIELDS) {
                if (this.use[d.key]) {
                    ctx[d.key] = this.val[d.key];
                }
            }
            if (ctx.type === "globalping" && !ctx.subtype) {
                ctx.subtype = "ping";
            }
            return FIELDS.filter((d) => isVisible(d, ctx));
        },

        targetTags() {
            const map = new Map();
            for (const m of this.targets) {
                const seen = new Set();
                for (const t of m.tags || []) {
                    if (!seen.has(t.tag_id)) {
                        seen.add(t.tag_id);
                        const item = map.get(t.tag_id) || { id: t.tag_id, name: t.name, color: t.color, count: 0 };
                        item.count++;
                        map.set(t.tag_id, item);
                    }
                }
            }
            return [ ...map.values() ];
        },

        lowInterval() {
            const v = this.spec?.values || {};
            return v.interval < 20 || v.retryInterval < 20;
        },
    },

    watch: {
        targetTags(tags) {
            // forget removals of tags that are no longer in the selection
            const ids = new Set(tags.map((t) => t.id));
            if (this.step === "form") {
                this.removeTagIds = this.removeTagIds.filter((id) => ids.has(id));
            }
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

        typeName(type) {
            return TYPE_GROUPS.flatMap((g) => g[1]).find((t) => t[0] === type)?.[1] || type;
        },

        optionsFor(d) {
            const sources = {
                proxy: () => (this.$root.proxyList || []).map((p) => [ p.id, `${p.protocol}://${p.host}:${p.port}` ]),
                docker: () => (this.$root.dockerHostList || []).map((h) => [ h.id, h.name ]),
                browser: () => (this.$root.remoteBrowserList || []).map((b) => [ b.id, b.name ]),
            };
            return d.source ? [[ null, "-" ], ...sources[d.source]() ] : d.options;
        },

        addGroupDraft() {
            const name = this.groupDraft.trim();
            if (name) {
                this.newGroupName = name;
                this.parentChoice = "new";
                this.showNewGroup = false;
            }
        },

        toggleRemoveTag(id) {
            const i = this.removeTagIds.indexOf(id);
            if (i === -1) {
                this.removeTagIds.push(id);
            } else {
                this.removeTagIds.splice(i, 1);
            }
        },

        pickTag(event) {
            const tag = this.allTags.find((t) => t.id === Number(event.target.value));
            if (tag && !this.tagsToAdd.some((t) => t.name === tag.name)) {
                this.tagsToAdd.push({ id: tag.id, name: tag.name, color: tag.color });
            }
            event.target.value = "";
        },

        addTagDraft() {
            const name = this.tagDraft.name.trim();
            if (!name || this.tagsToAdd.some((t) => t.name === name)) {
                return;
            }
            const found = this.allTags.find((t) => t.name === name);
            this.tagsToAdd.push(found ? { id: found.id, name, color: found.color } : { id: null, name, color: this.tagDraft.color });
            this.tagDraft.name = "";
        },

        /** Ticked fields -> typed values; sets this.error and returns null when invalid */
        collectValues() {
            const values = {};
            for (const d of this.visibleFields) {
                if (!this.use[d.key]) {
                    continue;
                }
                let value = this.val[d.key];
                if (d.input === "number") {
                    const n = Number(value);
                    if (value === "" || !Number.isInteger(n) || n < d.min || (d.max !== undefined && n > d.max)) {
                        this.error = `${d.label}: ${d.min} - ${d.max ?? "∞"}`;
                        return null;
                    }
                    value = n;
                } else if (d.input === "bool") {
                    value = Boolean(value);
                } else if (d.input === "list") {
                    value = String(value).split(",").map((x) => x.trim()).filter(Boolean);
                    if (!value.length) {
                        this.error = `${d.label}: ${this.L("required", "ต้องกรอก")}`;
                        return null;
                    }
                } else if (d.json && value) {
                    try {
                        JSON.parse(value);
                    } catch (e) {
                        this.error = `${d.label}: ${e.message}`;
                        return null;
                    }
                }
                values[d.key] = value;
            }
            return values;
        },

        review() {
            this.error = "";
            const values = this.collectValues();
            if (!values) {
                return;
            }
            const removeIds = [ ...this.removeTagIds ];
            if (this.tagsToAdd.some((t) => removeIds.includes(t.id))) {
                this.error = this.L("A tag is both added and removed", "มีแท็กที่สั่งทั้งเพิ่มและลบ");
                return;
            }
            const spec = {
                type: this.newType,
                values,
                parent: this.parentChoice === "keep" ? undefined : this.parentChoice === "none" ? null : this.parentChoice,
                newGroupName: this.parentChoice === "new" ? this.newGroupName : "",
                notificationIds: [ ...this.notificationIds ],
                // tags not created yet get a negative placeholder id
                newTags: this.tagsToAdd.map((t, i) => ({ ...t, id: t.id ?? -(i + 1) })),
                removeTagIds: removeIds,
            };
            spec.addTagIds = spec.newTags.map((t) => t.id);

            const plans = this.targets.map((m) => ({ m, plan: planChanges(m, spec) })).filter((x) => x.plan.changed);
            if (!plans.length) {
                this.error = this.L("No device needs a change", "ไม่มีอุปกรณ์ที่ต้องแก้");
                return;
            }
            const timingKeys = [ "type", "interval", "timeout", "ping_count", "ping_per_request_timeout" ];
            for (const { m, plan } of plans) {
                if (plan.missing.length) {
                    const labels = plan.missing.map((k) => FIELDS.find((d) => d.key === k)?.label || k);
                    this.error = `${m.name}: ${this.L("tick and fill", "ต้องติ๊กและกรอก")} ${labels.join(", ")}`;
                    return;
                }
                if (plan.next.type === "ping" && timingKeys.some((k) => k in plan.patch)) {
                    const code = pingRuleError(plan.next);
                    if (code) {
                        this.error = `${m.name}: ${this.ruleText(code)}`;
                        return;
                    }
                }
            }

            const names = (ids) => this.targetTags.filter((t) => ids.includes(t.id)).map((t) => t.name).join(", ");
            this.summary = [
                spec.type && `${this.L("Type", "ประเภท")}: ${this.typeName(spec.type)}`,
                ...Object.entries(values).map(([ key, value ]) => {
                    const d = FIELDS.find((x) => x.key === key);
                    return `${d.label}: ${d.input === "password" ? "***" : value}`;
                }),
                spec.parent !== undefined && `${this.L("Group", "กลุ่ม")}: ${spec.newGroupName || this.groupOptions.find((g) => g.id === spec.parent)?.label || this.L("removed", "เอาออก")}`,
                spec.newTags.length && `${this.L("Add tags", "เพิ่มแท็ก")}: ${spec.newTags.map((t) => t.name).join(", ")}`,
                removeIds.length && `${this.L("Remove tags", "ลบแท็ก")}: ${names(removeIds)}`,
                spec.notificationIds.length && `${this.L("Add notifications", "เพิ่มการแจ้งเตือน")}: ${spec.notificationIds.length}`,
            ].filter(Boolean);
            this.sameAddress = plans.length > 1 && [ "hostname", "url" ].some((k) => values[k] && !/\{(name|hostname|ip)\}/.test(values[k]));
            this.spec = spec;
            // snapshot: the live list changes while saving (e.g. moving groups)
            this.pending = plans.map(({ m }) => ({ id: m.id, name: m.name }));
            this.step = "confirm";
        },

        /** Create the new group / tags once, only after the user confirmed */
        async prepare() {
            const spec = { ...this.spec, addTagIds: [] };
            if (spec.newGroupName) {
                const res = await this.call("add", {
                    type: "group",
                    name: spec.newGroupName,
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
                spec.parent = res.monitorID;
            }
            for (const tag of spec.newTags) {
                if (tag.id > 0) {
                    spec.addTagIds.push(tag.id);
                } else {
                    const res = await this.call("addTag", { name: tag.name, color: tag.color });
                    spec.addTagIds.push(res.tag.id);
                }
            }
            return spec;
        },

        async run() {
            if (this.step !== "confirm") {
                return;
            }
            this.step = "running";
            this.done = this.saved = this.skipped = 0;
            this.failures = [];
            this.stopRequested = false;

            let spec;
            try {
                spec = await this.prepare();
            } catch (e) {
                this.failures.push({ id: 0, name: this.L("Create group / tag", "สร้างกลุ่ม / แท็ก"), msg: e.message });
                this.step = "done";
                return;
            }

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
                    const plan = planChanges(monitor, spec);
                    if (plan.missing.length) {
                        throw new Error(`${this.L("Missing", "ขาดค่า")}: ${plan.missing.join(", ")}`);
                    }
                    if (!plan.changed) {
                        this.skipped++;
                    } else {
                        if (Object.keys(plan.patch).length) {
                            await this.call("editMonitor", plan.next);
                            if ("ackEnabled" in plan.patch) {
                                const check = await this.call("getMonitor", item.id);
                                if (check.monitor.ackEnabled !== plan.patch.ackEnabled) {
                                    throw new Error(this.L("Acknowledge not saved: update server.js and restart", "ค่า Acknowledge ไม่ถูกบันทึก: อัปเดต server.js แล้วรีสตาร์ต"));
                                }
                            }
                        }
                        for (const tag of plan.removeTags) {
                            await this.call("deleteMonitorTag", tag.tag_id, item.id, tag.value ?? "");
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
.name-list {
    max-height: 220px;
    overflow-y: auto;
}
.chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.chip {
    border: 0;
    border-radius: 20px;
    padding: 3px 12px;
    color: #fff;
    font-size: 13px;
}
.chip.removing {
    opacity: 0.45;
    text-decoration: line-through;
}
</style>