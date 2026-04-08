/**
 * 性能测试：WebSocket 广播延迟
 *
 * 目标：
 *   - 50 并发 WS 连接稳定运行 60s
 *   - 消息广播 P99 < 100ms
 *   - 端到端延迟 P95 < 2000ms
 *
 * 运行：
 *   k6 run tests/performance/ws-broadcast.js
 *   k6 run --env TOKEN=<jwt> tests/performance/ws-broadcast.js
 *
 * 前提：
 *   - 后端运行在 localhost:8080
 *   - 已有测试用户（TOKEN 可通过 setup.js 获取）
 */
import ws from 'k6/ws';
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Counter, Rate } from 'k6/metrics';

// ── 自定义指标 ────────────────────────────────────────────────────────────────
const msgLatency = new Trend('ws_message_latency_ms', true);
const msgReceived = new Counter('ws_messages_received');
const connectErrors = new Counter('ws_connect_errors');
const connectSuccess = new Rate('ws_connect_success_rate');

// ── 测试配置 ──────────────────────────────────────────────────────────────────
export const options = {
  scenarios: {
    // 场景 1：50 并发 WS 连接
    ws_concurrent: {
      executor: 'constant-vus',
      vus: 50,
      duration: '60s',
      gracefulStop: '10s',
    },
  },
  thresholds: {
    // P99 广播延迟 < 100ms
    ws_message_latency_ms: ['p(99)<100'],
    // P95 端到端 < 2000ms
    ws_message_latency_ms: ['p(95)<2000'],
    // WS 连接成功率 > 95%
    ws_connect_success_rate: ['rate>0.95'],
    // HTTP 请求错误率 < 1%
    http_req_failed: ['rate<0.01'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const WS_URL = __ENV.WS_URL || 'ws://localhost:8080';

// ── Setup：登录获取 token ─────────────────────────────────────────────────────
export function setup() {
  const suffix = Date.now();

  // 注册测试用户
  const regRes = http.post(
    `${BASE_URL}/auth/register`,
    JSON.stringify({
      username: `perf_ws_${suffix}`,
      password: 'PerfTest123!',
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  // 登录获取 token
  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({
      username: `perf_ws_${suffix}`,
      password: 'PerfTest123!',
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  if (loginRes.status !== 200) {
    console.error(`Setup login failed: ${loginRes.status} ${loginRes.body}`);
    return { token: null, roomId: null };
  }

  const loginData = loginRes.json();
  const token = loginData.token;

  // 创建测试房间
  const roomRes = http.post(
    `${BASE_URL}/rooms`,
    JSON.stringify({
      name: `perf-room-${suffix}`,
      description: '性能测试房间',
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    }
  );

  const roomData = roomRes.json();
  return { token, roomId: roomData.id };
}

// ── 主测试逻辑 ────────────────────────────────────────────────────────────────
export default function (data) {
  if (!data.token || !data.roomId) {
    connectErrors.add(1);
    return;
  }

  const wsUrl = `${WS_URL}/ws?token=${data.token}`;
  let sendTimestamp = 0;

  const res = ws.connect(wsUrl, {}, (socket) => {
    socket.on('open', () => {
      connectSuccess.add(1);

      // 加入房间
      socket.send(JSON.stringify({ type: 'join_room', roomId: data.roomId }));

      // 每 5 秒发一条消息，监测广播延迟
      socket.setInterval(() => {
        sendTimestamp = Date.now();
        socket.send(
          JSON.stringify({
            type: 'send_message',
            roomId: data.roomId,
            content: `perf-msg-${sendTimestamp}`,
            mentions: [],
            clientMsgId: `${__VU}-${__ITER}-${Date.now()}`,
            timestamp: sendTimestamp,
          })
        );
      }, 5000);
    });

    socket.on('message', (data) => {
      try {
        const msg = JSON.parse(data);
        if (
          msg.type === 'new_human_message' ||
          msg.type === 'human_message' ||
          msg.type === 'message_created'
        ) {
          const now = Date.now();
          if (sendTimestamp > 0) {
            const latency = now - sendTimestamp;
            msgLatency.add(latency);
            sendTimestamp = 0;
          }
          msgReceived.add(1);
        }
      } catch (e) {
        // ignore parse errors
      }
    });

    socket.on('error', (e) => {
      connectErrors.add(1);
      connectSuccess.add(0);
    });

    // 每个 VU 运行 55s 后关闭
    socket.setTimeout(() => {
      socket.close();
    }, 55000);
  });

  check(res, {
    'WS status 101': (r) => r && r.status === 101,
  });
}
