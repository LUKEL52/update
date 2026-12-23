import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  Camera,
  Edit3,
  Mail,
  MessageSquare,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { GHANA_REGIONS } from '../../config/appConfig.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiClient, ApiClientError } from '../../services/apiClient.ts';
import type { RoleKey, SchoolProfileDto, SchoolStatus } from '../../shared/types.ts';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
  SCHOOL_ROLE_KEYS,
  validateCreateSchoolMembership,
  validateSchoolUpdate,
} from '../../shared/validation.ts';
import {
  Button,
  Card,
  ConfirmModal,
  DataTable,
  FormField,
  Input,
  Modal,
  SchoolLogoBadge,
  Select,
  Tabs,
  type DataTableColumn,
} from '../../components/ui/index.ts';

function formatGhs(amount: number): string {
  return `GH₵ ${amount.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-GH', { dateStyle: 'medium', timeStyle: 'short' });
}

const STATUS_BADGE: Record<SchoolStatus, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pending_activation: {
    label: 'Pending activation',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  suspended: { label: 'Suspended', className: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const SUB_STATUS_COLOR: Record<string, string> = {
  active: 'text-emerald-700',
  trial: 'text-sky-700',
  past_due: 'text-rose-700',
  expired: 'text-rose-700',
  cancelled: 'text-slate-500',
};

export interface SchoolProfileViewProps {
  schoolId: string;
  onBack: () => void;
  onSchoolChanged?: () => void;
}

export function SchoolProfileView({ schoolId, onBack, onSchoolChanged }: SchoolProfileViewProps) {
  const { token, hasPermission, bumpLogoVersion } = useAuth();
  const toast = useToast();
  const canManage = hasPermission('platform.schools.manage');

  const [profile, setProfile] = useState<SchoolProfileDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'subscription' | 'sms' | 'activity'>(
    'overview',
  );

  // Confirm status modal
  const [statusTarget, setStatusTarget] = useState<SchoolStatus | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  // Edit school info & logo modal
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editRegion, setEditRegion] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editPropName, setEditPropName] = useState('');
  const [editPropPhone, setEditPropPhone] = useState('');
  const [editPropEmail, setEditPropEmail] = useState('');
  const [editLogoPreview, setEditLogoPreview] = useState<string | null>(null);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [editSaving, setEditSaving] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Add leadership modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<RoleKey>('headteacher');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteErrors, setInviteErrors] = useState<Record<string, string>>({});
  const [inviting, setInviting] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getSchoolProfile(token, schoolId);
      setProfile(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load school profile.');
    } finally {
      setLoading(false);
    }
  }, [token, schoolId]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const openEditModal = () => {
    if (!profile) return;
    const s = profile.school;
    setEditName(s.name);
    setEditCode(s.code);
    setEditRegion(s.region);
    setEditEmail(s.contactEmail ?? '');
    setEditPhone(s.phone ?? '');
    setEditAddress(s.address ?? '');
    setEditPropName(s.proprietorName ?? '');
    setEditPropPhone(s.proprietorPhone ?? '');
    setEditPropEmail(s.proprietorEmail ?? '');
    setEditLogoPreview(null);
    setEditErrors({});
    setEditOpen(true);
  };

  const handleLogoFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const normalizedType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (
      !ALLOWED_IMAGE_MIME_TYPES.includes(normalizedType as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])
    ) {
      toast.error('Please upload a JPG, JPEG, PNG, or WebP logo file.');
      event.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      toast.error('School logo must be 2 MB or smaller.');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setEditLogoPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const focusFirstField = (errors: Record<string, string>, prefix: string) => {
    const firstKey = Object.keys(errors)[0];
    if (!firstKey) return;
    const el = document.getElementById(`${prefix}-${firstKey}`);
    if (el && typeof el.focus === 'function') {
      el.focus();
    }
  };

  const handleSaveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !profile) return;

    const validated = validateSchoolUpdate({
      name: editName,
      code: editCode,
      region: editRegion,
      contactEmail: editEmail,
      phone: editPhone,
      address: editAddress,
      proprietorName: editPropName,
      proprietorPhone: editPropPhone,
      proprietorEmail: editPropEmail,
    });
    if (!validated.ok || !validated.value) {
      setEditErrors(validated.errors);
      focusFirstField(validated.errors, 'edit-school');
      return;
    }

    setEditErrors({});
    setEditSaving(true);
    try {
      await apiClient.updatePlatformSchool(token, profile.school.id, validated.value);
      if (editLogoPreview) {
        await apiClient.uploadSchoolLogo(token, profile.school.id, editLogoPreview);
        bumpLogoVersion();
      }
      setEditOpen(false);
      setEditLogoPreview(null);
      toast.success('School details updated successfully.');
      await loadProfile();
      onSchoolChanged?.();
    } catch (err) {
      if (err instanceof ApiClientError && err.fields) {
        setEditErrors(err.fields);
        focusFirstField(err.fields, 'edit-school');
      }
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to update school.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!token || !profile) return;
    setEditSaving(true);
    try {
      await apiClient.removeSchoolLogo(token, profile.school.id);
      bumpLogoVersion();
      toast.success('School logo removed.');
      await loadProfile();
      onSchoolChanged?.();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to remove school logo.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!token || !profile || !statusTarget) return;
    setStatusBusy(true);
    try {
      await apiClient.updateSchoolStatus(token, profile.school.id, statusTarget);
      const actionLabel =
        statusTarget === 'suspended'
          ? 'School account suspended.'
          : statusTarget === 'active'
            ? 'School access restored and activated.'
            : 'School status updated.';
      setStatusTarget(null);
      toast.success(actionLabel);
      await loadProfile();
      onSchoolChanged?.();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to update school status.');
    } finally {
      setStatusBusy(false);
    }
  };

  const handleInviteLeader = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !profile) return;
    const validated = validateCreateSchoolMembership({
      fullName: inviteName,
      email: inviteEmail,
      roleKeys: [inviteRole],
      temporaryPassword: invitePassword || undefined,
    });
    if (!validated.ok || !validated.value) {
      setInviteErrors(validated.errors);
      focusFirstField(validated.errors, 'profile-invite');
      return;
    }

    setInviteErrors({});
    setInviting(true);
    try {
      const created = await apiClient.addPlatformSchoolMembership(
        token,
        profile.school.id,
        validated.value,
      );
      setInviteOpen(false);
      setInviteName('');
      setInviteEmail('');
      setInvitePassword('');
      toast.success(`Added ${created.userFullName} to ${profile.school.name}.`);
      await loadProfile();
    } catch (err) {
      if (err instanceof ApiClientError && err.fields) {
        setInviteErrors(err.fields);
      }
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to add leadership account.');
    } finally {
      setInviting(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <div className="py-12 text-center text-sm text-slate-500">Loading school profile...</div>
      </Card>
    );
  }

  if (error || !profile) {
    return (
      <Card>
        <div className="space-y-3 py-8 text-center">
          <p className="text-sm font-medium text-rose-700">{error ?? 'School profile not found.'}</p>
          <div className="flex justify-center gap-2">
            <Button variant="secondary" size="sm" onClick={onBack}>
              Back to Schools
            </Button>
            <Button size="sm" onClick={() => void loadProfile()}>
              Retry
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  const { school, stats, currentSubscription, subscriptionHistory, sms, recentAuditLogs } = profile;
  const badge = STATUS_BADGE[school.status];

  const subscriptionColumns: DataTableColumn<(typeof subscriptionHistory)[number]>[] = [
    {
      key: 'plan',
      header: 'Plan',
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900">{row.planName}</p>
          <p className="text-xs text-slate-500 capitalize">
            {row.planCode} · {row.billingCycle}
          </p>
        </div>
      ),
    },
    {
      key: 'period',
      header: 'Period',
      render: (row) => (
        <span className="text-xs text-slate-700 whitespace-nowrap">
          {row.startDate} → {row.endDate}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      numeric: true,
      render: (row) => formatGhs(row.amountGhs),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <span className={`text-xs font-semibold capitalize ${SUB_STATUS_COLOR[row.status] ?? 'text-slate-600'}`}>
          {row.status.replace('_', ' ')}
        </span>
      ),
    },
  ];

  const auditColumns: DataTableColumn<(typeof recentAuditLogs)[number]>[] = [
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
          <p className="text-xs text-slate-500">{row.resourceType}</p>
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => <span className="text-xs text-slate-600">{row.actorEmail ?? '—'}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
      </div>

      {/* Identity Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4 min-w-0">
            <SchoolLogoBadge
              schoolId={school.id}
              schoolName={school.name}
              logoUrl={school.logoUrl}
              hasLogo={Boolean(school.logoObjectKey || school.logoUrl)}
              size="xl"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-bold tracking-tight text-slate-900 truncate">
                  {school.name}
                </h1>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
                >
                  {badge.label}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                Code: <span className="font-mono font-medium text-slate-700">{school.code}</span> ·{' '}
                {school.region}
              </p>
              {school.address && <p className="mt-0.5 text-xs text-slate-500">{school.address}</p>}
            </div>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={openEditModal}>
                <Edit3 className="h-4 w-4" />
                Edit school
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)}>
                <UserPlus className="h-4 w-4" />
                Add leader
              </Button>
              {school.status === 'active' ? (
                <Button variant="danger" size="sm" onClick={() => setStatusTarget('suspended')}>
                  <ShieldAlert className="h-4 w-4" />
                  Suspend
                </Button>
              ) : (
                <Button size="sm" onClick={() => setStatusTarget('active')}>
                  <ShieldCheck className="h-4 w-4" />
                  {school.status === 'suspended' ? 'Restore access' : 'Activate school'}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Real Database Counts (No Attendance Figures) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Enrolled students</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {stats.enrolledStudents.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500">Active student records</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Teachers</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {stats.teachersCount.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500">Active teacher profiles</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Leadership & staff</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {stats.staffCount.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500">{stats.totalMembers} active memberships</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">SMS credit balance</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {sms.creditBalance.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {currentSubscription
              ? `Next due ${currentSubscription.endDate}`
              : 'No active subscription'}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <Tabs
        ariaLabel="School profile sections"
        activeValue={activeTab}
        onChange={setActiveTab}
        items={[
          { value: 'overview', label: 'Contacts & Overview' },
          { value: 'subscription', label: 'Subscription & Payments' },
          { value: 'sms', label: 'SMS Usage & Billing' },
          { value: 'activity', label: 'Activity Logs' },
        ]}
      />

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Card title="Proprietor contact" description="Separate ownership contact recorded independently from school administration.">
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2.5 text-slate-800">
                <Users className="h-4 w-4 text-slate-400 shrink-0" />
                <span className="font-medium">{school.proprietorName || 'Not recorded'}</span>
              </div>
              <div className="flex items-center gap-2.5 text-slate-700">
                <Phone className="h-4 w-4 text-slate-400 shrink-0" />
                {school.proprietorPhone ? (
                  <a
                    href={`tel:${school.proprietorPhone}`}
                    className="text-brand-700 hover:underline"
                  >
                    {school.proprietorPhone}
                  </a>
                ) : (
                  <span className="text-slate-400">Not recorded</span>
                )}
              </div>
              <div className="flex items-center gap-2.5 text-slate-700">
                <Mail className="h-4 w-4 text-slate-400 shrink-0" />
                {school.proprietorEmail ? (
                  <a
                    href={`mailto:${school.proprietorEmail}`}
                    className="text-brand-700 hover:underline break-all"
                  >
                    {school.proprietorEmail}
                  </a>
                ) : (
                  <span className="text-slate-400">Not recorded</span>
                )}
              </div>
            </div>
          </Card>

          <Card title="School administration contact" description="Official administrative office email, phone, and address.">
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2.5 text-slate-700">
                <Mail className="h-4 w-4 text-slate-400 shrink-0" />
                {school.contactEmail ? (
                  <a
                    href={`mailto:${school.contactEmail}`}
                    className="text-brand-700 hover:underline break-all"
                  >
                    {school.contactEmail}
                  </a>
                ) : (
                  <span className="text-slate-400">Not recorded</span>
                )}
              </div>
              <div className="flex items-center gap-2.5 text-slate-700">
                <Phone className="h-4 w-4 text-slate-400 shrink-0" />
                {school.phone ? (
                  <a href={`tel:${school.phone}`} className="text-brand-700 hover:underline">
                    {school.phone}
                  </a>
                ) : (
                  <span className="text-slate-400">Not recorded</span>
                )}
              </div>
              <div className="flex items-center gap-2.5 text-slate-700">
                <Building2 className="h-4 w-4 text-slate-400 shrink-0" />
                <span>{school.address || `${school.region}, Ghana`}</span>
              </div>
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'subscription' && (
        <Card
          title="Subscription plan & history"
          description={
            currentSubscription
              ? `Current plan: ${currentSubscription.planName} · Next payment/expiry: ${currentSubscription.endDate}`
              : 'No subscription records assigned to this school yet.'
          }
          padded={false}
        >
          <DataTable
            columns={subscriptionColumns}
            rows={subscriptionHistory}
            rowKey={(row) => row.id}
            emptyTitle="No subscriptions assigned"
            emptyDescription="Assign a termly or annual SaaS plan from the Subscriptions & Plans section."
          />
        </Card>
      )}

      {activeTab === 'sms' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <MessageSquare className="h-3.5 w-3.5" />
              Credit balance
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {sms.creditBalance.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">Sender ID: {sms.senderId || 'Unset'}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total top-ups</p>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {formatGhs(sms.totalTopUpsGhs)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Unit cost: GH₵ {sms.unitCostGhs.toFixed(4)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total dispatches</p>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {sms.totalDispatches.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">All-time recorded batches</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Last 30 days</p>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {sms.recentDispatchCount.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">Dispatch batches created</p>
          </div>
        </div>
      )}

      {activeTab === 'activity' && (
        <Card
          title="Recent school audit activity"
          description="Last 20 privileged events scoped to this school."
          padded={false}
        >
          <DataTable
            columns={auditColumns}
            rows={recentAuditLogs}
            rowKey={(row) => row.id}
            emptyTitle="No activity recorded yet"
            emptyDescription="School edits, logo changes, leadership invites, and status updates appear here."
          />
        </Card>
      )}

      {/* Edit School & Logo Modal */}
      <Modal
        open={editOpen}
        onClose={() => !editSaving && setEditOpen(false)}
        title="Edit School Information & Logo"
        size="lg"
      >
        <form onSubmit={handleSaveEdit} className="space-y-5" noValidate>
          <div className="flex flex-col items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row">
            <SchoolLogoBadge
              schoolId={school.id}
              schoolName={editName || school.name}
              logoUrl={school.logoUrl}
              hasLogo={Boolean(school.logoObjectKey || school.logoUrl)}
              previewUrl={editLogoPreview}
              size="lg"
            />
            <div className="flex-1 space-y-2 text-center sm:text-left">
              <input
                ref={logoInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={handleLogoFileChange}
                className="hidden"
              />
              <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={editSaving}
                >
                  <Camera className="h-4 w-4" />
                  {school.logoUrl || editLogoPreview ? 'Change logo' : 'Upload logo'}
                </Button>
                {(school.logoUrl || school.logoObjectKey) && !editLogoPreview && (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => void handleRemoveLogo()}
                    disabled={editSaving}
                  >
                    <Trash2 className="h-4 w-4" />
                    Remove logo
                  </Button>
                )}
              </div>
              <p className="text-xs text-slate-500">JPG, JPEG, PNG, or WebP · Max 2 MB.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField id="edit-school-name" label="Official school name" required error={editErrors.name}>
              <Input
                id="edit-school-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                hasError={Boolean(editErrors.name)}
              />
            </FormField>
            <FormField id="edit-school-code" label="Unique school code" required error={editErrors.code}>
              <Input
                id="edit-school-code"
                value={editCode}
                onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                hasError={Boolean(editErrors.code)}
              />
            </FormField>
            <FormField id="edit-school-region" label="Region" required error={editErrors.region}>
              <Select
                id="edit-school-region"
                value={editRegion}
                onChange={(e) => setEditRegion(e.target.value)}
                hasError={Boolean(editErrors.region)}
              >
                <option value="">Select a region</option>
                {GHANA_REGIONS.map((region) => (
                  <option key={region} value={region}>
                    {region}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="edit-school-contactEmail" label="Administrative email" required error={editErrors.contactEmail}>
              <Input
                id="edit-school-contactEmail"
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                hasError={Boolean(editErrors.contactEmail)}
              />
            </FormField>
            <FormField id="edit-school-phone" label="School phone number" error={editErrors.phone}>
              <Input
                id="edit-school-phone"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
              />
            </FormField>
            <FormField id="edit-school-address" label="School address" error={editErrors.address}>
              <Input
                id="edit-school-address"
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
              />
            </FormField>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Proprietor Information (separate from admin office)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormField id="edit-school-proprietorName" label="Proprietor full name" error={editErrors.proprietorName}>
                <Input
                  id="edit-school-proprietorName"
                  value={editPropName}
                  onChange={(e) => setEditPropName(e.target.value)}
                />
              </FormField>
              <FormField id="edit-school-proprietorPhone" label="Proprietor phone" error={editErrors.proprietorPhone}>
                <Input
                  id="edit-school-proprietorPhone"
                  value={editPropPhone}
                  onChange={(e) => setEditPropPhone(e.target.value)}
                />
              </FormField>
              <FormField id="edit-school-proprietorEmail" label="Proprietor email" error={editErrors.proprietorEmail}>
                <Input
                  id="edit-school-proprietorEmail"
                  type="email"
                  value={editPropEmail}
                  onChange={(e) => setEditPropEmail(e.target.value)}
                  hasError={Boolean(editErrors.proprietorEmail)}
                />
              </FormField>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-3">
            <Button type="button" variant="secondary" onClick={() => setEditOpen(false)} disabled={editSaving}>
              Cancel
            </Button>
            <Button type="submit" loading={editSaving}>
              Save changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Leader Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => !inviting && setInviteOpen(false)}
        title={`Add leadership account · ${school.name}`}
      >
        <form onSubmit={handleInviteLeader} className="space-y-4" noValidate>
          <FormField id="profile-invite-fullName" label="Full name" required error={inviteErrors.fullName}>
            <Input
              id="profile-invite-fullName"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              hasError={Boolean(inviteErrors.fullName)}
            />
          </FormField>
          <FormField id="profile-invite-email" label="Email address" required error={inviteErrors.email}>
            <Input
              id="profile-invite-email"
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              hasError={Boolean(inviteErrors.email)}
            />
          </FormField>
          <FormField id="profile-invite-role" label="School role" required error={inviteErrors.roleKeys}>
            <Select
              id="profile-invite-role"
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
            id="profile-invite-temporaryPassword"
            label="Temporary password"
            hint="Optional. If provided, account activates immediately."
            error={inviteErrors.temporaryPassword}
          >
            <Input
              id="profile-invite-temporaryPassword"
              type="password"
              value={invitePassword}
              onChange={(e) => setInvitePassword(e.target.value)}
              hasError={Boolean(inviteErrors.temporaryPassword)}
            />
          </FormField>
          <div className="flex justify-end gap-3 border-t border-slate-100 pt-3">
            <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)} disabled={inviting}>
              Cancel
            </Button>
            <Button type="submit" loading={inviting}>
              Add account
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Suspend / Restore Modal */}
      <ConfirmModal
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => void handleConfirmStatusChange()}
        title={
          statusTarget === 'suspended'
            ? `Suspend ${school.name}?`
            : school.status === 'suspended'
              ? `Restore access for ${school.name}?`
              : `Activate ${school.name}?`
        }
        description={
          statusTarget === 'suspended'
            ? 'Suspending this school will block access for all users under this tenant until you restore access. All school records remain safely preserved.'
            : 'This will mark the school as Active and allow authorized staff, teachers, and parents to sign in.'
        }
        confirmLabel={
          statusTarget === 'suspended'
            ? 'Suspend school'
            : school.status === 'suspended'
              ? 'Restore access'
              : 'Activate school'
        }
        variant={statusTarget === 'suspended' ? 'danger' : 'primary'}
        loading={statusBusy}
      />
    </div>
  );
}
