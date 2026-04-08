import { create } from 'zustand';
import type { WsConnectionState } from '../ws/wsClient';

interface ConnectionStoreState {
  state: WsConnectionState;
  setState: (s: WsConnectionState) => void;
}

export const useConnectionStore = create<ConnectionStoreState>((set) => ({
  state: 'idle',
  setState: (s) => set({ state: s }),
}));
