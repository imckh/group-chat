import { v4 as uuidv4 } from 'uuid';
import type { GroupChatChannelConfig, PollResponse } from './types';

export class PollHttpError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(`HTTP ${statusCode}: ${message}`);
  }
}

// 单次长轮询
// 客户端超时 = 服务端 timeout + 5s，避免双重超时竞争
export async function pollOnce(
  config: GroupChatChannelConfig,
  sessionId: string,
  cursor: string,
): Promise<PollResponse> {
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
        nonce: uuidv4(),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new PollHttpError(res.status, await res.text());
    }

    return (await res.json()) as PollResponse;
  } finally {
    clearTimeout(timer);
  }
}
