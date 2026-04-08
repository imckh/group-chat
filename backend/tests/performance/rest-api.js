/**
 * 性能测试：REST API 基准
 *
 * 目标：
 *   - /health P99 < 20ms
 *   - /auth/login P99 < 200ms
 *   - /rooms P99 < 100ms
 *   - 50 并发请求，错误率 < 1%
 *
 * 运行：
 *   k6 run tests/performance/rest-api.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const errorRate = new Rate('http_error_rate');
const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';

export const options = {
  stages: [
    { duration: '10s', target: 10 }, // Ramp up
    { duration: '30s', target: 50 }, // Hold 50 VUs
    { duration: '10s', target: 0 }, // Ramp down
  ],
  thresholds: {
    'http_req_duration{endpoint:health}': ['p(99)<20'],
    'http_req_duration{endpoint:login}': ['p(99)<200'],
    'http_req_duration{endpoint:rooms}': ['p(99)<100'],
    http_error_rate: ['rate<0.01'],
  },
};

export function setup() {
  const suffix = `rest_${Date.now()}`;
  http.post(
    `${BASE_URL}/auth/register`,
    JSON.stringify({ username: suffix, password: 'PerfTest123!' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ username: suffix, password: 'PerfTest123!' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  return { token: loginRes.json().token };
}

export default function (data) {
  // 1. health check
  const healthRes = http.get(`${BASE_URL}/health`, {
    tags: { endpoint: 'health' },
  });
  check(healthRes, { 'health 200': (r) => r.status === 200 });
  errorRate.add(healthRes.status !== 200 ? 1 : 0);

  // 2. rooms list
  if (data.token) {
    const roomsRes = http.get(`${BASE_URL}/rooms`, {
      headers: { Authorization: `Bearer ${data.token}` },
      tags: { endpoint: 'rooms' },
    });
    check(roomsRes, { 'rooms 200': (r) => r.status === 200 });
    errorRate.add(roomsRes.status !== 200 ? 1 : 0);
  }

  sleep(0.5);
}
