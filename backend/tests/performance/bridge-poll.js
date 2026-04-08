/**
 * 性能测试：Bridge /poll/v2 接口
 *
 * 目标：
 *   - Bridge /poll/v2 P99 响应时间 < 50ms（有消息时立即返回）
 *   - Bridge /reply P99 < 200ms
 *   - 20 个插件并发长轮询
 *
 * 运行：
 *   k6 run tests/performance/bridge-poll.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Counter, Rate } from 'k6/metrics';
import { randomUUID } from 'k6/crypto';

// ── 自定义指标 ────────────────────────────────────────────────────────────────
const pollLatencyWithMsg = new Trend('bridge_poll_latency_with_msg_ms', true);
const replyLatency = new Trend('bridge_reply_latency_ms', true);
const pollErrors = new Rate('bridge_poll_error_rate');
const replyErrors = new Rate('bridge_reply_error_rate');

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';

export const options = {
  scenarios: {
    // 场景 1：20 并发插件长轮询（2s timeout）
    bridge_poll_concurrent: {
      executor: 'constant-vus',
      vus: 20,
      duration: '60s',
    },
  },
  thresholds: {
    // Poll 有消息时应 < 50ms
    bridge_poll_latency_with_msg_ms: ['p(99)<50'],
    // Reply 应 < 200ms
    bridge_reply_latency_ms: ['p(99)<200'],
    bridge_poll_error_rate: ['rate<0.05'],
    bridge_reply_error_rate: ['rate<0.05'],
  },
};

export function setup() {
  const suffix = Date.now();

  // 注册 + 登录
  http.post(
    `${BASE_URL}/auth/register`,
    JSON.stringify({ username: `perf_bridge_${suffix}`, password: 'PerfTest123!' }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ username: `perf_bridge_${suffix}`, password: 'PerfTest123!' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const token = loginRes.json().token;

  // 创建房间
  const roomRes = http.post(
    `${BASE_URL}/rooms`,
    JSON.stringify({ name: `perf-bridge-${suffix}` }),
    { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }
  );
  const roomId = roomRes.json().id;

  return { token, roomId };
}

export default function (data) {
  if (!data.token || !data.roomId) return;

  const pluginId = randomUUID();
  const authHeader = { Authorization: `Bearer ${data.token}` };
  const now = () => Date.now();

  // Step 1: register plugin
  const regRes = http.post(
    `${BASE_URL}/bridge/register`,
    JSON.stringify({
      pluginId,
      roomId: data.roomId,
      timestamp: now(),
      nonce: randomUUID(),
    }),
    { headers: { 'Content-Type': 'application/json', ...authHeader } }
  );

  if (regRes.status !== 200) {
    // ALREADY_REGISTERED 也算 OK（409）
    if (regRes.status !== 409) {
      pollErrors.add(1);
      return;
    }
  }

  const regBody = regRes.json();
  const sessionId = regBody.sessionId;
  if (!sessionId) {
    pollErrors.add(1);
    return;
  }

  // Step 2: poll (short timeout=2s)
  const pollStart = now();
  const pollRes = http.post(
    `${BASE_URL}/bridge/poll/v2`,
    JSON.stringify({
      pluginId,
      sessionId,
      cursor: '',
      timeout: 2, // 2s 短轮询（避免 k6 等待过长）
      timestamp: now(),
      nonce: randomUUID(),
    }),
    {
      headers: { 'Content-Type': 'application/json', ...authHeader },
      timeout: '10s',
    }
  );
  const pollDuration = now() - pollStart;

  const pollOk = check(pollRes, {
    'poll status 200': (r) => r.status === 200,
    'poll returns messages array': (r) => {
      try {
        return Array.isArray(r.json().messages);
      } catch {
        return false;
      }
    },
  });

  pollErrors.add(!pollOk ? 1 : 0);

  if (pollOk) {
    const msgs = pollRes.json().messages ?? [];
    // 如果有消息，记录"有消息时"的响应时间
    if (msgs.length > 0) {
      pollLatencyWithMsg.add(pollDuration);

      // Step 3: reply to each message
      for (const msg of msgs.slice(0, 1)) {
        const replyStart = now();
        const replyRes = http.post(
          `${BASE_URL}/bridge/reply`,
          JSON.stringify({
            messageId: msg.messageId,
            groupId: msg.groupId,
            replyText: `perf-reply-${replyStart}`,
            idempotencyKey: randomUUID(),
            timestamp: now(),
            nonce: randomUUID(),
            pluginId,
          }),
          { headers: { 'Content-Type': 'application/json', ...authHeader }, timeout: '5s' }
        );
        const replyDuration = now() - replyStart;

        const replyOk = check(replyRes, {
          'reply status 200': (r) => r.status === 200,
          'reply success': (r) => {
            try {
              return r.json().success === true;
            } catch {
              return false;
            }
          },
        });

        replyErrors.add(!replyOk ? 1 : 0);
        if (replyOk) replyLatency.add(replyDuration);
      }
    }
  }

  sleep(1);
}
