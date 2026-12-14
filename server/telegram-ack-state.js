/**
 * telegram-ack-state.js
 *
 * Store for Telegram-acknowledged monitors (in-memory Map + persisted to a JSON file,
 * so acknowledgements, their 7-day timers and pinned-message references survive a restart).
 * Both telegram-polling.js (writer) and monitor.js (reader/clearer) import this module.
 *
 * Key   : monitorId  (Number)
 * Value : { ackedBy, ackedAt, chatId, messageId, botToken, originalText, replyMarkup }
 */

const fs   = require("fs");
const path = require("path");
const { log } = require("../src/util");

/** ไฟล์เก็บ ack: <DATA_DIR>/telegram-acks.json  (DATA_DIR เดียวกับที่ Kuma ใช้ ค่าเริ่มต้น ./data/) */
const ACK_STORE_FILE = path.join(path.resolve(process.env.DATA_DIR || "./data/"), "telegram-acks.json");

/** @type {Map<number, {ackedBy: string, ackedAt: string, chatId: number|null, messageId: number|null, botToken: string, originalText: string, replyMarkup: object|null}>} */
const acknowledgedMonitors = new Map();

/**
 * Called just before an entry is removed from the map (triggered by clearMonitorAcknowledged).
 * telegram-polling.js registers this to auto-unpin the pinned message.
 * @type {((monitorId: number, info: object, reason: string) => Promise<void>)|null}
 */
let _onClearCallback = null;

/**
 * Register a callback that fires whenever an ack entry is cleared.
 * Used by telegram-polling.js to unpin the message when monitor goes UP.
 * @param {(monitorId: number, info: object, reason: string) => Promise<void>} cb
 */
function setOnClearCallback(cb) {
    _onClearCallback = cb;
}

/** @param {number|string} monitorId @returns {boolean} */
function isMonitorAcknowledged(monitorId) {
    return acknowledgedMonitors.has(Number(monitorId));
}

const ACK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Called after the ack map changed (ack created / cleared / expired).
 * telegram-polling.js registers this to push the new state to the Kuma web UI.
 * @type {(() => void)|null}
 */
let _onChangeCallback = null;

/** @param {() => void} cb */
function setOnChangeCallback(cb) {
    _onChangeCallback = cb;
}

function _notifyChange() {
    try {
        if (typeof _onChangeCallback === "function") {
            _onChangeCallback();
        }
    } catch {
        // a UI push must never break acknowledge / recovery
    }
}

/**
 * Ack state that is safe to send to the browser: NEVER includes botToken / chatId / messageId / originalText.
 * @returns {Object<string, {ackedBy: string, ackedAt: string, expiresAt: string}>} keyed by monitor id
 */
function getPublicAcks() {
    const out = {};
    for (const [ id, v ] of acknowledgedMonitors) {
        out[id] = {
            ackedBy:   v.ackedBy,
            ackedAt:   v.ackedAt,
            expiresAt: new Date(Date.parse(v.ackedAt) + ACK_TTL_MS).toISOString(),
        };
    }
    return out;
}

// ─── Persistence ──────────────────────────────────────────────────────────────

/** เขียนสถานะทั้งหมดลงไฟล์ (เขียนไฟล์ชั่วคราวแล้วเปลี่ยนชื่อ กันไฟล์พังถ้าดับกลางคัน) */
function _saveToDisk() {
    const body = JSON.stringify({ version: 1, acks: Object.fromEntries(acknowledgedMonitors) }, null, 2);
    try {
        fs.mkdirSync(path.dirname(ACK_STORE_FILE), { recursive: true });
        const tmp = ACK_STORE_FILE + ".tmp";
        fs.writeFileSync(tmp, body, { encoding: "utf8", mode: 0o600 }); // the file holds bot tokens: owner-only (no effect on Windows)
        try {
            fs.renameSync(tmp, ACK_STORE_FILE);
        } catch {
            fs.writeFileSync(ACK_STORE_FILE, body, { encoding: "utf8", mode: 0o600 }); // บาง Windows ล็อกไฟล์ (เช่น antivirus) -> เขียนตรง
            try { fs.unlinkSync(tmp); } catch { /* ignore */ }
        }
    } catch (e) {
        // เก็บไฟล์ไม่สำเร็จต้องไม่ทำให้การรับทราบพัง (ยังทำงานในหน่วยความจำได้)
        log.warn("telegram-ack", `Could not save ${ACK_STORE_FILE}: ${e.message}`);
    }
}

