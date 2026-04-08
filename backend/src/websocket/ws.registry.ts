import { WebSocket } from 'ws';
import { v4 as uuidv4 } from 'uuid';
import { wsBroadcaster } from '../core/ws-broadcaster';

export function createConnectionId(): string {
  return uuidv4();
}

export function registerConnection(ws: WebSocket, userId: string, username: string): string {
  const connectionId = createConnectionId();
  wsBroadcaster.register(connectionId, ws, userId, username);
  return connectionId;
}

export function unregisterConnection(connectionId: string): void {
  wsBroadcaster.unregister(connectionId);
}
