import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from './core/stores/authStore';
import LoginPage from './routes/LoginPage';
import RoomListPage from './routes/RoomListPage';
import ChatRoomPage from './routes/ChatRoomPage';
import RoomSettingsPage from './routes/RoomSettingsPage';
import SuperAdminGuard from './components/common/SuperAdminGuard';
import AdminLayout from './routes/admin/AdminLayout';
import UsersPage from './routes/admin/UsersPage';
import AdminRoomsPage from './routes/admin/AdminRoomsPage';
import AdminPluginsPage from './routes/admin/AdminPluginsPage';
import AuditLogsPage from './routes/admin/AuditLogsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/rooms"
            element={
              <RequireAuth>
                <RoomListPage />
              </RequireAuth>
            }
          />
          <Route
            path="/rooms/:roomId"
            element={
              <RequireAuth>
                <ChatRoomPage />
              </RequireAuth>
            }
          />
          <Route
            path="/rooms/:roomId/settings"
            element={
              <RequireAuth>
                <RoomSettingsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireAuth>
                <SuperAdminGuard>
                  <AdminLayout />
                </SuperAdminGuard>
              </RequireAuth>
            }
          >
            <Route index element={<Navigate to="/admin/users" replace />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="rooms" element={<AdminRoomsPage />} />
            <Route path="plugins" element={<AdminPluginsPage />} />
            <Route path="audit-logs" element={<AuditLogsPage />} />
          </Route>
          <Route path="/" element={<Navigate to="/rooms" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
