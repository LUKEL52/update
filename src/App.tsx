import { useEffect, useState } from 'react';
import type { PortalId } from './shared/types.ts';
import { AuthProvider } from './context/AuthContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import { ToastContainer } from './components/ui/ToastContainer.tsx';
import { AuthModal } from './components/auth/AuthModal.tsx';
import { PortalSelector } from './portals/PortalSelector.tsx';
import { SuperAdminPortal } from './portals/SuperAdminPortal.tsx';
import { SchoolAdminPortal } from './portals/SchoolAdminPortal.tsx';
import { TeacherPortal } from './portals/TeacherPortal.tsx';
import { ParentPortal } from './portals/ParentPortal.tsx';

type RouteView = PortalId | 'selector';

function parseHashToView(hash: string): RouteView {
  switch (hash) {
    case '#/admin':
      return 'super-admin';
    case '#/school':
      return 'school-admin';
    case '#/teacher':
      return 'teacher';
    case '#/parent':
      return 'parent';
    default:
      return 'selector';
  }
}

function viewToHash(view: RouteView): string {
  switch (view) {
    case 'super-admin':
      return '#/admin';
    case 'school-admin':
      return '#/school';
    case 'teacher':
      return '#/teacher';
    case 'parent':
      return '#/parent';
    default:
      return '#/';
  }
}

function AppContent() {
  const [view, setView] = useState<RouteView>(() => parseHashToView(window.location.hash));

  useEffect(() => {
    const handleHashChange = () => {
      setView(parseHashToView(window.location.hash));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigate = (next: RouteView) => {
    setView(next);
    const nextHash = viewToHash(next);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  switch (view) {
    case 'super-admin':
      return <SuperAdminPortal onSwitchPortal={navigate} />;
    case 'school-admin':
      return <SchoolAdminPortal onSwitchPortal={navigate} />;
    case 'teacher':
      return <TeacherPortal onSwitchPortal={navigate} />;
    case 'parent':
      return <ParentPortal onSwitchPortal={navigate} />;
    default:
      return <PortalSelector onSelectPortal={navigate} />;
  }
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppContent />
        <AuthModal />
        <ToastContainer />
      </AuthProvider>
    </ToastProvider>
  );
}
