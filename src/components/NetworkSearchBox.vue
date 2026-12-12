<template>
    <div class="nsb">
        <input
            :value="modelValue"
            type="search"
            class="form-control"
            :class="[ size ? 'form-control-' + size : '', { 'is-invalid': invalid } ]"
            :placeholder="placeholder"
            :aria-label="placeholder"
            autocomplete="off"
            role="combobox"
            :aria-expanded="open"
            @input="onInput"
            @focus="focused = true"
            @blur="focused = false"
            @keydown="onKey"
        />
        <!-- the list only exists after something is typed: clicking an empty box shows nothing -->
        <ul v-if="open" class="nsb-list" role="listbox">
            <li
                v-for="(it, i) in hits"
                :key="i + '-' + it.ip + '-' + it.name"
                class="nsb-item"
                :class="{ on: i === cursor }"
                role="option"
                :aria-selected="i === cursor"
                @pointerdown.prevent="pick(it)"
                @mousemove="cursor = i"
            >
                <span class="nsb-ip">{{ it.ip }}</span>
                <span class="nsb-name">{{ it.name }}</span>
            </li>
            <li v-if="!hits.length && showEmpty" class="nsb-none">{{ L("No device matches", "ไม่พบอุปกรณ์ที่ตรงกับ") }} “{{ query }}”</li>
        </ul>
    </div>
</template>

<script>
/**
 * Search box with a suggestion list (IP or name).
 * v-model = the text. @pick = a suggestion was chosen ({ ip, name }). @enter = Enter pressed with no suggestion highlighted.
 */
export default {
    props: {
        modelValue: { type: String, default: "" },
        /** [{ ip, name }] */
        items: { type: Array, default: () => [] },
        placeholder: { type: String, default: "" },
        /** bootstrap size suffix: "sm" or "" */
        size: { type: String, default: "sm" },
        invalid: { type: Boolean, default: false },
        /** show a "no device matches" row when nothing matches */
        showEmpty: { type: Boolean, default: true },
        max: { type: Number, default: 8 },
    },

    emits: [ "update:modelValue", "pick", "enter" ],

    data() {
        return {
            focused: false,
            dismissed: false, // Escape closes the list until the next keystroke
            cursor: -1,
        };
    },

    computed: {
        query() {
            return String(this.modelValue || "").trim();
        },

        open() {
            return this.focused && !this.dismissed && this.query !== "";
        },

        hits() {
            const q = this.query.toLowerCase();
            if (!q) {
                return [];
            }
            // a complete IPv4 that exists means exactly that device, not 192.168.200.2xx
            const full = /^\d{1,3}(\.\d{1,3}){3}$/.test(q) && this.items.some((it) => String(it.ip || "").toLowerCase() === q);
            const out = [];
            for (const it of this.items) {
                if (full && String(it.ip || "").toLowerCase() !== q) {
                    continue;
                }
                const ip = String(it.ip || "").toLowerCase();
                const name = String(it.name || "").toLowerCase();
                let rank = 9;
                if (ip === q || name === q) {
                    rank = 0;
                } else if (ip.startsWith(q) || name.startsWith(q)) {
                    rank = 1;
                } else if (ip.includes(q) || name.includes(q)) {
                    rank = 2;
                }
                if (rank < 9) {
                    out.push({ it, rank });
                }
            }
            out.sort((a, b) => a.rank - b.rank);
            return out.slice(0, this.max).map((x) => x.it);
        },
    },

    watch: {
        hits() {
            this.cursor = -1;
        },
    },

    methods: {
        L(en, th) {
            return String(this.$i18n?.locale || "en").toLowerCase().startsWith("th") ? th : en;
        },

        onInput(e) {
            this.dismissed = false;
            this.$emit("update:modelValue", e.target.value);
        },

        pick(it) {
            this.dismissed = true;
            this.$emit("pick", it);
        },

        onKey(e) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                if (!this.open || !this.hits.length) {
                    return;
                }
                e.preventDefault();
                const n = this.hits.length;
                this.cursor = e.key === "ArrowDown" ? (this.cursor + 1) % n : (this.cursor - 1 + n) % n;
            } else if (e.key === "Enter") {
                if (this.open && this.cursor >= 0 && this.hits[this.cursor]) {
                    e.preventDefault();
                    this.pick(this.hits[this.cursor]);
                } else {
                    this.dismissed = true;
                    this.$emit("enter");
                }
            } else if (e.key === "Escape") {
                this.dismissed = true;
            }
        },
    },
};
</script>

<style scoped>
.nsb {
    position: relative;
}
.nsb-list {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 40;
    min-width: 100%;
    width: max-content;
    max-width: 360px;
    max-height: 280px;
    margin: 0;
    padding: 4px;
    list-style: none;
    overflow: auto;
    background: var(--bs-body-bg, #fff);
    color: var(--bs-body-color, #0f172a);
    border: 1px solid rgba(100, 116, 139, 0.35);
    border-radius: 8px;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18);
}
.nsb-item {
    display: flex;
    flex-direction: column;
    padding: 4px 8px;
    border-radius: 6px;
    cursor: pointer;
}
.nsb-item.on {
    background: rgba(37, 99, 235, 0.12);
}
.nsb-ip {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.85rem;
    font-weight: 600;
}
.nsb-name {
    font-size: 0.75rem;
    opacity: 0.7;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.nsb-none {
    padding: 6px 8px;
    font-size: 0.85rem;
    opacity: 0.75;
}
.dark .nsb-list {
    background: #111827;
    color: #e5edf8;
    border-color: rgba(148, 163, 184, 0.3);
}
.dark .nsb-item.on {
    background: rgba(96, 165, 250, 0.2);
}
</style>
