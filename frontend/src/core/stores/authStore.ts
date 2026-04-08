import { create } from 'zustand';

interface AuthUser {
  id: string;
  name: string;
  avatar?: string;
  token: string;
}

interface AuthStoreState {
  user: AuthUser | null;
  systemRole: 'user' | 'superadmin';
  setUser: (user: AuthUser) => void;
  clearUser: () => void;
  getToken: () => string | null;
  fetchSystemRole: () => Promise<void>;
}

const STORAGE_KEY = 'groupchat_user';
const SYSTEM_ROLE_KEY = 'groupchat_system_role';

function loadFromStorage(): AuthUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function loadSystemRole(): 'user' | 'superadmin' {
  return (localStorage.getItem(SYSTEM_ROLE_KEY) as 'user' | 'superadmin') ?? 'user';
}

const API_BASE = typeof window !== 'undefined' ? (import.meta.env?.VITE_API_URL ?? '') : '';

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  user: loadFromStorage(),
  systemRole: loadSystemRole(),
  setUser: (user) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    set({ user });
  },
  clearUser: () => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(SYSTEM_ROLE_KEY);
    set({ user: null, systemRole: 'user' });
  },
  getToken: () => get().user?.token ?? null,
  fetchSystemRole: async () => {
    const token = get().user?.token;
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      const role: 'user' | 'superadmin' = data.systemRole === 'superadmin' ? 'superadmin' : 'user';
      localStorage.setItem(SYSTEM_ROLE_KEY, role);
      set({ systemRole: role });
    } catch {
      // 静默失败，保持默认 user
    }
  },
}));
