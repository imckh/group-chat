import { useEffect } from 'react';
import { wsClient } from '../core/ws/wsClient';
import { handleServerEvent } from '../core/ws/wsEventHandler';
import { useConnectionStore } from '../core/stores/connectionStore';
import { useAuthStore } from '../core/stores/authStore';

const WS_URL = import.meta.env.VITE_WS_URL ?? 'ws://localhost:8080/ws';

export function useWsConnection() {
  const setConnectionState = useConnectionStore((s) => s.setState);
  const token = useAuthStore((s) => s.user?.token);

  useEffect(() => {
    if (!token) return;

    wsClient.emitter.on('stateChange', setConnectionState);
    wsClient.emitter.on('event', handleServerEvent);

    const handleTokenExpired = () => useAuthStore.getState().clearUser();
    wsClient.emitter.on('tokenExpired', handleTokenExpired);

    // 只在未连接时建立新连接
    if (wsClient.getState() === 'idle' || wsClient.getState() === 'disconnected') {
      wsClient.connect(WS_URL, token);
    }

    return () => {
      wsClient.emitter.off('stateChange', setConnectionState);
      wsClient.emitter.off('event', handleServerEvent);
      wsClient.emitter.off('tokenExpired', handleTokenExpired);
    };
  }, [token, setConnectionState]);

  return useConnectionStore((s) => s.state);
}
