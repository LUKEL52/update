import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Bell, Eye, Plus, Search, Upload } from 'lucide-react';
import { PortalShell, type PortalNavItem } from '../components/layout/PortalShell.tsx';
import { SchoolProfileView } from './admin/SchoolProfileView.tsx';
import { SmsBillingView } from './admin/SmsBillingView.tsx';
import { SubscriptionsView } from './admin/SubscriptionsView.tsx';
import {
  Button,
  Card,
  ConfirmModal,
  DataTable,
  EduvoLogo,
  EduvoMark,
  EmptyState,
  FormField,
  Input,
  Modal,
  PageHeader,
  SchoolLogoBadge,
  Select,
  Tabs,
  Textarea,
  type DataTableColumn,
} from '../components/ui/index.ts';
import { GHANA_REGIONS } from '../config/appConfig.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { apiClient, ApiClientError } from '../services/apiClient.ts';
import { ROLE_PERMISSIONS } from '../shared/permissions.ts';
import type {
  AuditLogDto,
  CommandCentreSchoolRowDto,
  CommandCentreSummaryDto,
  DomainModuleSpec,
  HealthCheckResponse,
  Phase1ChecklistItem,
  PortalId,
  RoleDefinition,
  RoleKey,
  SchoolRecordDto,
  SchoolStatus,
} from '../shared/types.ts';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
  SCHOOL_ROLE_KEYS,
  validateCreateSchoolMembership,
  validateSchoolDraft,
} from '../shared/validation.ts';

const NAV_ITEMS: PortalNavItem[] = [
  { id: 'overview', label: 'Overview', section: 'Platform' },
  { id: 'schools', label: 'Schools', section: 'Platform' },
  { id: 'subscriptions', label: 'Subscriptions & Plans', section: 'Platform' },
  { id: 'sms-usage', label: 'SMS Usage & Credits', section: 'Platform' },
  { id: 'audit-logs', label: 'Audit Logs', section: 'Platform' },
  { id: 'roles', label: 'Roles & Permissions', section: 'Platform' },
  { id: 'modules', label: 'Architecture Modules', section: 'Foundation' },
  { id: 'ui-kit', label: 'UI Foundation Kit', section: 'Foundation' },
];

type DemoTableMode = 'populated' | 'loading' | 'empty' | 'error';

const SCHOOL_STATUS_LABELS: Record<SchoolStatus, string> = {
  pending_activation: 'Pending activation',
  active: 'Active',
  suspended: 'Suspended',
};

const SCHOOL_STATUS_TONES: Record<SchoolStatus, string> = {
  pending_activation: 'text-amber-700',
  active: 'text-brand-700',
  suspended: 'text-rose-700',
};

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

