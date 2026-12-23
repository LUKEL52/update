import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PortalShell, type PortalNavItem } from '../components/layout/PortalShell.tsx';
import { SchoolAcademicsViews } from './school/SchoolAcademicsViews.tsx';
import { SchoolExamsFeesViews } from './school/SchoolExamsFeesViews.tsx';
import { SchoolPhase6Views } from './school/SchoolPhase6Views.tsx';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  FormField,
  Input,
  Modal,
  PageHeader,
  SchoolLogoBadge,
  Select,
  UserAvatar,
  type DataTableColumn,
} from '../components/ui/index.ts';
import { GHANA_REGIONS } from '../config/appConfig.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { apiClient, ApiClientError } from '../services/apiClient.ts';
import type {
  AuditLogDto,
  MembershipStatus,
  PortalId,
  RoleKey,
  SchoolMembershipWithUserDto,
  SchoolRecordDto,
} from '../shared/types.ts';
import {
  SCHOOL_ROLE_KEYS,
  validateCreateSchoolMembership,
  validateSchoolSettings,
} from '../shared/validation.ts';

const NAV_ITEMS: PortalNavItem[] = [
  { id: 'overview', label: 'Overview', section: 'Administration' },
  { id: 'memberships', label: 'Memberships & Roles', section: 'Operations' },
  { id: 'settings', label: 'School Settings', section: 'Operations' },
  { id: 'subscription', label: 'Subscription Status', section: 'Operations' },
  { id: 'audit-logs', label: 'School Audit Logs', section: 'Operations' },
  { id: 'students', label: 'Students & Admissions', section: 'People' },
  { id: 'teachers', label: 'Teachers & Staff', section: 'People' },
  { id: 'parents', label: 'Parents & Guardians', section: 'People' },
  { id: 'classes', label: 'Classes & Subjects', section: 'Academics' },
  { id: 'exams', label: 'Exams & Results', section: 'Academics' },
  { id: 'reports', label: 'Report Cards', section: 'Academics' },
  { id: 'fees', label: 'Fees & Payments', section: 'Finance' },
  { id: 'communications', label: 'Communications & SMS', section: 'Operations' },
  { id: 'certificates', label: 'Certificates & Awards', section: 'Academics' },
];

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-GH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function SchoolAdminPortal({
  onSwitchPortal,
}: {
  onSwitchPortal: (target: PortalId | 'selector') => void;
}) {
  const { token, session, bootstrapStatus, openAuthModal, hasPermission } = useAuth();
  const toast = useToast();
  const [activeNav, setActiveNav] = useState('overview');

  // Settings state
  const [school, setSchool] = useState<SchoolRecordDto | null>(null);
  const [settingsName, setSettingsName] = useState('');
  const [settingsRegion, setSettingsRegion] = useState('');
  const [settingsEmail, setSettingsEmail] = useState('');
  const [settingsPhone, setSettingsPhone] = useState('');
  const [settingsAddress, setSettingsAddress] = useState('');
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>({});
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [settingsFetchError, setSettingsFetchError] = useState<string | null>(null);

  // Memberships state
  const [memberships, setMemberships] = useState<SchoolMembershipWithUserDto[]>([]);
  const [membershipsLoading, setMembershipsLoading] = useState(false);
  const [membershipsError, setMembershipsError] = useState<string | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);

  // Add membership modal
  const [addOpen, setAddOpen] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<RoleKey>('teacher');
  const [memberPassword, setMemberPassword] = useState('');
  const [memberErrors, setMemberErrors] = useState<Record<string, string>>({});
  const [memberSubmitError, setMemberSubmitError] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);

  // School Audit Logs state
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const databaseConfigured = bootstrapStatus?.databaseConfigured === true;
  const isSchoolScoped = session?.activeMembership?.scope === 'school';
  const canReadSettings = Boolean(token && isSchoolScoped && hasPermission('school.settings.read'));
  const canWriteSettings = Boolean(token && isSchoolScoped && hasPermission('school.settings.write'));
  const canReadMemberships = Boolean(
    token && isSchoolScoped && hasPermission('school.memberships.read'),
  );
  const canManageMemberships = Boolean(
    token && isSchoolScoped && hasPermission('school.memberships.manage'),
  );
  const canReadAudit = Boolean(token && isSchoolScoped && hasPermission('school.audit.read'));

  const loadSettings = useCallback(async () => {
    if (!token || !isSchoolScoped || !hasPermission('school.settings.read')) {
      return;
    }
    setSettingsLoading(true);
    setSettingsFetchError(null);
    try {
      const record = await apiClient.getSchoolSettings(token);
      setSchool(record);
      setSettingsName(record.name);
      setSettingsRegion(record.region);
      setSettingsEmail(record.contactEmail ?? '');
      setSettingsPhone(record.phone ?? '');
      setSettingsAddress(record.address ?? '');
    } catch (err) {
      setSettingsFetchError(
        err instanceof ApiClientError ? err.message : 'Unable to load school settings.',
      );
    } finally {
      setSettingsLoading(false);
    }
  }, [token, isSchoolScoped, hasPermission]);

  const loadMemberships = useCallback(async () => {
    if (!token || !isSchoolScoped || !hasPermission('school.memberships.read')) {
      return;
    }
    setMembershipsLoading(true);
    setMembershipsError(null);
    try {
      const rows = await apiClient.listSchoolMemberships(token);
      setMemberships(rows);
    } catch (err) {
      setMembershipsError(
        err instanceof ApiClientError ? err.message : 'Unable to load school memberships.',
      );
    } finally {
      setMembershipsLoading(false);
    }
  }, [token, isSchoolScoped, hasPermission]);

  const loadAuditLogs = useCallback(async () => {
    if (!token || !isSchoolScoped || !hasPermission('school.audit.read')) {
      return;
    }
    setAuditLoading(true);
    setAuditError(null);
    try {
      const rows = await apiClient.listSchoolAuditLogs(token, 50);
      setAuditLogs(rows);
    } catch (err) {
      setAuditError(
        err instanceof ApiClientError ? err.message : 'Unable to load school audit logs.',
      );
    } finally {
      setAuditLoading(false);
    }
  }, [token, isSchoolScoped, hasPermission]);

  useEffect(() => {
    if (activeNav === 'settings' && canReadSettings) {
      void loadSettings();
    }
    if (activeNav === 'memberships' && canReadMemberships) {
      void loadMemberships();
    }
    if (activeNav === 'audit-logs' && canReadAudit) {
      void loadAuditLogs();
    }
  }, [
    activeNav,
    canReadSettings,
    canReadMemberships,
    canReadAudit,
    loadSettings,
    loadMemberships,
    loadAuditLogs,
  ]);

  const handleSaveSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !canWriteSettings) return;

    const validated = validateSchoolSettings({
      name: settingsName,
      region: settingsRegion,
      contactEmail: settingsEmail,
      phone: settingsPhone,
      address: settingsAddress,
    });
    if (!validated.ok || !validated.value) {
      setSettingsErrors(validated.errors);
      setSettingsMessage(null);
      return;
    }

    setSettingsErrors({});
    setSettingsMessage(null);
    setSettingsFetchError(null);
    setSettingsSaving(true);
    try {
      const updated = await apiClient.updateSchoolSettings(token, validated.value);
      setSchool(updated);
      setSettingsMessage('School settings saved successfully.');
      toast.success('School settings saved successfully.');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) {
          setSettingsErrors(err.fields);
        }
        setSettingsFetchError(err.message);
        toast.error(err.message);
      } else {
        const msg = 'Unable to save school settings.';
        setSettingsFetchError(msg);
        toast.error(msg);
      }
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleAddMember = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;

    const validated = validateCreateSchoolMembership({
      fullName: memberName,
      email: memberEmail,
      roleKeys: [memberRole],
      temporaryPassword: memberPassword || undefined,
    });
    if (!validated.ok || !validated.value) {
      setMemberErrors(validated.errors);
      setMemberSubmitError(null);
      return;
    }

    setMemberErrors({});
    setMemberSubmitError(null);
    setAddingMember(true);
    try {
      const created = await apiClient.addSchoolMembership(token, validated.value);
      setMemberships((prev) => [created, ...prev]);
      setAddOpen(false);
      setMemberName('');
      setMemberEmail('');
      setMemberPassword('');
      toast.success(`Added ${created.userFullName} to your school.`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) {
          setMemberErrors(err.fields);
        }
        setMemberSubmitError(err.message);
        toast.error(err.message);
      } else {
        const msg = 'Could not add member.';
        setMemberSubmitError(msg);
        toast.error(msg);
      }
    } finally {
      setAddingMember(false);
    }
  };

  const handleMembershipStatus = async (
    membership: SchoolMembershipWithUserDto,
    nextStatus: MembershipStatus,
  ) => {
    if (!token) return;
    setStatusBusyId(membership.id);
    setMembershipsError(null);
    try {
      const updated = await apiClient.updateSchoolMembershipStatus(
        token,
        membership.id,
        nextStatus,
      );
      setMemberships((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      toast.success(`Updated ${membership.userFullName} status to ${nextStatus}.`);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Could not update membership status.';
      setMembershipsError(msg);
      toast.error(msg);
    } finally {
      setStatusBusyId(null);
    }
  };

  const membershipColumns: DataTableColumn<SchoolMembershipWithUserDto>[] = [
    {
      key: 'user',
      header: 'Member',
      render: (row) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <UserAvatar
            userId={row.userId}
            fullName={row.userFullName}
            avatarUrl={row.userAvatarUrl}
            hasAvatar={Boolean(row.userAvatarObjectKey || row.userAvatarUrl)}
            size="sm"
          />
          <div className="min-w-0">
            <p className="font-medium text-slate-900 truncate">{row.userFullName}</p>
            <p className="mt-0.5 text-xs text-slate-500 truncate">{row.userEmail}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Assigned roles',
      render: (row) => (
        <span className="font-mono text-xs text-slate-700">{row.roleKeys.join(', ')}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <span
          className={`text-xs font-medium capitalize whitespace-nowrap ${
            row.status === 'active'
              ? 'text-brand-700'
              : row.status === 'invited'
                ? 'text-amber-700'
                : 'text-rose-700'
          }`}
        >
          {row.status}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) =>
        canManageMemberships ? (
          <div className="flex items-center gap-2 whitespace-nowrap">
            {row.status !== 'active' && (
              <Button
                variant="secondary"
                size="sm"
                loading={statusBusyId === row.id}
                onClick={() => void handleMembershipStatus(row, 'active')}
              >
                Activate
              </Button>
            )}
            {row.status !== 'revoked' && (
              <Button
                variant="ghost"
                size="sm"
                loading={statusBusyId === row.id}
                onClick={() => void handleMembershipStatus(row, 'revoked')}
              >
                Revoke
              </Button>
            )}
          </div>
        ) : (
          <span className="text-xs text-slate-400">Read only</span>
        ),
    },
  ];

  const auditColumns: DataTableColumn<AuditLogDto>[] = [
    {
      key: 'createdAt',
      header: 'Timestamp',
      render: (row) => (
        <span className="font-mono text-xs text-slate-600 whitespace-nowrap">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-medium text-slate-900">{row.action}</p>
          <p className="mt-0.5 text-xs text-slate-500">{row.resourceType}</p>
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => (
        <span className="text-xs text-slate-600">{row.actorEmail ?? row.actorUserId.slice(0, 8)}</span>
      ),
    },
  ];

  const renderTenantGate = (title: string, description: string) => (
    <Card padded={false}>
      <EmptyState
        title={!databaseConfigured ? 'MySQL connection required' : title}
        description={
          !databaseConfigured
            ? 'Configure DATABASE_URL in .env and run Prisma migrations to access school-scoped settings, memberships, and audit logs.'
            : description
        }
        action={
          !session || !databaseConfigured ? (
            <Button size="sm" onClick={() => openAuthModal('login')}>
              {!databaseConfigured ? 'View MySQL setup steps' : 'Sign in'}
            </Button>
          ) : undefined
        }
      />
    </Card>
  );

  return (
    <PortalShell
      portalId="school-admin"
      portalName="School Administration"
      roleContextLabel="Proprietor · Headteacher · Accountant · Secretary · Academic Officer"
      navItems={NAV_ITEMS}
      activeNavId={activeNav}
      onSelectNav={setActiveNav}
      onSwitchPortal={onSwitchPortal}
    >
      {activeNav === 'overview' && (
        <>
          <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4 min-w-0">
              {session?.activeMembership?.schoolId && (
                <SchoolLogoBadge
                  schoolId={session.activeMembership.schoolId}
                  schoolName={session.activeMembership.schoolName}
                  logoUrl={session.activeMembership.schoolLogoUrl}
                  hasLogo={Boolean(
                    session.activeMembership.schoolLogoObjectKey ||
                      session.activeMembership.schoolLogoUrl,
                  )}
                  size="lg"
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-brand-700">
                  Portal 02 · School Administration
                </p>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 truncate">
                  {session?.activeMembership?.schoolName ?? 'School Administration'}
                </h1>
                <p className="mt-0.5 text-sm text-slate-500">
                  Tenant-scoped workspace for admissions, academics, exams, report cards, fees,
                  notices, SMS credits, and certificates.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                role: 'Proprietor / Owner',
                scope: 'School governance, settings, memberships, audit logs, subscription oversight, and full reporting.',
              },
              {
                role: 'Headteacher',
                scope: 'Daily academic leadership, admissions, classes, exam publication, report card remarks, and staff oversight.',
              },
              {
                role: 'Accountant',
                scope: 'GHS fee items, student term invoices, payment recording, non-destructive reversals, and receipts.',
              },
              {
                role: 'Secretary',
                scope: 'Student admissions, parent/guardian profiles, verified ward links, and membership visibility.',
              },
              {
                role: 'Academic Officer',
                scope: 'Academic years, Ghana 3-term calendars, classes, subjects, teacher assignments, exams, and report cards.',
              },
            ].map((item) => (
              <Card key={item.role} title={item.role}>
                <p className="text-sm text-slate-600 leading-relaxed">{item.scope}</p>
              </Card>
            ))}
          </div>

          <Card title="Tenant isolation guarantee">
            <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
              Every protected endpoint derives its <code className="font-mono text-xs text-slate-900">schoolId</code>{' '}
              strictly from the authenticated session’s active membership on the server and rejects any mismatched
              browser-supplied school identifier. Composite InnoDB foreign keys enforce isolation at the database layer.
            </p>
          </Card>
        </>
      )}

      {activeNav === 'settings' && (
        <>
          <PageHeader
            meta="Phase 2 · Tenant Configuration"
            title="School Settings"
            description="Manage official school identity and contact details scoped strictly to your active school membership."
          />

          {!databaseConfigured || !canReadSettings ? (
            renderTenantGate(
              session ? 'School membership required' : 'Sign in to view school settings',
              session
                ? 'Switch to an active school membership with school.settings.read permission to view or update settings.'
                : 'Sign in with a school leadership or administrative account.',
            )
          ) : (
            <Card
              title={school ? `${school.name} (${school.code})` : 'School profile'}
              description={
                canWriteSettings
                  ? 'You have write access to update these school details.'
                  : 'Read-only view based on your active role permissions.'
              }
            >
              {settingsLoading ? (
                <p className="text-sm text-slate-500">Loading school settings...</p>
              ) : (
                <form onSubmit={handleSaveSettings} className="space-y-4" noValidate>
                  {settingsFetchError && (
                    <p
                      role="alert"
                      className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
                    >
                      {settingsFetchError}
                    </p>
                  )}
                  {settingsMessage && (
                    <p
                      role="status"
                      className="rounded-md border border-brand-100 bg-brand-50 px-3.5 py-2.5 text-sm text-brand-800"
                    >
                      {settingsMessage}
                    </p>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField id="st-name" label="School name" required error={settingsErrors.name}>
                      <Input
                        id="st-name"
                        value={settingsName}
                        onChange={(e) => setSettingsName(e.target.value)}
                        disabled={!canWriteSettings}
                        hasError={Boolean(settingsErrors.name)}
                      />
                    </FormField>
                    <FormField id="st-region" label="Region" required error={settingsErrors.region}>
                      <Select
                        id="st-region"
                        value={settingsRegion}
                        onChange={(e) => setSettingsRegion(e.target.value)}
                        disabled={!canWriteSettings}
                        hasError={Boolean(settingsErrors.region)}
                      >
                        <option value="">Select a region</option>
                        {GHANA_REGIONS.map((region) => (
                          <option key={region} value={region}>
                            {region}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                    <FormField
                      id="st-email"
                      label="Contact email"
                      required
                      error={settingsErrors.contactEmail}
                    >
                      <Input
                        id="st-email"
                        type="email"
                        value={settingsEmail}
                        onChange={(e) => setSettingsEmail(e.target.value)}
                        disabled={!canWriteSettings}
                        hasError={Boolean(settingsErrors.contactEmail)}
                      />
                    </FormField>
                    <FormField id="st-phone" label="Phone" error={settingsErrors.phone}>
                      <Input
                        id="st-phone"
                        value={settingsPhone}
                        onChange={(e) => setSettingsPhone(e.target.value)}
                        disabled={!canWriteSettings}
                      />
                    </FormField>
                  </div>
                  <FormField id="st-address" label="Address" error={settingsErrors.address}>
                    <Input
                      id="st-address"
                      value={settingsAddress}
                      onChange={(e) => setSettingsAddress(e.target.value)}
                      disabled={!canWriteSettings}
                    />
                  </FormField>
                  {canWriteSettings && (
                    <div className="flex justify-end pt-2 border-t border-slate-100">
                      <Button type="submit" loading={settingsSaving}>
                        Save settings
                      </Button>
                    </div>
                  )}
                </form>
              )}
            </Card>
          )}
        </>
      )}

      {activeNav === 'memberships' && (
        <>
          <PageHeader
            meta="Phase 2 · Access Control"
            title="Memberships & Roles"
            description="Assign roles within this school only. One user identity can belong to multiple schools independently."
            action={
              canManageMemberships ? (
                <Button size="sm" onClick={() => setAddOpen(true)}>
                  Add member
                </Button>
              ) : undefined
            }
          />

          {!databaseConfigured || !canReadMemberships ? (
            renderTenantGate(
              session ? 'Membership permission required' : 'Sign in to manage memberships',
              session
                ? 'Switch to a school leadership membership with school.memberships.read permission.'
                : 'Sign in with a Proprietor, Headteacher, or Secretary membership.',
            )
          ) : (
            <Card
              title="School memberships"
              description="Loaded from GET /api/v1/school/memberships."
              action={
                <Button variant="secondary" size="sm" onClick={() => void loadMemberships()}>
                  Refresh
                </Button>
              }
              padded={false}
            >
              <DataTable
                columns={membershipColumns}
                rows={memberships}
                rowKey={(row) => row.id}
                loading={membershipsLoading}
                error={membershipsError}
                onRetry={() => void loadMemberships()}
                emptyTitle="No memberships yet"
                emptyDescription="Add teachers, administrators, or parent accounts for this school."
                caption="School memberships"
              />
            </Card>
          )}
        </>
      )}

      {activeNav === 'audit-logs' && (
        <>
          <PageHeader
            meta="Phase 2 · School Traceability"
            title="School Audit Logs"
            description="Immutable record of changes scoped strictly to your active school."
          />

          {!databaseConfigured || !canReadAudit ? (
            renderTenantGate(
              session ? 'Audit permission required' : 'Sign in to view school audit logs',
              session
                ? 'Switch to a Proprietor or Headteacher membership with school.audit.read permission.'
                : 'Sign in with a school leadership account.',
            )
          ) : (
            <Card
              title="Recent school events"
              description="Loaded from GET /api/v1/audit-logs/school."
              action={
                <Button variant="secondary" size="sm" onClick={() => void loadAuditLogs()}>
                  Refresh
                </Button>
              }
              padded={false}
            >
              <DataTable
                columns={auditColumns}
                rows={auditLogs}
                rowKey={(row) => row.id}
                loading={auditLoading}
                error={auditError}
                onRetry={() => void loadAuditLogs()}
                emptyTitle="No school events logged yet"
                emptyDescription="Settings updates and membership changes for this school will appear here."
                caption="School audit log entries"
              />
            </Card>
          )}
        </>
      )}

      {(activeNav === 'students' ||
        activeNav === 'teachers' ||
        activeNav === 'parents' ||
        activeNav === 'classes') && (
        <SchoolAcademicsViews section={activeNav} renderGate={renderTenantGate} />
      )}

      {(activeNav === 'exams' ||
        activeNav === 'reports' ||
        activeNav === 'fees' ||
        activeNav === 'subscription') && (
        <SchoolExamsFeesViews section={activeNav} renderGate={renderTenantGate} />
      )}

      {(activeNav === 'communications' || activeNav === 'certificates') && (
        <SchoolPhase6Views section={activeNav} renderGate={renderTenantGate} />
      )}

      <Modal
        open={addOpen}
        title="Add school member"
        description="Creates or links a user account strictly within your current school."
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={handleAddMember} className="space-y-4" noValidate>
          {memberSubmitError && (
            <p
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
            >
              {memberSubmitError}
            </p>
          )}
          <FormField id="mem-name" label="Full name" required error={memberErrors.fullName}>
            <Input
              id="mem-name"
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              hasError={Boolean(memberErrors.fullName)}
            />
          </FormField>
          <FormField id="mem-email" label="Email address" required error={memberErrors.email}>
            <Input
              id="mem-email"
              type="email"
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              hasError={Boolean(memberErrors.email)}
            />
          </FormField>
          <FormField id="mem-role" label="School role" required error={memberErrors.roleKeys}>
            <Select
              id="mem-role"
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as RoleKey)}
            >
              {SCHOOL_ROLE_KEYS.map((roleKey) => (
                <option key={roleKey} value={roleKey}>
                  {roleKey.replace('_', ' ')}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField
            id="mem-password"
            label="Initial password (optional)"
            hint="Provide when creating a new user who should sign in immediately."
            error={memberErrors.temporaryPassword}
          >
            <Input
              id="mem-password"
              type="password"
              value={memberPassword}
              onChange={(e) => setMemberPassword(e.target.value)}
              hasError={Boolean(memberErrors.temporaryPassword)}
              autoComplete="new-password"
            />
          </FormField>
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={addingMember}>
              Add member
            </Button>
          </div>
        </form>
      </Modal>
    </PortalShell>
  );
}
