/**
 * telegram-polling.js
 *
 * Long-polling loop for Telegram Bot API.
 * Listens only for callback_query updates (inline-keyboard button presses).
 * Works behind NAT / Firewall – no public HTTPS required.
 *
 * Usage:
 *   startAllPolling()         – call once at server startup (reads all tokens from DB)
 *   startPollingForToken(t)   – call when a new Telegram notification is saved (idempotent)
 *   stopAllPolling()          – call on graceful shutdown
 */

const { R }   = require("redbean-node");
const { log } = require("../src/util");
const {
    setMonitorAcknowledged,
    clearMonitorAcknowledged,
    getAckInfo,
    ACK_TTL_MS,
    setOnClearCallback,
    setOnChangeCallback,
    getPublicAcks,
    clearExpiredAcks,
} = require("./telegram-ack-state");

/** @type {Map<string, boolean>}  token → isRunning */
const pollingTokens = new Map();

/** @type {NodeJS.Timeout|null} hourly ack-cleanup timer (single instance) */
let _cleanupTimer = null;

// ─── On-clear: unpin when monitor recovers (UP) ───────────────────────────────
// Registered once here so monitor.js never needs to know about Telegram.
setOnClearCallback(async (monitorId, info, reason) => {
    if (info.chatId && info.messageId && info.botToken) {
        log.info("telegram-polling", `Monitor #${monitorId} ${reason} – unpinning message`);
        await _unpinMessage(info.botToken, info.chatId, info.messageId);
        // กลับมา UP: เอาปุ่ม "ยกเลิกรับทราบ" ออกจากข้อความที่เคยปักหมุด (กันกดค้าง)
        // ถ้าเป็นการยกเลิกโดยผู้ใช้ handler จะคืนปุ่มเดิมเอง จึงไม่แตะ
        if (reason !== "cancelled") {
            await _removeButtons(info.botToken, info.chatId, info.messageId);
        }
    }
});

// ─── Web UI API: ack state -> Network Dashboard ───────────────────────────────
// - socket event "getTelegramAcks" (callback)  : snapshot, login required
// - socket event "telegramAcks" (server push)  : full snapshot after every change, logged-in sockets only
// uptime-kuma-server / util-server are required lazily (circular-import safe, io exists only after startup).

let _ackApiRegistered = false;

/** @type {NodeJS.Timeout|null} */
let _broadcastTimer = null;

/** @returns {import("socket.io").Server} */
function _getIo() {
    const { UptimeKumaServer } = require("./uptime-kuma-server");
    return UptimeKumaServer.getInstance().io;
}

/** Debounced (250 ms) push so a burst of acks becomes one message. */
function _broadcastAcks() {
    if (_broadcastTimer) {
        return;
    }
    _broadcastTimer = setTimeout(() => {
        _broadcastTimer = null;
        try {
            const payload = getPublicAcks();
            for (const s of _getIo().sockets.sockets.values()) {
                if (s.userID) {
                    s.emit("telegramAcks", payload);
                }
            }
        } catch (e) {
            log.debug("telegram-polling", "ack broadcast skipped: " + e.message);
        }
    }, 250);
    _broadcastTimer.unref?.();
}

setOnChangeCallback(_broadcastAcks);

