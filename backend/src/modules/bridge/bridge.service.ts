import { PrismaClient } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { getRedis } from '../../config/redis';
import { REDIS_CHANNEL } from '../../config/redis-channels';
import { resolveTargetPlugins } from '../../core/message-router';
import { checkAndUpdateLoopCounter } from '../../core/loop-prevention';
import type {
  PollMessage,
  PollResponse,
  RegisterInput,
  ReplyInput,
  StreamInput,
} from './bridge.schema';

const prisma = new PrismaClient();

const REPLAY_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const NONCE_TTL_SECONDS = 300; // 5 minutes — M5: TTL aligned to replay window
const POLL_SLEEP_MS = 500;

export async function validateReplay(timestamp: number, nonce: string): Promise<void> {
  const now = Date.now();
  if (Math.abs(now - timestamp) > REPLAY_WINDOW_MS) {
    const err = new Error('Timestamp out of window') as Error & { code: string };
    err.code = 'REPLAY_TIMESTAMP';
    throw err;
  }

  const redis = getRedis();
  const key = `bridge:nonce:${nonce}`;
  // SET NX: atomic check-and-set, prevents TOCTOU race
  const set = await redis.set(key, '1', 'EX', NONCE_TTL_SECONDS, 'NX');
  if (set === null) {
    const err = new Error('Nonce already used') as Error & { code: string };
    err.code = 'REPLAY_NONCE';
    throw err;
  }
}

export async function registerPlugin(
  input: RegisterInput,
  tokenHash: string
): Promise<{ sessionId: string }> {
  const existing = await prisma.pluginRegistration.findUnique({
    where: { pluginId: input.pluginId },
  });

  // 仅当 token 不匹配时才拒绝（防止其他客户端抢占）
  // 同一 token 重新注册（如 gateway 重启）允许强制刷新 session
  if (existing && existing.isActive && existing.tokenHash !== tokenHash) {
    const err = new Error('插件已注册活跃会话') as Error & { code: string };
    err.code = 'ALREADY_REGISTERED';
    throw err;
  }

  await prisma.pluginRegistration.upsert({
    where: { pluginId: input.pluginId },
    update: {
      tokenHash,
      isActive: true,
      lastSeenAt: new Date(),
      ...(input.displayName !== undefined && { displayName: input.displayName }),
    },
    create: {
      pluginId: input.pluginId,
      userId: input.userId ?? '',
      tokenHash,
      isActive: true,
      displayName: input.displayName ?? null,
    },
  });

  const sessionId = uuidv4();
  const redis = getRedis();
  await redis.hset(`plugin:session:${input.pluginId}`, {
    sessionId,
    roomId: input.roomId,
    registeredAt: Date.now().toString(),
  });

  return { sessionId };
}

export async function pollMessages(
  pluginId: string,
  sessionId: string,
  timeoutSeconds: number,
  signal: AbortSignal
): Promise<PollResponse> {
  const deadline = Date.now() + timeoutSeconds * 1000;

  const redis = getRedis();
  const session = await redis.hgetall(`plugin:session:${pluginId}`);
  if (!session || session.sessionId !== sessionId) {
    const err = new Error('会话无效') as Error & { code: string };
    err.code = 'INVALID_SESSION';
    throw err;
  }

  const registration = await prisma.pluginRegistration.update({
    where: { pluginId },
    data: { lastSeenAt: new Date() },
  });

  if (!registration.isActive) {
    return { messages: [], cursor: generateCursor(), pluginBanned: true };
  }

  while (!signal.aborted && Date.now() < deadline) {
    // Atomic dequeue: FOR UPDATE SKIP LOCKED prevents double-processing
    const tasks = await prisma.$queryRaw<
      Array<{
        id: string;
        roomId: string;
        messageId: string;
        pluginId: string;
        payload: unknown;
        createdAt: Date;
      }>
    >`
      UPDATE "PluginTask" SET status = 'processing', "updatedAt" = NOW()
      WHERE id IN (
        SELECT id FROM "PluginTask"
        WHERE "pluginId" = ${pluginId} AND status = 'pending'
        ORDER BY "createdAt" ASC
        LIMIT 10
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, "roomId", "messageId", "pluginId", payload, "createdAt"
    `;

    if (tasks.length > 0) {
      const messages: PollMessage[] = tasks.map((t) => {
        const payload = t.payload as {
          text?: string;
          senderName?: string;
          senderId?: string;
          mentions?: unknown[];
        } | null;
        return {
          messageId: t.messageId,
          groupId: t.roomId,
          senderName: payload?.senderName ?? '',
          senderId: payload?.senderId ?? '',
          text: payload?.text ?? '',
          timestamp: t.createdAt.getTime(),
          mentions: (payload?.mentions as PollMessage['mentions']) ?? [],
        };
      });
      return { messages, cursor: generateCursor() };
    }

    await sleep(POLL_SLEEP_MS);
  }

  return { messages: [], cursor: generateCursor() };
}

