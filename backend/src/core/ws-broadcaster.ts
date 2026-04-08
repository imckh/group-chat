import { WebSocket } from 'ws';
import { getRedis } from '../config/redis';
import { REDIS_CHANNEL } from '../config/redis-channels';

type RoomId = string;
type ConnectionId = string;

interface Connection {
  id: ConnectionId;
  ws: WebSocket;
  userId: string;
  username: string;
  roomIds: Set<RoomId>;
}

// All WS event types sent from server → client
export type WsEvent =
  | {
      type: 'new_human_message';
      messageId: string;
      roomId: string;
      senderId: string;
      senderName: string;
      content: string;
      mentions: unknown[];
      timestamp: number;
      clientMsgId?: string;
    }
  | {
      type: 'agent_thinking';
      agentId: string;
      agentName: string;
      agentType: string;
      roomId: string;
      tempMessageId?: string;
    }
  | {
      type: 'agent_stream_chunk';
      messageId: string;
      agentId: string;
      chunk: string;
      isFirst: boolean;
      roomId: string;
    }
  | {
      type: 'agent_stream_done';
      messageId: string;
      agentId: string;
      fullContent: string;
      timestamp: number;
      roomId: string;
    }
  | {
      type: 'agent_stream_error';
      messageId: string;
      agentId: string;
      errorCode: string;
      errorMessage: string;
      roomId: string;
    }
  | {
      type: 'system_message';
      subType: 'member_join' | 'member_leave' | 'room_created';
      actorId: string;
      actorName: string;
      roomId: string;
      timestamp: number;
    }
  | {
      type: 'presence';
      roomId: string;
      userId: string;
      username: string;
      action: 'join' | 'leave';
      onlineCount: number;
    }
  | { type: 'error'; code: string; message?: string }
  | { type: 'pong'; timestamp: number }
  | { type: 'subscribed'; roomId: string };

class WsBroadcaster {
  private static instance: WsBroadcaster;
  private connections = new Map<ConnectionId, Connection>();
  private roomConnections = new Map<RoomId, Set<ConnectionId>>();

  private constructor() {}

  static getInstance(): WsBroadcaster {
    if (!WsBroadcaster.instance) {
      WsBroadcaster.instance = new WsBroadcaster();
    }
    return WsBroadcaster.instance;
  }

  register(connectionId: ConnectionId, ws: WebSocket, userId: string, username: string): void {
    this.connections.set(connectionId, {
      id: connectionId,
      ws,
      userId,
      username,
      roomIds: new Set(),
    });
  }

  unregister(connectionId: ConnectionId): void {
    const conn = this.connections.get(connectionId);
    if (conn) {
      // Publish presence:leave to Redis so all server instances notify the room
      const redis = getRedis();
      for (const roomId of conn.roomIds) {
        this.roomConnections.get(roomId)?.delete(connectionId);
        const onlineCount = this.roomConnections.get(roomId)?.size ?? 0;
        redis
          .publish(
            REDIS_CHANNEL.ROOM_PRESENCE(roomId),
            JSON.stringify({
              type: 'presence',
              roomId,
              userId: conn.userId,
              username: conn.username,
              action: 'leave',
              onlineCount,
            })
          )
          .catch((err: Error) => {
            process.stderr.write(`Redis presence:leave publish error: ${err.message}\n`);
          });
      }
    }
    this.connections.delete(connectionId);
  }

  subscribeRoom(connectionId: ConnectionId, roomId: RoomId): void {
    const conn = this.connections.get(connectionId);
    if (!conn) return;

    conn.roomIds.add(roomId);
    if (!this.roomConnections.has(roomId)) {
      this.roomConnections.set(roomId, new Set());
    }
    this.roomConnections.get(roomId)!.add(connectionId);

    // Publish presence:join to Redis so all server instances notify the room
    const onlineCount = this.roomConnections.get(roomId)!.size;
    const redis = getRedis();
    redis
      .publish(
        REDIS_CHANNEL.ROOM_PRESENCE(roomId),
        JSON.stringify({
          type: 'presence',
          roomId,
          userId: conn.userId,
          username: conn.username,
          action: 'join',
          onlineCount,
        })
      )
      .catch((err: Error) => {
        process.stderr.write(`Redis presence:join publish error: ${err.message}\n`);
      });
  }

  broadcastToRoom(roomId: RoomId, message: WsEvent | object): void {
    const connectionIds = this.roomConnections.get(roomId);
    if (!connectionIds || connectionIds.size === 0) return;

    const payload = JSON.stringify(message);
    for (const connId of connectionIds) {
      const conn = this.connections.get(connId);
      if (conn && conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(payload);
      }
    }
  }

  sendToConnection(connectionId: ConnectionId, message: WsEvent): void {
    const conn = this.connections.get(connectionId);
    if (conn && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(JSON.stringify(message));
    }
  }

  getRoomOnlineCount(roomId: RoomId): number {
    return this.roomConnections.get(roomId)?.size ?? 0;
  }

  getUserConnections(userId: string): ConnectionId[] {
    const result: ConnectionId[] = [];
    for (const [connId, conn] of this.connections) {
      if (conn.userId === userId) result.push(connId);
    }
    return result;
  }
}

export const wsBroadcaster = WsBroadcaster.getInstance();
