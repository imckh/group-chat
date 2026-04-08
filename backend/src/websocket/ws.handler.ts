import { FastifyInstance, FastifyRequest } from 'fastify';
import { SocketStream } from '@fastify/websocket';
import { PrismaClient } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { registerConnection, unregisterConnection } from './ws.registry';
import { wsBroadcaster } from '../core/ws-broadcaster';
import { routeMessage } from '../core/message-router';

const prisma = new PrismaClient();

// M5: 64KB limit for WS messages
const WS_MAX_MESSAGE_BYTES = 64 * 1024;

interface WsMessage {
  type: string;
  roomId?: string;
  content?: string;
  mentions?: Array<{ type: 'user' | 'agent'; id: string; name: string }>;
  clientMsgId?: string;
  timestamp?: number;
}

interface JwtPayload {
  sub: string;
  username?: string;
  jti?: string;
}

export async function registerWsHandler(fastify: FastifyInstance): Promise<void> {
  fastify.get('/ws', { websocket: true }, (connection: SocketStream, req: FastifyRequest) => {
    const { socket } = connection;

    // M3: Verify JWT (proper verify, not just decode — checks signature + expiry)
    let userId: string;
    let username: string;
    try {
      const token = (req.query as Record<string, string>).token;
      if (!token) throw new Error('Missing token');

      // jwt.verify throws if invalid or expired
      const decoded = fastify.jwt.verify<JwtPayload>(token);
      if (!decoded.sub) throw new Error('Missing sub claim');

      userId = decoded.sub;
      username = decoded.username ?? decoded.sub;
    } catch {
      socket.close(4001, 'Unauthorized');
      return;
    }

    const connectionId = registerConnection(socket, userId, username);

    socket.on('message', async (raw: Buffer) => {
      // M5: Enforce 64KB limit at WebSocket layer
      if (raw.length > WS_MAX_MESSAGE_BYTES) {
        socket.send(
          JSON.stringify({ type: 'error', code: 'MESSAGE_TOO_LARGE', message: '消息超过64KB限制' })
        );
        return;
      }

      let msg: WsMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        socket.send(JSON.stringify({ type: 'error', code: 'INVALID_JSON' }));
        return;
      }

      switch (msg.type) {
        case 'subscribe_room': {
          if (!msg.roomId) break;
          // M4: Verify roomId exists before subscribing
          const room = await prisma.room.findUnique({
            where: { id: msg.roomId, isActive: true },
          });
          if (!room) {
            socket.send(
              JSON.stringify({ type: 'error', code: 'ROOM_NOT_FOUND', roomId: msg.roomId })
            );
            break;
          }
          wsBroadcaster.subscribeRoom(connectionId, msg.roomId);
          socket.send(JSON.stringify({ type: 'subscribed', roomId: msg.roomId }));
          // 广播 member_joined 给房间内其他成员
          wsBroadcaster.broadcastToRoom(msg.roomId, {
            type: 'member_joined',
            roomId: msg.roomId,
            userId,
            username,
          });
          break;
        }

        case 'send_message': {
          if (!msg.roomId || !msg.content) break;

          // M4: Always verify roomId on message send
          const room = await prisma.room.findUnique({
            where: { id: msg.roomId, isActive: true },
          });
          if (!room) {
            socket.send(
              JSON.stringify({ type: 'error', code: 'ROOM_NOT_FOUND', roomId: msg.roomId })
            );
            break;
          }

          // 发言模式限制
          if (room.speakMode === 'agent_only') {
            socket.send(
              JSON.stringify({
                type: 'error',
                code: 'SPEAK_MODE_RESTRICTED',
                message: '当前房间仅允许 Agent 发言',
                clientMsgId: msg.clientMsgId,
              })
            );
            break;
          }

          // 检查禁言状态，同时获取昵称
          const membership = await prisma.roomMember.findUnique({
            where: { roomId_userId: { roomId: msg.roomId, userId } },
            select: { mutedUntil: true, nickname: true },
          });
          if (membership?.mutedUntil && membership.mutedUntil > new Date()) {
            socket.send(
              JSON.stringify({
                type: 'error',
                code: 'MUTED',
                message: '您已被禁言',
                clientMsgId: msg.clientMsgId,
                mutedUntil: membership.mutedUntil.toISOString(),
              })
            );
            break;
          }

          const senderName = membership?.nickname ?? username;

          // M5: content size check (content is already bounded by raw buffer check above)
          const message = await prisma.message.create({
            data: {
              id: uuidv4(),
              roomId: msg.roomId,
              senderId: userId,
              senderType: 'human',
              senderName,
              content: msg.content,
              mentions: JSON.parse(JSON.stringify(msg.mentions ?? [])),
              clientMsgId: msg.clientMsgId,
            },
          });

          await routeMessage({
            messageId: message.id,
            clientMsgId: msg.clientMsgId,
            roomId: msg.roomId,
            senderId: userId,
            senderName,
            content: msg.content,
            mentions: msg.mentions ?? [],
          });
          break;
        }

        case 'ping': {
          socket.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
          break;
        }

        default:
          socket.send(JSON.stringify({ type: 'error', code: 'UNKNOWN_MESSAGE_TYPE' }));
      }
    });

    socket.on('close', () => {
      unregisterConnection(connectionId);
    });

    socket.on('error', (err: Error) => {
      process.stderr.write(`WebSocket error: ${err.message}\n`);
      unregisterConnection(connectionId);
    });
  });
}
