import mitt from 'mitt';
import type { ClientMessage, ServerEvent } from '../types/wsProtocol';
import { ServerEventSchema } from '../types/wsProtocol';
import { calcBackoffDelay, shouldReconnect, shouldRefreshToken } from './reconnectStrategy';

export type WsConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

type WsClientEvents = {
  stateChange: WsConnectionState;
  event: ServerEvent;
  tokenExpired: void;
  kicked: void;
};

const HEARTBEAT_INTERVAL = 25_000;
const HEARTBEAT_TIMEOUT = 10_000;

export class WsClient {
  private ws: WebSocket | null = null;
  private state: WsConnectionState = 'idle';
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private url = '';
  private token = '';

  readonly emitter = mitt<WsClientEvents>();

  connect(url: string, token: string): void {
    this.url = url;
    this.token = token;
    this.reconnectAttempt = 0;
    this._connect();
  }

  disconnect(): void {
    this._clearTimers();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close(1000);
      this.ws = null;
    }
    this._setState('disconnected');
  }

  send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  getState(): WsConnectionState {
    return this.state;
  }

  private _connect(): void {
    this._setState(this.reconnectAttempt === 0 ? 'connecting' : 'reconnecting');
    // Token 通过 URL query 参数传递（小程序兼容方式）
    const wsUrl = `${this.url}?token=${encodeURIComponent(this.token)}`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this._setState('connected');
      this._startHeartbeat();
    };

    ws.onmessage = (evt) => {
      this._handleMessage(evt.data);
    };

    ws.onerror = () => {
      // 不在 onerror 设 error 状态，让 onclose 决定是否重连
      // onerror 后 onclose 必然触发
    };

    ws.onclose = (evt) => {
      this._clearHeartbeat();
      if (shouldRefreshToken(evt.code)) {
        this.emitter.emit('tokenExpired');
        return;
      }
      if (evt.code === 4003) {
        this.emitter.emit('kicked');
        this._setState('disconnected');
        return;
      }
      if (shouldReconnect(evt.code)) {
        this._scheduleReconnect();
      } else {
        this._setState('disconnected');
      }
    };
  }

  private _handleMessage(raw: string): void {
    try {
      const parsed = JSON.parse(raw);
      const result = ServerEventSchema.safeParse(parsed);
      if (!result.success) {
        return;
      }
      const event = result.data;
      if (event.type === 'pong') {
        this._onPong();
        return;
      }
      this.emitter.emit('event', event);
    } catch {
      // 忽略非法消息
    }
  }

  private _scheduleReconnect(): void {
    const delay = calcBackoffDelay(this.reconnectAttempt++);
    this.reconnectTimer = setTimeout(() => {
      this._connect();
    }, delay);
  }

  private _startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      this.send({ type: 'ping' });
      this.pongTimer = setTimeout(() => {
        // 超时未收到 pong，关闭并重连
        this.ws?.close(1006);
      }, HEARTBEAT_TIMEOUT);
    }, HEARTBEAT_INTERVAL);
  }

  private _onPong(): void {
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private _clearHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.pongTimer) clearTimeout(this.pongTimer);
    this.heartbeatTimer = null;
    this.pongTimer = null;
  }

  private _clearTimers(): void {
    this._clearHeartbeat();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private _setState(s: WsConnectionState): void {
    this.state = s;
    this.emitter.emit('stateChange', s);
  }
}

export const wsClient = new WsClient();
