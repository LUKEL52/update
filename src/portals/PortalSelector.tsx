import { ArrowRight } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { PortalId } from '../shared/types.ts';
import { Button, EduvoLogo } from '../components/ui/index.ts';

export interface PortalSelectorProps {
  onSelectPortal: (portalId: PortalId) => void;
}

export function PortalSelector({ onSelectPortal }: PortalSelectorProps) {
  const { session, bootstrapStatus, openAuthModal } = useAuth();
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-zone top bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#/"
            aria-label="EDUVO Home"
            className="whitespace-nowrap shrink-0"
          >
            <EduvoLogo size="md" tone="light" />
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <button
              type="button"
              onClick={() => onSelectPortal('super-admin')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Super Admin
            </button>
            <button
              type="button"
              onClick={() => onSelectPortal('school-admin')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              School Admin
            </button>
            <button
              type="button"
              onClick={() => onSelectPortal('teacher')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Teacher
            </button>
            <button
              type="button"
              onClick={() => onSelectPortal('parent')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Parent
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {session ? (
              <Button
                size="sm"
                onClick={() =>
                  onSelectPortal(
                    session.activeMembership?.scope === 'platform'
                      ? 'super-admin'
                      : session.activeMembership?.roleKeys.includes('parent_guardian') &&
                          session.activeMembership.roleKeys.length === 1
                        ? 'parent'
                        : session.activeMembership?.roleKeys.includes('teacher') &&
                            session.activeMembership.roleKeys.length === 1
                          ? 'teacher'
                          : 'school-admin',
                  )
                }
              >
                Open workspace
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() =>
                  openAuthModal(bootstrapStatus?.bootstrapAvailable ? 'bootstrap' : 'login')
                }
              >
                {bootstrapStatus?.bootstrapAvailable ? 'Initial setup' : 'Sign in'}
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16 space-y-12">
          <section className="max-w-3xl space-y-4">
            <p className="text-xs font-medium text-slate-500">
              {APP_CONFIG.phaseLabel} · Ghana Multi-Tenant School Platform
            </p>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 leading-tight">
              Structured foundation for four role-separated school portals.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
              Sign in with your EDUVO account to manage schools, tenant memberships, role
              permissions, and audit logs. Once MySQL is connected in your environment, run the
              one-time Platform Super Admin setup to onboard your first school.
            </p>
          </section>

          <section aria-labelledby="portals-heading" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 pb-3 border-b border-slate-200">
              <h2 id="portals-heading" className="text-base font-semibold text-slate-900">
                Portal layout shells
              </h2>
              <p className="text-xs text-slate-500">
                Four isolated navigation shells · One modular monolith backend
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {APP_CONFIG.portals.map((portal, index) => (
                <article
                  key={portal.id}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 transition-colors hover:border-slate-300"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span>{portal.audience}</span>
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-slate-900">
                      {portal.name}
                    </h3>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                      {portal.description}
                    </p>
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
                    <span className="text-xs text-slate-500">
                      {portal.defaultRoleKeys.length}{' '}
                      {portal.defaultRoleKeys.length === 1 ? 'role scope' : 'role scopes'}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      iconRight={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => onSelectPortal(portal.id)}
                    >
                      Open shell
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section
            aria-labelledby="foundations-heading"
            className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6 border-t border-slate-200"
          >
            <div>
              <h2 id="foundations-heading" className="text-sm font-semibold text-slate-900">
                Strict tenant isolation
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Every school-owned table carries a verified school identifier, server-derived
                tenant context, and composite foreign keys so schools never cross paths.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Multi-membership identity
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                One user account can hold distinct school memberships and roles, supporting
                staff who are also parents or serve across approved roles.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Manual school onboarding
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Schools never register publicly. Only the Platform Super Admin creates school
                tenants and invites initial leadership accounts.
              </p>
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <EduvoLogo size="sm" tone="light" />
              <p className="text-xs text-slate-500">
                School management software built for clarity, security, and reliability.
              </p>
            </div>
            <nav
              aria-label="Footer navigation"
              className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-slate-600"
            >
              <button
                type="button"
                onClick={() => onSelectPortal('super-admin')}
                className="hover:text-slate-900 transition-colors cursor-pointer"
              >
                Super Admin
              </button>
              <button
                type="button"
                onClick={() => onSelectPortal('school-admin')}
                className="hover:text-slate-900 transition-colors cursor-pointer"
              >
                School Admin
              </button>
              <button
                type="button"
                onClick={() => onSelectPortal('teacher')}
                className="hover:text-slate-900 transition-colors cursor-pointer"
              >
                Teacher Portal
              </button>
              <button
                type="button"
                onClick={() => onSelectPortal('parent')}
                className="hover:text-slate-900 transition-colors cursor-pointer"
              >
                Parent Portal
              </button>
            </nav>
          </div>
          <div className="mt-6 pt-5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-400">
            <p>&copy; {new Date().getFullYear()} {APP_CONFIG.brandName}. All rights reserved.</p>
            <p>Multi-Tenant School Management Platform</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
