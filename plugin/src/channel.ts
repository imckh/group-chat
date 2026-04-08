import { v4 as uuidv4 } from 'uuid';
import type {
  IChannel,
  IAgentBus,
  GroupChatChannelConfig,
  PlatformMessage,
  RegisterPayload,
  RegisterResponse,
} from './types';
import { pollOnce, PollHttpError } from './poll';
import { platformMessageToAgentMessage, truncateReply } from './transform';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class GroupChatChannel implements IChannel {
  private bus: IAgentBus | null = null;
  private running = false;
  private cursor = '';
  private sessionId = '';
  private readonly processed = new Set<string>(); // 幂等去重

  constructor(private readonly config: GroupChatChannelConfig) {}

  register(bus: IAgentBus): void {
    this.bus = bus;
  }

  async start(): Promise<void> {
    if (!this.bus) throw new Error('call register() before start()');
    this.sessionId = await this.registerWithPlatform();
    this.running = true;
    await this.pollLoop();
  }

  async stop(): Promise<void> {
    this.running = false;
  }

  // 向平台注册，获取 sessionId
  private async registerWithPlatform(): Promise<string> {
    const payload: RegisterPayload = {
      pluginId: this.config.pluginId,
      roomId: this.config.roomId,
      timestamp: Date.now(),
      nonce: uuidv4(),
    };

    const res = await fetch(new URL('/bridge/register', this.config.serverUrl).toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new Error(`[groupchat] 注册失败 HTTP ${res.status}: ${await res.text()}`);
    }

    const data = (await res.json()) as RegisterResponse;
    return data.sessionId;
  }

  private async pollLoop(): Promise<void> {
    let consecutiveErrors = 0;
    const maxRetries = this.config.maxRetries ?? 5;
    const baseDelay = this.config.retryBaseDelayMs ?? 1000;

    while (this.running) {
      try {
        const response = await pollOnce(this.config, this.sessionId, this.cursor);
        consecutiveErrors = 0;

        // 超时返回空消息时仍需更新 cursor
        if (response.cursor) this.cursor = response.cursor;

        // 并发处理同批消息，错误隔离（不用 Promise.all，单条失败不影响其他）
        await Promise.allSettled(
          response.messages.map((msg) => this.handleMessage(msg)),
        );
      } catch (err) {
        // AbortError = 客户端超时，不计入错误，直接继续
        if (err instanceof DOMException && err.name === 'AbortError') continue;

        // HTTP 401：Token 失效，停止 channel
        if (err instanceof PollHttpError && err.statusCode === 401) {
          console.error('[groupchat] Token 失效（401），停止 channel');
          this.running = false;
          break;
        }

        consecutiveErrors++;
        if (consecutiveErrors > maxRetries) {
          console.error('[groupchat] 连续失败超限，停止 channel');
          this.running = false;
          break;
        }

        // 指数退避，最大 30s
        const delay = Math.min(baseDelay * 2 ** (consecutiveErrors - 1), 30_000);
        await sleep(delay);
      }
    }
  }

  private async handleMessage(msg: PlatformMessage): Promise<void> {
    // 幂等去重：同一批次或跨批次重复消息直接丢弃
    if (this.processed.has(msg.messageId)) return;
    this.processed.add(msg.messageId);

    try {
      const agentMsg = platformMessageToAgentMessage(msg);
      const reply = await this.bus!.sendAndReceive(agentMsg);
      const replyText = truncateReply(reply.content.trim()) || '[Agent 无回复]';

      await this.sendReply({
        messageId: msg.messageId,
        groupId: msg.groupId,
        replyText,
        idempotencyKey: uuidv4(),
        pluginId: this.config.pluginId,
      });
    } catch (err) {
      // 单条消息失败不中断循环
      console.error(`[groupchat] 处理消息 ${msg.messageId} 失败，跳过:`, err);
    }
  }

  private async sendReply(
    payload: Omit<import('./types').ReplyPayload, 'timestamp' | 'nonce'>,
    maxAttempts = 3,
  ): Promise<void> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const res = await fetch(new URL('/bridge/reply', this.config.serverUrl).toString(), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...payload,
          timestamp: Date.now(),
          nonce: uuidv4(), // 每次 reply 使用新 nonce 防重放
        }),
      });

      if (res.ok) return;
      // 409 = idempotencyKey 重复，服务端已处理，视为成功
      if (res.status === 409) return;

      if (attempt < maxAttempts) await sleep(1000 * attempt);
    }

    console.error(`[groupchat] reply 发送失败，消息 ${payload.messageId}`);
  }
}

export function createChannel(config: GroupChatChannelConfig): IChannel {
  return new GroupChatChannel(config);
}