/** โหลดสถานะจากไฟล์ตอนเริ่มโปรแกรม (ไฟล์ไม่มี/พัง = เริ่มว่าง) */
function _loadFromDisk() {
    let raw;
    try {
        raw = fs.readFileSync(ACK_STORE_FILE, "utf8");
    } catch (e) {
        if (e.code !== "ENOENT") {
            log.warn("telegram-ack", `Could not read ${ACK_STORE_FILE}: ${e.message}`);
        }
        return;
    }
    try {
        const parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
        let n = 0;
        for (const [ key, v ] of Object.entries(parsed?.acks ?? {})) {
            const id = Number(key);
            if (!Number.isInteger(id) || id <= 0 || !v || Number.isNaN(Date.parse(v.ackedAt))) {
                continue; // ข้ามรายการเสีย
            }
            acknowledgedMonitors.set(id, {
                ackedBy:      String(v.ackedBy ?? "Unknown"),
                ackedAt:      new Date(v.ackedAt).toISOString(),
                chatId:       v.chatId    ?? null,
                messageId:    v.messageId ?? null,
                botToken:     String(v.botToken ?? ""),
                originalText: String(v.originalText ?? ""),
                replyMarkup:  v.replyMarkup ?? null,
            });
            n++;
        }
        log.info("telegram-ack", `Loaded ${n} acknowledgement(s) from ${ACK_STORE_FILE}`);
    } catch (e) {
        log.warn("telegram-ack", `Ignoring corrupt ${ACK_STORE_FILE}: ${e.message}`);
    }
}

_loadFromDisk();

/**
 * @returns {{created: boolean, current: object, replaced: object|null}}
 *   created=false : ack เดิมยังไม่หมดอายุ -> ไม่แตะอะไรเลย (คงผู้กด/เวลา/ข้อความที่ปักหมุด)
 *   replaced      : ack เดิมที่หมดอายุแล้วแต่ cleanup รายชั่วโมงยังไม่รัน ถูกเขียนทับ (ผู้เรียกต้อง unpin หมุดเก่า)
 */
function setMonitorAcknowledged(monitorId, info) {
    const id   = Number(monitorId);
    const prev = acknowledgedMonitors.get(id) ?? null;
    if (prev && (Date.now() - Date.parse(prev.ackedAt)) <= ACK_TTL_MS) {
        return { created: false, current: prev, replaced: null };
    }
    const current = {
        ackedBy:   info.ackedBy   ?? "Unknown",
        ackedAt:   new Date().toISOString(),
        chatId:    info.chatId    ?? null,
        messageId: info.messageId ?? null,
        botToken:  info.botToken  ?? "",
        originalText: info.originalText ?? "",   // ข้อความเดิมก่อนกดรับทราบ (ใช้ตอนยกเลิก)
        replyMarkup:  info.replyMarkup  ?? null, // ปุ่มเดิมของข้อความ (ใช้ตอนยกเลิก)
    };
    acknowledgedMonitors.set(id, current);
    _saveToDisk();
    _notifyChange();
    return { created: true, current, replaced: prev };
}

/**
 * Clear ack state and trigger the on-clear callback (which unpins the Telegram message).
 * @param {number|string} monitorId
 * @param {"recovered"|"cancelled"} [reason="recovered"] recovered = monitor UP, cancelled = ผู้ใช้กดยกเลิกรับทราบ
 */
function clearMonitorAcknowledged(monitorId, reason = "recovered") {
    const id   = Number(monitorId);
    const info = acknowledgedMonitors.get(id);
    if (!info) {
        return; // ไม่มี ack: ไม่ต้องเขียนไฟล์/เรียก callback
    }
    acknowledgedMonitors.delete(id);
    _saveToDisk();
    _notifyChange();

    // Fire async callback – errors are suppressed so monitor recovery is never blocked
    if (typeof _onClearCallback === "function") {
        Promise.resolve(_onClearCallback(id, info, reason)).catch(() => {});
    }
}

/** @param {number|string} monitorId @returns {object|null} */
function getAckInfo(monitorId) {
    return acknowledgedMonitors.get(Number(monitorId)) ?? null;
}

/**
 * Find and clear all entries older than 7 days, calling onExpired for each.
 * Called from telegram-polling.js on a hourly interval.
 * @param {(monitorId: number, info: object) => void} onExpired
 */
function clearExpiredAcks(onExpired) {
    const now = Date.now();
    let removed = false;

    for (const [ monitorId, info ] of [ ...acknowledgedMonitors.entries() ]) {
        const age = now - new Date(info.ackedAt).getTime();
        if (age > ACK_TTL_MS) {
            acknowledgedMonitors.delete(monitorId);
            removed = true;
            if (typeof onExpired === "function") {
                onExpired(monitorId, info);
            }
        }
    }
    if (removed) {
        _saveToDisk();
        _notifyChange();
    }
}

module.exports = {
    ACK_TTL_MS,
    ACK_STORE_FILE,
    isMonitorAcknowledged,
    setMonitorAcknowledged,
    clearMonitorAcknowledged,
    getAckInfo,
    setOnClearCallback,
    setOnChangeCallback,
    getPublicAcks,
    clearExpiredAcks,
};