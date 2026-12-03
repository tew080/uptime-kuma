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
    getAckInfo,
    setOnClearCallback,
    clearExpiredAcks,
} = require("./telegram-ack-state");

/** @type {Map<string, boolean>}  token → isRunning */
const pollingTokens = new Map();

// ─── On-clear: unpin when monitor recovers (UP) ───────────────────────────────
// Registered once here so monitor.js never needs to know about Telegram.
setOnClearCallback(async (monitorId, info) => {
    if (info.chatId && info.messageId && info.botToken) {
        log.info("telegram-polling", `Monitor #${monitorId} recovered – unpinning message`);
        await _unpinMessage(info.botToken, info.chatId, info.messageId);
    }
});

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Query DB for all Telegram bot tokens and start a polling loop per token.
 * Safe to call multiple times – already-running tokens are skipped.
 * @returns {Promise<void>}
 */
async function startAllPolling() {
    let rows;
    try {
        rows = await R.getAll("SELECT DISTINCT config FROM notification WHERE type = 'telegram'");
    } catch (e) {
        log.error("telegram-polling", "startAllPolling: DB query failed – " + e.message);
        return;
    }

    const tokens = new Set();
    for (const row of rows) {
        try {
            const cfg = typeof row.config === "string" ? JSON.parse(row.config) : row.config;
            if (cfg?.telegramBotToken) {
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

    // Auto-unpin acks older than 30 days, checked every hour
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

    const chatId    = callbackQuery.message?.chat?.id    ?? null;
    const messageId = callbackQuery.message?.message_id  ?? null;

    const prev = getAckInfo(monitorId);
    setMonitorAcknowledged(monitorId, { ackedBy: fromUser, chatId, messageId, botToken });
    if (prev?.botToken && prev.chatId && prev.messageId && prev.messageId !== messageId) {
        _unpinMessage(prev.botToken, prev.chatId, prev.messageId); // กันหมุดเก่าค้าง
    }
    log.info("telegram-polling", `Monitor #${monitorId} acknowledged by "${fromUser}"`);

    // ── 1. Dismiss spinner immediately (fire-and-forget, tight 5 s timeout) ──
    //    Telegram requires answerCallbackQuery within 10 s or the button shows
    //    an error. We do NOT await here so the rest of the function never delays
    //    the spinner from disappearing.
    fetch(`${baseUrl}/answerCallbackQuery`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
            callback_query_id: callbackQuery.id,
            text:              `✅ รับทราบ Monitor #${monitorId} แล้ว`,
            show_alert:        false,
        }),
        signal: AbortSignal.timeout(5_000),
    }).catch(() => {}); // spinner-clear is best-effort

    // ── 2. Edit original message + Pin – run in parallel in background ────────
    if (!chatId || !messageId) {
        return;
    }

    const originalText = callbackQuery.message?.text ?? callbackQuery.message?.caption ?? "";
    //const updatedText  =
        //`${originalText}\n\n✅ <b>รับทราบแล้วโดย:</b> ${_escapeHtml(fromUser)} (หยุดแจ้งเตือนซ้ำ)`;

    const updatedText  =
        `${originalText}\n\n✅ (หยุดแจ้งเตือนซ้ำ 7 วัน)`;

    // Edit text + remove button
    const editPromise = fetch(`${baseUrl}/editMessageText`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
            chat_id:      chatId,
            message_id:   messageId,
            text:         updatedText,
            parse_mode:   "HTML",
            reply_markup: { inline_keyboard: [] },
        }),
        signal: AbortSignal.timeout(10_000),
    }).catch(() => {});

    // Pin the message so it's easy to find
    const pinPromise = fetch(`${baseUrl}/pinChatMessage`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
            chat_id:              chatId,
            message_id:           messageId,
            disable_notification: true,   // silent pin – no extra notification
        }),
        signal: AbortSignal.timeout(10_000),
    }).catch(() => {}); // bot may not have admin rights – silent failure is fine

    // Run both in parallel; neither blocks anything else
    await Promise.allSettled([ editPromise, pinPromise ]);
}

/**
 * Unpin a previously pinned message.
 * @param {string} botToken
 * @param {number} chatId
 * @param {number} messageId
 */
async function _unpinMessage(botToken, chatId, messageId) {
    await fetch(`https://api.telegram.org/bot${botToken}/unpinChatMessage`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ chat_id: chatId, message_id: messageId }),
        signal:  AbortSignal.timeout(10_000),
    }).catch(() => {}); // silent – unpin failure must never crash anything
}

let _cleanupTimer = null;
/**
 * Run hourly: unpin and clear ack entries that are older than 30 days.
 */
function _startCleanupInterval() {
    if (_cleanupTimer) return;
    _cleanupTimer = setInterval(() => {
        clearExpiredAcks((monitorId, info) => {
            log.info(
                "telegram-polling",
                `Monitor #${monitorId} ack expired (>30 days) – unpinning and clearing`
            );
            if (info.chatId && info.messageId && info.botToken) {
                _unpinMessage(info.botToken, info.chatId, info.messageId).catch(() => {});
            }
        });
    }, 60 * 60 * 1000); // every 1 hour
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