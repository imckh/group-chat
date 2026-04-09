import { useParams, useNavigate } from 'react-router-dom';
import { useEffect, useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useWsConnection } from '../hooks/useWsConnection';
import { useRoomMessages } from '../hooks/useRoomMessages';
import { useToast } from '../hooks/useToast';
import { useAuthStore } from '../core/stores/authStore';
import { useMemberStore } from '../core/stores/memberStore';
import { useRoomStore, type Room } from '../core/stores/roomStore';
import { useMessageStore } from '../core/stores/messageStore';
import { useRoomPermission } from '../hooks/useRoomPermission';
import { wsClient } from '../core/ws/wsClient';
import { setNavigate as wsSetNavigate, setToastFn as wsSetToastFn } from '../core/ws/wsEventHandler';
import type { AgentMember, Member } from '../core/types/member';
import MessageFeed from '../components/chat/MessageFeed/MessageFeed';
import MessageInput from '../components/chat/MessageInput/MessageInput';
import MemberPanel from '../components/chat/MemberPanel/MemberPanel';
import ConnectionBanner from '../components/common/ConnectionBanner';
import ToastContainer from '../components/common/Toast';
import PasswordModal from '../components/common/PasswordModal';
import type { SendMessagePayload } from '../core/types/wsProtocol';
import type { HumanMessageRecord } from '../core/types/message';
import { apiFetch } from '../api/client';

interface BackendMember {
  id: string;
  username: string;
  displayName?: string;
  nickname?: string | null;
  role: string;
  joinedAt: string;
  isAgent?: boolean;
}

