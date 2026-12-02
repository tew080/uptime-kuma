/**
 * telegram-polling.js
 *
 * Long-polling loop for Telegram Bot API.
 * Listens only for callback_query updates (inline-keyboard button presses).
 * Works behind NAT / Firewall – no public HTTPS required.
 *
 * Usage:
 *   startAllPolling()         – call once at server startup (reads all tokens from DB)
 *   startPollingForToken(t)   – call when a new Telegram notification is saved
 *   stopAllPolling()          – call on graceful shutdown
 */

const { R } = require("redbean-node");
const { log } = require("../src/util");
const { setMonitorAcknowledged } = require("./telegram-ack-state");

/** @type {Map<string, boolean>}  token → isRunning */
const pollingTokens = new Map();

// ─── Public API ──────────────────────────────────────────────────────────────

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
        // Fire and forget – errors are caught inside the loop
        startPollingForToken(token);
    }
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

    // Run the loop asynchronously – do not await
    _pollingLoop(token).catch((e) => {
        log.error("telegram-polling", `Unexpected error in polling loop: ${e.message}`);
        pollingTokens.set(token, false);
    });
}

/**
 * Stop polling for a specific token.
 * The current in-flight request will finish before the loop exits.
 * @param {string} token
 */
function stopPollingForToken(token) {
    pollingTokens.set(token, false);
}

/**
 * Stop all active polling loops.
 */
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
                // 401 = invalid token; stop this loop permanently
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
                // Normal timeout – just loop again
                continue;
            }
            log.warn("telegram-polling", `Polling error (${shortToken}), retrying in 5 s: ${e.message}`);
            await _sleep(5_000);
        }
    }

    log.info("telegram-polling", `Polling stopped for token ${shortToken}`);
}

/**
 * Process a single callback_query from Telegram.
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

    const from = callbackQuery.from;
    const fromUser = from
        ? ([from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || String(from.id))
        : "Unknown";

    setMonitorAcknowledged(monitorId, {
        ackedBy: fromUser,
        chatId: callbackQuery.message?.chat?.id ?? null,
        messageId: callbackQuery.message?.message_id ?? null,
        botToken,
    });

    log.info("telegram-polling", `Monitor #${monitorId} acknowledged by "${fromUser}"`);

    // 1. Close the loading spinner on the button
    await fetch(`${baseUrl}/answerCallbackQuery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            callback_query_id: callbackQuery.id,
            text: `✅ รับทราบ Monitor #${monitorId} แล้ว`,
            show_alert: false,
        }),
    }).catch(() => {});

    // 2. Edit the original message: append ack info + remove inline keyboard
    const chatId = callbackQuery.message?.chat?.id;
    const messageId = callbackQuery.message?.message_id;

    if (chatId && messageId) {
        const originalText = callbackQuery.message?.text ?? callbackQuery.message?.caption ?? "";
        const updatedText = `${originalText}\n\n✅ <b>รับทราบแล้วโดย:</b> ${_escapeHtml(fromUser)} (หยุดแจ้งเตือนซ้ำ)`;

        await fetch(`${baseUrl}/editMessageText`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                chat_id: chatId,
                message_id: messageId,
                text: updatedText,
                parse_mode: "HTML",
                reply_markup: { inline_keyboard: [] },
            }),
        }).catch(() => {});
    }
}

/**
 * Escape characters that have special meaning in HTML (Telegram parse_mode=HTML)
 * @param {string} str
 * @returns {string}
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