/** Idempotent. Binds "getTelegramAcks" on every current and future socket. */
function _registerAckSocketApi() {
    if (_ackApiRegistered) {
        return;
    }
    try {
        const io = _getIo();
        const { checkLogin } = require("./util-server");
        const bind = (socket) => {
            socket.on("getTelegramAcks", (callback) => {
                if (typeof callback !== "function") {
                    return;
                }
                try {
                    checkLogin(socket);
                    callback({ ok: true, acks: getPublicAcks() });
                } catch (e) {
                    callback({ ok: false, msg: e.message });
                }
            });
        };
        io.on("connection", bind);
        for (const s of io.sockets.sockets.values()) {
            bind(s);
        }
        _ackApiRegistered = true;
    } catch (e) {
        log.warn("telegram-polling", "Could not register ack socket API: " + e.message);
    }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Query DB for all Telegram bot tokens and start a polling loop per token.
 * Safe to call multiple times – already-running tokens are skipped.
 * @returns {Promise<void>}
 */
async function startAllPolling() {
    _registerAckSocketApi();
    try {
        // Network topology map API (cfg parents + LLDP/CDP discovery). Can also be called once from server.js instead.
        require("./network-topology").registerTopologyApi();
    } catch (e) {
        log.warn("telegram-polling", "Could not register topology API: " + e.message);
    }
    let rows;
    try {
        // ตาราง notification ไม่มีคอลัมน์ type (ชนิดอยู่ใน JSON ของ config) จึงดึง config มากรองใน JS
        rows = await R.getAll("SELECT config FROM notification");
    } catch (e) {
        log.error("telegram-polling", "startAllPolling: DB query failed – " + e.message);
        return;
    }

    const tokens = new Set();
    for (const row of rows) {
        try {
            const cfg = typeof row.config === "string" ? JSON.parse(row.config) : row.config;
            if (cfg?.telegramBotToken && (!cfg.type || cfg.type === "telegram")) {
                tokens.add(String(cfg.telegramBotToken));
            }
        } catch { /* malformed JSON – skip */ }
    }

    if (tokens.size === 0) {
        log.info("telegram-polling", "No Telegram bot tokens found, polling not started.");
        return;
    }

    log.info("telegram-polling", `Starting polling for ${tokens.size} Telegram bot token(s)`);
    for (const token of tokens) {
        startPollingForToken(token);
    }

    // Auto-unpin acks older than 7 days (ACK_TTL_MS), checked every hour
    _startCleanupInterval();
}

/**
 * Start long polling for a single bot token (idempotent).
 * @param {string} token Telegram bot token
 * @returns {void}
 */
function startPollingForToken(token) {
    if (pollingTokens.get(token)) {
        return; // already running
    }
    pollingTokens.set(token, true);
    _startCleanupInterval(); // idempotent – ensures cleanup runs even if tokens are added after startup

    _pollingLoop(token).catch((e) => {
        log.error("telegram-polling", `Unexpected error in polling loop: ${e.message}`);
        pollingTokens.set(token, false);
    });
}

/** @param {string} token */
function stopPollingForToken(token) {
    pollingTokens.set(token, false);
}

function stopAllPolling() {
    for (const token of pollingTokens.keys()) {
        pollingTokens.set(token, false);
    }
    if (_cleanupTimer) {
        clearInterval(_cleanupTimer);
        _cleanupTimer = null;
    }
    log.info("telegram-polling", "All polling loops stopped.");
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * The actual long-polling loop for one bot token.
 * @param {string} token
 */
async function _pollingLoop(token) {
    const shortToken = "..." + token.slice(-6);
    log.info("telegram-polling", `Polling started for token ${shortToken}`);

    const baseUrl = `https://api.telegram.org/bot${token}`;
    let offset = 0;

    while (pollingTokens.get(token)) {
        try {
            const controller = new AbortController();
            // getUpdates timeout=30 → Telegram holds the connection up to 30 s.
            // We abort after 35 s on our end to guard against network hangs.
            const timer = setTimeout(() => controller.abort(), 35_000);

            const res = await fetch(
                `${baseUrl}/getUpdates?timeout=30&offset=${offset}&allowed_updates=["callback_query"]`,
                { signal: controller.signal }
            ).finally(() => clearTimeout(timer));

            if (!res.ok) {
                // Telegram answers a wrong / revoked token with HTTP 401 (or 404): retrying every 5 s forever only fills the log
                if (res.status === 401 || res.status === 404) {
                    log.warn("telegram-polling", `Invalid token ${shortToken} (HTTP ${res.status}), stopping polling.`);
                    pollingTokens.set(token, false);
                    return;
                }
                log.warn("telegram-polling", `getUpdates HTTP ${res.status} for ${shortToken}`);
                await _sleep(5_000);
                continue;
            }

            const data = await res.json();

            if (!data.ok) {
                if (data.error_code === 401) {
                    log.warn("telegram-polling", `Invalid token ${shortToken}, stopping polling.`);
                    pollingTokens.set(token, false);
                    return;
                }
                log.warn("telegram-polling", `getUpdates not ok: ${JSON.stringify(data)}`);
                await _sleep(5_000);
                continue;
            }

            for (const update of data.result ?? []) {
                offset = update.update_id + 1;
                if (update.callback_query) {
                    // Fire-and-forget: errors logged but won't block the polling loop
                    _handleCallbackQuery(update.callback_query, token, baseUrl).catch((e) =>
                        log.error("telegram-polling", "handleCallbackQuery: " + e.message)
                    );
                }
            }
        } catch (e) {
            if (!pollingTokens.get(token)) {
                break; // intentional stop
            }
            if (e.name === "AbortError") {
                continue; // normal 30 s timeout, just loop again
            }
            log.warn("telegram-polling", `Polling error (${shortToken}), retrying in 5 s: ${e.message}`);
            await _sleep(5_000);
        }
    }

    log.info("telegram-polling", `Polling stopped for token ${shortToken}`);
}

/**
 * Process a single callback_query from Telegram.
 *
 * FIX – slow/hanging button:
 *   answerCallbackQuery is fired WITHOUT await (fire-and-forget) with a 5 s
 *   timeout. This immediately clears the spinner on the user's screen.
 *   The heavier work (editMessageText, pinChatMessage) runs afterwards in the
 *   background with their own independent timeouts so a slow Telegram API
 *   never blocks the spinner from disappearing.
 *
 * @param {object} callbackQuery
 * @param {string} botToken
 * @param {string} baseUrl
 */
async function _handleCallbackQuery(callbackQuery, botToken, baseUrl) {
    const data = callbackQuery.data ?? "";
    if (data.startsWith("unack:")) {
        return _handleUndoAck(callbackQuery, baseUrl);
    }
    if (!data.startsWith("ack:")) {
        return;
    }

    const monitorId = Number(data.slice(4));
    if (isNaN(monitorId) || monitorId <= 0) {
        return;
    }

    const from     = callbackQuery.from;
    const fromUser = from
        ? ([ from.first_name, from.last_name ].filter(Boolean).join(" ") || from.username || String(from.id))
        : "Unknown";

    const chatId    = callbackQuery.message?.chat?.id   ?? null;
    const messageId = callbackQuery.message?.message_id ?? null;

    const { created, current, replaced } = setMonitorAcknowledged(
        monitorId, {
            ackedBy: fromUser, chatId, messageId, botToken,
            // เก็บข้อความ/ปุ่มเดิมไว้ เผื่อกดผิดแล้วยกเลิก (ใช้เฉพาะ ack ใหม่)
            originalText: callbackQuery.message?.text ?? callbackQuery.message?.caption ?? "",
            replyMarkup:  callbackQuery.message?.reply_markup ?? null,
        }
    );

    // ack เก่าที่หมดอายุแต่ยังไม่ถูก cleanup ถูกเขียนทับ -> ปล่อยหมุดเก่า กันค้าง
    if (replaced?.chatId && replaced.messageId && replaced.botToken) {
        _unpinMessage(replaced.botToken, replaced.chatId, replaced.messageId);
    }

    const daysLeft = Math.max(
        1, Math.ceil((Date.parse(current.ackedAt) + ACK_TTL_MS - Date.now()) / 86_400_000)
    );

    if (created) {
        log.info("telegram-polling", `Monitor #${monitorId} acknowledged by "${fromUser}"`);
    } else {
        log.info("telegram-polling",
            `Monitor #${monitorId} already acknowledged by "${current.ackedBy}" – ` +
            `duplicate press by "${fromUser}" ignored (no re-pin)`);
    }

    // 1. เคลียร์ spinner ทันที (fire-and-forget)
    fetch(`${baseUrl}/answerCallbackQuery`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
            callback_query_id: callbackQuery.id,
            text: (created
                ? `✅ รับทราบ Monitor #${monitorId} แล้ว`
                : `ℹ️ Monitor #${monitorId} ถูกรับทราบไปแล้วโดย ${current.ackedBy}`).slice(0, 190),
            show_alert: false,
        }),
        signal: AbortSignal.timeout(5_000),
    }).catch(() => {});

    if (!chatId || !messageId) {
        return;
    }

    // ข้อความจาก Telegram เป็น plain text ต้อง escape ก่อนส่งกลับด้วย parse_mode HTML
    // (ไม่งั้นข้อความที่มี < > & ทำให้ edit ล้มเหลวเงียบๆ และปุ่มไม่หาย)
    const originalText = _escapeHtml(callbackQuery.message?.text ?? callbackQuery.message?.caption ?? "");
    const suffix = created
        ? `✅ (หยุดแจ้งเตือนซ้ำ อีก ${daysLeft} วัน)`
        : `✅ รับทราบไปแล้วก่อนหน้านี้ (หยุดแจ้งเตือนซ้ำ อีก ${daysLeft} วัน)`;

    // 2. แก้ข้อความ + เอาปุ่มออก (ทั้งกรณีใหม่และกดซ้ำ ปุ่มของข้อความเก่าจะได้หายไป)
    const tasks = [
        fetch(`${baseUrl}/editMessageText`, {
            method:  "POST",
            headers: { "Content-Type": "application/json" },
            body:    JSON.stringify({
                chat_id:      chatId,
                message_id:   messageId,
                text:         `${originalText}\n\n${suffix}`,
                parse_mode:   "HTML",
                // ack ใหม่: เหลือปุ่ม "ยกเลิกรับทราบ" ไว้กันกดผิด / กดซ้ำ: เอาปุ่มออกทั้งหมด
                reply_markup: created
                    ? { inline_keyboard: [[ { text: "↩️ ยกเลิกรับทราบ", callback_data: `unack:${monitorId}` } ]] }
                    : { inline_keyboard: [] },
            }),
            signal: AbortSignal.timeout(10_000),
        }).catch(() => {}),
    ];

    // 3. ปักหมุดเฉพาะ ack ใหม่เท่านั้น
    if (created) {
        tasks.push(
            fetch(`${baseUrl}/pinChatMessage`, {
                method:  "POST",
                headers: { "Content-Type": "application/json" },
                body:    JSON.stringify({
                    chat_id: chatId, message_id: messageId, disable_notification: true,
                }),
                signal: AbortSignal.timeout(10_000),
            }).catch(() => {})
        );
    }

    await Promise.allSettled(tasks);
}

