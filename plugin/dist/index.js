"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GroupChatChannel = exports.createChannel = void 0;
const uuid_1 = require("uuid");
const channel_1 = require("./channel");
Object.defineProperty(exports, "createChannel", { enumerable: true, get: function () { return channel_1.createChannel; } });
Object.defineProperty(exports, "GroupChatChannel", { enumerable: true, get: function () { return channel_1.GroupChatChannel; } });
const poll_1 = require("./poll");
function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}
// OpenClaw Channel Plugin — 完整 channel 对象，符合 ChannelPlugin API
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const groupchatChannel = {
    id: 'groupchat',
    meta: {
        label: 'GroupChat',
        selectionLabel: 'GroupChat',
        order: 80,
    },
    capabilities: {
        chatTypes: ['group'],
        media: false,
        reactions: false,
        threads: false,
        polls: false,
        nativeCommands: false,
        blockStreaming: false,
    },
    config: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        listAccountIds(cfg) {
            const gcCfg = cfg?.channels?.groupchat;
            if (!gcCfg)
                return [];
            // 返回所有非 groupPolicy 的键（即账号配置，如 myAgent）
            return Object.keys(gcCfg).filter((k) => k !== 'groupPolicy' && typeof gcCfg[k] === 'object');
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        resolveAccount(cfg, accountId) {
            const accountCfg = cfg?.channels?.groupchat?.[accountId];
            if (!accountCfg)
                return null;
            return {
                accountId,
                enabled: accountCfg.enabled !== false,
                config: accountCfg,
            };
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        defaultAccountId(cfg) {
            const ids = groupchatChannel.config.listAccountIds(cfg);
            return ids[0] ?? null;
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        isConfigured(account) {
            const c = account?.config;
            return !!(c?.token && c?.serverUrl && c?.pluginId && c?.roomId);
        },
    },
    gateway: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        async startAccount(ctx) {
            const { accountId, account, cfg, abortSignal, log, channelRuntime } = ctx;
            const channelConfig = account.config;
            log?.info?.(`[groupchat:${accountId}] starting, serverUrl=${channelConfig.serverUrl}`);
            if (!channelRuntime) {
                log?.warn?.('[groupchat] channelRuntime not available — cannot dispatch to agent');
                return;
            }
            // 1. 向后端注册，获取 sessionId
            let sessionId;
            try {
                const res = await fetch(new URL('/bridge/register', channelConfig.serverUrl).toString(), {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${channelConfig.token}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        pluginId: channelConfig.pluginId,
                        roomId: channelConfig.roomId,
                        timestamp: Date.now(),
                        nonce: (0, uuid_1.v4)(),
                    }),
                });
                if (!res.ok) {
                    const text = await res.text();
                    log?.error?.(`[groupchat:${accountId}] register failed HTTP ${res.status}: ${text}`);
                    return;
                }
                const data = await res.json();
                sessionId = data.sessionId;
                log?.info?.(`[groupchat:${accountId}] registered, sessionId=${sessionId}`);
            }
            catch (err) {
                log?.error?.(`[groupchat:${accountId}] register error: ${err.message}`);
                return;
            }
            // 2. 轮询循环
            let cursor = '';
            let consecutiveErrors = 0;
            const maxRetries = channelConfig.maxRetries ?? 5;
            const baseDelay = channelConfig.retryBaseDelayMs ?? 1000;
            const processed = new Set();
            while (!abortSignal.aborted) {
                try {
                    const response = await (0, poll_1.pollOnce)(channelConfig, sessionId, cursor);
                    consecutiveErrors = 0;
                    if (response.cursor)
                        cursor = response.cursor;
                    // 并发处理消息
                    await Promise.allSettled(response.messages.map((msg) => handleMessage(msg, channelConfig, accountId, cfg, channelRuntime, log, processed)));
                }
                catch (err) {
                    if (err instanceof DOMException && err.name === 'AbortError')
                        continue;
                    if (err instanceof poll_1.PollHttpError && err.statusCode === 401) {
                        log?.error?.(`[groupchat:${accountId}] Token 失效（401），停止 channel`);
                        break;
                    }
                    consecutiveErrors++;
                    if (consecutiveErrors > maxRetries) {
                        log?.error?.(`[groupchat:${accountId}] 连续失败超限，停止 channel`);
                        break;
                    }
                    const delay = Math.min(baseDelay * 2 ** (consecutiveErrors - 1), 30000);
                    await sleep(delay);
                }
            }
            log?.info?.(`[groupchat:${accountId}] stopped`);
        },
    },
    reload: { configPrefixes: ['channels.groupchat'] },
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleMessage(msg, channelConfig, accountId, 
// eslint-disable-next-line @typescript-eslint/no-explicit-any
cfg, 
// eslint-disable-next-line @typescript-eslint/no-explicit-any
channelRuntime, 
// eslint-disable-next-line @typescript-eslint/no-explicit-any
log, processed) {
    if (processed.has(msg.messageId))
        return;
    processed.add(msg.messageId);
    try {
        // 解析路由（使用 sessionKey 区分不同房间/用户的会话）
        const route = channelRuntime.routing.resolveAgentRoute({
            cfg,
            channel: 'groupchat',
            accountId,
            peer: {
                kind: 'group',
                id: `group:${msg.groupId}:${msg.senderId}`,
            },
        });
        const idempotencyKey = (0, uuid_1.v4)();
        let replyText = '';
        // 通过 channelRuntime 调用 agent
        await channelRuntime.reply.dispatchReplyWithBufferedBlockDispatcher({
            ctx: {
                Body: msg.text,
                BodyForAgent: msg.text,
                RawBody: msg.text,
                CommandBody: msg.text,
                From: `groupchat:${msg.senderId}`,
                To: `groupchat:group:${msg.groupId}`,
                SessionKey: route.sessionKey,
                AccountId: accountId,
                ChatType: 'group',
                Provider: 'groupchat',
                Surface: 'groupchat',
                MessageSid: msg.messageId,
                Timestamp: msg.timestamp,
                ConversationLabel: msg.senderName || msg.senderId,
                SenderName: msg.senderName,
                SenderId: msg.senderId,
                GroupSubject: `group:${msg.groupId}`,
            },
            cfg,
            dispatcherOptions: {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                deliver: async (payload) => {
                    if (payload.text) {
                        replyText += payload.text;
                    }
                },
                onIdle: async () => {
                    // 所有 block 都已 deliver，发送最终回复
                    if (!replyText.trim())
                        return;
                    try {
                        const res = await fetch(new URL('/bridge/reply', channelConfig.serverUrl).toString(), {
                            method: 'POST',
                            headers: {
                                Authorization: `Bearer ${channelConfig.token}`,
                                'Content-Type': 'application/json',
                            },
                            body: JSON.stringify({
                                messageId: msg.messageId,
                                groupId: msg.groupId,
                                replyText: replyText.trim().slice(0, 4096),
                                idempotencyKey,
                                pluginId: channelConfig.pluginId,
                                timestamp: Date.now(),
                                nonce: (0, uuid_1.v4)(),
                            }),
                        });
                        if (res.ok || res.status === 409) {
                            log?.info?.(`[groupchat] replied to ${msg.messageId}`);
                        }
                        else {
                            log?.error?.(`[groupchat] reply failed HTTP ${res.status}`);
                        }
                    }
                    catch (err) {
                        log?.error?.(`[groupchat] reply error: ${err.message}`);
                    }
                },
            },
        });
    }
    catch (err) {
        log?.error?.(`[groupchat] handleMessage error for ${msg.messageId}: ${err.message}`);
    }
}
// OpenClaw plugin entry point
const plugin = {
    id: 'groupchat-openclaw-channel',
    name: 'GroupChat Channel',
    description: 'Group chat platform channel via Bridge HTTP long-polling',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    register(api) {
        api.registerChannel({ plugin: groupchatChannel });
    },
};
exports.default = plugin;
