import { create } from 'zustand';

interface UiStoreState {
  sidebarOpen: boolean;
  memberPanelOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  setMemberPanelOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  toggleMemberPanel: () => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  sidebarOpen: true,
  memberPanelOpen: true,
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setMemberPanelOpen: (open) => set({ memberPanelOpen: open }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleMemberPanel: () => set((s) => ({ memberPanelOpen: !s.memberPanelOpen })),
}));