/**
 * ยกเลิกการรับทราบ (กดผิด): ล้าง ack, unpin ข้อความ, คืนข้อความและปุ่มเดิม
 * @param {object} callbackQuery
 * @param {string} baseUrl
 */
async function _handleUndoAck(callbackQuery, baseUrl) {
    const monitorId = Number(String(callbackQuery.data).slice(6));
    if (isNaN(monitorId) || monitorId <= 0) {
        return;
    }

    const from     = callbackQuery.from;
    const fromUser = from
        ? ([ from.first_name, from.last_name ].filter(Boolean).join(" ") || from.username || String(from.id))
        : "Unknown";
    const chatId    = callbackQuery.message?.chat?.id   ?? null;
    const messageId = callbackQuery.message?.message_id ?? null;

    const answer = (text) => fetch(`${baseUrl}/answerCallbackQuery`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ callback_query_id: callbackQuery.id, text: text.slice(0, 190), show_alert: false }),
        signal:  AbortSignal.timeout(5_000),
    }).catch(() => {});

    const edit = (text, replyMarkup) => (chatId && messageId)
        ? fetch(`${baseUrl}/editMessageText`, {
            method:  "POST",
            headers: { "Content-Type": "application/json" },
            body:    JSON.stringify({
                chat_id: chatId, message_id: messageId, text,
                parse_mode: "HTML", reply_markup: replyMarkup,
            }),
            signal:  AbortSignal.timeout(10_000),
        }).catch(() => {})
        : Promise.resolve();

    const info = getAckInfo(monitorId);
    const shownText = String(callbackQuery.message?.text ?? "");

    // ไม่มี ack ค้างอยู่ (หมดอายุ / monitor กลับมา UP แล้ว): แค่เอาปุ่มเก่าออก
    if (!info) {
        answer(`ℹ️ Monitor #${monitorId} ไม่มีการรับทราบค้างอยู่แล้ว`);
        await edit(_escapeHtml(shownText), { inline_keyboard: [] });
        return;
    }

    clearMonitorAcknowledged(monitorId, "cancelled"); // unpin หมุดผ่าน on-clear callback
    log.info("telegram-polling", `Monitor #${monitorId} acknowledgement cancelled by "${fromUser}"`);
    answer(`↩️ ยกเลิกการรับทราบ Monitor #${monitorId} แล้ว`);

    // คืนข้อความเดิม (ตัดส่วนต่อท้าย "✅ ..." ถ้าไม่มีข้อความเดิมเก็บไว้) และปุ่มเดิม
    const base = info.originalText || shownText.split("\n\n✅")[0];
    const markup = info.replyMarkup
        ?? { inline_keyboard: [[ { text: "✅ รับทราบ", callback_data: `ack:${monitorId}` } ]] };
    await edit(_escapeHtml(base), markup);
}

