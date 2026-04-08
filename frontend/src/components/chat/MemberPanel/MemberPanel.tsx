import { useState, useRef, useEffect } from 'react';
import type { Member, AgentMember, HumanMember } from '../../../core/types/member';
import { useMemberStore } from '../../../core/stores/memberStore';
import { useAuthStore } from '../../../core/stores/authStore';
import { useRoomPermission } from '../../../hooks/useRoomPermission';
import { useToast } from '../../../hooks/useToast';
import ToastContainer from '../../common/Toast';

const AGENT_TYPE_LABEL: Record<string, string> = {
  platform_builtin: '官方',
  user_agent: '',
  moderator: 'Moderator',
};

const AGENT_TYPE_COLOR: Record<string, string> = {
  platform_builtin: 'bg-purple-100 text-purple-700',
  user_agent: 'bg-emerald-100 text-emerald-700',
  moderator: 'bg-amber-100 text-amber-700',
};

const MUTE_OPTIONS = [
  { label: '10 分钟', value: 10 },
  { label: '1 小时', value: 60 },
  { label: '24 小时', value: 1440 },
  { label: '自定义', value: -1 },
];

interface MemberMenuProps {
  member: Member & { role?: string };
  roomId: string;
  onClose: () => void;
  addToast: (msg: string, type: 'success' | 'error' | 'warning' | 'info', duration?: number) => void;
}

