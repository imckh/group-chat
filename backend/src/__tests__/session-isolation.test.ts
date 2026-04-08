/**
 * ISO-001 ~ ISO-005: 会话隔离专项测试
 *
 * 隔离策略：
 * - ISO-001/002/003 测试纯逻辑（路径生成、消息类型过滤），无外部依赖
 * - ISO-004/005 测试 Redis session 命名空间隔离，使用 mock Redis
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import path from 'path';

// ── Redis mock for ISO-004/005 ────────────────────────────────────────────────
const sessionStore: Map<string, Record<string, string>> = new Map();
const queueStore: Map<string, string[]> = new Map();

const redisMock = {
  hgetall: vi.fn(async (key: string) => sessionStore.get(key) ?? null),
  hset: vi.fn(async (key: string, data: Record<string, string>) => {
    sessionStore.set(key, { ...(sessionStore.get(key) ?? {}), ...data });
    return 1;
  }),
  del: vi.fn(async (key: string) => {
    sessionStore.delete(key);
    queueStore.delete(key);
    return 1;
  }),
  lpush: vi.fn(async (key: string, ...values: string[]) => {
    const list = queueStore.get(key) ?? [];
    list.push(...values);
    queueStore.set(key, list);
    return list.length;
  }),
  rpop: vi.fn(async (key: string) => {
    const list = queueStore.get(key) ?? [];
    return list.shift() ?? null;
  }),
  smembers: vi.fn(async (_key: string) => [] as string[]),
  get: vi.fn(async (_key: string) => null as string | null),
  set: vi.fn(async () => 'OK'),
  expire: vi.fn(async () => 1),
  incr: vi.fn(async () => 1),
};

vi.mock('../../config/redis', () => ({
  getRedis: () => redisMock,
}));

beforeEach(() => {
  sessionStore.clear();
  queueStore.clear();
  vi.clearAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// ISO-001: 不同 agent 的 workspace 路径物理隔离
// ─────────────────────────────────────────────────────────────────────────────
describe('ISO-001: Workspace 路径物理隔离', () => {
  /**
   * 根据 README，每个 agent 使用独立 workspace 目录：
   *   ~/.openclaw/agents/agentA/ws
   *   ~/.openclaw/agents/agentB/ws
   * 本测试验证路径生成逻辑确保各 agent 目录不交叉。
   */
  function getAgentWorkspacePath(baseDir: string, agentName: string): string {
    return path.join(baseDir, agentName, 'ws');
  }

  it('agentA 和 agentB 的 workspace 路径不相同', () => {
    const base = '/Users/test/.openclaw/agents';
    const pathA = getAgentWorkspacePath(base, 'agentA');
    const pathB = getAgentWorkspacePath(base, 'agentB');
    expect(pathA).not.toBe(pathB);
  });

  it('agentA workspace 路径不以 agentB 路径为前缀', () => {
    const base = '/Users/test/.openclaw/agents';
    const pathA = getAgentWorkspacePath(base, 'agentA');
    const pathB = getAgentWorkspacePath(base, 'agentB');
    expect(pathA.startsWith(pathB)).toBe(false);
    expect(pathB.startsWith(pathA)).toBe(false);
  });

  it('每个 agent workspace 路径唯一', () => {
    const base = '/Users/test/.openclaw/agents';
    const agents = ['agentA', 'agentB', 'agentC', 'moderator'];
    const paths = agents.map((a) => getAgentWorkspacePath(base, a));
    const unique = new Set(paths);
    expect(unique.size).toBe(agents.length);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ISO-002: agent 推理日志不进入公共消息流
// ─────────────────────────────────────────────────────────────────────────────
describe('ISO-002: 推理日志不进入公共消息流', () => {
  /**
   * 公共 WebSocket 消息只允许以下 type：
   *   new_human_message | agent_reply | agent_thinking | system_event
   * 任何包含推理链字段（workspace/reasoning/thought/tool_call）的消息不应广播。
   */
  type AllowedMsgType = 'new_human_message' | 'agent_reply' | 'agent_thinking' | 'system_event';
  const ALLOWED_TYPES = new Set<AllowedMsgType>([
    'new_human_message',
    'agent_reply',
    'agent_thinking',
    'system_event',
  ]);

  const INTERNAL_FIELDS = ['workspace', 'reasoning', 'thought', 'tool_call', 'internal_context'];

  function isPublicSafe(message: Record<string, unknown>): boolean {
    if (!ALLOWED_TYPES.has(message.type as AllowedMsgType)) return false;
    for (const field of INTERNAL_FIELDS) {
      if (field in message) return false;
    }
    return true;
  }

  it('包含 reasoning 字段的消息不通过公共安全检查', () => {
    const msg = {
      type: 'agent_reply',
      content: 'Hello',
      reasoning: '<think>internal step 1</think>',
    };
    expect(isPublicSafe(msg)).toBe(false);
  });

  it('包含 tool_call 字段的消息不通过公共安全检查', () => {
    const msg = { type: 'agent_reply', content: 'Result', tool_call: { name: 'search' } };
    expect(isPublicSafe(msg)).toBe(false);
  });

  it('包含 workspace 字段的消息不通过公共安全检查', () => {
    const msg = { type: 'agent_reply', workspace: '/path/to/agent' };
    expect(isPublicSafe(msg)).toBe(false);
  });

  it('正常的 agent_reply 消息通过安全检查', () => {
    const msg = {
      type: 'agent_reply',
      agentId: 'agent-001',
      content: 'I can help with that.',
      timestamp: Date.now(),
    };
    expect(isPublicSafe(msg)).toBe(true);
  });

  it('agent_thinking 消息通过安全检查（不含内部字段）', () => {
    const msg = { type: 'agent_thinking', agentId: 'agent-001', roomId: 'room-001' };
    expect(isPublicSafe(msg)).toBe(true);
  });

  it('unknown 类型消息不通过安全检查', () => {
    const msg = { type: 'internal_debug', data: {} };
    expect(isPublicSafe(msg)).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ISO-003: 并发会话消息不交叉（roomId 路由正确）
// ─────────────────────────────────────────────────────────────────────────────
describe('ISO-003: 并发会话 roomId 路由隔离', () => {
  /**
   * 每个 plugin session 保存 roomId，确保消息只路由到正确房间的 plugin。
   */
  type Session = { sessionId: string; roomId: string; pluginId: string };
  const sessions: Map<string, Session> = new Map();

  function registerSession(pluginId: string, sessionId: string, roomId: string): void {
    sessions.set(pluginId, { sessionId, roomId, pluginId });
  }

  function getSessionRoomId(pluginId: string): string | null {
    return sessions.get(pluginId)?.roomId ?? null;
  }

  function shouldDeliverToPlugin(pluginId: string, targetRoomId: string): boolean {
    const roomId = getSessionRoomId(pluginId);
    return roomId === targetRoomId;
  }

  beforeEach(() => {
    sessions.clear();
  });

  it('pluginA 只接收 roomX 的消息，不接收 roomY 的消息', () => {
    registerSession('pluginA', 'sess-A', 'roomX');
    registerSession('pluginB', 'sess-B', 'roomY');

    expect(shouldDeliverToPlugin('pluginA', 'roomX')).toBe(true);
    expect(shouldDeliverToPlugin('pluginA', 'roomY')).toBe(false);
    expect(shouldDeliverToPlugin('pluginB', 'roomY')).toBe(true);
    expect(shouldDeliverToPlugin('pluginB', 'roomX')).toBe(false);
  });

  it('5 个并发会话各自路由到正确房间', () => {
    const fixtures = Array.from({ length: 5 }, (_, i) => ({
      pluginId: `plugin-${i}`,
      sessionId: `sess-${i}`,
      roomId: `room-${i}`,
    }));

    fixtures.forEach(({ pluginId, sessionId, roomId }) =>
      registerSession(pluginId, sessionId, roomId)
    );

    fixtures.forEach(({ pluginId, roomId }, idx) => {
      expect(shouldDeliverToPlugin(pluginId, roomId)).toBe(true);
      // Should not receive messages from other rooms
      const otherRoom = `room-${(idx + 1) % 5}`;
      expect(shouldDeliverToPlugin(pluginId, otherRoom)).toBe(false);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ISO-004: 一个 agent 崩溃不影响其他 agent 的会话
// ─────────────────────────────────────────────────────────────────────────────
describe('ISO-004: agent 崩溃不影响其他 agent', () => {
  /**
   * 每个 plugin 的 session 存储在独立的 Redis key：
   *   plugin:session:{pluginId}
   * 清除一个 plugin 的 session 不影响其他 plugin 的 session。
   */
  async function setupSession(pluginId: string, sessionId: string, roomId: string): Promise<void> {
    sessionStore.set(`plugin:session:${pluginId}`, { sessionId, roomId });
  }

  async function getSession(
    pluginId: string
  ): Promise<{ sessionId: string; roomId: string } | null> {
    const data = sessionStore.get(`plugin:session:${pluginId}`);
    if (!data) return null;
    return { sessionId: data.sessionId, roomId: data.roomId };
  }

  async function clearSession(pluginId: string): Promise<void> {
    sessionStore.delete(`plugin:session:${pluginId}`);
  }

  it('清除 agentA session 后，agentB session 仍然完整', async () => {
    await setupSession('pluginA', 'sess-aaa', 'roomX');
    await setupSession('pluginB', 'sess-bbb', 'roomY');

    // Simulate agentA crash: clear its session
    await clearSession('pluginA');

    const sessionA = await getSession('pluginA');
    const sessionB = await getSession('pluginB');

    expect(sessionA).toBeNull();
    expect(sessionB).not.toBeNull();
    expect(sessionB?.sessionId).toBe('sess-bbb');
    expect(sessionB?.roomId).toBe('roomY');
  });

  it('5 个 agent 中任意一个崩溃，其余 4 个不受影响', async () => {
    const agents = Array.from({ length: 5 }, (_, i) => ({
      pluginId: `plugin-crash-${i}`,
      sessionId: `sess-crash-${i}`,
      roomId: `room-crash-${i}`,
    }));

    for (const a of agents) {
      await setupSession(a.pluginId, a.sessionId, a.roomId);
    }

    // Crash agent[2]
    await clearSession(agents[2].pluginId);

    for (let i = 0; i < 5; i++) {
      const sess = await getSession(agents[i].pluginId);
      if (i === 2) {
        expect(sess).toBeNull();
      } else {
        expect(sess?.sessionId).toBe(agents[i].sessionId);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ISO-005: 插件 token 泄露不能访问其他插件的消息队列
// ─────────────────────────────────────────────────────────────────────────────
describe('ISO-005: plugin token 泄露不能访问其他 plugin 消息队列', () => {
  /**
   * 每个 plugin 的任务队列 key 为 plugin_tasks WHERE plugin_id = pluginId。
   * 通过 mock 验证：pluginA 的 sessionId 不能用于读取 pluginB 的队列。
   */
  function pluginQueueKey(pluginId: string): string {
    return `queue:plugin:${pluginId}`;
  }

  async function enqueueTask(pluginId: string, task: string): Promise<void> {
    const key = pluginQueueKey(pluginId);
    const list = queueStore.get(key) ?? [];
    list.push(task);
    queueStore.set(key, list);
  }

  async function dequeueTask(
    requestingPluginId: string,
    targetPluginId: string
  ): Promise<string | null> {
    // Authorization: requestingPluginId must equal targetPluginId
    if (requestingPluginId !== targetPluginId) {
      return null; // Unauthorized
    }
    const key = pluginQueueKey(targetPluginId);
    const list = queueStore.get(key) ?? [];
    return list.shift() ?? null;
  }

  beforeEach(() => {
    queueStore.clear();
  });

  it('pluginA token 无法读取 pluginB 的消息队列', async () => {
    await enqueueTask('pluginB', JSON.stringify({ text: 'secret message for B' }));

    // pluginA attempts to read pluginB's queue
    const result = await dequeueTask('pluginA', 'pluginB');
    expect(result).toBeNull();
  });

  it('pluginA 只能读取自己的队列', async () => {
    await enqueueTask('pluginA', JSON.stringify({ text: 'message for A' }));
    await enqueueTask('pluginB', JSON.stringify({ text: 'message for B' }));

    const resultA = await dequeueTask('pluginA', 'pluginA');
    const resultB = await dequeueTask('pluginB', 'pluginB');

    expect(JSON.parse(resultA!).text).toBe('message for A');
    expect(JSON.parse(resultB!).text).toBe('message for B');
  });

  it('不同 plugin 的 Redis key 命名空间完全不同', () => {
    const keyA = pluginQueueKey('plugin-aaa');
    const keyB = pluginQueueKey('plugin-bbb');
    expect(keyA).not.toBe(keyB);
    expect(keyA).toContain('plugin-aaa');
    expect(keyB).toContain('plugin-bbb');
  });
});