/**
 * Unpin a previously pinned message.
 * @param {string} botToken
 * @param {number} chatId
 * @param {number} messageId
 */
async function _unpinMessage(botToken, chatId, messageId) {
    // ไม่ throw เด็ดขาด (ห้ามกระทบการกู้คืนของ monitor) แต่ log สาเหตุไว้ตรวจสอบ
    try {
        const res = await fetch(`https://api.telegram.org/bot${botToken}/unpinChatMessage`, {
            method:  "POST",
            headers: { "Content-Type": "application/json" },
            body:    JSON.stringify({ chat_id: chatId, message_id: messageId }),
            signal:  AbortSignal.timeout(10_000),
        });
        const d = await res.json().catch(() => null);
        if (!d?.ok) {
            log.warn("telegram-polling",
                `unpinChatMessage failed (chat ${chatId}, msg ${messageId}): ${d?.description ?? "HTTP " + res.status}`);
        }
    } catch (e) {
        log.warn("telegram-polling", `unpinChatMessage error (chat ${chatId}, msg ${messageId}): ${e.message}`);
    }
}

/**
 * Remove the inline keyboard from a message (best-effort).
 * @param {string} botToken
 * @param {number} chatId
 * @param {number} messageId
 */
async function _removeButtons(botToken, chatId, messageId) {
    try {
        await fetch(`https://api.telegram.org/bot${botToken}/editMessageReplyMarkup`, {
            method:  "POST",
            headers: { "Content-Type": "application/json" },
            body:    JSON.stringify({ chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } }),
            signal:  AbortSignal.timeout(10_000),
        });
    } catch { /* best-effort */ }
}

