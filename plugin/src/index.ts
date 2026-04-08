import { v4 as uuidv4 } from 'uuid';
import { createChannel, GroupChatChannel } from './channel';
export { createChannel, GroupChatChannel };
export type { GroupChatChannelConfig, IChannel, IAgentBus, AgentMessage, AgentReply } from './types';
import { pollOnce, PollHttpError } from './poll';
import type { GroupChatChannelConfig, PlatformMessage } from './types';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// OpenClaw Channel Plugin — 完整 channel 对象，符合 ChannelPlugin API
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const groupchatChannel: any = {
  id: 'groupchat',

  meta: {
    label: 'GroupChat',
    selectionLabel: 'GroupChat',
    order: 80,
  },

  capabilities: {
    chatTypes: ['group'] as const,
    media: false,
    reactions: false,
    threads: false,
    polls: false,
    nativeCommands: false,
    blockStreaming: false,
  },

  config: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    listAccountIds(cfg: any): string[] {
      const gcCfg = cfg?.channels?.groupchat;
      if (!gcCfg) return [];
      // 返回所有非 groupPolicy 的键（即账号配置，如 myAgent）
      return Object.keys(gcCfg).filter(
        (k) => k !== 'groupPolicy' && typeof gcCfg[k] === 'object',
      );
    },

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolveAccount(cfg: any, accountId: string): any {
      const accountCfg = cfg?.channels?.groupchat?.[accountId];
      if (!accountCfg) return null;
      return {
        accountId,
        enabled: accountCfg.enabled !== false,
        config: accountCfg,
      };
    },

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    defaultAccountId(cfg: any): string | null {
      const ids = groupchatChannel.config.listAccountIds(cfg);
      return ids[0] ?? null;
    },

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    isConfigured(account: any): boolean {
      const c = account?.config;
      return !!(c?.token && c?.serverUrl && c?.pluginId && c?.roomId);
    },
  },

  gateway: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async startAccount(ctx: any): Promise<void> {
      const { accountId, account, cfg, abortSignal, log, channelRuntime } = ctx;
      const channelConfig: GroupChatChannelConfig = account.config;

      log?.info?.(`[groupchat:${accountId}] starting, serverUrl=${channelConfig.serverUrl}`);

      if (!channelRuntime) {
        log?.warn?.('[groupchat] channelRuntime not available — cannot dispatch to agent');
        return;
      }

      // 1. 向后端注册，获取 sessionId
      let sessionId: string;
      try {
        const res = await fetch(
          new URL('/bridge/register', channelConfig.serverUrl).toString(),
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${channelConfig.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              pluginId: channelConfig.pluginId,
              roomId: channelConfig.roomId,
              timestamp: Date.now(),
              nonce: uuidv4(),
            }),
          },
        );
        if (!res.ok) {
          const text = await res.text();
          log?.error?.(`[groupchat:${accountId}] register failed HTTP ${res.status}: ${text}`);
          return;
        }
        const data = await res.json() as { sessionId: string };
        sessionId = data.sessionId;
        log?.info?.(`[groupchat:${accountId}] registered, sessionId=${sessionId}`);
      } catch (err) {
        log?.error?.(`[groupchat:${accountId}] register error: ${(err as Error).message}`);
        return;
      }

      // 2. 轮询循环
      let cursor = '';
      let consecutiveErrors = 0;
      const maxRetries = channelConfig.maxRetries ?? 5;
      const baseDelay = channelConfig.retryBaseDelayMs ?? 1000;
      const processed = new Set<string>();

      while (!abortSignal.aborted) {
        try {
          const response = await pollOnce(channelConfig, sessionId, cursor);
          consecutiveErrors = 0;
          if (response.cursor) cursor = response.cursor;

          // 并发处理消息
          await Promise.allSettled(
            response.messages.map((msg: PlatformMessage) =>
              handleMessage(msg, channelConfig, accountId, cfg, channelRuntime, log, processed),
            ),
          );
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') continue;
          if (err instanceof PollHttpError && err.statusCode === 401) {
            log?.error?.(`[groupchat:${accountId}] Token 失效（401），停止 channel`);
            break;
          }

          consecutiveErrors++;
          if (consecutiveErrors > maxRetries) {
            log?.error?.(`[groupchat:${accountId}] 连续失败超限，停止 channel`);
            break;
          }

          const delay = Math.min(baseDelay * 2 ** (consecutiveErrors - 1), 30_000);
          await sleep(delay);
        }
      }

      log?.info?.(`[groupchat:${accountId}] stopped`);
    },
  },

  reload: { configPrefixes: ['channels.groupchat'] },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleMessage(
  msg: PlatformMessage,
  channelConfig: GroupChatChannelConfig,
  accountId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cfg: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  channelRuntime: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  log: any,
  processed: Set<string>,
): Promise<void> {
  if (processed.has(msg.messageId)) return;
  processed.add(msg.messageId);

  try {
    // 解析路由（使用 sessionKey 区分不同房间/用户的会话）
    const route = channelRuntime.routing.resolveAgentRoute({
      cfg,
      channel: 'groupchat',
      accountId,
      peer: {
        kind: 'group',
        id: `group:${msg.groupId}:${msg.senderId}`,
      },
    });

    const idempotencyKey = uuidv4();
    let replyText = '';

    // 通过 channelRuntime 调用 agent
    await channelRuntime.reply.dispatchReplyWithBufferedBlockDispatcher({
      ctx: {
        Body: msg.text,
        BodyForAgent: msg.text,
        RawBody: msg.text,
        CommandBody: msg.text,
        From: `groupchat:${msg.senderId}`,
        To: `groupchat:group:${msg.groupId}`,
        SessionKey: route.sessionKey,
        AccountId: accountId,
        ChatType: 'group',
        Provider: 'groupchat',
        Surface: 'groupchat',
        MessageSid: msg.messageId,
        Timestamp: msg.timestamp,
        ConversationLabel: msg.senderName || msg.senderId,
        SenderName: msg.senderName,
        SenderId: msg.senderId,
        GroupSubject: `group:${msg.groupId}`,
      },
      cfg,
      dispatcherOptions: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        deliver: async (payload: any) => {
          if (payload.text) {
            replyText += payload.text;
          }
        },
        onIdle: async () => {
          // 所有 block 都已 deliver，发送最终回复
          if (!replyText.trim()) return;
          try {
            const res = await fetch(
              new URL('/bridge/reply', channelConfig.serverUrl).toString(),
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${channelConfig.token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  messageId: msg.messageId,
                  groupId: msg.groupId,
                  replyText: replyText.trim().slice(0, 4096),
                  idempotencyKey,
                  pluginId: channelConfig.pluginId,
                  timestamp: Date.now(),
                  nonce: uuidv4(),
                }),
              },
            );
            if (res.ok || res.status === 409) {
              log?.info?.(`[groupchat] replied to ${msg.messageId}`);
            } else {
              log?.error?.(`[groupchat] reply failed HTTP ${res.status}`);
            }
          } catch (err) {
            log?.error?.(`[groupchat] reply error: ${(err as Error).message}`);
          }
        },
      },
    });
  } catch (err) {
    log?.error?.(`[groupchat] handleMessage error for ${msg.messageId}: ${(err as Error).message}`);
  }
}

// OpenClaw plugin entry point
const plugin = {
  id: 'groupchat-openclaw-channel',
  name: 'GroupChat Channel',
  description: 'Group chat platform channel via Bridge HTTP long-polling',

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register(api: any) {
    api.registerChannel({ plugin: groupchatChannel });
  },
};

export default plugin;
