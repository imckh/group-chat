import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../api/client';
import ToastContainer from '../../components/common/Toast';
import { useToast } from '../../hooks/useToast';

interface AuditLog {
  id: string;
  createdAt: string;
  actorUsername: string;
  action: string;
  targetId?: string;
  roomId?: string;
  extra?: Record<string, unknown>;
}

interface AuditLogsResponse {
  logs: AuditLog[];
  total: number;
  page: number;
  limit: number;
}

const PAGE_SIZE = 30;

const ACTION_OPTIONS = [
  { value: '', label: '全部操作' },
  { value: 'ban_user', label: '封禁用户' },
  { value: 'unban_user', label: '解封用户' },
  { value: 'close_room', label: '关闭房间' },
  { value: 'reopen_room', label: '重开房间' },
  { value: 'ban_plugin', label: '封禁插件' },
  { value: 'unban_plugin', label: '解封插件' },
];

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(false);
  const { toasts, add: addToast, dismiss } = useToast();

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        ...(action ? { action } : {}),
        ...(startDate ? { startDate } : {}),
        ...(endDate ? { endDate } : {}),
      });
      const data = await apiFetch<AuditLogsResponse>(`/api/admin/audit-logs?${params}`);
      setLogs(data.logs ?? []);
      setTotal(data.total ?? 0);
    } catch (err) {
      addToast((err as Error).message || '获取审计日志失败', 'error', 4000);
    } finally {
      setLoading(false);
    }
  }, [page, action, startDate, endDate]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  function handleFilter(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    fetchLogs();
  }

  function handleReset() {
    setAction('');
    setStartDate('');
    setEndDate('');
    setPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function formatExtra(extra?: Record<string, unknown>) {
    if (!extra || Object.keys(extra).length === 0) return '-';
    return Object.entries(extra)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(', ');
  }

  return (
    <div>
      <h2 className="text-lg font-semibold text-gray-900 mb-4">审计日志</h2>

      <form onSubmit={handleFilter} className="flex flex-wrap gap-2 mb-4 items-end">
        <div>
          <label className="block text-xs text-gray-500 mb-1">操作类型</label>
          <select
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            value={action}
            onChange={(e) => setAction(e.target.value)}
          >
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">开始时间</label>
          <input
            type="date"
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">结束时间</label>
          <input
            type="date"
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 transition-colors"
        >
          筛选
        </button>
        <button
          type="button"
          onClick={handleReset}
          className="px-4 py-2 border border-gray-200 text-sm rounded-lg text-gray-600 hover:bg-gray-50"
        >
          重置
        </button>
      </form>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="text-center text-gray-400 py-12">加载中...</div>
        ) : logs.length === 0 ? (
          <div className="text-center text-gray-400 py-12">暂无日志</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-3 font-medium text-gray-600">时间</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">操作者</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">操作类型</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">目标 ID</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">房间</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">附加信息</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-500 whitespace-nowrap text-xs">
                    {new Date(log.createdAt).toLocaleString('zh-CN')}
                  </td>
                  <td className="px-4 py-3 text-gray-900">{log.actorUsername}</td>
                  <td className="px-4 py-3">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono">
                      {log.action}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs font-mono truncate max-w-[120px]">
                    {log.targetId ?? '-'}
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs font-mono truncate max-w-[120px]">
                    {log.roomId ?? '-'}
                  </td>
                  <td className="px-4 py-3 text-gray-400 text-xs truncate max-w-[200px]">
                    {formatExtra(log.extra)}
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

      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
