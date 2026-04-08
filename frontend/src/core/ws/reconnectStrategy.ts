/**
 * 指数退避 + 30% 抖动重连策略
 * base * 2^attempt，最大 30s，抖动 ±30%
 */
export function calcBackoffDelay(attempt: number): number {
  const base = Math.min(1000 * Math.pow(2, attempt), 30_000);
  const jitter = base * 0.3 * (Math.random() * 2 - 1);
  return Math.max(0, Math.round(base + jitter));
}

export type CloseCode = number;

export function shouldReconnect(code: CloseCode): boolean {
  // 正常关闭或服务端主动踢出：不重连
  if (code === 1000 || code === 1001 || code === 4003) return false;
  return true;
}

export function shouldRefreshToken(code: CloseCode): boolean {
  return code === 4001;
}
