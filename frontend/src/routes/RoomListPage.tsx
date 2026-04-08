import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRoomStore } from '../core/stores/roomStore';
import { useAuthStore } from '../core/stores/authStore';
import { useWsConnection } from '../hooks/useWsConnection';
import { useToast } from '../hooks/useToast';
import ToastContainer from '../components/common/Toast';
import PasswordModal from '../components/common/PasswordModal';

const API_BASE = import.meta.env.VITE_API_URL ?? '';

export default function RoomListPage() {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.user?.token);
  const user = useAuthStore((s) => s.user);
  const { setRooms, rooms } = useRoomStore();
  const queryClient = useQueryClient();
  useWsConnection();
  const { toasts, add: addToast, dismiss } = useToast();

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState<{ id: string; name: string } | null>(null);

  const { isLoading } = useQuery({
    queryKey: ['rooms'],
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/api/rooms`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to fetch rooms');
      const data = await res.json();
      setRooms(data.rooms ?? data);
      return data;
    },
    enabled: !!token,
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch(`${API_BASE}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: newName.trim(), description: newDesc.trim() || undefined }),
      });
      if (res.ok) {
        setNewName(''); setNewDesc(''); setShowCreate(false);
        queryClient.invalidateQueries({ queryKey: ['rooms'] });
      }
    } finally {
      setCreating(false);
    }
  }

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
    if (room.hasPassword) {
      setPasswordTarget({ id: room.id, name: room.name });
    } else {
      handleJoin(room.id);
    }
  }

  async function handlePasswordConfirm(password: string) {
    if (!passwordTarget) return;
    const roomId = passwordTarget.id;
    setPasswordTarget(null);
    await handleJoin(roomId, password);
  }

  function handleLogout() {
    useAuthStore.getState().clearUser();
    navigate('/login');
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900">聊天室列表</h1>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500">{user?.name}</span>
          <button
            onClick={() => setShowCreate(true)}
            className="bg-blue-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
          >
            + 创建房间
          </button>
          <button onClick={handleLogout} className="text-sm text-gray-400 hover:text-gray-600">退出</button>
        </div>
      </header>

      {showCreate && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="text-lg font-semibold mb-4">创建聊天室</h2>
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="房间名称"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
                autoFocus
              />
              <input
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="描述（可选）"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setShowCreate(false)} className="flex-1 py-2 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50">取消</button>
                <button type="submit" disabled={creating} className="flex-1 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
                  {creating ? '创建中...' : '创建'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PasswordModal
        isOpen={!!passwordTarget}
        roomName={passwordTarget?.name ?? ''}
        onConfirm={handlePasswordConfirm}
        onCancel={() => setPasswordTarget(null)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismiss} />

      <main className="flex-1 max-w-2xl w-full mx-auto py-6 px-4">
        {isLoading ? (
          <div className="text-gray-400 text-center py-12">加载中...</div>
        ) : rooms.length === 0 ? (
          <div className="text-gray-400 text-center py-12">暂无聊天室，点击右上角创建</div>
        ) : (
          <ul className="space-y-2">
            {rooms.map((room) => (
              <li key={room.id} className="flex items-center gap-2">
                <button
                  onClick={() => handleRoomClick(room)}
                  className="flex-1 text-left bg-white rounded-xl border border-gray-200 px-5 py-4 hover:border-blue-300 hover:shadow-sm transition-all"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-gray-900">{room.name}</span>
                    {room.hasPassword && (
                      <span className="text-gray-400 text-sm" title="已设置密码">🔒</span>
                    )}
                  </div>
                  {room.description && (
                    <div className="text-sm text-gray-500 mt-1 truncate">{room.description}</div>
                  )}
                  <div className="text-xs text-gray-400 mt-1">{room.memberCount} 成员</div>
                </button>
                {room.createdBy === user?.id && (
                  <button
                    onClick={() => navigate(`/rooms/${room.id}/settings`)}
                    className="text-gray-400 hover:text-gray-600 p-2 rounded-lg hover:bg-gray-100 transition-colors shrink-0"
                    aria-label="房间设置"
                    title="房间设置"
                  >
                    &#9881;
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
