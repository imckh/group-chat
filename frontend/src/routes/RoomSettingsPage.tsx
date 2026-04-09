import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRoomStore, type Room } from '../core/stores/roomStore';
import { useMemberStore } from '../core/stores/memberStore';
import { useAuthStore } from '../core/stores/authStore';
import { useRoomPermission } from '../hooks/useRoomPermission';
import { useToast } from '../hooks/useToast';
import ConfirmModal from '../components/common/ConfirmModal';
import ToastContainer from '../components/common/Toast';
import { apiFetch } from '../api/client';

type Tab = 'info' | 'members' | 'danger' | 'agents';

interface BackendMember {
  id: string;
  username: string;
  role: string;
  joinedAt: string;
  mutedUntil?: string | null;
  isBanned?: boolean;
}

// ── Tab Nav ──────────────────────────────────────────────────────────────────
function SettingsTabNav({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  const tabs: { key: Tab; label: string }[] = [
    { key: 'info', label: '基本信息' },
    { key: 'members', label: '成员管理' },
    { key: 'agents', label: 'AI 代理' },
    { key: 'danger', label: '危险操作' },
  ];
  return (
    <div className="flex border-b border-gray-200 mb-6">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            active === t.key
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ── Room Info Tab ─────────────────────────────────────────────────────────────
function RoomInfoTab({ roomId }: { roomId: string }) {
  const room = useRoomStore((s) => s.rooms.find((r) => r.id === roomId));
  const updateRoomInfo = useRoomStore((s) => s.updateRoomInfo);
  const { canEditRoom } = useRoomPermission();
  const { toasts, add: addToast, dismiss } = useToast();

  const [name, setName] = useState(room?.name ?? '');
  const [description, setDescription] = useState(room?.description ?? '');
  const [saving, setSaving] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [clearingPassword, setClearingPassword] = useState(false);

  useEffect(() => {
    setName(room?.name ?? '');
    setDescription(room?.description ?? '');
  }, [room?.name, room?.description]);

  const isDirty = name !== (room?.name ?? '') || description !== (room?.description ?? '');
  const canSave = isDirty || newPassword.trim().length > 0;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEditRoom() || !canSave) return;
    setSaving(true);
    try {
      const data: { name?: string; description?: string; password?: string } = {};
      if (isDirty) {
        data.name = name.trim();
        data.description = description.trim() || undefined;
      }
      if (newPassword.trim().length > 0) {
        data.password = newPassword.trim();
      }
      await updateRoomInfo(roomId, data);
      setNewPassword('');
      addToast('保存成功', 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '保存失败', 'error', 4000);
    } finally {
      setSaving(false);
    }
  }

  async function handleClearPassword() {
    if (!canEditRoom()) return;
    setClearingPassword(true);
    try {
      await updateRoomInfo(roomId, { password: '' });
      addToast('密码已清除', 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    } finally {
      setClearingPassword(false);
    }
  }

  return (
    <>
      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">房间名称</label>
          <input
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-500"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={!canEditRoom()}
            required
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">描述</label>
          <textarea
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-500 resize-none"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={!canEditRoom()}
          />
        </div>

        {canEditRoom() && (
          <div className="border-t border-gray-100 pt-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">房间规则</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">发言模式</label>
                <select
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={room?.speakMode ?? 'mixed'}
                  onChange={async (e) => {
                    try {
                      await updateRoomInfo(roomId, { speakMode: e.target.value as 'mixed' | 'human_only' | 'agent_only' });
                      addToast('保存成功', 'success', 3000);
                    } catch (err) {
                      addToast((err as Error).message || '保存失败', 'error', 4000);
                    }
                  }}
                >
                  <option value="mixed">混合发言</option>
                  <option value="human_only">仅人类</option>
                  <option value="agent_only">仅 Agent</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Agent 读取范围</label>
                <select
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={room?.agentReadMode ?? 'mention_only'}
                  onChange={async (e) => {
                    try {
                      await updateRoomInfo(roomId, { agentReadMode: e.target.value as 'mention_only' | 'all' });
                      addToast('保存成功', 'success', 3000);
                    } catch (err) {
                      addToast((err as Error).message || '保存失败', 'error', 4000);
                    }
                  }}
                >
                  <option value="mention_only">仅被@时</option>
                  <option value="all">全部消息</option>
                </select>
              </div>
            </div>
          </div>
        )}

        <div className="border-t border-gray-100 pt-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">房间密码</label>
          <p className="text-xs text-gray-400 mb-2">
            当前状态：{room?.hasPassword ? '已设置密码' : '未设置密码'}
          </p>
          {canEditRoom() ? (
            <div className="flex gap-2">
              <input
                type="password"
                className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="输入新密码（留空表示不修改）"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              {room?.hasPassword && (
                <button
                  type="button"
                  onClick={handleClearPassword}
                  disabled={clearingPassword}
                  className="px-3 py-2 rounded-lg border border-red-200 text-sm text-red-600 hover:bg-red-50 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  {clearingPassword ? '清除中...' : '清除密码'}
                </button>
              )}
            </div>
          ) : (
            <p className="text-sm text-gray-400">仅管理员可修改密码</p>
          )}
        </div>

        {canEditRoom() && (
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => { setName(room?.name ?? ''); setDescription(room?.description ?? ''); setNewPassword(''); }}
              disabled={!canSave}
              className="px-4 py-2 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40 transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!canSave || saving}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-40 transition-colors"
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        )}
      </form>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </>
  );
}

// ── Member Manage Tab ─────────────────────────────────────────────────────────
function MemberManageTab({ roomId }: { roomId: string }) {
  const members = useMemberStore((s) => s.getRoomMembers(roomId));
  const setRoomMembers = useMemberStore((s) => s.setRoomMembers);
  const removeMember = useMemberStore((s) => s.removeMember);
  const muteMember = useMemberStore((s) => s.muteMember);
  const unmuteMember = useMemberStore((s) => s.unmuteMember);
  const banMember = useMemberStore((s) => s.banMember);
  const unbanMember = useMemberStore((s) => s.unbanMember);
  const { canKick, canMute, isAdmin } = useRoomPermission();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const { toasts, add: addToast, dismiss } = useToast();

  const [kickConfirm, setKickConfirm] = useState<{ id: string; name: string } | null>(null);
  const [banConfirm, setBanConfirm] = useState<{ id: string; name: string } | null>(null);
  const [muteTarget, setMuteTarget] = useState<{ id: string; name: string } | null>(null);
  const [muteDuration, setMuteDuration] = useState(10);
  const [roleConfirm, setRoleConfirm] = useState<{ id: string; name: string; newRole: 'admin' | 'member' } | null>(null);

  // 加载详细成员信息（包含 role）
  const [memberDetails, setMemberDetails] = useState<BackendMember[]>([]);

  const { isLoading } = useQuery({
    queryKey: ['room-members-detail', roomId],
    queryFn: async () => {
      const data = await apiFetch<{ members: BackendMember[] }>(`/api/rooms/${roomId}/members`);
      setMemberDetails(data.members ?? []);
      const mapped = (data.members ?? []).filter((m) => !m.isBanned).map((m) => ({
        id: m.id,
        name: m.username,
        type: 'human' as const,
        online: members.find((x) => x.id === m.id)?.online ?? false,
        isBanned: false,
      }));
      setRoomMembers(roomId, mapped);
      return data;
    },
    enabled: !!roomId,
    staleTime: 0,
  });

  async function handleKick(userId: string) {
    try {
      await removeMember(roomId, userId);
      setMemberDetails((prev) => prev.filter((m) => m.id !== userId));
      addToast('已踢出成员', 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
    setKickConfirm(null);
  }

  async function handleMute(userId: string) {
    try {
      await muteMember(roomId, userId, muteDuration);
      addToast(`已禁言 ${muteDuration} 分钟`, 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
    setMuteTarget(null);
  }

  async function handleUnmute(userId: string) {
    try {
      await unmuteMember(roomId, userId);
      addToast('已解除禁言', 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
  }

  async function handleBan(userId: string) {
    try {
      await banMember(roomId, userId);
      setMemberDetails((prev) => prev.map((m) => m.id === userId ? { ...m, isBanned: true } : m));
      addToast('已封禁成员', 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
    setBanConfirm(null);
  }

  async function handleSetRole(userId: string, newRole: 'admin' | 'member') {
    try {
      await apiFetch(`/api/rooms/${roomId}/members/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      });
      setMemberDetails((prev) => prev.map((m) => m.id === userId ? { ...m, role: newRole } : m));
      if (userId === currentUserId && newRole === 'member') {
        useRoomStore.getState().setMyRole('member');
      }
      addToast(newRole === 'admin' ? '已设为管理员' : '已降为普通成员', 'success', 3000);
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.includes('LAST_ADMIN')) {
        addToast('至少需要保留一名管理员', 'error', 4000);
      } else {
        addToast(msg || '操作失败', 'error', 4000);
      }
    }
    setRoleConfirm(null);
  }

  async function handleUnban(userId: string) {
    try {
      await unbanMember(roomId, userId);
      setMemberDetails((prev) => prev.map((m) => m.id === userId ? { ...m, isBanned: false } : m));
      addToast('已解除封禁', 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
  }

  const roleLabel: Record<string, string> = { admin: '管理员', member: '成员' };
  const roleBadge: Record<string, string> = {
    admin: 'bg-blue-100 text-blue-700',
    member: 'bg-gray-100 text-gray-600',
  };

  if (isLoading) {
    return <p className="text-sm text-gray-400 py-4 text-center">加载中...</p>;
  }

  const activeMembers = memberDetails.filter((m) => !m.isBanned);
  const bannedMembers = memberDetails.filter((m) => m.isBanned);

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="text-left py-2 pr-4 font-medium text-gray-600">用户名</th>
              <th className="text-left py-2 pr-4 font-medium text-gray-600">角色</th>
              <th className="text-left py-2 pr-4 font-medium text-gray-600">状态</th>
              <th className="text-right py-2 font-medium text-gray-600">操作</th>
            </tr>
          </thead>
          <tbody>
            {activeMembers.map((m) => {
              const isSelf = m.id === currentUserId;
              const isMuted = m.mutedUntil && new Date(m.mutedUntil) > new Date();
              return (
                <tr key={m.id} className="border-b border-gray-100 last:border-0">
                  <td className="py-3 pr-4 text-gray-900">{m.username}</td>
                  <td className="py-3 pr-4">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${roleBadge[m.role] ?? roleBadge.member}`}>
                      {roleLabel[m.role] ?? m.role}
                    </span>
                  </td>
                  <td className="py-3 pr-4">
                    {isMuted ? (
                      <span className="text-xs text-red-500">已禁言</span>
                    ) : (
                      <span className="text-xs text-gray-400">正常</span>
                    )}
                  </td>
                  <td className="py-3 text-right">
                    {!isSelf && (
                      <div className="flex justify-end gap-2">
                        {canMute(m.role) && (
                          isMuted ? (
                            <button
                              onClick={() => handleUnmute(m.id)}
                              className="text-xs text-green-600 hover:underline"
                            >
                              解禁
                            </button>
                          ) : (
                            <button
                              onClick={() => setMuteTarget({ id: m.id, name: m.username })}
                              className="text-xs text-amber-600 hover:underline"
                            >
                              禁言
                            </button>
                          )
                        )}
                        {isAdmin && !isSelf && m.role === 'member' && (
                          <button
                            onClick={() => setRoleConfirm({ id: m.id, name: m.username, newRole: 'admin' })}
                            className="text-xs text-blue-600 hover:underline"
                          >
                            设为管理员
                          </button>
                        )}
                        {isAdmin && !isSelf && m.role === 'admin' && (
                          <button
                            onClick={() => setRoleConfirm({ id: m.id, name: m.username, newRole: 'member' })}
                            className="text-xs text-orange-600 hover:underline"
                          >
                            取消管理员
                          </button>
                        )}
                        {isAdmin && isSelf && (
                          <button
                            onClick={() => setRoleConfirm({ id: m.id, name: m.username, newRole: 'member' })}
                            className="text-xs text-orange-600 hover:underline"
                          >
                            放弃管理员
                          </button>
                        )}
                        {canKick(m.role) && (
                          <>
                            <button
                              onClick={() => setKickConfirm({ id: m.id, name: m.username })}
                              className="text-xs text-red-600 hover:underline"
                            >
                              踢出
                            </button>
                            <button
                              onClick={() => setBanConfirm({ id: m.id, name: m.username })}
                              className="text-xs text-red-800 hover:underline"
                            >
                              封禁
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {bannedMembers.length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">已封禁成员</h3>
          <div className="space-y-2">
            {bannedMembers.map((m) => (
              <div key={m.id} className="flex items-center justify-between p-3 border border-red-100 rounded-lg bg-red-50">
                <span className="text-sm text-gray-800">{m.username}</span>
                {canKick(m.role) && (
                  <button
                    onClick={() => handleUnban(m.id)}
                    className="text-xs text-green-600 hover:underline"
                  >
                    解除封禁
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!roleConfirm}
        title={roleConfirm?.newRole === 'admin' ? '设为管理员' : '取消管理员权限'}
        description={
          roleConfirm?.id === currentUserId
            ? '确定放弃管理员权限？您将降为普通成员。'
            : roleConfirm?.newRole === 'admin'
              ? `确定将 ${roleConfirm?.name} 设为管理员？`
              : `确定取消 ${roleConfirm?.name} 的管理员权限？`
        }
        confirmText="确认"
        danger={roleConfirm?.newRole === 'member'}
        onConfirm={() => roleConfirm && handleSetRole(roleConfirm.id, roleConfirm.newRole)}
        onCancel={() => setRoleConfirm(null)}
      />

      <ConfirmModal
        open={!!kickConfirm}
        title="踢出成员"
        description={`确定要将 ${kickConfirm?.name} 踢出房间吗？`}
        confirmText="踢出"
        danger
        onConfirm={() => kickConfirm && handleKick(kickConfirm.id)}
        onCancel={() => setKickConfirm(null)}
      />

      <ConfirmModal
        open={!!banConfirm}
        title="封禁成员"
        description={`确定要封禁 ${banConfirm?.name} 吗？封禁后该用户无法再进入此房间。`}
        confirmText="封禁"
        danger
        onConfirm={() => banConfirm && handleBan(banConfirm.id)}
        onCancel={() => setBanConfirm(null)}
      />

      {muteTarget && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="text-lg font-semibold text-gray-900 mb-2">禁言 {muteTarget.name}</h2>
            <div className="mb-4">
              <label className="block text-sm text-gray-600 mb-1">禁言时长（分钟）</label>
              <input
                type="number"
                min={1}
                max={10080}
                value={muteDuration}
                onChange={(e) => setMuteDuration(Number(e.target.value))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setMuteTarget(null)}
                className="flex-1 py-2 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => handleMute(muteTarget.id)}
                className="flex-1 py-2 rounded-lg bg-amber-500 text-white text-sm font-medium hover:bg-amber-600"
              >
                确认禁言
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </>
  );
}

// ── Danger Zone Tab ───────────────────────────────────────────────────────────
function DangerZoneTab({ roomId }: { roomId: string }) {
  const room = useRoomStore((s) => s.rooms.find((r) => r.id === roomId));
  const closeRoom = useRoomStore((s) => s.closeRoom);
  const navigate = useNavigate();
  const { canEditRoom } = useRoomPermission();
  const { toasts, add: addToast, dismiss } = useToast();

  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    if (confirmInput !== room?.name) return;
    setDeleting(true);
    try {
      await closeRoom(roomId);
      navigate('/rooms');
    } catch (err) {
      addToast((err as Error).message || '解散失败', 'error', 4000);
      setDeleting(false);
    }
    setShowConfirm(false);
  }

  if (!canEditRoom()) {
    return <p className="text-sm text-gray-500">仅管理员可执行危险操作。</p>;
  }

  return (
    <>
      <div className="border border-red-200 rounded-xl p-4">
        <h3 className="text-sm font-semibold text-red-700 mb-1">解散房间</h3>
        <p className="text-xs text-gray-500 mb-3">此操作不可撤销，房间及所有消息记录将被永久删除。</p>
        <button
          onClick={() => setShowConfirm(true)}
          className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors"
        >
          解散房间
        </button>
      </div>

      {showConfirm && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="text-lg font-semibold text-gray-900 mb-2">确认解散房间</h2>
            <p className="text-sm text-gray-500 mb-3">
              请输入房间名称 <span className="font-medium text-gray-800">{room?.name}</span> 以确认：
            </p>
            <input
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 mb-4"
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              placeholder="输入房间名称"
            />
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => { setShowConfirm(false); setConfirmInput(''); }}
                className="flex-1 py-2 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={confirmInput !== room?.name || deleting}
                className="flex-1 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-40 transition-colors"
              >
                {deleting ? '解散中...' : '确认解散'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </>
  );
}

// ── Agent Manage Tab ──────────────────────────────────────────────────────────
interface PluginInfo {
  pluginId: string;
  serverUrl: string;
  enabled: boolean;
  displayName?: string;
}

function AgentManageTab({ roomId }: { roomId: string }) {
  const { canEditRoom } = useRoomPermission();
  const { toasts, add: addToast, dismiss } = useToast();
  const queryClient = useQueryClient();
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [newPluginId, setNewPluginId] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingPluginId, setEditingPluginId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  useQuery({
    queryKey: ['room-plugins', roomId],
    queryFn: async () => {
      const data = await apiFetch<{ plugins: PluginInfo[] }>(`/api/rooms/${roomId}/plugins`);
      setPlugins(data.plugins ?? []);
      return data;
    },
    enabled: !!roomId,
  });

  async function handleToggle(pluginId: string, enabled: boolean) {
    try {
      await apiFetch(`/api/rooms/${roomId}/plugins/${pluginId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isEnabled: enabled }),
      });
      setPlugins((prev) => prev.map((p) => p.pluginId === pluginId ? { ...p, enabled } : p));
      queryClient.invalidateQueries({ queryKey: ['room-members', roomId] });
      addToast(enabled ? '已启用' : '已禁用', 'success', 2000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
  }

  async function handleRemove(pluginId: string) {
    try {
      await apiFetch(`/api/rooms/${roomId}/plugins/${pluginId}`, { method: 'DELETE' });
      setPlugins((prev) => prev.filter((p) => p.pluginId !== pluginId));
      addToast('已移除插件', 'success', 2000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
  }

  async function handleRename(pluginId: string, displayName: string) {
    const name = displayName.trim();
    if (!name) return;
    try {
      await apiFetch(`/api/rooms/${roomId}/agents/${pluginId}/name`, {
        method: 'PATCH',
        body: JSON.stringify({ displayName: name }),
      });
      setPlugins((prev) => prev.map((p) => p.pluginId === pluginId ? { ...p, displayName: name } : p));
      queryClient.invalidateQueries({ queryKey: ['room-members', roomId] });
      queryClient.invalidateQueries({ queryKey: ['room-plugins', roomId] });
      setEditingPluginId(null);
      addToast('已更新名称', 'success', 2000);
    } catch (err) {
      addToast((err as Error).message || '更新失败', 'error', 4000);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newPluginId.trim()) return;
    setAdding(true);
    try {
      const data = await apiFetch<PluginInfo>(`/api/rooms/${roomId}/plugins`, {
        method: 'POST',
        body: JSON.stringify({ pluginId: newPluginId.trim() }),
      });
      setPlugins((prev) => [...prev, data]);
      setNewPluginId('');
      addToast('插件已添加', 'success', 2000);
    } catch (err) {
      addToast((err as Error).message || '添加失败', 'error', 4000);
    } finally {
      setAdding(false);
    }
  }

  return (
    <>
      <div className="space-y-2 mb-6">
        {plugins.length === 0 ? (
          <p className="text-sm text-gray-400">暂无已授权的插件</p>
        ) : (
          plugins.map((p) => (
            <div key={p.pluginId} className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg">
              <div className="flex-1 min-w-0">
                {editingPluginId === p.pluginId ? (
                  <div className="flex items-center gap-1">
                    <input
                      autoFocus
                      className="flex-1 px-2 py-0.5 border border-blue-400 rounded text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRename(p.pluginId, editingName);
                        if (e.key === 'Escape') setEditingPluginId(null);
                      }}
                    />
                    <button onClick={() => handleRename(p.pluginId, editingName)} className="text-xs text-blue-600 hover:underline">确认</button>
                    <button onClick={() => setEditingPluginId(null)} className="text-xs text-gray-500 hover:underline">取消</button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <p className="text-sm font-medium text-gray-900 truncate">{p.displayName || p.pluginId}</p>
                    {canEditRoom() && (
                      <button
                        onClick={() => { setEditingPluginId(p.pluginId); setEditingName(p.displayName || p.pluginId); }}
                        className="text-gray-400 hover:text-gray-600 text-xs shrink-0"
                        title="编辑名称"
                      >
                        ✎
                      </button>
                    )}
                  </div>
                )}
                <p className="text-xs text-gray-400 truncate">{p.serverUrl}</p>
              </div>
              <span className={`text-xs px-2 py-0.5 rounded-full ${p.enabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                {p.enabled ? '启用' : '禁用'}
              </span>
              {canEditRoom() && (
                <div className="flex gap-2">
                  <button
                    onClick={() => handleToggle(p.pluginId, !p.enabled)}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    {p.enabled ? '禁用' : '启用'}
                  </button>
                  <button
                    onClick={() => handleRemove(p.pluginId)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    移除
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {canEditRoom() && (
        <form onSubmit={handleAdd} className="flex gap-2">
          <input
            className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="插件 ID"
            value={newPluginId}
            onChange={(e) => setNewPluginId(e.target.value)}
          />
          <button
            type="submit"
            disabled={adding || !newPluginId.trim()}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-40 transition-colors"
          >
            {adding ? '添加中...' : '添加插件'}
          </button>
        </form>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function RoomSettingsPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = (searchParams.get('tab') as Tab) || 'info';

  const setMyRole = useRoomStore((s) => s.setMyRole);
  const setOwnerId = useRoomStore((s) => s.setOwnerId);
  const rooms = useRoomStore((s) => s.rooms);
  const setRooms = useRoomStore((s) => s.setRooms);

  // 加载房间列表（若 store 为空）
  useQuery({
    queryKey: ['rooms'],
    queryFn: async () => {
      const data = await apiFetch<{ rooms: Room[] }>('/api/rooms');
      setRooms(data.rooms ?? []);
      return data;
    },
    enabled: rooms.length === 0,
  });

  // 加载当前用户在该房间的角色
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
    enabled: !!roomId,
  });

  function handleTabChange(tab: Tab) {
    setSearchParams({ tab });
  }

  if (!roomId) return null;

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center gap-3">
        <button
          onClick={() => navigate(`/rooms/${roomId}`)}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          ←
        </button>
        <h1 className="text-xl font-semibold text-gray-900">房间设置</h1>
      </header>
      <main className="flex-1 max-w-2xl w-full mx-auto py-6 px-4">
        <SettingsTabNav active={activeTab} onChange={handleTabChange} />
        {activeTab === 'info' && <RoomInfoTab roomId={roomId} />}
        {activeTab === 'members' && <MemberManageTab roomId={roomId} />}
        {activeTab === 'agents' && <AgentManageTab roomId={roomId} />}
        {activeTab === 'danger' && <DangerZoneTab roomId={roomId} />}
      </main>
    </div>
  );
}
