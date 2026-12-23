import { useState, type ReactNode } from 'react';
import { ChevronRight, LogOut, Menu, X } from 'lucide-react';
import type { PortalId } from '../../shared/types.ts';
import { ROLE_MAP } from '../../shared/constants.ts';
import { APP_CONFIG } from '../../config/appConfig.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { ApiClientError } from '../../services/apiClient.ts';
import { EduvoLogo } from '../ui/EduvoLogo.tsx';
import { SchoolLogoBadge } from '../ui/SchoolLogoBadge.tsx';
import { UserAvatar } from '../ui/UserAvatar.tsx';
import { ProfileModal } from '../profile/ProfileModal.tsx';

export interface PortalNavItem {
  id: string;
  label: string;
  section?: string;
}

export interface PortalShellProps {
  portalId: PortalId;
  portalName: string;
  roleContextLabel: string;
  navItems: PortalNavItem[];
  activeNavId: string;
  onSelectNav: (navId: string) => void;
  onSwitchPortal: (target: PortalId | 'selector') => void;
  headerAction?: ReactNode;
  children: ReactNode;
}

export function PortalShell({
  portalId,
  portalName,
  roleContextLabel,
  navItems,
  activeNavId,
  onSelectNav,
  onSwitchPortal,
  headerAction,
  children,
}: PortalShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [switchingMembership, setSwitchingMembership] = useState(false);
  const { session, bootstrapStatus, openAuthModal, switchMembership, logout } = useAuth();
  const toast = useToast();

  const activeItem = navItems.find((item) => item.id === activeNavId) ?? navItems[0];
  const activeMemberships = session?.memberships.filter((m) => m.status === 'active') ?? [];

  const activeRoleLabel = session?.activeMembership?.roleKeys?.length
    ? session.activeMembership.roleKeys.map((rk) => ROLE_MAP[rk]?.label ?? rk).join(', ')
    : 'No active role';

  const handleSwitchMembership = async (membershipId: string) => {
    setSwitchingMembership(true);
    try {
      const next = await switchMembership(membershipId);
      const targetName =
        next.activeMembership?.scope === 'platform'
          ? 'Platform Super Admin'
          : next.activeMembership?.schoolName ?? 'School workspace';
      toast.success(`Switched to ${targetName}.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to switch membership.');
    } finally {
      setSwitchingMembership(false);
    }
  };

  const groupedSections = navItems.reduce<Array<{ heading: string; items: PortalNavItem[] }>>(
    (groups, item) => {
      const heading = item.section ?? 'Workspace';
      const existing = groups.find((group) => group.heading === heading);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.push({ heading, items: [item] });
      }
      return groups;
    },
    [],
  );

  const renderSidebarContent = (onItemClick?: () => void) => (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200">
        <button
          type="button"
          onClick={() => {
            onSwitchPortal('selector');
            onItemClick?.();
          }}
          aria-label="EDUVO Portals"
          className="text-left whitespace-nowrap shrink-0 cursor-pointer transition-opacity hover:opacity-85"
        >
          <EduvoLogo size="md" tone="light" />
        </button>
        {onItemClick && (
          <button
            type="button"
            onClick={onItemClick}
            aria-label="Close navigation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
        {session?.activeMembership?.schoolId && (
          <div className="flex items-center gap-2.5 min-w-0">
            <SchoolLogoBadge
              schoolId={session.activeMembership.schoolId}
              schoolName={session.activeMembership.schoolName}
              logoUrl={session.activeMembership.schoolLogoUrl}
              hasLogo={Boolean(
                session.activeMembership.schoolLogoObjectKey ||
                  session.activeMembership.schoolLogoUrl,
              )}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {session.activeMembership.schoolName ?? portalName}
              </p>
              {session.activeMembership.schoolCode && (
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  {session.activeMembership.schoolCode}
                </p>
              )}
            </div>
          </div>
        )}

        {session ? (
          <button
            type="button"
            onClick={() => {
              setProfileOpen(true);
              onItemClick?.();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition hover:bg-white hover:ring-1 hover:ring-slate-200 cursor-pointer"
          >
            <UserAvatar
              userId={session.user.id}
              fullName={session.user.fullName}
              avatarUrl={session.user.avatarUrl}
              hasAvatar={Boolean(session.user.avatarObjectKey || session.user.avatarUrl)}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {session.user.fullName}
              </p>
              <p className="text-[11px] text-slate-500 truncate">{activeRoleLabel}</p>
            </div>
          </button>
        ) : (
          <div className="px-1">
            <p className="text-xs font-medium text-slate-500">Portal workspace</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900 truncate">{portalName}</p>
            <p className="mt-0.5 text-xs text-slate-500 truncate">{roleContextLabel}</p>
          </div>
        )}
      </div>

      <nav
        aria-label={`${portalName} navigation`}
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
      >
        {groupedSections.map((group) => (
          <div key={group.heading} className="space-y-1">
            <p className="px-3 pb-1 text-xs font-medium text-slate-400">
              {group.heading}
            </p>
            {group.items.map((item) => {
              const isActive = item.id === activeNavId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectNav(item.id);
                    onItemClick?.();
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex w-full items-center rounded-md px-3 py-2 text-left text-sm whitespace-nowrap transition-colors duration-150 cursor-pointer min-h-[40px] ${
                    isActive
                      ? 'bg-brand-50 text-brand-800 font-medium'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 font-normal'
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200 p-4 space-y-2">
        <p className="px-1 text-xs text-slate-500">Switch portal shell</p>
        <div className="grid grid-cols-1 gap-1">
          {APP_CONFIG.portals.map((portal) => {
            const isCurrent = portal.id === portalId;
            return (
              <button
                key={portal.id}
                type="button"
                onClick={() => {
                  if (!isCurrent) {
                    onSwitchPortal(portal.id);
                  }
                  onItemClick?.();
                }}
                disabled={isCurrent}
                className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors min-h-[34px] whitespace-nowrap ${
                  isCurrent
                    ? 'bg-slate-100 text-slate-900 font-medium cursor-default'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer'
                }`}
              >
                <span className="truncate">{portal.shortName}</span>
                {isCurrent && <span className="text-xs text-slate-400">Current</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {renderSidebarContent()}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-10 w-72 max-w-[85vw]">
            {renderSidebarContent(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex flex-1 flex-col min-w-0 lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer lg:hidden shrink-0"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <button
                type="button"
                onClick={() => onSwitchPortal('selector')}
                className="text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer hidden sm:inline"
              >
                Portals
              </button>
              <ChevronRight
                className="h-4 w-4 text-slate-300 shrink-0 hidden sm:inline"
                aria-hidden="true"
              />
              <span className="text-slate-500 whitespace-nowrap truncate hidden md:inline">
                {portalName}
              </span>
              <ChevronRight
                className="h-4 w-4 text-slate-300 shrink-0 hidden md:inline"
                aria-hidden="true"
              />
              <span className="font-medium text-slate-900 truncate">
                {activeItem?.label ?? 'Overview'}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {headerAction}
            {session ? (
              <>
                {activeMemberships.length > 1 && (
                  <select
                    aria-label="Switch active membership"
                    value={session.activeMembership?.id ?? ''}
                    disabled={switchingMembership}
                    onChange={(event) => void handleSwitchMembership(event.target.value)}
                    className="hidden sm:block h-9 max-w-[200px] rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 disabled:opacity-60"
                  >
                    {activeMemberships.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.scope === 'platform'
                          ? 'Platform Super Admin'
                          : `${m.schoolName ?? m.schoolCode ?? 'School'} (${m.roleKeys[0] ?? 'member'})`}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setProfileOpen(true)}
                  aria-label="Open profile and avatar settings"
                  title="My profile picture & account"
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:border-slate-300 cursor-pointer shrink-0"
                >
                  <UserAvatar
                    userId={session.user.id}
                    fullName={session.user.fullName}
                    avatarUrl={session.user.avatarUrl}
                    hasAvatar={Boolean(session.user.avatarObjectKey || session.user.avatarUrl)}
                    size="xs"
                  />
                  <span className="hidden md:inline max-w-[110px] truncate">
                    {session.user.fullName.split(' ')[0]}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[36px]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() =>
                  openAuthModal(bootstrapStatus?.bootstrapAvailable ? 'bootstrap' : 'login')
                }
                className="rounded-md bg-brand-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-800 whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[36px]"
              >
                {bootstrapStatus?.bootstrapAvailable ? 'Initial setup' : 'Sign in'}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto max-w-6xl space-y-6">{children}</div>
        </main>

        <footer className="border-t border-slate-200 bg-white px-4 py-5 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500">
            <p>&copy; {new Date().getFullYear()} {APP_CONFIG.brandName}. All rights reserved.</p>
            <p className="text-slate-400">School Management Platform</p>
          </div>
        </footer>
      </div>

      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
    </div>
  );
}
