<template>
    <div class="network-map-page" :class="{ popup: isPopup }">
        <div v-if="!isPopup" class="map-page-head">
            <div>
                <h1 class="mb-0">{{ L("Network map", "แผนที่เครือข่าย") }}</h1>
                <div class="text-secondary small d-none d-md-block">
                    {{ L("Click a device to see its links · Double-click for details · Drag to pan, scroll to zoom", "คลิกอุปกรณ์เพื่อดูเส้นเชื่อม · ดับเบิลคลิกเพื่อดูรายละเอียด · ลากเพื่อเลื่อน ใช้ล้อเมาส์เพื่อซูม") }}
                </div>
            </div>
            <div class="d-flex flex-wrap gap-2">
                <router-link :to="{ path: '/network/map/edit', query: $route.query }" class="btn btn-sm btn-primary">
                    {{ L("Edit topology", "แก้ไขผัง") }}
                </router-link>
                <router-link :to="{ path: '/network', query: $route.query }" class="btn btn-sm btn-outline-secondary">
                    ← {{ L("Back to Network Dashboard", "กลับไปแดชบอร์ดเครือข่าย") }}
                </router-link>
            </div>
        </div>
        <NetworkTopologyMap class="map-page-body" :rows="rows" :full-page="true" />
    </div>
</template>

<script>
import NetworkTopologyMap from "../components/NetworkTopologyMap.vue";

const STATUS_RANK = { down: 0, pending: 1, maintenance: 2, up: 3, unknown: 4, paused: 5 };
const REFRESH_MS = 2000; // heartbeats arrive all the time: the map reads them at this pace, not on every beat
const POPUP_CLASS = "network-map-popup";

// <pure>
const STATUS_KEY = { 0: "down", 1: "up", 2: "pending", 3: "maintenance" };

/** Kuma sends heartbeat times in UTC without a zone marker; reading them as local time is off by the UTC offset. */
function beatMs(time) {
    const s = String(time || "").trim().replace(" ", "T");
    const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? s : s + "Z");
    return Number.isFinite(ms) ? ms : 0;
}

/**
 * Start of the current outage = oldest beat of the unbroken "down" run at the end of the list.
 * @returns {{since:number, atLeast:boolean}} atLeast: the run is longer than the history held by the browser
 */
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

/**
 * @param {object} list monitors by id
 * @param {object} hb heartbeats by monitor id, oldest first
 * @param {number} now current time (ms)
 * @returns {object[]} one row per monitor with a valid IPv4 host
 */
function buildRows(list, hb, now) {
    // newest beat of all monitors = the server's idea of "now", independent of this computer's clock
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
        if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.split(".").some((x) => Number(x) > 255)) {
            continue;
        }
        const beats = Array.isArray(hb[id]) ? hb[id] : [];
        const last = beats[beats.length - 1] || null;
        const lastBeatMs = last ? beatMs(last.time) : 0;
        // no result for several check intervals: an old "up" must not be shown as up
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
        out.push({ id: Number(id), name: String(m.name || host), displayName: String(m.name || host), host, statusKey, statusText: statusKey, downFor, downMs, lastBeatMs, monitor: m });
    }
    return out;
}
// </pure>

/**
 * @param {object} root the app root ($root)
 * @returns {object[]} rows of all IPv4 monitors, worst status first
 */
function snapshotRows(root) {
    const out = buildRows(root.monitorList || {}, root.heartbeatList || {}, Date.now());
    out.sort((a, b) => (STATUS_RANK[a.statusKey] ?? 9) - (STATUS_RANK[b.statusKey] ?? 9) || a.name.localeCompare(b.name));
    return out;
}

/** What the map actually draws: when this is unchanged, nothing has to be re-rendered. */
function rowsSignature(list) {
    return list.map((r) => `${r.id}|${r.name}|${r.host}|${r.statusKey}|${r.downFor}`).join("\n");
}

export default {
    components: { NetworkTopologyMap },

    data() {
        return { rows: snapshotRows(this.$root) };
    },

    computed: {
        isPopup() {
            return String(this.$route?.query?.popup || "") === "1";
        },

        L() {
            return (en, th) => (String(this.$i18n?.locale || "en").toLowerCase().startsWith("th") ? th : en);
        },
    },

    watch: {
        "$root.monitorList"() {
            this.refresh();
        },
        isPopup() {
            this.syncPopup();
        },
    },

    created() {
        this.rowsSig = rowsSignature(this.rows);
    },

    mounted() {
        this.syncPopup();
        // outage durations keep counting even when no new heartbeat arrives
        this.clock = setInterval(() => this.refresh(), REFRESH_MS);
    },

    beforeUnmount() {
        clearInterval(this.clock);
        document.body.classList.remove(POPUP_CLASS);
    },

    methods: {
        /** Build the same row shape the embedded map expects, from $root.monitorList + heartbeats; only replaced when something visible changed. */
        refresh() {
            if (document.hidden) {
                return;
            }
            const out = snapshotRows(this.$root);
            const sig = rowsSignature(out);
            if (sig !== this.rowsSig) {
                this.rowsSig = sig;
                this.rows = out;
            }
        },

        syncPopup() {
            document.body.classList.toggle(POPUP_CLASS, this.isPopup);
        },
    },
};
</script>

<style scoped>
.network-map-page {
    display: flex;
    flex-direction: column;
    height: calc(100vh - 48px);
    max-height: calc(100vh - 48px);
    padding: 0.4rem 0.6rem 0.35rem;
    box-sizing: border-box;
    overflow: hidden;
}
.network-map-page.popup {
    height: 100vh;
    max-height: 100vh;
    padding: 0.25rem;
}
.map-page-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.35rem;
    flex: 0 0 auto;
}
.map-page-head h1 {
    font-size: 1.2rem;
    font-weight: 700;
    line-height: 1.2;
}
.map-page-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}
</style>

<style>
/* When opened as popup=1, hide site chrome (unscoped: these elements belong to the app shell).
   A class on <body> instead of :has(), which made the browser re-check the whole page after every change on the map */
body.network-map-popup .sidebar,
body.network-map-popup nav.navbar {
    display: none !important;
}
</style>