export default function ChatRoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const wsState = useWsConnection();
  const prevWsState = useRef(wsState);
  const currentUser = useAuthStore((s) => s.user);
  const messages = useRoomMessages(roomId ?? '');
  const members = useMemberStore((s) => s.getRoomMembers(roomId ?? ''));
  const setRoomMembers = useMemberStore((s) => s.setRoomMembers);
  const room = useRoomStore((s) => s.rooms.find((r) => r.id === roomId));
  const setMyRole = useRoomStore((s) => s.setMyRole);
  const setOwnerId = useRoomStore((s) => s.setOwnerId);
  const { canEditRoom, isAdmin } = useRoomPermission();
  const upsertOptimisticMessage = useMessageStore((s) => s.upsertOptimisticMessage);
  const setMessageFailed = useMessageStore((s) => s.setHumanMessageFailed);
  const { toasts, add: addToast, dismiss } = useToast();
  const announcement = useRoomStore((s) => s.announcement);
  const setAnnouncement = useRoomStore((s) => s.setAnnouncement);
  const setActiveRoom = useRoomStore((s) => s.setActiveRoom);

  // 注入导航和 Toast 到 wsEventHandler
  useEffect(() => {
    wsSetNavigate((path) => navigate(path));
    wsSetToastFn((msg, type) => addToast(msg, type));
  }, [navigate, addToast]);

  // 设置活跃房间
  useEffect(() => {
    if (roomId) setActiveRoom(roomId);
    return () => setActiveRoom(null);
  }, [roomId, setActiveRoom]);

  // 监听 WS 连接状态变化，弹 Toast
  useEffect(() => {
    const prev = prevWsState.current;
    prevWsState.current = wsState;
    if (prev === 'connected' && (wsState === 'reconnecting' || wsState === 'disconnected')) {
      addToast('连接已断开，正在重连...', 'warning', 0);
    }
    if (prev !== 'connected' && wsState === 'connected' && prev !== 'idle') {
      addToast('已重新连接', 'success', 3000);
    }
    if (wsState === 'error') {
      addToast('连接异常，请刷新页面重试', 'error', 0);
    }
  }, [wsState, addToast]);

  // 加入房间
  useEffect(() => {
    if (wsState === 'connected' && roomId) {
      wsClient.send({ type: 'subscribe_room', roomId });
    }
  }, [wsState, roomId]);

  // 加载房间列表（刷新或直接访问时 roomStore 为空，需重新获取）
  const setRooms = useRoomStore((s) => s.setRooms);
  useQuery({
    queryKey: ['rooms'],
    queryFn: async () => {
      const data = await apiFetch<{ rooms: Room[] }>('/api/rooms');
      setRooms(data.rooms ?? []);
      return data;
    },
    enabled: !!currentUser,
    staleTime: 30_000,
  });

  // 每次切换房间时加载房间详情（含 speakMode / agentReadMode）
  const upsertRoom = useRoomStore((s) => s.upsertRoom);
  useQuery({
    queryKey: ['room-detail', roomId],
    queryFn: async () => {
      const data = await apiFetch<Room>(`/api/rooms/${roomId}`);
      upsertRoom(data);
      return data;
    },
    enabled: !!currentUser && !!roomId,
    staleTime: 30_000,
  });

  // 加载成员列表
  useQuery({
    queryKey: ['room-members', roomId],
    queryFn: async () => {
      const data = await apiFetch<{ members: BackendMember[] }>(`/api/rooms/${roomId}/members`);
      const members: Member[] = data.members.map((m) => {
        if (m.isAgent) {
          return {
            id: m.id,
            type: 'agent' as const,
            name: m.displayName ?? m.username,
            agentType: 'user_agent' as const,
            online: true,
            thinking: false,
          };
        }
        return {
          id: m.id,
          name: m.displayName ?? m.username,
          username: m.username,
          type: 'human' as const,
          online: false,
        };
      });
      setRoomMembers(roomId!, members);
      return data;
    },
    enabled: !!currentUser && !!roomId,
  });

  // 加载当前用户角色
  useQuery({
    queryKey: ['room-my-role', roomId],
    queryFn: async () => {
      const data = await apiFetch<{ role: 'admin' | 'member'; ownerId: string }>(
        `/api/rooms/${roomId}/my-role`,
      );
      setMyRole(data.role);
      setOwnerId(data.ownerId);
      return data;
    },
    enabled: !!currentUser && !!roomId,
  });

  const handleSend = useCallback(
    (payload: SendMessagePayload) => {
      if (!currentUser || !roomId) return;
      const optimistic: HumanMessageRecord = {
        id: payload.clientMsgId,
        clientMsgId: payload.clientMsgId,
        type: 'human',
        senderId: currentUser.id,
        senderName: currentUser.name,
        content: payload.content,
        mentions: payload.mentions ?? [],
        timestamp: Date.now(),
        roomId,
        status: 'sending',
      };
      upsertOptimisticMessage(optimistic);

      if (wsState !== 'connected') {
        // 标记失败
        setMessageFailed(payload.clientMsgId);
        addToast('发送失败：连接断开', 'error', 4000);
        return;
      }
      wsClient.send(payload);
    },
    [currentUser, roomId, wsState, upsertOptimisticMessage, setMessageFailed, addToast],
  );

  const handleRetry = useCallback(
    (clientMsgId: string) => {
      const msg = messages.find(
        (m) => m.type === 'human' && (m as HumanMessageRecord).clientMsgId === clientMsgId,
      ) as HumanMessageRecord | undefined;
      if (!msg || wsState !== 'connected') {
        addToast('重连后才能重试', 'warning', 3000);
        return;
      }
      upsertOptimisticMessage({ ...msg, status: 'sending' });
      wsClient.send({
        type: 'send_message',
        roomId: msg.roomId,
        content: msg.content,
        clientMsgId: msg.clientMsgId,
        mentions: msg.mentions,
      });
    },
    [messages, wsState, upsertOptimisticMessage, addToast],
  );

  if (!roomId) return null;

  const thinkingAgents = members.filter(
    (m) => m.type === 'agent' && (m as AgentMember).thinking,
  ) as AgentMember[];

  return (
    <div className="h-screen flex flex-col bg-gray-50">
      <ConnectionBanner state={wsState} />

      <header className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3 shrink-0">
        <button
          onClick={() => navigate('/rooms')}
          className="text-gray-400 hover:text-gray-600 transition-colors text-lg leading-none"
          aria-label="返回"
        >
          ←
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="font-semibold text-gray-900 truncate">{room?.name ?? roomId}</h1>
          {room?.description && (
            <p className="text-xs text-gray-500 truncate">{room.description}</p>
          )}
        </div>
        {canEditRoom() && (
          <button
            onClick={() => navigate(`/rooms/${roomId}/settings`)}
            className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100"
            aria-label="房间设置"
            title="房间设置"
          >
            &#9881;
          </button>
        )}
        <LeaveRoomButton roomId={roomId} isAdmin={isAdmin} navigate={navigate} addToast={addToast} />
        {thinkingAgents.length > 0 && (
          <div className="ml-auto flex items-center gap-1.5 overflow-hidden">
            {thinkingAgents.slice(0, 2).map((a) => (
              <span key={a.id} className="text-xs text-purple-500 animate-pulse whitespace-nowrap">
                {a.name} 思考中...
              </span>
            ))}
            {thinkingAgents.length > 2 && (
              <span className="text-xs text-gray-400">+{thinkingAgents.length - 2}</span>
            )}
          </div>
        )}
      </header>

      <div className="flex flex-1 min-h-0">
        <aside className="w-56 border-r border-gray-200 bg-white flex-col hidden md:flex shrink-0">
          <div className="px-4 py-3 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-700">聊天室</h2>
          </div>
          <RoomSidebar currentRoomId={roomId} addToast={addToast} />
        </aside>

        <main className="flex-1 flex flex-col min-w-0">
          {announcement && (
            <AnnouncementBanner
              roomId={roomId}
              announcement={announcement}
              isAdmin={canEditRoom()}
              onDismiss={() => setAnnouncement(null)}
            />
          )}
          <MessageFeed roomId={roomId} messages={messages} onRetry={handleRetry} />
          <MessageInput
            roomId={roomId}
            members={members}
            disabled={wsState !== 'connected' || room?.speakMode === 'agent_only'}
            disabledReason={room?.speakMode === 'agent_only' ? '当前房间仅允许 Agent 发言' : undefined}
            onSend={handleSend}
          />
        </main>

        <MemberPanel members={members} roomId={roomId} />
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}

