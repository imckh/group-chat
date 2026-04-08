import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../../core/stores/authStore';

export default function SuperAdminGuard({ children }: { children: React.ReactNode }) {
  const systemRole = useAuthStore((s) => s.systemRole);
  if (systemRole !== 'superadmin') return <Navigate to="/rooms" replace />;
  return <>{children}</>;
}