/**
 * Run hourly: unpin and clear ack entries older than ACK_TTL_MS (7 days).
 */
function _runExpiryCleanup() {
    clearExpiredAcks((monitorId, info) => {
        log.info(
            "telegram-polling",
            `Monitor #${monitorId} ack expired (>7 days) – unpinning and clearing`
        );
        if (info.chatId && info.messageId && info.botToken) {
            _unpinMessage(info.botToken, info.chatId, info.messageId)
                .then(() => _removeButtons(info.botToken, info.chatId, info.messageId));
        }
    });
}

function _startCleanupInterval() {
    if (_cleanupTimer) return;
    _cleanupTimer = setInterval(_runExpiryCleanup, 60 * 60 * 1000); // every 1 hour
    // ack ที่โหลดจากไฟล์ตอนสตาร์ทอาจหมดอายุไปแล้วระหว่างที่โปรแกรมปิดอยู่ -> เคลียร์ทันทีหลังเริ่ม
    setTimeout(_runExpiryCleanup, 10_000).unref?.();
}

/**
 * Escape characters that have special meaning in Telegram HTML parse mode.
 * @param {string} str @returns {string}
 */
function _escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

/** @param {number} ms @returns {Promise<void>} */
function _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
    startAllPolling,
    startPollingForToken,
    stopPollingForToken,
    stopAllPolling,
};