function LeaveRoomButton({
  roomId,
  isAdmin,
  navigate,
  addToast,
}: {
  roomId: string;
  isAdmin: boolean;
  navigate: (path: string) => void;
  addToast: (msg: string, type: 'success' | 'error' | 'warning') => void;
}) {
  const [leaving, setLeaving] = useState(false);

  async function handleLeave() {
    setLeaving(true);
    try {
      await apiFetch(`/api/rooms/${roomId}/members/me`, { method: 'DELETE' });
      navigate('/rooms');
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.includes('LAST_ADMIN')) {
        addToast('您是唯一管理员，请先转让权限再退出', 'error');
      } else {
        addToast('退出失败', 'error');
      }
      setLeaving(false);
    }
  }

  return (
    <button
      onClick={handleLeave}
      disabled={leaving}
      className="text-gray-400 hover:text-red-500 transition-colors p-1 rounded-lg hover:bg-red-50 text-xs disabled:opacity-40"
      title={isAdmin ? '退出房间（需先转让管理员）' : '退出房间'}
    >
      {leaving ? '退出中...' : '退出'}
    </button>
  );
}

interface AnnouncementBannerProps {
  roomId: string;
  announcement: { messageId: string; content: string; senderName: string };
  isAdmin: boolean;
  onDismiss: () => void;
}

function AnnouncementBanner({ roomId, announcement, isAdmin, onDismiss }: AnnouncementBannerProps) {
  async function handleClose() {
    try {
      await apiFetch(`/api/rooms/${roomId}/announcements`, { method: 'DELETE' });
      onDismiss();
    } catch {
      // 静默失败，公告仍然显示
    }
  }

  const preview = announcement.content.length > 50
    ? announcement.content.slice(0, 50) + '...'
    : announcement.content;

  return (
    <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 border-b border-amber-200 text-sm shrink-0">
      <span className="text-amber-500">&#128204;</span>
      <span className="text-gray-600 font-medium truncate flex-1">
        {announcement.senderName}: {preview}
      </span>
      {isAdmin && (
        <button
          onClick={handleClose}
          className="text-gray-400 hover:text-gray-600 shrink-0 text-xs px-1"
          aria-label="关闭公告"
        >
          &#x2715;
        </button>
      )}
    </div>
  );
}

function RoomSidebar({ currentRoomId, addToast }: { currentRoomId: string; addToast: (msg: string, type: 'success' | 'error' | 'warning', duration?: number) => void }) {
  const rooms = useRoomStore((s) => s.rooms);
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.user?.token);
  const [passwordTarget, setPasswordTarget] = useState<{ id: string; name: string } | null>(null);

  const API_BASE = import.meta.env.VITE_API_URL ?? '';

  async function handleJoin(roomId: string, password?: string) {
    const body = password !== undefined ? JSON.stringify({ password }) : undefined;
    const res = await fetch(`${API_BASE}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${token}`,
      },
      body,
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { code?: string };
      if (data.code === 'WRONG_PASSWORD') {
        addToast('密码错误', 'error', 3000);
      } else if (data.code === 'ROOM_BANNED') {
        addToast('您已被该房间封禁', 'error', 4000);
      } else {
        addToast('加入失败', 'error', 3000);
      }
      return;
    }
    navigate(`/rooms/${roomId}`);
  }

  function handleRoomClick(room: { id: string; name: string; hasPassword: boolean }) {
    if (room.id === currentRoomId) return;
    if (room.hasPassword) {
      setPasswordTarget({ id: room.id, name: room.name });
    } else {
      handleJoin(room.id);
    }
  }

  return (
    <nav className="flex-1 overflow-y-auto py-2">
      {rooms.length === 0 ? (
        <p className="text-xs text-gray-400 px-4 py-2">暂无房间</p>
      ) : (
        rooms.map((room) => (
          <button
            key={room.id}
            onClick={() => handleRoomClick(room)}
            className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${
              room.id === currentRoomId
                ? 'bg-blue-50 text-blue-700 font-medium'
                : 'text-gray-700 hover:bg-gray-50'
            }`}
          >
            # {room.name}{room.hasPassword ? ' 🔒' : ''}
          </button>
        ))
      )}
      <PasswordModal
        isOpen={!!passwordTarget}
        roomName={passwordTarget?.name ?? ''}
        onConfirm={(pwd) => { const t = passwordTarget; setPasswordTarget(null); if (t) handleJoin(t.id, pwd); }}
        onCancel={() => setPasswordTarget(null)}
      />
    </nav>
  );
}
