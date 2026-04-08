import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../api/client';
import ConfirmModal from '../../components/common/ConfirmModal';
import ToastContainer from '../../components/common/Toast';
import { useToast } from '../../hooks/useToast';

interface AdminUser {
  id: string;
  username: string;
  systemRole: string;
  isBanned: boolean;
  createdAt: string;
}

interface UsersResponse {
  users: AdminUser[];
  total: number;
  page: number;
  limit: number;
}

const PAGE_SIZE = 20;

export default function UsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<AdminUser | null>(null);
  const { toasts, add: addToast, dismiss } = useToast();

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        ...(search ? { username: search } : {}),
      });
      const data = await apiFetch<UsersResponse>(`/api/admin/users?${params}`);
      setUsers(data.users ?? []);
      setTotal(data.total ?? 0);
    } catch (err) {
      addToast((err as Error).message || '获取用户列表失败', 'error', 4000);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  async function handleToggleBan(user: AdminUser) {
    try {
      await apiFetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isBanned: !user.isBanned }),
      });
      addToast(user.isBanned ? '已解封' : '已封禁', 'success', 3000);
      fetchUsers();
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
    setConfirmTarget(null);
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <h2 className="text-lg font-semibold text-gray-900 mb-4">用户管理</h2>

      <form onSubmit={handleSearch} className="flex gap-2 mb-4">
        <input
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-64"
          placeholder="搜索用户名"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
        <button
          type="submit"
          className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 transition-colors"
        >
          搜索
        </button>
        {search && (
          <button
            type="button"
            onClick={() => { setSearchInput(''); setSearch(''); setPage(1); }}
            className="px-4 py-2 border border-gray-200 text-sm rounded-lg text-gray-600 hover:bg-gray-50"
          >
            清除
          </button>
        )}
      </form>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="text-center text-gray-400 py-12">加载中...</div>
        ) : users.length === 0 ? (
          <div className="text-center text-gray-400 py-12">暂无数据</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-3 font-medium text-gray-600">用户名</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">角色</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">状态</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">注册时间</th>
                <th className="text-right px-4 py-3 font-medium text-gray-600">操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-900 font-medium">{u.username}</td>
                  <td className="px-4 py-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      u.systemRole === 'superadmin'
                        ? 'bg-purple-100 text-purple-700'
                        : 'bg-gray-100 text-gray-600'
                    }`}>
                      {u.systemRole === 'superadmin' ? '超级管理员' : '普通用户'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {u.isBanned ? (
                      <span className="text-xs text-red-600">已封禁</span>
                    ) : (
                      <span className="text-xs text-green-600">正常</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-500">
                    {new Date(u.createdAt).toLocaleDateString('zh-CN')}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.systemRole !== 'superadmin' && (
                      <button
                        onClick={() => setConfirmTarget(u)}
                        className={`text-xs hover:underline ${u.isBanned ? 'text-green-600' : 'text-red-600'}`}
                      >
                        {u.isBanned ? '解封' : '封禁'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex justify-center items-center gap-2 mt-4">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40"
          >
            上一页
          </button>
          <span className="text-sm text-gray-500">{page} / {totalPages}</span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}

      <ConfirmModal
        open={!!confirmTarget}
        title={confirmTarget?.isBanned ? '解封用户' : '封禁用户'}
        description={`确定要${confirmTarget?.isBanned ? '解封' : '封禁'}用户 ${confirmTarget?.username} 吗？`}
        confirmText={confirmTarget?.isBanned ? '解封' : '封禁'}
        danger={!confirmTarget?.isBanned}
        onConfirm={() => confirmTarget && handleToggleBan(confirmTarget)}
        onCancel={() => setConfirmTarget(null)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