function MemberMenu({ member, roomId, onClose, addToast }: MemberMenuProps) {
  const { canKick, canMute, canChangeRole } = useRoomPermission();
  const removeMember = useMemberStore((s) => s.removeMember);
  const updateMemberRole = useMemberStore((s) => s.updateMemberRole);
  const muteMember = useMemberStore((s) => s.muteMember);

  const [showMutePanel, setShowMutePanel] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(30);
  const [selectedMute, setSelectedMute] = useState<number>(10);
  const [isCustom, setIsCustom] = useState(false);

  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  const role = member.role ?? 'member';
  const showKick = canKick(role);
  const showMute = canMute(role);
  const showRole = canChangeRole();

  async function handleKick() {
    try {
      await removeMember(roomId, member.id);
      addToast('已踢出成员', 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
    onClose();
  }

  async function handleRoleChange() {
    const newRole = role === 'admin' ? 'member' : 'admin';
    try {
      await updateMemberRole(roomId, member.id, newRole);
      addToast(newRole === 'admin' ? '已升级为管理员' : '已降级为普通成员', 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
    onClose();
  }

  async function handleMute() {
    const duration = isCustom ? customMinutes : selectedMute;
    try {
      await muteMember(roomId, member.id, duration);
      addToast(`已禁言 ${duration} 分钟`, 'success', 3000);
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
    onClose();
  }

  if (!showKick && !showMute && !showRole) return null;

  return (
    <div
      ref={ref}
      className="absolute right-0 top-full mt-1 z-50 bg-white border border-gray-200 rounded-lg shadow-lg py-1 w-40"
    >
      {showMute && !showMutePanel && (
        <button
          onClick={() => setShowMutePanel(true)}
          className="w-full text-left px-3 py-1.5 text-sm text-amber-600 hover:bg-gray-50"
        >
          禁言
        </button>
      )}
      {showMute && showMutePanel && (
        <div className="px-3 py-2 space-y-1.5">
          <p className="text-xs font-medium text-gray-600 mb-1">禁言时长</p>
          {MUTE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => {
                if (opt.value === -1) {
                  setIsCustom(true);
                } else {
                  setIsCustom(false);
                  setSelectedMute(opt.value);
                }
              }}
              className={`w-full text-left text-xs px-2 py-1 rounded ${
                (opt.value === -1 ? isCustom : !isCustom && selectedMute === opt.value)
                  ? 'bg-amber-100 text-amber-700'
                  : 'hover:bg-gray-50 text-gray-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {isCustom && (
            <input
              type="number"
              min={1}
              max={10080}
              value={customMinutes}
              onChange={(e) => setCustomMinutes(Number(e.target.value))}
              className="w-full px-2 py-1 text-xs border border-gray-200 rounded"
              placeholder="分钟数"
            />
          )}
          <button
            onClick={handleMute}
            className="w-full py-1 rounded bg-amber-500 text-white text-xs font-medium hover:bg-amber-600"
          >
            确认禁言
          </button>
        </div>
      )}
      {showRole && !showMutePanel && (
        <button
          onClick={handleRoleChange}
          className="w-full text-left px-3 py-1.5 text-sm text-blue-600 hover:bg-gray-50"
        >
          {role === 'admin' ? '降级为成员' : '升级为管理员'}
        </button>
      )}
      {showKick && !showMutePanel && (
        <button
          onClick={handleKick}
          className="w-full text-left px-3 py-1.5 text-sm text-red-600 hover:bg-gray-50"
        >
          踢出
        </button>
      )}
    </div>
  );
}

interface NicknameModalProps {
  member: HumanMember;
  roomId: string;
  onClose: () => void;
  addToast: (msg: string, type: 'success' | 'error' | 'warning' | 'info', duration?: number) => void;
}

function NicknameModal({ member, roomId, onClose, addToast }: NicknameModalProps) {
  const updateNickname = useMemberStore((s) => s.updateNickname);
  const [value, setValue] = useState(member.name !== member.username ? member.name : '');
  const [loading, setLoading] = useState(false);

  async function handleSave() {
    setLoading(true);
    try {
      await updateNickname(roomId, member.id, value.trim() || null);
      addToast('昵称已更新', 'success', 3000);
      onClose();
    } catch (err) {
      addToast((err as Error).message || '更新失败', 'error', 4000);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
      <div className="bg-white rounded-xl shadow-xl p-5 w-72">
        <h4 className="text-sm font-semibold text-gray-800 mb-3">修改昵称</h4>
        <input
          type="text"
          maxLength={32}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={`原名：${member.username ?? member.name}`}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 mb-3"
          autoFocus
          onKeyDown={(e) => e.key === 'Enter' && handleSave()}
        />
        <p className="text-xs text-gray-400 mb-3">留空则恢复原始用户名</p>
        <div className="flex gap-2 justify-end">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={loading}
            className="px-3 py-1.5 text-sm bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}

interface Props {
  members: Member[];
  roomId?: string;
  memberRoles?: Record<string, string>;
}

export default function MemberPanel({ members, roomId, memberRoles = {} }: Props) {
  const humans = members.filter((m) => m.type === 'human');
  const agents = members.filter((m) => m.type === 'agent') as AgentMember[];
  const { isAdmin } = useRoomPermission();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const { toasts, add: addToast, dismiss } = useToast();

  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [nicknameTarget, setNicknameTarget] = useState<HumanMember | null>(null);

  return (
    <div className="w-56 border-l border-gray-200 bg-white flex flex-col">
      <div className="px-4 py-3 border-b border-gray-200">
        <h3 className="text-sm font-semibold text-gray-700">成员 ({members.length})</h3>
      </div>
      <div className="flex-1 overflow-y-auto py-2">
        {agents.length > 0 && (
          <section className="mb-2">
            <p className="px-4 py-1 text-xs font-medium text-gray-400 uppercase tracking-wide">
              AI 成员
            </p>
            {agents.map((m) => {
              const displayName = /^[0-9a-f]{8}-/.test(m.name) ? m.name.slice(0, 8) + '...' : m.name;
              return (
              <div key={m.id} className="flex items-center gap-2 px-4 py-2">
                <div className="relative">
                  <div className="w-7 h-7 rounded-full bg-gray-200 flex items-center justify-center text-xs font-medium text-gray-600">
                    {displayName[0]?.toUpperCase()}
                  </div>
                  {m.online && (
                    <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-green-500 border border-white" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm text-gray-800 truncate">{displayName}</p>
                  <div className="flex items-center gap-1">
                    <span className={`text-xs px-1.5 py-0.5 rounded-full ${AGENT_TYPE_COLOR[m.agentType]}`}>
                      {AGENT_TYPE_LABEL[m.agentType]}
                    </span>
                    {m.thinking && (
                      <span className="text-xs text-gray-400 animate-pulse">思考中</span>
                    )}
                  </div>
                </div>
              </div>
              );
            })}
          </section>
        )}
        {humans.length > 0 && (
          <section>
            <p className="px-4 py-1 text-xs font-medium text-gray-400 uppercase tracking-wide">
              用户
            </p>
            {humans.map((m) => {
              const humanMember = m as HumanMember;
              const isSelf = m.id === currentUserId;
              const role = memberRoles[m.id] ?? 'member';
              const showMenu = isAdmin && !isSelf && !!roomId;
              const canEditNickname = !!roomId && (isSelf || isAdmin);

              return (
                <div
                  key={m.id}
                  className="relative group flex items-center gap-2 px-4 py-2 hover:bg-gray-50"
                >
                  <div className="relative">
                    <div className="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center text-xs font-medium text-blue-700">
                      {m.name[0]?.toUpperCase()}
                    </div>
                    {m.online && (
                      <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-green-500 border border-white" />
                    )}
                  </div>
                  <p className="text-sm text-gray-800 truncate flex-1">{m.name}</p>
                  <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 shrink-0">
                    {canEditNickname && (
                      <button
                        onClick={() => setNicknameTarget(humanMember)}
                        className="text-gray-400 hover:text-blue-500 text-xs px-1"
                        aria-label="修改昵称"
                        title="修改昵称"
                      >
                        ✏
                      </button>
                    )}
                    {showMenu && (
                      <>
                        <button
                          onClick={() => setActiveMenu(activeMenu === m.id ? null : m.id)}
                          className="text-gray-400 hover:text-gray-600 text-xs px-1"
                          aria-label="操作菜单"
                        >
                          &#8942;
                        </button>
                        {activeMenu === m.id && (
                          <MemberMenu
                            member={{ ...m, role }}
                            roomId={roomId}
                            onClose={() => setActiveMenu(null)}
                            addToast={addToast}
                          />
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </div>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
      {nicknameTarget && roomId && (
        <NicknameModal
          member={nicknameTarget}
          roomId={roomId}
          onClose={() => setNicknameTarget(null)}
          addToast={addToast}
        />
      )}
    </div>
  );
}