export async function handleReply(input: ReplyInput): Promise<{ broadcastedAt: number }> {
  // Check idempotency — unique constraint on idempotencyKey
  const existing = await prisma.pluginTask.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
  });

  if (existing && existing.status === 'completed') {
    const err = new Error('该消息已回复') as Error & { code: string };
    err.code = 'DUPLICATE_REPLY';
    throw err;
  }

  // 查询 Agent 显示名称
  const registration = await prisma.pluginRegistration.findUnique({
    where: { pluginId: input.pluginId },
    select: { displayName: true },
  });
  const agentName = registration?.displayName ?? 'User Agent';

  const mentions = input.mentions ?? [];

  const message = await prisma.message.create({
    data: {
      roomId: input.groupId,
      senderId: null, // agent 消息不关联 User 表
      senderType: 'user_agent',
      senderName: agentName,
      content: input.replyText,
      mentions: JSON.parse(JSON.stringify(mentions)),
    },
  });

  if (existing) {
    await prisma.pluginTask.update({
      where: { id: existing.id },
      data: { status: 'completed', updatedAt: new Date() },
    });
  }

  const broadcastedAt = Date.now();

  // M4: PUBLISH to Redis so all server instances broadcast via WebSocket
  const redis = getRedis();
  await redis.publish(
    REDIS_CHANNEL.ROOM_MESSAGE(input.groupId),
    JSON.stringify({
      type: 'agent_stream_done',
      roomId: input.groupId,
      messageId: input.pluginId, // matches tempMessageId used in agent_thinking
      dbMessageId: message.id, // actual DB message id for reference
      agentId: input.pluginId,
      agentName,
      fullContent: input.replyText,
      mentions,
      timestamp: broadcastedAt,
    })
  );

  // 如果 Agent 回复中包含 @mention，路由给被 mention 的其他 Agent
  if (mentions.length > 0) {
    const { blocked } = await checkAndUpdateLoopCounter(input.groupId, true);
    if (!blocked) {
      const targetPluginIds = await resolveTargetPlugins(input.groupId, mentions);
      // 过滤掉自己，避免 Agent 自我触发
      const otherPlugins = targetPluginIds.filter((id) => id !== input.pluginId);
      if (otherPlugins.length > 0) {
        const tasks = otherPlugins.map((pluginId) =>
          prisma.pluginTask.create({
            data: {
              id: uuidv4(),
              roomId: input.groupId,
              messageId: message.id,
              pluginId,
              payload: JSON.parse(
                JSON.stringify({
                  text: input.replyText,
                  senderName: agentName,
                  senderId: input.pluginId,
                  mentions,
                })
              ),
              status: 'pending',
            },
          })
        );
        const results = await Promise.allSettled(tasks);
        for (const result of results) {
          if (result.status === 'rejected') {
            process.stderr.write(`Failed to create PluginTask for A2A mention: ${result.reason}\n`);
          }
        }
        // 通知前端被 mention 的 Agent 正在思考
        for (const pluginId of otherPlugins) {
          await redis.publish(
            REDIS_CHANNEL.ROOM_STREAM(input.groupId),
            JSON.stringify({
              type: 'agent_thinking',
              agentId: pluginId,
              agentName: 'User Agent',
              agentType: 'user_agent',
              roomId: input.groupId,
            })
          );
        }
      }
    }
  }

  return { broadcastedAt };
}

export async function handleStream(input: StreamInput): Promise<void> {
  const redis = getRedis();

  // 查询 Agent 显示名称（仅 start/end 需要）
  let agentName = 'User Agent';
  if (input.action === 'start' || input.action === 'end') {
    const registration = await prisma.pluginRegistration.findUnique({
      where: { pluginId: input.pluginId },
      select: { displayName: true },
    });
    agentName = registration?.displayName ?? 'User Agent';
  }

  if (input.action === 'start') {
    await redis.publish(
      REDIS_CHANNEL.ROOM_STREAM(input.groupId),
      JSON.stringify({
        type: 'agent_thinking',
        roomId: input.groupId,
        agentId: input.pluginId,
        agentName,
        agentType: 'user_agent',
        tempMessageId: input.messageId ?? input.pluginId,
      })
    );
  } else if (input.action === 'chunk' && input.chunk) {
    await redis.publish(
      REDIS_CHANNEL.ROOM_STREAM(input.groupId),
      JSON.stringify({
        type: 'agent_stream_chunk',
        roomId: input.groupId,
        messageId: input.messageId,
        agentId: input.pluginId,
        chunk: input.chunk,
        isFirst: false,
      })
    );
  } else if (input.action === 'end') {
    await redis.publish(
      REDIS_CHANNEL.ROOM_STREAM(input.groupId),
      JSON.stringify({
        type: 'agent_stream_done',
        roomId: input.groupId,
        messageId: input.messageId,
        agentId: input.pluginId,
        agentName,
        fullContent: '',
        timestamp: Date.now(),
      })
    );
  } else if (input.action === 'error') {
    await redis.publish(
      REDIS_CHANNEL.ROOM_STREAM(input.groupId),
      JSON.stringify({
        type: 'agent_stream_error',
        roomId: input.groupId,
        messageId: input.messageId,
        agentId: input.pluginId,
        errorCode: 'AGENT_ERROR',
        errorMessage: 'Agent encountered an error',
      })
    );
  }
}

function generateCursor(): string {
  return Buffer.from(`${Date.now()}-${uuidv4()}`).toString('base64');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
