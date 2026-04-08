import { pollOnce, PollHttpError } from '../poll';
import type { GroupChatChannelConfig } from '../types';

const baseConfig: GroupChatChannelConfig = {
  token: 'test-token',
  serverUrl: 'http://localhost:8080',
  pluginId: '00000000-0000-0000-0000-000000000001',
  roomId: '00000000-0000-0000-0000-000000000002',
  pollTimeoutSeconds: 10,
};

// 每次 fetch 调用捕获 body 以验证字段
function makeFetchMock(handler: (body: Record<string, unknown>) => Response | Promise<Response>) {
  return jest.fn(async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string);
    return handler(body);
  });
}

describe('pollOnce', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('客户端超时 = 服务端 timeout + 5s', async () => {
    // pollTimeoutSeconds=10 → client abort after 15s
    let abortCalled = false;
    const controller = { abort: jest.fn(() => { abortCalled = true; }), signal: {} as AbortSignal };
    const OriginalAbortController = global.AbortController;
    global.AbortController = jest.fn(() => controller) as unknown as typeof AbortController;

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [], cursor: '' }),
    } as Response);

    const promise = pollOnce(baseConfig, 'sess-1', '');
    // 推进 14999ms，abort 不应触发
    jest.advanceTimersByTime(14999);
    await Promise.resolve();
    expect(abortCalled).toBe(false);

    // 推进到 15000ms，abort 触发
    jest.advanceTimersByTime(1);
    expect(controller.abort).toHaveBeenCalledTimes(1);

    global.AbortController = OriginalAbortController;
    await promise; // 让 promise 完成
  });

  test('HTTP 非 2xx 时抛出 PollHttpError', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error',
    } as Response);

    await expect(pollOnce(baseConfig, 'sess-1', '')).rejects.toBeInstanceOf(PollHttpError);
  });

  test('每次调用携带不同 nonce（UUID v4）', async () => {
    const nonces: string[] = [];
    global.fetch = jest.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(init?.body as string);
      nonces.push(body.nonce);
      return { ok: true, json: async () => ({ messages: [], cursor: '' }) } as Response;
    });

    await pollOnce(baseConfig, 'sess-1', '');
    await pollOnce(baseConfig, 'sess-1', '');

    expect(nonces).toHaveLength(2);
    expect(nonces[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(nonces[1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(nonces[0]).not.toBe(nonces[1]);
  });

  test('请求 body 携带 pluginId、timestamp、cursor', async () => {
    let capturedBody: Record<string, unknown> = {};
    global.fetch = jest.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      capturedBody = JSON.parse(init?.body as string);
      return { ok: true, json: async () => ({ messages: [], cursor: 'c1' }) } as Response;
    });

    await pollOnce(baseConfig, 'sess-abc', 'cursor-xyz');

    expect(capturedBody.pluginId).toBe(baseConfig.pluginId);
    expect(capturedBody.sessionId).toBe('sess-abc');
    expect(capturedBody.cursor).toBe('cursor-xyz');
    expect(typeof capturedBody.timestamp).toBe('number');
  });
});
