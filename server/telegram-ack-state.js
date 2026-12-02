/**
 * telegram-ack-state.js
 *
 * In-memory store for Telegram-acknowledged monitors.
 * Both telegram-polling.js (writer) and monitor.js (reader/clearer) import this module.
 *
 * Key   : monitorId  (Number)
 * Value : { ackedBy, ackedAt, chatId, messageId, botToken }
 */

/** @type {Map<number, {ackedBy: string, ackedAt: string, chatId: number|null, messageId: number|null, botToken: string}>} */
const acknowledgedMonitors = new Map();

/**
 * Called just before an entry is removed from the map (triggered by clearMonitorAcknowledged).
 * telegram-polling.js registers this to auto-unpin the pinned message.
 * @type {((monitorId: number, info: object) => Promise<void>)|null}
 */
let _onClearCallback = null;

/**
 * Register a callback that fires whenever an ack entry is cleared.
 * Used by telegram-polling.js to unpin the message when monitor goes UP.
 * @param {(monitorId: number, info: object) => Promise<void>} cb
 */
function setOnClearCallback(cb) {
    _onClearCallback = cb;
}

/** @param {number|string} monitorId @returns {boolean} */
function isMonitorAcknowledged(monitorId) {
    return acknowledgedMonitors.has(Number(monitorId));
}

/**
 * @param {number|string} monitorId
 * @param {{ ackedBy?: string, chatId?: number, messageId?: number, botToken?: string }} info
 */
function setMonitorAcknowledged(monitorId, info) {
    acknowledgedMonitors.set(Number(monitorId), {
        ackedBy:   info.ackedBy   ?? "Unknown",
        ackedAt:   new Date().toISOString(),
        chatId:    info.chatId    ?? null,
        messageId: info.messageId ?? null,
        botToken:  info.botToken  ?? "",
    });
}

/**
 * Clear ack state and trigger the on-clear callback (which unpins the Telegram message).
 * @param {number|string} monitorId
 */
function clearMonitorAcknowledged(monitorId) {
    const id   = Number(monitorId);
    const info = acknowledgedMonitors.get(id);
    acknowledgedMonitors.delete(id);

    // Fire async callback – errors are suppressed so monitor recovery is never blocked
    if (info && typeof _onClearCallback === "function") {
        Promise.resolve(_onClearCallback(id, info)).catch(() => {});
    }
}

/** @param {number|string} monitorId @returns {object|null} */
function getAckInfo(monitorId) {
    return acknowledgedMonitors.get(Number(monitorId)) ?? null;
}

/**
 * Find and clear all entries older than 30 days, calling onExpired for each.
 * Called from telegram-polling.js on a hourly interval.
 * @param {(monitorId: number, info: object) => void} onExpired
 */
function clearExpiredAcks(onExpired) {
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    const now = Date.now();

    for (const [ monitorId, info ] of acknowledgedMonitors.entries()) {
        const age = now - new Date(info.ackedAt).getTime();
        if (age > THIRTY_DAYS_MS) {
            acknowledgedMonitors.delete(monitorId);
            if (typeof onExpired === "function") {
                onExpired(monitorId, info);
            }
        }
    }
}

module.exports = {
    isMonitorAcknowledged,
    setMonitorAcknowledged,
    clearMonitorAcknowledged,
    getAckInfo,
    setOnClearCallback,
    clearExpiredAcks,
};