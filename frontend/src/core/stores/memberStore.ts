import { create } from 'zustand';
import type { Member } from '../types/member';
import { apiFetch } from '../../api/client';

interface MemberStoreState {
  membersByRoom: Record<string, Member[]>;
  setRoomMembers: (roomId: string, members: Member[]) => void;
  setMemberOnline: (memberId: string, online: boolean) => void;
  setAgentThinking: (agentId: string, thinking: boolean) => void;
  getRoomMembers: (roomId: string) => Member[];
  addMember: (roomId: string, member: Member) => void;
  removeMember: (roomId: string, userId: string) => Promise<void>;
  removeMemberLocal: (roomId: string, userId: string) => void;
  updateMemberRole: (roomId: string, userId: string, role: 'admin' | 'member') => Promise<void>;
  muteMember: (roomId: string, userId: string, durationMinutes: number) => Promise<void>;
  unmuteMember: (roomId: string, userId: string) => Promise<void>;
  banMember: (roomId: string, userId: string) => Promise<void>;
  unbanMember: (roomId: string, userId: string) => Promise<void>;
  updateNickname: (roomId: string, userId: string, nickname: string | null) => Promise<void>;
}

export const useMemberStore = create<MemberStoreState>((set, get) => ({
  membersByRoom: {},

  setRoomMembers: (roomId, members) =>
    set((state) => ({ membersByRoom: { ...state.membersByRoom, [roomId]: members } })),

  setMemberOnline: (memberId, online) =>
    set((state) => {
      const updated = { ...state.membersByRoom };
      for (const roomId of Object.keys(updated)) {
        updated[roomId] = updated[roomId].map((m) =>
          m.id === memberId ? { ...m, online } : m,
        );
      }
      return { membersByRoom: updated };
    }),

  setAgentThinking: (agentId, thinking) =>
    set((state) => {
      const updated = { ...state.membersByRoom };
      for (const roomId of Object.keys(updated)) {
        updated[roomId] = updated[roomId].map((m) =>
          m.id === agentId && m.type === 'agent' ? { ...m, thinking } : m,
        );
      }
      return { membersByRoom: updated };
    }),

  getRoomMembers: (roomId) => get().membersByRoom[roomId] ?? [],

  addMember: (roomId, member) =>
    set((state) => {
      const existing = state.membersByRoom[roomId] ?? [];
      if (existing.some((m) => m.id === member.id)) return state;
      return { membersByRoom: { ...state.membersByRoom, [roomId]: [...existing, member] } };
    }),

  removeMember: async (roomId, userId) => {
    const prev = get().membersByRoom[roomId] ?? [];
    set((state) => ({
      membersByRoom: {
        ...state.membersByRoom,
        [roomId]: (state.membersByRoom[roomId] ?? []).filter((m) => m.id !== userId),
      },
    }));
    try {
      await apiFetch(`/api/rooms/${roomId}/members/${userId}`, { method: 'DELETE' });
    } catch (err) {
      set((state) => ({ membersByRoom: { ...state.membersByRoom, [roomId]: prev } }));
      throw err;
    }
  },

  removeMemberLocal: (roomId, userId) =>
    set((state) => ({
      membersByRoom: {
        ...state.membersByRoom,
        [roomId]: (state.membersByRoom[roomId] ?? []).filter((m) => m.id !== userId),
      },
    })),

  banMember: async (roomId, userId) => {
    await apiFetch(`/api/rooms/${roomId}/members/${userId}/ban`, { method: 'POST' });
    set((state) => ({
      membersByRoom: {
        ...state.membersByRoom,
        [roomId]: (state.membersByRoom[roomId] ?? []).map((m) =>
          m.id === userId && m.type === 'human' ? { ...m, isBanned: true } : m,
        ),
      },
    }));
  },

  unbanMember: async (roomId, userId) => {
    await apiFetch(`/api/rooms/${roomId}/members/${userId}/ban`, { method: 'DELETE' });
    set((state) => ({
      membersByRoom: {
        ...state.membersByRoom,
        [roomId]: (state.membersByRoom[roomId] ?? []).map((m) =>
          m.id === userId && m.type === 'human' ? { ...m, isBanned: false } : m,
        ),
      },
    }));
  },

  updateMemberRole: async (roomId, userId, role) => {
    const prev = get().membersByRoom[roomId] ?? [];
    set((state) => ({
      membersByRoom: {
        ...state.membersByRoom,
        [roomId]: (state.membersByRoom[roomId] ?? []).map((m) =>
          m.id === userId ? { ...m, role } : m,
        ),
      },
    }));
    try {
      await apiFetch(`/api/rooms/${roomId}/members/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
    } catch (err) {
      set((state) => ({ membersByRoom: { ...state.membersByRoom, [roomId]: prev } }));
      throw err;
    }
  },

  muteMember: async (roomId, userId, durationMinutes) => {
    await apiFetch(`/api/rooms/${roomId}/members/${userId}/mute`, {
      method: 'POST',
      body: JSON.stringify({ durationMinutes }),
    });
  },

  unmuteMember: async (roomId, userId) => {
    await apiFetch(`/api/rooms/${roomId}/members/${userId}/mute`, { method: 'DELETE' });
  },

  updateNickname: async (roomId, userId, nickname) => {
    await apiFetch(`/api/rooms/${roomId}/members/${userId}/nickname`, {
      method: 'PATCH',
      body: JSON.stringify({ nickname }),
    });
    set((state) => ({
      membersByRoom: {
        ...state.membersByRoom,
        [roomId]: (state.membersByRoom[roomId] ?? []).map((m) => {
          if (m.id !== userId || m.type !== 'human') return m;
          const displayName = nickname ?? (m as import('../types/member').HumanMember).username ?? m.name;
          return { ...m, name: displayName };
        }),
      },
    }));
  },
}));
