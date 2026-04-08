import type { WsConnectionState } from '../../core/ws/wsClient';

interface Props {
  state: WsConnectionState;
}

const MESSAGES: Partial<Record<WsConnectionState, string>> = {
  connecting: '连接中...',
  reconnecting: '重新连接中...',
  disconnected: '连接已断开',
  error: '连接异常',
};

const BG: Partial<Record<WsConnectionState, string>> = {
  connecting: 'bg-yellow-100 text-yellow-800',
  reconnecting: 'bg-yellow-100 text-yellow-800',
  disconnected: 'bg-red-100 text-red-800',
  error: 'bg-red-100 text-red-800',
};

export default function ConnectionBanner({ state }: Props) {
  const msg = MESSAGES[state];
  if (!msg) return null;

  return (
    <div className={`text-center text-sm py-1.5 px-4 ${BG[state] ?? ''}`}>
      {msg}
    </div>
  );
}
