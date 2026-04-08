import { useRoomStore } from '../core/stores/roomStore';
import { useAuthStore } from '../core/stores/authStore';

export function useRoomPermission() {
  const myRole = useRoomStore((s) => s.myRole);
  const ownerId = useRoomStore((s) => s.ownerId);
  const currentUserId = useAuthStore((s) => s.user?.id);

  const isAdmin = myRole === 'admin';
  const isOwner = !!currentUserId && currentUserId === ownerId;

  return {
    isAdmin,
    isOwner,
    canKick: (targetRole: string) => isAdmin && targetRole !== 'admin',
    canMute: (targetRole: string) => isAdmin && targetRole !== 'admin',
    canChangeRole: () => isAdmin,
    canEditRoom: () => isAdmin,
    canDeleteMessage: () => isAdmin,
  };
}
