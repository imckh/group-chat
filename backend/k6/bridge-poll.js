/**
 * k6 性能测试：Bridge /poll/v2 延迟
 *
 * 目标：P99 响应延迟 < 50ms（timeout=0 场景，立即返回空队列）
 *
 * 运行前提：
 *   - 后端已启动：http://localhost:8080
 *   - PostgreSQL + Redis 已通过 docker compose 启动
 *   - 已完成 setup（注册用户 + 创建房间 + Bridge register）
 *
 * 运行命令：
 *   k6 run backend/k6/bridge-poll.js
 *
 * 参数：
 *   k6 run --vus 20 --duration 30s backend/k6/bridge-poll.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';

// 自定义指标
const pollLatency = new Trend('bridge_poll_latency', true);
const pollErrors = new Counter('bridge_poll_errors');
const pollSuccessRate = new Rate('bridge_poll_success_rate');

export const options = {
  stages: [
    { duration: '10s', target: 10 }, // ramp up
    { duration: '30s', target: 20 }, // sustain
    { duration: '10s', target: 0 }, // ramp down
  ],
  thresholds: {
    // P99 < 50ms
    'bridge_poll_latency{percentile:99}': ['p(99)<50'],
    // P95 < 30ms
    'bridge_poll_latency{percentile:95}': ['p(95)<30'],
    // 成功率 > 95%
    bridge_poll_success_rate: ['rate>0.95'],
  },
};

// setup: 注册用户 + 创建房间 + 注册 Bridge plugin
export function setup() {
  const username = `k6_poll_${Date.now()}`;
  const password = 'TestPass123!';

  // 注册
  const regRes = http.post(`${BASE_URL}/auth/register`, JSON.stringify({ username, password }), {
    headers: { 'Content-Type': 'application/json' },
  });
  if (regRes.status !== 201) {
    console.error(`Registration failed: ${regRes.status} ${regRes.body}`);
  }

  // 登录
  const loginRes = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ username, password }), {
    headers: { 'Content-Type': 'application/json' },
  });
  const loginData = JSON.parse(loginRes.body);
  const token = loginData.token;

  // 创建房间
  const roomRes = http.post(
    `${BASE_URL}/rooms`,
    JSON.stringify({ name: `k6-poll-room-${Date.now()}`, description: 'k6 测试房间' }),
    { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }
  );
  const room = JSON.parse(roomRes.body);

  // Bridge register
  const pluginId = uuidv4();
  const registerRes = http.post(
    `${BASE_URL}/bridge/register`,
    JSON.stringify({
      pluginId,
      roomId: room.id,
      timestamp: Date.now(),
      nonce: uuidv4(),
    }),
    { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }
  );
  const regData = JSON.parse(registerRes.body);

  return {
    token,
    pluginId,
    sessionId: regData.sessionId,
    roomId: room.id,
  };
}

// 主测试逻辑：调用 poll/v2（timeout=0 立即返回）
export default function (data) {
  const { token, pluginId, sessionId } = data;

  const start = Date.now();
  const res = http.post(
    `${BASE_URL}/bridge/poll/v2`,
    JSON.stringify({
      pluginId,
      sessionId,
      cursor: '',
      timeout: 0, // 立即返回，不长轮询
      timestamp: Date.now(),
      nonce: uuidv4(),
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      tags: { name: 'bridge_poll_v2' },
    }
  );
  const elapsed = Date.now() - start;

  pollLatency.add(elapsed);

  const ok = check(res, {
    'status is 200': (r) => r.status === 200,
    'has messages field': (r) => {
      try {
        const body = JSON.parse(r.body);
        return Array.isArray(body.messages) || body.messages !== undefined;
      } catch {
        return false;
      }
    },
    'latency < 50ms': () => elapsed < 50,
  });

  if (!ok) {
    pollErrors.add(1);
    pollSuccessRate.add(false);
    console.error(`Poll failed: status=${res.status}, elapsed=${elapsed}ms`);
  } else {
    pollSuccessRate.add(true);
  }

  sleep(0.1);
}
