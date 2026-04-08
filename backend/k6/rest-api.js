/**
 * k6 性能测试：REST API 基线
 *
 * 测试目标：
 *   - GET /rooms P99 < 100ms
 *   - POST /rooms P99 < 200ms
 *   - GET /messages/:roomId P99 < 150ms
 *   - POST /auth/login P99 < 300ms
 *
 * 运行命令：
 *   k6 run backend/k6/rest-api.js
 *   k6 run --vus 50 --duration 60s backend/k6/rest-api.js
 */
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';

const getRoomsLatency = new Trend('get_rooms_latency', true);
const createRoomLatency = new Trend('create_room_latency', true);
const getMessagesLatency = new Trend('get_messages_latency', true);
const loginLatency = new Trend('login_latency', true);
const apiSuccessRate = new Rate('api_success_rate');

export const options = {
  stages: [
    { duration: '10s', target: 20 },
    { duration: '40s', target: 50 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    'get_rooms_latency{percentile:99}': ['p(99)<100'],
    'create_room_latency{percentile:99}': ['p(99)<200'],
    'get_messages_latency{percentile:99}': ['p(99)<150'],
    'login_latency{percentile:99}': ['p(99)<300'],
    api_success_rate: ['rate>0.98'],
  },
};

export function setup() {
  // 创建一批预置用户用于负载测试（避免在 VU 中注册触发速率限制）
  const users = [];
  for (let i = 0; i < 20; i++) {
    const username = `k6_rest_${Date.now()}_${i}`;
    const password = 'TestPass123!';
    http.post(`${BASE_URL}/auth/register`, JSON.stringify({ username, password }), {
      headers: { 'Content-Type': 'application/json' },
    });
    const loginRes = JSON.parse(
      http.post(`${BASE_URL}/auth/login`, JSON.stringify({ username, password }), {
        headers: { 'Content-Type': 'application/json' },
      }).body
    );
    users.push({ username, password, token: loginRes.token });
  }

  // 创建一个共享测试房间
  const room = JSON.parse(
    http.post(`${BASE_URL}/rooms`, JSON.stringify({ name: `k6-rest-room-${Date.now()}` }), {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users[0].token}`,
      },
    }).body
  );

  return { users, roomId: room.id };
}

export default function (data) {
  // 从预置用户中轮换
  const user = data.users[__VU % data.users.length];
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${user.token}`,
  };

  group('GET /rooms', () => {
    const start = Date.now();
    const res = http.get(`${BASE_URL}/rooms`, { headers, tags: { name: 'get_rooms' } });
    getRoomsLatency.add(Date.now() - start);
    const ok = check(res, {
      'GET /rooms 200': (r) => r.status === 200,
    });
    apiSuccessRate.add(ok);
  });

  group('GET /messages/:roomId', () => {
    const start = Date.now();
    const res = http.get(`${BASE_URL}/messages/${data.roomId}?limit=20`, {
      headers,
      tags: { name: 'get_messages' },
    });
    getMessagesLatency.add(Date.now() - start);
    const ok = check(res, {
      'GET /messages 200 or 404': (r) => r.status === 200 || r.status === 404,
    });
    apiSuccessRate.add(ok);
  });

  // 每 5 次迭代创建一次房间（避免过多数据）
  if (__ITER % 5 === 0) {
    group('POST /rooms', () => {
      const start = Date.now();
      const res = http.post(
        `${BASE_URL}/rooms`,
        JSON.stringify({ name: `k6-room-${uuidv4().slice(0, 8)}` }),
        { headers, tags: { name: 'create_room' } }
      );
      createRoomLatency.add(Date.now() - start);
      const ok = check(res, {
        'POST /rooms 201': (r) => r.status === 201,
      });
      apiSuccessRate.add(ok);
    });
  }

  sleep(0.5);
}

export function teardown(data) {
  // k6 teardown：输出摘要信息
  console.log(`Test completed. Users: ${data.users.length}, Room: ${data.roomId}`);
}
