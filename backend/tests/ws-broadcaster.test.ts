import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WebSocket } from 'ws';

// We test the broadcaster in isolation by mocking WebSocket
function makeSocket(readyState: number = WebSocket.OPEN): WebSocket {
  return {
    readyState,
    send: vi.fn(),
  } as unknown as WebSocket;
}

describe('WsBroadcaster (M3)', () => {
  // Re-import broadcaster fresh for each test to reset singleton state
  let wsBroadcaster: typeof import('../src/core/ws-broadcaster').wsBroadcaster;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../src/core/ws-broadcaster');
    wsBroadcaster = mod.wsBroadcaster;
  });

  it('broadcasts to all open connections in a room', () => {
    const ws1 = makeSocket();
    const ws2 = makeSocket();

    wsBroadcaster.register('conn-1', ws1, 'user-1', 'Alice');
    wsBroadcaster.register('conn-2', ws2, 'user-2', 'Bob');
    wsBroadcaster.subscribeRoom('conn-1', 'room-A');
    wsBroadcaster.subscribeRoom('conn-2', 'room-A');

    const event = { type: 'ping' as const, timestamp: 12345 };

    // We need to cast to avoid the presence broadcast type mismatch for this test
    wsBroadcaster.broadcastToRoom('room-A', event);

    expect(ws1.send).toHaveBeenCalledWith(JSON.stringify(event));
    expect(ws2.send).toHaveBeenCalledWith(JSON.stringify(event));
  });

  it('does not send to closed connections', () => {
    const openWs = makeSocket(WebSocket.OPEN);
    const closedWs = makeSocket(WebSocket.CLOSED);

    wsBroadcaster.register('conn-open', openWs, 'user-1', 'Alice');
    wsBroadcaster.register('conn-closed', closedWs, 'user-2', 'Bob');
    wsBroadcaster.subscribeRoom('conn-open', 'room-B');
    wsBroadcaster.subscribeRoom('conn-closed', 'room-B');

    wsBroadcaster.broadcastToRoom('room-B', { type: 'pong', timestamp: 0 });

    // presence events fire when subscribing, so open socket gets multiple sends
    expect(openWs.send).toHaveBeenCalled();
    expect(closedWs.send).not.toHaveBeenCalled();
  });

  it('returns correct online count for a room', () => {
    const ws1 = makeSocket();
    const ws2 = makeSocket();
    wsBroadcaster.register('c1', ws1, 'u1', 'User1');
    wsBroadcaster.register('c2', ws2, 'u2', 'User2');
    wsBroadcaster.subscribeRoom('c1', 'room-count');
    wsBroadcaster.subscribeRoom('c2', 'room-count');

    expect(wsBroadcaster.getRoomOnlineCount('room-count')).toBe(2);
  });

  it('decrements count on unregister', () => {
    const ws1 = makeSocket();
    const ws2 = makeSocket();
    wsBroadcaster.register('d1', ws1, 'u1', 'User1');
    wsBroadcaster.register('d2', ws2, 'u2', 'User2');
    wsBroadcaster.subscribeRoom('d1', 'room-dec');
    wsBroadcaster.subscribeRoom('d2', 'room-dec');

    wsBroadcaster.unregister('d1');

    expect(wsBroadcaster.getRoomOnlineCount('room-dec')).toBe(1);
  });
});
