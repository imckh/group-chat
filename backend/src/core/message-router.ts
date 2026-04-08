import { PrismaClient } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { getRedis } from '../config/redis';
import { wsBroadcaster } from './ws-broadcaster';
import { eventBus } from './event-bus';
import { REDIS_CHANNEL } from '../config/redis-channels';

const prisma = new PrismaClient();

interface Mention {
  type: 'user' | 'agent';
  id: string;
  name: string;
}

interface IncomingMessage {
  messageId: string;
  roomId: string;
  senderId: string;
  senderName: string;
  content: string;
  mentions: Mention[];
  clientMsgId?: string;
}

export async function routeMessage(msg: IncomingMessage): Promise<void> {
  // Publish human message to Redis so all server instances broadcast via WebSocket
  const redis = getRedis();
  await redis.publish(
    REDIS_CHANNEL.ROOM_MESSAGE(msg.roomId),
    JSON.stringify({
      type: 'new_human_message',
      messageId: msg.messageId,
      clientMsgId: msg.clientMsgId,
      roomId: msg.roomId,
      senderId: msg.senderId,
      senderName: msg.senderName,
      content: msg.content,
      mentions: msg.mentions,
      timestamp: Date.now(),
    })
  );

  // Determine target plugins
  const targetPluginIds = await resolveTargetPlugins(msg.roomId, msg.mentions);

  // Enqueue task for each target plugin
  const tasks = targetPluginIds.map((pluginId) =>
    prisma.pluginTask.create({
      data: {
        id: uuidv4(),
        roomId: msg.roomId,
        messageId: msg.messageId,
        pluginId,
        payload: JSON.parse(
          JSON.stringify({
            text: msg.content,
            senderName: msg.senderName,
            senderId: msg.senderId,
            mentions: msg.mentions,
          })
        ),
        status: 'pending',
      },
    })
  );

  const results = await Promise.allSettled(tasks);
  for (const result of results) {
    if (result.status === 'rejected') {
      process.stderr.write(`Failed to create PluginTask: ${result.reason}\n`);
    }
  }

  // Notify WS clients that agents are thinking (via Redis so all server instances broadcast)
  for (const pluginId of targetPluginIds) {
    eventBus.emitAgentThinking(msg.roomId, pluginId, 'User Agent');
    await redis.publish(
      REDIS_CHANNEL.ROOM_STREAM(msg.roomId),
      JSON.stringify({
        type: 'agent_thinking',
        agentId: pluginId,
        agentName: 'User Agent',
        agentType: 'user_agent',
        roomId: msg.roomId,
      })
    );
  }
}

export async function resolveTargetPlugins(roomId: string, mentions: Mention[]): Promise<string[]> {
  const room = await prisma.room.findUnique({
    where: { id: roomId },
    select: { agentReadMode: true },
  });

  if (room?.agentReadMode === 'all') {
    // Route to all enabled plugins in this room
    const plugins = await prisma.roomPlugin.findMany({
      where: { roomId, isEnabled: true },
    });
    return plugins.map((p) => p.pluginId);
  }

  // mention_only (default): only route to @mentioned agents
  const agentMentions = mentions.filter((m) => m.type === 'agent');
  if (agentMentions.length > 0) {
    return agentMentions.map((m) => m.id);
  }

  // Fallback: broadcast to active plugins in Redis set
  const redis = getRedis();
  const roomKey = `ws:room:${roomId}:plugins`;
  const pluginIds = await redis.smembers(roomKey);
  return pluginIds;
}
