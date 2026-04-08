import { create } from 'zustand';
import { apiFetch } from '../../api/client';

export interface Room {
  id: string;
  name: string;
  description?: string;
  memberCount: number;
  lastMessage?: string;
  lastMessageTime?: number;
  createdBy?: string;
  hasPassword: boolean;
  speakMode?: 'mixed' | 'human_only' | 'agent_only';
  agentReadMode?: 'all' | 'mention_only';
}

export interface Announcement {
  messageId: string;
  content: string;
  senderName: string;
}

interface RoomStoreState {
  rooms: Room[];
  activeRoomId: string | null;
  myRole: 'admin' | 'member' | null;
  ownerId: string | null;
  announcement: Announcement | null;
  setRooms: (rooms: Room[]) => void;
  upsertRoom: (room: Room) => void;
  setActiveRoom: (roomId: string | null) => void;
  setMyRole: (role: 'admin' | 'member' | null) => void;
  setOwnerId: (ownerId: string | null) => void;
  setAnnouncement: (announcement: Announcement | null) => void;
  updateRoomInfo: (roomId: string, data: { name?: string; description?: string; password?: string; speakMode?: 'mixed' | 'human_only' | 'agent_only'; agentReadMode?: 'all' | 'mention_only' }) => Promise<void>;
  closeRoom: (roomId: string) => Promise<void>;
}

export const useRoomStore = create<RoomStoreState>((set) => ({
  rooms: [],
  activeRoomId: null,
  myRole: null,
  ownerId: null,
  announcement: null,
  setRooms: (rooms) => set({ rooms }),
  upsertRoom: (room) =>
    set((state) => {
      const idx = state.rooms.findIndex((r) => r.id === room.id);
      if (idx === -1) return { rooms: [...state.rooms, room] };
      const updated = [...state.rooms];
      updated[idx] = room;
      return { rooms: updated };
    }),
  setActiveRoom: (roomId) => set({ activeRoomId: roomId }),
  setMyRole: (role) => set({ myRole: role }),
  setOwnerId: (ownerId) => set({ ownerId }),
  setAnnouncement: (announcement) => set({ announcement }),
  updateRoomInfo: async (roomId, data) => {
    const updated = await apiFetch<Room>(`/api/rooms/${roomId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    set((state) => {
      const idx = state.rooms.findIndex((r) => r.id === roomId);
      if (idx === -1) return {};
      const rooms = [...state.rooms];
      rooms[idx] = { ...rooms[idx], ...updated };
      return { rooms };
    });
  },
  closeRoom: async (roomId) => {
    await apiFetch(`/api/rooms/${roomId}`, { method: 'DELETE' });
    set((state) => ({ rooms: state.rooms.filter((r) => r.id !== roomId) }));
  },
}));
