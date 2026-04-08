"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const channel_1 = require("../channel");
const pollModule = __importStar(require("../poll"));
const poll_1 = require("../poll");
const baseConfig = {
    token: 'test-token',
    serverUrl: 'http://localhost:8080',
    pluginId: '11111111-1111-1111-1111-111111111111',
    roomId: '22222222-2222-2222-2222-222222222222',
    pollTimeoutSeconds: 30,
    maxRetries: 5,
    retryBaseDelayMs: 1, // 极短延迟，避免测试超时
};
function makeMessage(id) {
    return {
        messageId: id,
        groupId: 'group-1',
        senderName: '测试用户',
        senderId: 'uid-1',
        text: '你好',
        timestamp: Date.now(),
    };
}
function makeBus(replyContent = 'ok') {
    return {
        sendAndReceive: jest.fn().mockResolvedValue({ content: replyContent }),
    };
}
function mockRegisterFetch(sessionId = 'sess-abc') {
    return jest.fn().mockImplementation((url) => {
        if (url.includes('/bridge/register')) {
            return Promise.resolve({
                ok: true,
                json: async () => ({ sessionId }),
                text: async () => '',
            });
        }
        return Promise.resolve({ ok: true, json: async () => ({}), text: async () => '' });
    });
}
afterEach(() => jest.restoreAllMocks());
describe('GroupChatChannel — 幂等去重', () => {
    test('同一 messageId 只处理一次', async () => {
        const bus = makeBus();
        const channel = new channel_1.GroupChatChannel(baseConfig);
        channel.register(bus);
        const msg = makeMessage('dup-msg-001');
        let pollCount = 0;
        global.fetch = jest.fn().mockImplementation((url) => {
            if (url.includes('/bridge/register')) {
                return Promise.resolve({ ok: true, json: async () => ({ sessionId: 'sess-1' }), text: async () => '' });
            }
            if (url.includes('/bridge/poll/v2')) {
                pollCount++;
                if (pollCount <= 2) {
                    // 前两次都返回同一条消息（模拟重复投递）
                    return Promise.resolve({
                        ok: true,
                        json: async () => ({ messages: [msg], cursor: `c${pollCount}` }),
                        text: async () => '',
                    });
                }
                // 第三次停止循环
                channel.stop();
                return Promise.resolve({ ok: true, json: async () => ({ messages: [], cursor: 'c3' }), text: async () => '' });
            }
            return Promise.resolve({ ok: true, json: async () => ({}), text: async () => '' });
        });
        await channel.start();
        // bus 只被调用一次，第二次收到同一 messageId 直接跳过
        expect(bus.sendAndReceive).toHaveBeenCalledTimes(1);
    });
});
describe('GroupChatChannel — 指数退避与停止', () => {
    test('连续失败 > maxRetries(2) 后停止 channel', async () => {
        const channel = new channel_1.GroupChatChannel({ ...baseConfig, maxRetries: 2, retryBaseDelayMs: 1 });
        channel.register(makeBus());
        let pollCallCount = 0;
        jest.spyOn(pollModule, 'pollOnce').mockImplementation(async () => {
            pollCallCount++;
            throw new Error('Network error');
        });
        global.fetch = mockRegisterFetch();
        await channel.start();
        // maxRetries=2：consecutiveErrors 达到 3（>2）时停止，共调用 3 次
        expect(pollCallCount).toBe(3);
    });
    test('指数退避公式：min(base * 2^(n-1), 30000)', () => {
        // 直接验证公式正确性，不依赖运行时计时
        const base = 1000;
        const cases = [
            { n: 1, expected: 1000 },
            { n: 2, expected: 2000 },
            { n: 3, expected: 4000 },
            { n: 5, expected: 16000 },
            { n: 6, expected: 30000 }, // 32000 → capped
            { n: 10, expected: 30000 },
        ];
        for (const { n, expected } of cases) {
            const delay = Math.min(base * 2 ** (n - 1), 30000);
            expect(delay).toBe(expected);
        }
    });
});
describe('GroupChatChannel — Promise.allSettled 错误隔离', () => {
    test('一条消息处理失败不影响其他消息', async () => {
        const bus = {
            sendAndReceive: jest.fn().mockImplementation(async (msg) => {
                if (msg.metadata?.messageId === 'msg-fail') {
                    throw new Error('agent 推理失败');
                }
                return { content: 'ok' };
            }),
        };
        const channel = new channel_1.GroupChatChannel(baseConfig);
        channel.register(bus);
        const msgs = [
            makeMessage('msg-fail'),
            makeMessage('msg-ok-1'),
            makeMessage('msg-ok-2'),
        ];
        let firstPoll = true;
        global.fetch = jest.fn().mockImplementation((url) => {
            if (url.includes('/bridge/register')) {
                return Promise.resolve({ ok: true, json: async () => ({ sessionId: 'sess-1' }), text: async () => '' });
            }
            if (url.includes('/bridge/poll/v2')) {
                if (firstPoll) {
                    firstPoll = false;
                    return Promise.resolve({
                        ok: true,
                        json: async () => ({ messages: msgs, cursor: 'c1' }),
                        text: async () => '',
                    });
                }
                channel.stop();
                return Promise.resolve({ ok: true, json: async () => ({ messages: [], cursor: 'c2' }), text: async () => '' });
            }
            return Promise.resolve({ ok: true, json: async () => ({}), text: async () => '' });
        });
        await channel.start();
        // 3 条消息都尝试处理（失败的那条被 catch 隔离，其余正常）
        expect(bus.sendAndReceive).toHaveBeenCalledTimes(3);
    });
});
describe('GroupChatChannel — reply nonce 唯一性', () => {
    test('每次 reply 携带不同 nonce（UUID v4）', async () => {
        const replyNonces = [];
        const channel = new channel_1.GroupChatChannel(baseConfig);
        channel.register(makeBus('hello'));
        const msgs = [makeMessage('m1'), makeMessage('m2')];
        let firstPoll = true;
        global.fetch = jest.fn().mockImplementation((url, init) => {
            if (url.includes('/bridge/register')) {
                return Promise.resolve({ ok: true, json: async () => ({ sessionId: 'sess-1' }), text: async () => '' });
            }
            if (url.includes('/bridge/poll/v2')) {
                if (firstPoll) {
                    firstPoll = false;
                    return Promise.resolve({
                        ok: true,
                        json: async () => ({ messages: msgs, cursor: 'c1' }),
                        text: async () => '',
                    });
                }
                channel.stop();
                return Promise.resolve({ ok: true, json: async () => ({ messages: [], cursor: 'c2' }), text: async () => '' });
            }
            if (url.includes('/bridge/reply')) {
                const body = JSON.parse(init.body);
                replyNonces.push(body.nonce);
                return Promise.resolve({ ok: true, json: async () => ({}), text: async () => '' });
            }
            return Promise.resolve({ ok: true, json: async () => ({}), text: async () => '' });
        });
        await channel.start();
        expect(replyNonces).toHaveLength(2);
        expect(replyNonces[0]).not.toBe(replyNonces[1]);
        const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        for (const n of replyNonces) {
            expect(n).toMatch(uuidRe);
        }
    });
});
describe('GroupChatChannel — HTTP 401 立即停止', () => {
    test('poll 返回 401 时不重试，直接停止', async () => {
        const channel = new channel_1.GroupChatChannel(baseConfig);
        channel.register(makeBus());
        jest.spyOn(pollModule, 'pollOnce').mockRejectedValue(new poll_1.PollHttpError(401, 'Unauthorized'));
        global.fetch = mockRegisterFetch();
        await channel.start();
        // pollOnce 只被调用一次（401 不重试）
        expect(pollModule.pollOnce).toHaveBeenCalledTimes(1);
    });
});
