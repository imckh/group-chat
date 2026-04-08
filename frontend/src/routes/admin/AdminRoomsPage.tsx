import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../api/client';
import ConfirmModal from '../../components/common/ConfirmModal';
import ToastContainer from '../../components/common/Toast';
import { useToast } from '../../hooks/useToast';

interface AdminRoom {
  id: string;
  name: string;
  visibility: string;
  isActive: boolean;
  _count: {
    members: number;
    messages: number;
  };
  createdAt: string;
}

interface RoomsResponse {
  rooms: AdminRoom[];
  total: number;
  page: number;
  limit: number;
}

const PAGE_SIZE = 20;

export default function AdminRoomsPage() {
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<AdminRoom | null>(null);
  const { toasts, add: addToast, dismiss } = useToast();

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        ...(search ? { name: search } : {}),
      });
      const data = await apiFetch<RoomsResponse>(`/api/admin/rooms?${params}`);
      setRooms(data.rooms ?? []);
      setTotal(data.total ?? 0);
    } catch (err) {
      addToast((err as Error).message || '获取房间列表失败', 'error', 4000);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { fetchRooms(); }, [fetchRooms]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  async function handleToggleStatus(room: AdminRoom) {
    const newIsActive = !room.isActive;
    try {
      await apiFetch(`/api/admin/rooms/${room.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: newIsActive }),
      });
      addToast(newIsActive ? '房间已重开' : '房间已关闭', 'success', 3000);
      fetchRooms();
    } catch (err) {
      addToast((err as Error).message || '操作失败', 'error', 4000);
    }
    setConfirmTarget(null);
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const visibilityLabel: Record<string, string> = {
    public: '公开',
    private: '私密',
  };

  return (
    <div>
      <h2 className="text-lg font-semibold text-gray-900 mb-4">房间管理</h2>

      <form onSubmit={handleSearch} className="flex gap-2 mb-4">
        <input
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-64"
          placeholder="搜索房间名称"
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
        ) : rooms.length === 0 ? (
          <div className="text-center text-gray-400 py-12">暂无数据</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-3 font-medium text-gray-600">名称</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">可见性</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">状态</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">成员数</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">消息数</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">创建时间</th>
                <th className="text-right px-4 py-3 font-medium text-gray-600">操作</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.id} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-900 font-medium">{r.name}</td>
                  <td className="px-4 py-3 text-gray-500">
                    {visibilityLabel[r.visibility] ?? r.visibility}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      !r.isActive
                        ? 'bg-red-100 text-red-600'
                        : 'bg-green-100 text-green-700'
                    }`}>
                      {r.isActive ? '正常' : '已关闭'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-500">{r._count.members}</td>
                  <td className="px-4 py-3 text-gray-500">{r._count.messages}</td>
                  <td className="px-4 py-3 text-gray-500">
                    {new Date(r.createdAt).toLocaleDateString('zh-CN')}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => setConfirmTarget(r)}
                      className={`text-xs hover:underline ${
                        !r.isActive ? 'text-green-600' : 'text-red-600'
                      }`}
                    >
                      {!r.isActive ? '重开' : '关闭'}
                    </button>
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
        title={!confirmTarget?.isActive ? '重开房间' : '关闭房间'}
        description={`确定要${!confirmTarget?.isActive ? '重开' : '关闭'}房间「${confirmTarget?.name}」吗？`}
        confirmText={!confirmTarget?.isActive ? '重开' : '关闭'}
        danger={confirmTarget?.isActive}
        onConfirm={() => confirmTarget && handleToggleStatus(confirmTarget)}
        onCancel={() => setConfirmTarget(null)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
