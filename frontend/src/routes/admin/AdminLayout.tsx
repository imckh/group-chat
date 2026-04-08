import { NavLink, Outlet, useNavigate } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/admin/users', label: '用户管理' },
  { to: '/admin/rooms', label: '房间管理' },
  { to: '/admin/plugins', label: '插件管理' },
  { to: '/admin/audit-logs', label: '审计日志' },
];

export default function AdminLayout() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900">超级管理员后台</h1>
        <button
          onClick={() => navigate('/rooms')}
          className="text-sm text-blue-600 hover:text-blue-800 transition-colors"
        >
          ← 返回普通界面
        </button>
      </header>

      <div className="flex flex-1">
        <aside className="w-48 bg-white border-r border-gray-200 pt-4">
          <nav className="flex flex-col gap-1 px-2">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </aside>

        <main className="flex-1 p-6 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
