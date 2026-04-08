"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GroupChatChannel = void 0;
exports.createChannel = createChannel;
const uuid_1 = require("uuid");
const poll_1 = require("./poll");
const transform_1 = require("./transform");
function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}
class GroupChatChannel {
    constructor(config) {
        this.config = config;
        this.bus = null;
        this.running = false;
        this.cursor = '';
        this.sessionId = '';
        this.processed = new Set(); // 幂等去重
    }
    register(bus) {
        this.bus = bus;
    }
    async start() {
        if (!this.bus)
            throw new Error('call register() before start()');
        this.sessionId = await this.registerWithPlatform();
        this.running = true;
        await this.pollLoop();
    }
    async stop() {
        this.running = false;
    }
    // 向平台注册，获取 sessionId
    async registerWithPlatform() {
        const payload = {
            pluginId: this.config.pluginId,
            roomId: this.config.roomId,
            timestamp: Date.now(),
            nonce: (0, uuid_1.v4)(),
        };
        const res = await fetch(new URL('/bridge/register', this.config.serverUrl).toString(), {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${this.config.token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
        });
        if (!res.ok) {
            throw new Error(`[groupchat] 注册失败 HTTP ${res.status}: ${await res.text()}`);
        }
        const data = (await res.json());
        return data.sessionId;
    }
    async pollLoop() {
        let consecutiveErrors = 0;
        const maxRetries = this.config.maxRetries ?? 5;
        const baseDelay = this.config.retryBaseDelayMs ?? 1000;
        while (this.running) {
            try {
                const response = await (0, poll_1.pollOnce)(this.config, this.sessionId, this.cursor);
                consecutiveErrors = 0;
                // 超时返回空消息时仍需更新 cursor
                if (response.cursor)
                    this.cursor = response.cursor;
                // 并发处理同批消息，错误隔离（不用 Promise.all，单条失败不影响其他）
                await Promise.allSettled(response.messages.map((msg) => this.handleMessage(msg)));
            }
            catch (err) {
                // AbortError = 客户端超时，不计入错误，直接继续
                if (err instanceof DOMException && err.name === 'AbortError')
                    continue;
                // HTTP 401：Token 失效，停止 channel
                if (err instanceof poll_1.PollHttpError && err.statusCode === 401) {
                    console.error('[groupchat] Token 失效（401），停止 channel');
                    this.running = false;
                    break;
                }
                consecutiveErrors++;
                if (consecutiveErrors > maxRetries) {
                    console.error('[groupchat] 连续失败超限，停止 channel');
                    this.running = false;
                    break;
                }
                // 指数退避，最大 30s
                const delay = Math.min(baseDelay * 2 ** (consecutiveErrors - 1), 30000);
                await sleep(delay);
            }
        }
    }
    async handleMessage(msg) {
        // 幂等去重：同一批次或跨批次重复消息直接丢弃
        if (this.processed.has(msg.messageId))
            return;
        this.processed.add(msg.messageId);
        try {
            const agentMsg = (0, transform_1.platformMessageToAgentMessage)(msg);
            const reply = await this.bus.sendAndReceive(agentMsg);
            const replyText = (0, transform_1.truncateReply)(reply.content.trim()) || '[Agent 无回复]';
            await this.sendReply({
                messageId: msg.messageId,
                groupId: msg.groupId,
                replyText,
                idempotencyKey: (0, uuid_1.v4)(),
                pluginId: this.config.pluginId,
            });
        }
        catch (err) {
            // 单条消息失败不中断循环
            console.error(`[groupchat] 处理消息 ${msg.messageId} 失败，跳过:`, err);
        }
    }
    async sendReply(payload, maxAttempts = 3) {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            const res = await fetch(new URL('/bridge/reply', this.config.serverUrl).toString(), {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${this.config.token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    ...payload,
                    timestamp: Date.now(),
                    nonce: (0, uuid_1.v4)(), // 每次 reply 使用新 nonce 防重放
                }),
            });
            if (res.ok)
                return;
            // 409 = idempotencyKey 重复，服务端已处理，视为成功
            if (res.status === 409)
                return;
            if (attempt < maxAttempts)
                await sleep(1000 * attempt);
        }
        console.error(`[groupchat] reply 发送失败，消息 ${payload.messageId}`);
    }
}
exports.GroupChatChannel = GroupChatChannel;
function createChannel(config) {
    return new GroupChatChannel(config);
}