function formatGhs(amount: number): string {
  return `GH₵ ${amount.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function SuperAdminPortal({
  onSwitchPortal,
}: {
  onSwitchPortal: (target: PortalId | 'selector') => void;
}) {
  const { token, session, bootstrapStatus, openAuthModal, hasPermission } = useAuth();
  const toast = useToast();
  const [activeNav, setActiveNav] = useState('overview');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthCheckResponse | null>(null);
  const [modules, setModules] = useState<DomainModuleSpec[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [checklist, setChecklist] = useState<Phase1ChecklistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [moduleFilter, setModuleFilter] = useState<'all' | 'implemented' | 'planned'>('all');

  // Command Centre state
  const [commandCentre, setCommandCentre] = useState<CommandCentreSummaryDto | null>(null);
  const [ccLoading, setCcLoading] = useState(false);
  const [ccError, setCcError] = useState<string | null>(null);
  const [ccSearch, setCcSearch] = useState('');
  const [ccStatusFilter, setCcStatusFilter] = useState<'all' | SchoolStatus>('all');
  const [ccSortBy, setCcSortBy] = useState<'newest' | 'name' | 'students' | 'due_date'>('newest');
  const [ccPage, setCcPage] = useState(1);
  const CC_PAGE_SIZE = 10;

  // Phase 2 — Live Schools state
  const [schools, setSchools] = useState<SchoolRecordDto[]>([]);
  const [schoolsLoading, setSchoolsLoading] = useState(false);
  const [schoolsError, setSchoolsError] = useState<string | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [confirmStatusSchool, setConfirmStatusSchool] = useState<{
    school: SchoolRecordDto;
    nextStatus: SchoolStatus;
  } | null>(null);

  // Register School modal (compulsory logo + separate proprietor fields)
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [onboardName, setOnboardName] = useState('');
  const [onboardCode, setOnboardCode] = useState('');
  const [onboardRegion, setOnboardRegion] = useState('');
  const [onboardEmail, setOnboardEmail] = useState('');
  const [onboardPhone, setOnboardPhone] = useState('');
  const [onboardAddress, setOnboardAddress] = useState('');
  const [onboardPropName, setOnboardPropName] = useState('');
  const [onboardPropPhone, setOnboardPropPhone] = useState('');
  const [onboardPropEmail, setOnboardPropEmail] = useState('');
  const [onboardLogoDataUrl, setOnboardLogoDataUrl] = useState<string | null>(null);
  const [onboardLogoName, setOnboardLogoName] = useState<string | null>(null);
  const [onboardErrors, setOnboardErrors] = useState<Record<string, string>>({});
  const [onboardSubmitError, setOnboardSubmitError] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState(false);

  // Invite initial school leader modal
  const [inviteSchool, setInviteSchool] = useState<SchoolRecordDto | null>(null);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<RoleKey>('headteacher');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteErrors, setInviteErrors] = useState<Record<string, string>>({});
  const [inviteSubmitError, setInviteSubmitError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  // Phase 2 — Platform Audit Logs
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  // UI Kit interactive showcase state
  const [tableMode, setTableMode] = useState<DemoTableMode>('populated');
  const [modalOpen, setModalOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCode, setDraftCode] = useState('');
  const [draftRegion, setDraftRegion] = useState('');
  const [draftEmail, setDraftEmail] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [validationMessage, setValidationMessage] = useState<string | null>(null);

  const databaseConfigured =
    bootstrapStatus?.databaseConfigured ?? health?.databaseConfigured ?? false;
  const canReadSchools = Boolean(token && hasPermission('platform.schools.read'));
  const canManageSchools = Boolean(token && hasPermission('platform.schools.manage'));
  const canReadAudit = Boolean(token && hasPermission('platform.audit.read'));

  const loadFoundationData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [healthRes, modulesRes, rolesRes, checklistRes] = await Promise.all([
        apiClient.getHealth(),
        apiClient.getModules(),
        apiClient.getRoles(),
        apiClient.getPhase1Checklist(),
      ]);
      setHealth(healthRes);
      setModules(modulesRes);
      setRoles(rolesRes);
      setChecklist(checklistRes);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach the backend API. Confirm the Express server is running.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCommandCentre = useCallback(async () => {
    if (!token || !hasPermission('platform.schools.read')) {
      setCommandCentre(null);
      return;
    }
    setCcLoading(true);
    setCcError(null);
    try {
      const summary = await apiClient.getCommandCentre(token);
      setCommandCentre(summary);
    } catch (err) {
      setCcError(
        err instanceof ApiClientError ? err.message : 'Unable to load command centre summary.',
      );
    } finally {
      setCcLoading(false);
    }
  }, [token, hasPermission]);

  const loadSchools = useCallback(async () => {
    if (!token || !hasPermission('platform.schools.read')) {
      setSchools([]);
      return;
    }
    setSchoolsLoading(true);
    setSchoolsError(null);
    try {
      const rows = await apiClient.listSchools(token);
      setSchools(rows);
    } catch (err) {
      setSchoolsError(
        err instanceof ApiClientError ? err.message : 'Unable to load schools.',
      );
    } finally {
      setSchoolsLoading(false);
    }
  }, [token, hasPermission]);

  const loadAuditLogs = useCallback(async () => {
    if (!token || !hasPermission('platform.audit.read')) {
      setAuditLogs([]);
      return;
    }
    setAuditLoading(true);
    setAuditError(null);
    try {
      const rows = await apiClient.listPlatformAuditLogs(token, 50);
      setAuditLogs(rows);
    } catch (err) {
      setAuditError(
        err instanceof ApiClientError ? err.message : 'Unable to load platform audit logs.',
      );
    } finally {
      setAuditLoading(false);
    }
  }, [token, hasPermission]);

  useEffect(() => {
    void loadFoundationData();
  }, [loadFoundationData]);

  useEffect(() => {
    if (activeNav === 'overview' && canReadSchools) {
      void loadCommandCentre();
    }
    if (activeNav === 'schools' && canReadSchools) {
      void loadSchools();
    }
    if (activeNav === 'audit-logs' && canReadAudit) {
      void loadAuditLogs();
    }
  }, [activeNav, canReadSchools, canReadAudit, loadCommandCentre, loadSchools, loadAuditLogs]);

  const handleOnboardLogoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const normalizedType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (
      !ALLOWED_IMAGE_MIME_TYPES.includes(normalizedType as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])
    ) {
      const msg = 'Please upload a JPG, JPEG, PNG, or WebP school logo.';
      setOnboardErrors((prev) => ({ ...prev, logo: msg }));
      toast.error(msg);
      event.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      const msg = 'School logo must be 2 MB or smaller.';
      setOnboardErrors((prev) => ({ ...prev, logo: msg }));
      toast.error(msg);
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setOnboardLogoDataUrl(reader.result);
        setOnboardLogoName(file.name);
        setOnboardErrors((prev) => {
          const next = { ...prev };
          delete next.logo;
          return next;
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const focusFirstOnboardError = (errors: Record<string, string>) => {
    const order = [
      'logo',
      'name',
      'code',
      'region',
      'contactEmail',
      'proprietorName',
      'proprietorPhone',
      'proprietorEmail',
    ];
    const idMap: Record<string, string> = {
      logo: 'ob-logo-trigger',
      name: 'ob-name',
      code: 'ob-code',
      region: 'ob-region',
      contactEmail: 'ob-email',
      proprietorName: 'ob-prop-name',
      proprietorPhone: 'ob-prop-phone',
      proprietorEmail: 'ob-prop-email',
    };
    const key = order.find((k) => errors[k]) ?? Object.keys(errors)[0];
    if (!key) return;
    const target = document.getElementById(idMap[key] ?? key);
    if (target && typeof target.focus === 'function') {
      target.focus();
    }
  };

  const handleOnboardSchool = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;

    const validated = validateSchoolDraft(
      {
        name: onboardName,
        code: onboardCode,
        region: onboardRegion,
        contactEmail: onboardEmail,
        phone: onboardPhone,
        address: onboardAddress,
        proprietorName: onboardPropName,
        proprietorPhone: onboardPropPhone,
        proprietorEmail: onboardPropEmail,
        logoDataUrl: onboardLogoDataUrl ?? undefined,
      },
      { requireLogo: true, requireProprietor: true },
    );
    if (!validated.ok || !validated.value) {
      setOnboardErrors(validated.errors);
      setOnboardSubmitError('Please review the highlighted required fields before continuing.');
      focusFirstOnboardError(validated.errors);
      return;
    }

    setOnboardErrors({});
    setOnboardSubmitError(null);
    setOnboarding(true);
    try {
      const created = await apiClient.onboardSchool(token, validated.value);
      setSchools((prev) => [created, ...prev]);
      setOnboardOpen(false);
      setOnboardName('');
      setOnboardCode('');
      setOnboardRegion('');
      setOnboardEmail('');
      setOnboardPhone('');
      setOnboardAddress('');
      setOnboardPropName('');
      setOnboardPropPhone('');
      setOnboardPropEmail('');
      setOnboardLogoDataUrl(null);
      setOnboardLogoName(null);
      toast.success('School registered successfully!');
      if (activeNav === 'overview') {
        void loadCommandCentre();
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) {
          setOnboardErrors(err.fields);
          focusFirstOnboardError(err.fields);
        }
        setOnboardSubmitError(err.message);
        toast.error(err.message);
      } else {
        const msg = 'Could not register school.';
        setOnboardSubmitError(msg);
        toast.error(msg);
      }
    } finally {
      setOnboarding(false);
    }
  };

  const handleConfirmSchoolStatus = async () => {
    if (!token || !confirmStatusSchool) return;
    const { school, nextStatus } = confirmStatusSchool;
    setStatusBusyId(school.id);
    setSchoolsError(null);
    try {
      const updated = await apiClient.updateSchoolStatus(token, school.id, nextStatus);
      setSchools((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setConfirmStatusSchool(null);
      toast.success(
        nextStatus === 'suspended'
          ? `${school.name} has been suspended.`
          : nextStatus === 'active'
            ? `${school.name} is now active.`
            : `Updated status for ${school.name}.`,
      );
      if (activeNav === 'overview') {
        void loadCommandCentre();
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to update school status.';
      setSchoolsError(msg);
      toast.error(msg);
    } finally {
      setStatusBusyId(null);
    }
  };

  const handleInviteLeader = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !inviteSchool) return;

    const validated = validateCreateSchoolMembership({
      fullName: inviteName,
      email: inviteEmail,
      roleKeys: [inviteRole],
      temporaryPassword: invitePassword || undefined,
    });
    if (!validated.ok || !validated.value) {
      setInviteErrors(validated.errors);
      setInviteSubmitError(null);
      return;
    }

    setInviteErrors({});
    setInviteSubmitError(null);
    setInviting(true);
    try {
      const created = await apiClient.addPlatformSchoolMembership(
        token,
        inviteSchool.id,
        validated.value,
      );
      const msg = `Added ${created.userFullName} (${created.roleKeys.join(', ')}) to ${inviteSchool.name}.`;
      setInviteSuccess(msg);
      toast.success(msg);
      setInviteName('');
      setInviteEmail('');
      setInvitePassword('');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) {
          setInviteErrors(err.fields);
        }
        setInviteSubmitError(err.message);
        toast.error(err.message);
      } else {
        const msg = 'Could not add leadership membership.';
        setInviteSubmitError(msg);
        toast.error(msg);
      }
    } finally {
      setInviting(false);
    }
  };

  const filteredCcSchools = useMemo(() => {
    const rows = commandCentre?.schools ?? [];
    const term = ccSearch.trim().toLowerCase();
    const filtered = rows.filter((s) => {
      if (ccStatusFilter !== 'all' && s.schoolStatus !== ccStatusFilter) return false;
      if (!term) return true;
      return (
        s.name.toLowerCase().includes(term) ||
        s.code.toLowerCase().includes(term) ||
        s.region.toLowerCase().includes(term) ||
        (s.proprietorName ?? '').toLowerCase().includes(term)
      );
    });
    const sorted = [...filtered].sort((a, b) => {
      if (ccSortBy === 'name') return a.name.localeCompare(b.name);
      if (ccSortBy === 'students') return b.enrolledStudents - a.enrolledStudents;
      if (ccSortBy === 'due_date') {
        const ad = a.subscriptionDueDate ?? '9999-12-31';
        const bd = b.subscriptionDueDate ?? '9999-12-31';
        return ad.localeCompare(bd);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
    return sorted;
  }, [commandCentre, ccSearch, ccStatusFilter, ccSortBy]);

  const ccTotalPages = Math.max(1, Math.ceil(filteredCcSchools.length / CC_PAGE_SIZE));
  const paginatedCcSchools = useMemo(() => {
    const safePage = Math.min(ccPage, ccTotalPages);
    const start = (safePage - 1) * CC_PAGE_SIZE;
    return filteredCcSchools.slice(start, start + CC_PAGE_SIZE);
  }, [filteredCcSchools, ccPage, ccTotalPages]);

  const filteredModules = modules.filter((mod) =>
    moduleFilter === 'all' ? true : mod.status === moduleFilter,
  );

  const checklistColumns: DataTableColumn<Phase1ChecklistItem>[] = [
    {
      key: 'title',
      header: 'Deliverable',
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900">{row.title}</p>
          <p className="mt-0.5 text-xs text-slate-500">{row.notes}</p>
        </div>
      ),
    },
    {
      key: 'area',
      header: 'Area',
      render: (row) => <span className="text-slate-600 whitespace-nowrap">{row.area}</span>,
    },
    {
      key: 'state',
      header: 'State',
      render: (row) => (
        <span
          className={`text-xs font-medium whitespace-nowrap ${
            row.state === 'completed' ? 'text-brand-700' : 'text-amber-700'
          }`}
        >
          {row.state === 'completed' ? 'Implemented' : 'Awaiting MySQL'}
        </span>
      ),
    },
  ];

  const moduleColumns: DataTableColumn<DomainModuleSpec>[] = [
    {
      key: 'order',
      header: 'No.',
      numeric: true,
      render: (row) => String(row.order).padStart(2, '0'),
    },
    {
      key: 'name',
      header: 'Module',
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900">{row.name}</p>
          <p className="mt-0.5 text-xs text-slate-500">{row.description}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => <span className="text-slate-600 whitespace-nowrap">{row.category}</span>,
    },
    {
      key: 'scope',
      header: 'Isolation',
      render: (row) => (
        <span className="text-xs text-slate-600 whitespace-nowrap">
          {row.tenantScoped ? 'Tenant-scoped' : 'Platform / Global'}
        </span>
      ),
    },
    {
      key: 'phase',
      header: 'Target',
      render: (row) => (
        <span
          className={`text-xs whitespace-nowrap ${
            row.status === 'implemented' ? 'font-medium text-brand-700' : 'text-slate-600'
          }`}
        >
          {row.targetPhase} ·{' '}
          {row.status === 'implemented'
            ? 'Implemented'
            : row.status === 'foundation_ready'
              ? 'Boundary ready'
              : 'Planned'}
        </span>
      ),
    },
  ];

  const roleColumns: DataTableColumn<RoleDefinition>[] = [
    {
      key: 'label',
      header: 'Role',
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900">{row.label}</p>
          <p className="mt-0.5 text-xs text-slate-500">{row.description}</p>
        </div>
      ),
    },
    {
      key: 'scope',
      header: 'Scope',
      render: (row) => (
        <span className="text-xs text-slate-600 whitespace-nowrap capitalize">{row.scope}</span>
      ),
    },
    {
      key: 'permissions',
      header: 'Permissions',
      numeric: true,
      render: (row) => String(ROLE_PERMISSIONS[row.key]?.length ?? 0),
    },
    {
      key: 'multi',
      header: 'Multi-membership',
      render: (row) => (
        <span className="text-xs text-slate-600 whitespace-nowrap">
          {row.multiMembershipAllowed ? 'Supported' : 'Platform only'}
        </span>
      ),
    },
  ];

  const commandCentreColumns: DataTableColumn<CommandCentreSchoolRowDto>[] = [
    {
      key: 'school',
      header: 'School',
      render: (row) => (
        <button
          type="button"
          onClick={() => setSelectedSchoolId(row.id)}
          className="flex items-center gap-3 text-left group cursor-pointer"
        >
          <SchoolLogoBadge
            schoolId={row.id}
            schoolName={row.name}
            logoUrl={row.logoUrl}
            hasLogo={Boolean(row.logoObjectKey || row.logoUrl)}
            size="sm"
          />
          <div className="min-w-0">
            <p className="font-semibold text-slate-900 group-hover:text-brand-700 truncate">
              {row.name}
            </p>
            <p className="text-xs text-slate-500">
              {row.code} · {row.region}
            </p>
          </div>
        </button>
      ),
    },
    {
      key: 'proprietor',
      header: 'Proprietor',
      render: (row) => (
        <div>
          <p className="text-sm text-slate-800">{row.proprietorName ?? '—'}</p>
          <p className="text-xs text-slate-500">{row.proprietorPhone ?? row.proprietorEmail ?? ''}</p>
        </div>
      ),
    },
    {
      key: 'students',
      header: 'Students',
      numeric: true,
      render: (row) => row.enrolledStudents.toLocaleString(),
    },
    {
      key: 'staff',
      header: 'Staff',
      numeric: true,
      render: (row) => row.teachersAndStaff.toLocaleString(),
    },
    {
      key: 'subscription',
      header: 'Subscription',
      render: (row) => (
        <div>
          <p className="text-xs font-medium capitalize text-slate-800">
            {row.subscriptionStatus === 'none'
              ? 'No plan'
              : row.subscriptionStatus.replace('_', ' ')}
          </p>
          <p className="text-xs text-slate-500">{row.subscriptionDueDate ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <span className={`text-xs font-semibold whitespace-nowrap ${SCHOOL_STATUS_TONES[row.schoolStatus]}`}>
          {SCHOOL_STATUS_LABELS[row.schoolStatus]}
        </span>
      ),
    },
    {
      key: 'view',
      header: '',
      render: (row) => (
        <Button variant="ghost" size="sm" onClick={() => setSelectedSchoolId(row.id)}>
          <Eye className="h-3.5 w-3.5" />
          Profile
        </Button>
      ),
    },
  ];

  const schoolColumns: DataTableColumn<SchoolRecordDto>[] = [
    {
      key: 'name',
      header: 'School',
      render: (row) => (
        <button
          type="button"
          onClick={() => setSelectedSchoolId(row.id)}
          className="flex items-center gap-3 text-left group cursor-pointer"
        >
          <SchoolLogoBadge
            schoolId={row.id}
            schoolName={row.name}
            logoUrl={row.logoUrl}
            hasLogo={Boolean(row.logoObjectKey || row.logoUrl)}
            size="sm"
          />
          <div>
            <p className="font-semibold text-slate-900 group-hover:text-brand-700">{row.name}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {row.code} · {row.region}
            </p>
          </div>
        </button>
      ),
    },
    {
      key: 'proprietor',
      header: 'Proprietor',
      render: (row) => (
        <div>
          <p className="text-sm text-slate-800">{row.proprietorName ?? '—'}</p>
          <p className="mt-0.5 text-xs text-slate-500">{row.proprietorPhone ?? row.proprietorEmail ?? ''}</p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Admin contact',
      render: (row) => (
        <div>
          <p className="text-sm text-slate-700">{row.contactEmail ?? '—'}</p>
          {row.phone && <p className="mt-0.5 text-xs text-slate-500">{row.phone}</p>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <span className={`text-xs font-medium whitespace-nowrap ${SCHOOL_STATUS_TONES[row.status]}`}>
          {SCHOOL_STATUS_LABELS[row.status]}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <Button variant="secondary" size="sm" onClick={() => setSelectedSchoolId(row.id)}>
            <Eye className="h-3.5 w-3.5" />
            Profile
          </Button>
          {canManageSchools && (
            <>
              {row.status !== 'active' && (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={statusBusyId === row.id}
                  onClick={() => setConfirmStatusSchool({ school: row, nextStatus: 'active' })}
                >
                  {row.status === 'suspended' ? 'Restore' : 'Activate'}
                </Button>
              )}
              {row.status === 'active' && (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={statusBusyId === row.id}
                  onClick={() => setConfirmStatusSchool({ school: row, nextStatus: 'suspended' })}
                >
                  Suspend
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setInviteSchool(row);
                  setInviteErrors({});
                  setInviteSubmitError(null);
                  setInviteSuccess(null);
                }}
              >
                Add leader
              </Button>
            </>
          )}
        </div>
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
          <p className="mt-0.5 text-xs text-slate-500">
            {row.resourceType}
            {row.resourceId ? ` · ${row.resourceId.slice(0, 8)}` : ''}
          </p>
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

  const handleValidateDraft = (event: FormEvent) => {
    event.preventDefault();
    const result = validateSchoolDraft({
      name: draftName,
      code: draftCode,
      region: draftRegion,
      contactEmail: draftEmail,
    });

    if (!result.ok) {
      setFormErrors(result.errors);
      setValidationMessage(null);
      return;
    }

    setFormErrors({});
    setValidationMessage(
      `Validation passed for "${result.value?.name}" (${result.value?.code}). Use the Schools tab while signed in as Platform Super Admin to persist records to MySQL.`,
    );
  };

  const completedCount = checklist.filter((item) => item.state === 'completed').length;

  return (
    <PortalShell
      portalId="super-admin"
      portalName="Platform Super Admin"
      roleContextLabel="Platform Operator Console"
      navItems={NAV_ITEMS}
      activeNavId={activeNav}
      onSelectNav={(navId) => {
        setSelectedSchoolId(null);
        setActiveNav(navId);
      }}
      onSwitchPortal={onSwitchPortal}
    >
      {selectedSchoolId ? (
        <SchoolProfileView
          schoolId={selectedSchoolId}
          onBack={() => setSelectedSchoolId(null)}
          onSchoolChanged={() => {
            void loadSchools();
            void loadCommandCentre();
          }}
        />
      ) : (
        <>
      {activeNav === 'overview' && (
        <>
          <PageHeader
            meta="Portal 01 · Central Command Centre"
            title="Platform Command Centre"
            description="Platform-wide oversight of registered schools, enrolment counts, staff totals, subscriptions, and operational notifications."
            action={
              <div className="flex items-center gap-2">
                {canManageSchools && (
                  <Button size="sm" onClick={() => setOnboardOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Register school
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void loadFoundationData();
                    if (canReadSchools) void loadCommandCentre();
                  }}
                >
                  Refresh
                </Button>
              </div>
            }
          />

          {!databaseConfigured && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-amber-900">
                  MySQL database not configured yet
                </p>
                <p className="mt-0.5 text-xs text-amber-800">
                  Set DATABASE_URL in .env and run Prisma migrations to enable live accounts, school onboarding, and audit logs.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => openAuthModal('login')}>
                View setup steps
              </Button>
            </div>
          )}

          {databaseConfigured && !session && (
            <div className="rounded-lg border border-brand-100 bg-brand-50/60 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-brand-900">
                  {bootstrapStatus?.bootstrapAvailable
                    ? 'First-run setup ready'
                    : 'Sign in required for platform operations'}
                </p>
                <p className="mt-0.5 text-xs text-brand-800">
                  {bootstrapStatus?.bootstrapAvailable
                    ? 'Initialize the single Platform Super Admin account to begin onboarding schools.'
                    : 'Sign in with a Platform Super Admin account to view live school metrics and notifications.'}
                </p>
              </div>
              <Button
                size="sm"
                onClick={() =>
                  openAuthModal(bootstrapStatus?.bootstrapAvailable ? 'bootstrap' : 'login')
                }
              >
                {bootstrapStatus?.bootstrapAvailable ? 'Create Super Admin' : 'Sign in'}
              </Button>
            </div>
          )}

          {canReadSchools ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Registered schools</p>
                  <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {ccLoading ? '—' : (commandCentre?.totals.totalSchools ?? 0).toLocaleString()}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {commandCentre
                      ? `${commandCentre.totals.activeSchools} active · ${commandCentre.totals.suspendedSchools} suspended`
                      : 'All tenants'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Enrolled students</p>
                  <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {ccLoading ? '—' : (commandCentre?.totals.totalStudents ?? 0).toLocaleString()}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Active students across all schools</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Teachers & staff</p>
                  <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {ccLoading
                      ? '—'
                      : (commandCentre?.totals.totalTeachersAndStaff ?? 0).toLocaleString()}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Active faculty & leadership</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Subscription revenue</p>
                  <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                    {ccLoading ? '—' : formatGhs(commandCentre?.totals.subscriptionRevenueGhs ?? 0)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {commandCentre
                      ? `Outstanding: ${formatGhs(commandCentre.totals.outstandingPaymentsGhs)}`
                      : 'Active subscriptions'}
                  </p>
                </div>
              </div>

              {(commandCentre?.notifications.length ?? 0) > 0 && (
                <Card
                  title="Platform notifications"
                  description={`${commandCentre?.totals.approachingDueCount ?? 0} approaching due · ${commandCentre?.totals.overdueCount ?? 0} overdue`}
                >
                  <div className="space-y-2.5">
                    {commandCentre!.notifications.slice(0, 5).map((note) => (
                      <div
                        key={note.id}
                        className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg border px-4 py-3 text-sm ${
                          note.severity === 'danger'
                            ? 'border-rose-200 bg-rose-50/70 text-rose-900'
                            : note.severity === 'warning'
                              ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                              : 'border-sky-200 bg-sky-50/70 text-sky-900'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <Bell className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <p className="font-semibold">{note.title}</p>
                            <p className="text-xs opacity-90">{note.message}</p>
                          </div>
                        </div>
                        {note.schoolId && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setSelectedSchoolId(note.schoolId!)}
                          >
                            View school
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              <Card
                title="School-by-school directory"
                description="Click any school to open its profile, contacts, subscriptions, SMS usage, and audit activity."
                padded={false}
              >
                <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={ccSearch}
                      onChange={(e) => {
                        setCcSearch(e.target.value);
                        setCcPage(1);
                      }}
                      placeholder="Search school name, code, region, proprietor..."
                      className="pl-9"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label="Filter by school status"
                      value={ccStatusFilter}
                      onChange={(e) => {
                        setCcStatusFilter(e.target.value as 'all' | SchoolStatus);
                        setCcPage(1);
                      }}
                    >
                      <option value="all">All statuses</option>
                      <option value="active">Active</option>
                      <option value="pending_activation">Pending activation</option>
                      <option value="suspended">Suspended</option>
                    </Select>
                    <Select
                      aria-label="Sort schools"
                      value={ccSortBy}
                      onChange={(e) =>
                        setCcSortBy(e.target.value as 'newest' | 'name' | 'students' | 'due_date')
                      }
                    >
                      <option value="newest">Newest first</option>
                      <option value="name">Name (A–Z)</option>
                      <option value="students">Most students</option>
                      <option value="due_date">Soonest due date</option>
                    </Select>
                  </div>
                </div>

                <DataTable
                  columns={commandCentreColumns}
                  rows={paginatedCcSchools}
                  rowKey={(row) => row.id}
                  loading={ccLoading}
                  error={ccError}
                  onRetry={() => void loadCommandCentre()}
                  emptyTitle="No matching schools found"
                  emptyDescription="Register a new school or adjust your search and status filters."
                  emptyAction={
                    canManageSchools ? (
                      <Button size="sm" onClick={() => setOnboardOpen(true)}>
                        Register school
                      </Button>
                    ) : undefined
                  }
                  caption="Command centre school directory"
                />

                {filteredCcSchools.length > CC_PAGE_SIZE && (
                  <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                    <span>
                      Page {Math.min(ccPage, ccTotalPages)} of {ccTotalPages} ({filteredCcSchools.length}{' '}
                      schools)
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={ccPage <= 1}
                        onClick={() => setCcPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={ccPage >= ccTotalPages}
                        onClick={() => setCcPage((p) => Math.min(ccTotalPages, p + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            </>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Foundation checklist</p>
                <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                  {loading ? '—' : `${completedCount}/${checklist.length}`}
                </p>
                <p className="mt-1 text-xs text-slate-500">Items implemented</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Platform modules</p>
                <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                  {loading ? '—' : modules.length}
                </p>
                <p className="mt-1 text-xs text-slate-500">Modular monolith registry</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">RBAC roles</p>
                <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                  {loading ? '—' : roles.length}
                </p>
                <p className="mt-1 text-xs text-slate-500">Permission-backed scopes</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Database readiness</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">
                  {loading
                    ? '—'
                    : health?.databaseConnectionStatus === 'not_checked'
                      ? 'Env set (unverified)'
                      : 'Awaiting DATABASE_URL'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {health ? `${health.orm.toUpperCase()} · ${health.database}` : 'Prisma · MySQL'}
                </p>
              </div>
            </div>
          )}

          <Card
            title="Platform readiness checklist"
            description="Loaded directly from GET /api/v1/architecture/phase1-status."
            padded={false}
          >
            <DataTable
              columns={checklistColumns}
              rows={checklist}
              rowKey={(row) => row.id}
              loading={loading}
              error={error}
              onRetry={loadFoundationData}
              caption="EDUVO readiness checklist"
            />
          </Card>
        </>
      )}

      {activeNav === 'schools' && (
        <>
          <PageHeader
            meta="Phase 2 · Manual Onboarding"
            title="Schools"
            description="Create and manage tenant schools manually. Public school self-registration is disabled by design."
            action={
              canManageSchools ? (
                <Button size="sm" onClick={() => setOnboardOpen(true)}>
                  Onboard school
                </Button>
              ) : undefined
            }
          />

          {!databaseConfigured ? (
            <Card padded={false}>
              <EmptyState
                title="MySQL connection required"
                description="School onboarding and status management store records in MySQL via Prisma. Configure DATABASE_URL in .env and run migrations first."
                action={
                  <Button variant="secondary" size="sm" onClick={() => openAuthModal('login')}>
                    View MySQL setup steps
                  </Button>
                }
              />
            </Card>
          ) : !canReadSchools ? (
            <Card padded={false}>
              <EmptyState
                title={session ? 'Platform Super Admin access required' : 'Sign in to manage schools'}
                description={
                  session
                    ? 'Your active membership does not include platform.schools.read permission. Switch to a Platform Super Admin membership or sign in with one.'
                    : 'Only verified Platform Super Admin sessions can view or onboard schools.'
                }
                action={
                  !session ? (
                    <Button
                      size="sm"
                      onClick={() =>
                        openAuthModal(bootstrapStatus?.bootstrapAvailable ? 'bootstrap' : 'login')
                      }
                    >
                      {bootstrapStatus?.bootstrapAvailable ? 'Initial setup' : 'Sign in'}
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <Card
              title="Tenant schools"
              description="Loaded from GET /api/v1/schools. Every action writes an immutable audit log entry."
              action={
                <Button variant="secondary" size="sm" onClick={() => void loadSchools()}>
                  Refresh
                </Button>
              }
              padded={false}
            >
              <DataTable
                columns={schoolColumns}
                rows={schools}
                rowKey={(row) => row.id}
                loading={schoolsLoading}
                error={schoolsError}
                onRetry={() => void loadSchools()}
                emptyTitle="No schools onboarded yet"
                emptyDescription="Onboard your first school to start assigning leadership accounts and tenant-scoped settings."
                emptyAction={
                  canManageSchools ? (
                    <Button size="sm" onClick={() => setOnboardOpen(true)}>
                      Onboard school
                    </Button>
                  ) : undefined
                }
                caption="Onboarded EDUVO schools"
              />
            </Card>
          )}
        </>
      )}

      {activeNav === 'audit-logs' && (
        <>
          <PageHeader
            meta="Phase 2 · Compliance & Traceability"
            title="Audit Logs"
            description="Immutable record of privileged platform and school actions stored in MySQL via Prisma."
          />

          {!databaseConfigured ? (
            <Card padded={false}>
              <EmptyState
                title="MySQL connection required"
                description="Audit logs are persisted in MySQL via Prisma. Configure DATABASE_URL and run migrations to begin recording events."
                action={
                  <Button variant="secondary" size="sm" onClick={() => openAuthModal('login')}>
                    View MySQL setup steps
                  </Button>
                }
              />
            </Card>
          ) : !canReadAudit ? (
            <Card padded={false}>
              <EmptyState
                title={session ? 'Platform audit permission required' : 'Sign in to inspect audit logs'}
                description="Only authenticated Platform Super Admin accounts can inspect platform-wide audit events."
                action={
                  !session ? (
                    <Button
                      size="sm"
                      onClick={() =>
                        openAuthModal(bootstrapStatus?.bootstrapAvailable ? 'bootstrap' : 'login')
                      }
                    >
                      {bootstrapStatus?.bootstrapAvailable ? 'Initial setup' : 'Sign in'}
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <Card
              title="Recent platform events"
              description="Loaded from GET /api/v1/audit-logs/platform."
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
                emptyTitle="No audit events recorded yet"
                emptyDescription="Bootstrap setup, sign-ins, school onboarding, and status changes will appear here."
                caption="Platform audit log entries"
              />
            </Card>
          )}
        </>
      )}

      {activeNav === 'roles' && (
        <>
          <PageHeader
            meta="Phase 2 · RBAC Matrix"
            title="Roles & Permissions"
            description="One central user identity can hold multiple active school memberships and distinct roles enforced server-side."
          />

          <Card
            title="Role hierarchy"
            description="Permission counts come directly from the shared RBAC policy in src/shared/permissions.ts."
            padded={false}
          >
            <DataTable
              columns={roleColumns}
              rows={roles}
              rowKey={(row) => row.key}
              loading={loading}
              error={error}
              onRetry={loadFoundationData}
              caption="EDUVO role definitions"
            />
          </Card>

          <Card
            title="Assigned permission keys by role"
            description="Every protected backend endpoint verifies these exact permission keys from the authenticated active membership."
          >
            <div className="divide-y divide-slate-100">
              {roles.map((role) => (
                <div key={role.key} className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-6">
                  <div className="sm:w-52 shrink-0">
                    <p className="text-sm font-medium text-slate-900">{role.label}</p>
                    <p className="font-mono text-xs text-slate-500">{role.key}</p>
                  </div>
                  <p className="font-mono text-xs text-slate-600 leading-relaxed">
                    {(ROLE_PERMISSIONS[role.key] ?? []).join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      {activeNav === 'modules' && (
        <>
          <PageHeader
            meta="Modular Monolith · Server Registry"
            title="Architecture Modules"
            description="All fourteen EDUVO domain modules implemented across Phases 2–6 inside one modular monolith."
          />

          <Card
            title="Domain module registry"
            description="Each module develops independently inside src/server/modules without creating microservices."
            action={
              <Tabs
                ariaLabel="Filter architectural modules"
                activeValue={moduleFilter}
                onChange={setModuleFilter}
                items={[
                  { value: 'all', label: 'All (14)' },
                  { value: 'implemented', label: 'Implemented' },
                  { value: 'planned', label: 'Planned' },
                ]}
              />
            }
            padded={false}
          >
            <DataTable
              columns={moduleColumns}
              rows={filteredModules}
              rowKey={(row) => row.id}
              loading={loading}
              error={error}
              onRetry={loadFoundationData}
              caption="Planned EDUVO architectural modules"
            />
          </Card>
        </>
      )}

      {activeNav === 'ui-kit' && (
        <>
          <PageHeader
            meta="Design System Verification"
            title="UI Foundation Kit"
            description="Inspect reusable buttons, accessible form validation, table states, and modal behavior built for all four portals."
            action={
              <Button size="sm" onClick={() => setModalOpen(true)}>
                Open modal preview
              </Button>
            }
          />

          <Card
            title="Brand identity & logo"
            description="Custom geometric EDUVO mark scaled across light, tinted, and deep emerald surfaces."
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="flex flex-col items-start justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5">
                <EduvoLogo size="lg" tone="light" />
                <p className="text-xs text-slate-500">Primary lockup · Light surface</p>
              </div>
              <div className="flex flex-col items-start justify-between gap-4 rounded-lg border border-brand-100 bg-brand-50 p-5">
                <EduvoLogo size="lg" tone="light" />
                <p className="text-xs text-brand-800">Soft canvas · Highlight surface</p>
              </div>
              <div className="flex flex-col items-start justify-between gap-4 rounded-lg border border-brand-800 bg-brand-800 p-5">
                <EduvoLogo size="lg" tone="dark" />
                <p className="text-xs text-brand-100">Inverted lockup · Dark emerald</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-6 pt-4 border-t border-slate-100">
              <div className="flex items-center gap-3">
                <EduvoMark sizePx={40} variant="solid" />
                <EduvoMark sizePx={30} variant="solid" />
                <EduvoMark sizePx={22} variant="solid" />
              </div>
              <p className="text-xs text-slate-500">
                App icon mark · 40px, 30px, and 22px · Paired with browser favicon
              </p>
            </div>
          </Card>

          <Card
            title="Buttons"
            description="Single-line controls with accessible focus rings and loading state support."
          >
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary">Primary action</Button>
              <Button variant="secondary">Secondary action</Button>
              <Button variant="ghost">Ghost action</Button>
              <Button variant="danger">Destructive action</Button>
              <Button variant="primary" loading>
                Saving
              </Button>
              <Button variant="secondary" disabled>
                Disabled
              </Button>
            </div>
          </Card>

          <Card
            title="Accessible form controls"
            description="Client-side validation preview using the shared validateSchoolDraft helper."
          >
            <form onSubmit={handleValidateDraft} className="space-y-5" noValidate>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <FormField
                  id="school-name"
                  label="School name"
                  required
                  error={formErrors.name}
                  hint="Official registered name of the institution."
                >
                  <Input
                    id="school-name"
                    value={draftName}
                    onChange={(event) => setDraftName(event.target.value)}
                    placeholder="e.g. Example Basic School"
                    hasError={Boolean(formErrors.name)}
                    aria-describedby={formErrors.name ? 'school-name-error' : 'school-name-hint'}
                  />
                </FormField>

                <FormField
                  id="school-code"
                  label="School code"
                  required
                  error={formErrors.code}
                  hint="3–20 uppercase letters, digits, or hyphens."
                >
                  <Input
                    id="school-code"
                    value={draftCode}
                    onChange={(event) => setDraftCode(event.target.value.toUpperCase())}
                    placeholder="e.g. EBS-ACC-01"
                    hasError={Boolean(formErrors.code)}
                    aria-describedby={formErrors.code ? 'school-code-error' : 'school-code-hint'}
                  />
                </FormField>

                <FormField
                  id="school-region"
                  label="Region"
                  required
                  error={formErrors.region}
                >
                  <Select
                    id="school-region"
                    value={draftRegion}
                    onChange={(event) => setDraftRegion(event.target.value)}
                    hasError={Boolean(formErrors.region)}
                    aria-describedby={formErrors.region ? 'school-region-error' : undefined}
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
                  id="contact-email"
                  label="Administrative email"
                  required
                  error={formErrors.contactEmail}
                >
                  <Input
                    id="contact-email"
                    type="email"
                    value={draftEmail}
                    onChange={(event) => setDraftEmail(event.target.value)}
                    placeholder="admin@school.example.edu.gh"
                    hasError={Boolean(formErrors.contactEmail)}
                    aria-describedby={
                      formErrors.contactEmail ? 'contact-email-error' : undefined
                    }
                  />
                </FormField>
              </div>

              <FormField
                id="onboarding-notes"
                label="Onboarding notes"
                hint="Optional notes for internal Super Admin review."
              >
                <Textarea
                  id="onboarding-notes"
                  value={draftNotes}
                  onChange={(event) => setDraftNotes(event.target.value)}
                  placeholder="Academic calendar, campus count, or onboarding schedule"
                />
              </FormField>

              {validationMessage && (
                <p
                  role="status"
                  className="rounded-md border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-800"
                >
                  {validationMessage}
                </p>
              )}

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setDraftName('');
                    setDraftCode('');
                    setDraftRegion('');
                    setDraftEmail('');
                    setDraftNotes('');
                    setFormErrors({});
                    setValidationMessage(null);
                  }}
                >
                  Reset form
                </Button>
                <Button type="submit">Validate draft</Button>
              </div>
            </form>
          </Card>

          <Card
            title="Table states preview"
            description="Switch states to verify loading skeletons, empty guidance, and recoverable errors."
            action={
              <Tabs
                ariaLabel="Preview table display state"
                activeValue={tableMode}
                onChange={setTableMode}
                items={[
                  { value: 'populated', label: 'Populated' },
                  { value: 'loading', label: 'Loading' },
                  { value: 'empty', label: 'Empty' },
                  { value: 'error', label: 'Error' },
                ]}
              />
            }
            padded={false}
          >
            <DataTable
              columns={roleColumns.slice(0, 3)}
              rows={tableMode === 'populated' ? roles.slice(0, 4) : []}
              rowKey={(row) => row.key}
              loading={tableMode === 'loading'}
              error={
                tableMode === 'error'
                  ? 'Simulated preview error: unable to fetch records from the API.'
                  : null
              }
              onRetry={() => setTableMode('populated')}
              emptyTitle="No matching role entries"
              emptyDescription="This empty state appears when a query returns zero rows."
              emptyAction={
                <Button variant="secondary" size="sm" onClick={() => setTableMode('populated')}>
                  Restore rows
                </Button>
              }
            />
          </Card>

          <Modal
            open={modalOpen}
            title="Reusable modal component"
            description="Supports Escape key dismissal, backdrop close, and responsive scrolling."
            onClose={() => setModalOpen(false)}
            footer={
              <>
                <Button variant="secondary" onClick={() => setModalOpen(false)}>
                  Close
                </Button>
                <Button onClick={() => setModalOpen(false)}>Confirm</Button>
              </>
            }
          >
            <p className="text-sm text-slate-600 leading-relaxed">
              This dialog shell is reused across onboarding workflows, membership invitations,
              result approvals, and fee payment confirmations.
            </p>
          </Modal>
        </>
      )}

      {activeNav === 'subscriptions' && <SubscriptionsView />}

      {activeNav === 'sms-usage' && <SmsBillingView />}
        </>
      )}

      {/* Register School Modal — compulsory logo + separate proprietor contact */}
      <Modal
        open={onboardOpen}
        title="Register a new school"
        description="School logo, official identity, and separate proprietor contact details are recorded cleanly."
        size="lg"
        onClose={() => !onboarding && setOnboardOpen(false)}
      >
        <form onSubmit={handleOnboardSchool} className="space-y-5" noValidate>
          {onboardSubmitError && (
            <p
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
            >
              {onboardSubmitError}
            </p>
          )}

          {/* Compulsory School Logo Upload */}
          <div
            className={`flex flex-col items-center gap-4 rounded-xl border p-4 sm:flex-row ${
              onboardErrors.logo
                ? 'border-rose-300 bg-rose-50/50'
                : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <SchoolLogoBadge
              schoolName={onboardName || 'School'}
              previewUrl={onboardLogoDataUrl}
              size="lg"
            />
            <div className="flex-1 space-y-1.5 text-center sm:text-left">
              <p className="text-sm font-semibold text-slate-900">
                School logo <span className="text-rose-600">*</span>
              </p>
              <input
                ref={logoInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={handleOnboardLogoChange}
                className="hidden"
              />
              <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                <Button
                  id="ob-logo-trigger"
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => logoInputRef.current?.click()}
                >
                  <Upload className="h-4 w-4" />
                  {onboardLogoDataUrl ? 'Change logo' : 'Upload logo'}
                </Button>
                {onboardLogoName && (
                  <span className="self-center text-xs text-slate-600 truncate max-w-[180px]">
                    {onboardLogoName}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Required · JPG, JPEG, PNG, or WebP · Max 2 MB.
              </p>
              {onboardErrors.logo && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {onboardErrors.logo}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField id="ob-name" label="Official school name" required error={onboardErrors.name}>
              <Input
                id="ob-name"
                value={onboardName}
                onChange={(e) => setOnboardName(e.target.value)}
                hasError={Boolean(onboardErrors.name)}
              />
            </FormField>
            <FormField id="ob-code" label="Unique school code" required error={onboardErrors.code}>
              <Input
                id="ob-code"
                value={onboardCode}
                onChange={(e) => setOnboardCode(e.target.value.toUpperCase())}
                placeholder="e.g. ACC-001"
                hasError={Boolean(onboardErrors.code)}
              />
            </FormField>
            <FormField id="ob-region" label="Region" required error={onboardErrors.region}>
              <Select
                id="ob-region"
                value={onboardRegion}
                onChange={(e) => setOnboardRegion(e.target.value)}
                hasError={Boolean(onboardErrors.region)}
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
              id="ob-email"
              label="Administrative email"
              required
              error={onboardErrors.contactEmail}
            >
              <Input
                id="ob-email"
                type="email"
                value={onboardEmail}
                onChange={(e) => setOnboardEmail(e.target.value)}
                hasError={Boolean(onboardErrors.contactEmail)}
              />
            </FormField>
            <FormField id="ob-phone" label="School phone number" error={onboardErrors.phone}>
              <Input
                id="ob-phone"
                value={onboardPhone}
                onChange={(e) => setOnboardPhone(e.target.value)}
              />
            </FormField>
            <FormField id="ob-address" label="School address" error={onboardErrors.address}>
              <Input
                id="ob-address"
                value={onboardAddress}
                onChange={(e) => setOnboardAddress(e.target.value)}
              />
            </FormField>
          </div>

          {/* Separate Proprietor Section */}
          <div className="border-t border-slate-200 pt-4">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Proprietor contact details (separate from school administration)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormField
                id="ob-prop-name"
                label="Proprietor full name"
                required
                error={onboardErrors.proprietorName}
              >
                <Input
                  id="ob-prop-name"
                  value={onboardPropName}
                  onChange={(e) => setOnboardPropName(e.target.value)}
                  hasError={Boolean(onboardErrors.proprietorName)}
                />
              </FormField>
              <FormField
                id="ob-prop-phone"
                label="Proprietor phone"
                required
                error={onboardErrors.proprietorPhone}
              >
                <Input
                  id="ob-prop-phone"
                  value={onboardPropPhone}
                  onChange={(e) => setOnboardPropPhone(e.target.value)}
                  hasError={Boolean(onboardErrors.proprietorPhone)}
                />
              </FormField>
              <FormField
                id="ob-prop-email"
                label="Proprietor email"
                required
                error={onboardErrors.proprietorEmail}
              >
                <Input
                  id="ob-prop-email"
                  type="email"
                  value={onboardPropEmail}
                  onChange={(e) => setOnboardPropEmail(e.target.value)}
                  hasError={Boolean(onboardErrors.proprietorEmail)}
                />
              </FormField>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="ghost"
              disabled={onboarding}
              onClick={() => setOnboardOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={onboarding}>
              Register school
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assign Leadership Modal */}
      <Modal
        open={Boolean(inviteSchool)}
        title={inviteSchool ? `Add leader to ${inviteSchool.name}` : 'Add leader'}
        description="Assigns a school-scoped membership to an existing or newly created EDUVO user identity."
        onClose={() => setInviteSchool(null)}
      >
        <form onSubmit={handleInviteLeader} className="space-y-4" noValidate>
          {inviteSubmitError && (
            <p
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
            >
              {inviteSubmitError}
            </p>
          )}
          {inviteSuccess && (
            <p
              role="status"
              className="rounded-md border border-brand-100 bg-brand-50 px-3.5 py-2.5 text-sm text-brand-800"
            >
              {inviteSuccess}
            </p>
          )}
          <FormField id="inv-name" label="Full name" required error={inviteErrors.fullName}>
            <Input
              id="inv-name"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              hasError={Boolean(inviteErrors.fullName)}
            />
          </FormField>
          <FormField id="inv-email" label="Email address" required error={inviteErrors.email}>
            <Input
              id="inv-email"
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              hasError={Boolean(inviteErrors.email)}
            />
          </FormField>
          <FormField id="inv-role" label="School role" required error={inviteErrors.roleKeys}>
            <Select
              id="inv-role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as RoleKey)}
            >
              {SCHOOL_ROLE_KEYS.map((roleKey) => (
                <option key={roleKey} value={roleKey}>
                  {roleKey.replace('_', ' ')}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField
            id="inv-password"
            label="Initial password (optional)"
            hint="Provide only when creating a new user who should sign in immediately."
            error={inviteErrors.temporaryPassword}
          >
            <Input
              id="inv-password"
              type="password"
              value={invitePassword}
              onChange={(e) => setInvitePassword(e.target.value)}
              hasError={Boolean(inviteErrors.temporaryPassword)}
              autoComplete="new-password"
            />
          </FormField>
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setInviteSchool(null)}>
              Close
            </Button>
            <Button type="submit" loading={inviting}>
              Add membership
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(confirmStatusSchool)}
        onClose={() => setConfirmStatusSchool(null)}
        onConfirm={() => void handleConfirmSchoolStatus()}
        title={
          confirmStatusSchool?.nextStatus === 'suspended'
            ? `Suspend ${confirmStatusSchool.school.name}?`
            : `Restore access for ${confirmStatusSchool?.school.name ?? 'school'}?`
        }
        description={
          confirmStatusSchool?.nextStatus === 'suspended'
            ? 'Suspending this school prevents users under this tenant from accessing EDUVO until restored. Data remains preserved.'
            : 'This will mark the school as Active and restore portal access for authorized users.'
        }
        confirmLabel={
          confirmStatusSchool?.nextStatus === 'suspended' ? 'Suspend school' : 'Activate / Restore'
        }
        variant={confirmStatusSchool?.nextStatus === 'suspended' ? 'danger' : 'primary'}
        loading={Boolean(statusBusyId)}
      />
    </PortalShell>
  );
}
