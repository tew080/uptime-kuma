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
 * @param {number|string} monitorId
 * @returns {boolean}
 */
function isMonitorAcknowledged(monitorId) {
    return acknowledgedMonitors.has(Number(monitorId));
}

/**
 * @param {number|string} monitorId
 * @param {{ ackedBy?: string, chatId?: number, messageId?: number, botToken?: string }} info
 */
function setMonitorAcknowledged(monitorId, info) {
    acknowledgedMonitors.set(Number(monitorId), {
        ackedBy: info.ackedBy ?? "Unknown",
        ackedAt: new Date().toISOString(),
        chatId: info.chatId ?? null,
        messageId: info.messageId ?? null,
        botToken: info.botToken ?? "",
    });
}

/**
 * @param {number|string} monitorId
 */
function clearMonitorAcknowledged(monitorId) {
    acknowledgedMonitors.delete(Number(monitorId));
}

/**
 * @param {number|string} monitorId
 * @returns {{ ackedBy: string, ackedAt: string, chatId: number|null, messageId: number|null, botToken: string }|null}
 */
function getAckInfo(monitorId) {
    return acknowledgedMonitors.get(Number(monitorId)) ?? null;
}

module.exports = {
    isMonitorAcknowledged,
    setMonitorAcknowledged,
    clearMonitorAcknowledged,
    getAckInfo,
};
