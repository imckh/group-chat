"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PollHttpError = void 0;
exports.pollOnce = pollOnce;
const uuid_1 = require("uuid");
class PollHttpError extends Error {
    constructor(statusCode, message) {
        super(`HTTP ${statusCode}: ${message}`);
        this.statusCode = statusCode;
    }
}
exports.PollHttpError = PollHttpError;
// 单次长轮询
// 客户端超时 = 服务端 timeout + 5s，避免双重超时竞争
async function pollOnce(config, sessionId, cursor) {
    const serverTimeout = config.pollTimeoutSeconds ?? 30;
    const clientTimeoutMs = (serverTimeout + 5) * 1000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), clientTimeoutMs);
    try {
        const res = await fetch(new URL('/bridge/poll/v2', config.serverUrl).toString(), {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${config.token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                pluginId: config.pluginId,
                sessionId,
                cursor,
                timeout: serverTimeout,
                timestamp: Date.now(),
                nonce: (0, uuid_1.v4)(),
            }),
            signal: controller.signal,
        });
        if (!res.ok) {
            throw new PollHttpError(res.status, await res.text());
        }
        return (await res.json());
    }
    finally {
        clearTimeout(timer);
    }
}
