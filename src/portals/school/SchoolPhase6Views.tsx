import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CertificateView } from '../../components/academics/CertificateView.tsx';
import {
  Button,
  Card,
  DataTable,
  FormField,
  Input,
  Modal,
  PageHeader,
  Select,
  Tabs,
  Textarea,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { ApiClientError } from '../../services/apiClient.ts';
import { domainApi } from '../../services/domainApi.ts';
import { phase6Api } from '../../services/phase6Api.ts';
import type { AcademicTermDto, SchoolClassDto, StudentDto } from '../../shared/domainTypes.ts';
import { formatGhs } from '../../shared/domainValidation.ts';
import type {
  AwardCategory,
  AwardDefinitionDto,
  MonthlySmsBillingRecordDto,
  NoticeAudience,
  NoticeCategory,
  NoticeDto,
  SmsDispatchLogDto,
  SmsGatewayStatusDto,
  SmsTemplateDto,
  SmsTransactionDto,
  SmsWalletDto,
  StudentCertificateDto,
} from '../../shared/phase6Types.ts';
import {
  AWARD_CATEGORIES,
  AWARD_CATEGORY_LABELS,
  calculateSmsSegments,
  SMS_DISPATCH_STATUS_LABELS,
  SMS_TEMPLATES,
  validateGhanaPhoneList,
} from '../../shared/phase6Validation.ts';

export function SchoolPhase6Views({
  section,
  renderGate,
}: {
  section: 'communications' | 'certificates';
  renderGate: (title: string, description: string) => React.ReactNode;
}) {
  const { token, session, bootstrapStatus, hasPermission } = useAuth();
  const toast = useToast();
  const dbReady = bootstrapStatus?.databaseConfigured === true;
  const isSchool = session?.activeMembership?.scope === 'school';

  const canReadNotices = Boolean(token && dbReady && isSchool && hasPermission('school.notices.read'));
  const canPublishNotices = Boolean(token && dbReady && isSchool && hasPermission('school.notices.publish'));
  const canReadSms = Boolean(token && dbReady && isSchool && hasPermission('school.sms.read'));
  const canSendSms = Boolean(token && dbReady && isSchool && hasPermission('school.sms.send'));
  const canReadCerts = Boolean(token && dbReady && isSchool && hasPermission('school.certificates.read'));
  const canManageCerts = Boolean(token && dbReady && isSchool && hasPermission('school.certificates.manage'));

  const [commsTab, setCommsTab] = useState<'notices' | 'sms'>('notices');
  const [certTab, setCertTab] = useState<'issued' | 'awards'>('issued');

  const [notices, setNotices] = useState<NoticeDto[]>([]);
  const [classes, setClasses] = useState<SchoolClassDto[]>([]);
  const [terms, setTerms] = useState<AcademicTermDto[]>([]);
  const [students, setStudents] = useState<StudentDto[]>([]);
  const [wallet, setWallet] = useState<SmsWalletDto | null>(null);
  const [smsTxs, setSmsTxs] = useState<SmsTransactionDto[]>([]);
  const [smsLogs, setSmsLogs] = useState<SmsDispatchLogDto[]>([]);
  const [monthlyBilling, setMonthlyBilling] = useState<MonthlySmsBillingRecordDto[]>([]);
  const [smsTemplates, setSmsTemplates] = useState<SmsTemplateDto[]>([...SMS_TEMPLATES]);
  const [gatewayStatus, setGatewayStatus] = useState<SmsGatewayStatusDto | null>(null);
  const [gatewayConfigured, setGatewayConfigured] = useState(false);

  const [awards, setAwards] = useState<AwardDefinitionDto[]>([]);
  const [certificates, setCertificates] = useState<StudentCertificateDto[]>([]);
  const [previewCert, setPreviewCert] = useState<StudentCertificateDto | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modals
  const [modalKind, setModalKind] = useState<null | 'notice' | 'sms' | 'award' | 'cert' | 'revoke'>(null);
  const [revokeTarget, setRevokeTarget] = useState<StudentCertificateDto | null>(null);
  const [f1, setF1] = useState('');
  const [f2, setF2] = useState('');
  const [f3, setF3] = useState('');
  const [f4, setF4] = useState('');
  const [f5, setF5] = useState('');
  const [fBool, setFBool] = useState(true);
  const [smsRecipientsText, setSmsRecipientsText] = useState('');
  const [smsTemplateKey, setSmsTemplateKey] = useState('');
  const [smsSandbox, setSmsSandbox] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [smsIdempotencyKey, setSmsIdempotencyKey] = useState('');

  const loadData = useCallback(async () => {
    if (!token || !dbReady || !isSchool) return;
    setLoading(true);
    setError(null);
    try {
      if (section === 'communications') {
        const [n, c] = await Promise.all([
          canReadNotices ? phase6Api.listNotices(token) : Promise.resolve([]),
          hasPermission('school.classes.read') ? domainApi.listClasses(token) : Promise.resolve([]),
        ]);
        setNotices(n);
        setClasses(c);
        if (canReadSms) {
          const sms = await phase6Api.getMySmsWallet(token);
          setWallet(sms.wallet);
          setSmsTxs(sms.transactions);
          setSmsLogs(sms.logs);
          setMonthlyBilling(sms.monthlyBilling ?? []);
          if (sms.templates && sms.templates.length > 0) {
            setSmsTemplates(sms.templates);
          }
          setGatewayStatus(sms.gatewayStatus ?? null);
          setGatewayConfigured(sms.gatewayConfigured);
        }
      } else if (canReadCerts) {
        const [aw, ct, st, tm] = await Promise.all([
          phase6Api.listAwards(token),
          phase6Api.listCertificates(token),
          hasPermission('school.students.read') ? domainApi.listStudents(token) : Promise.resolve([]),
          hasPermission('school.classes.read') ? domainApi.listTerms(token) : Promise.resolve([]),
        ]);
        setAwards(aw);
        setCertificates(ct);
        setStudents(st);
        setTerms(tm);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load Phase 6 workspace.');
    } finally {
      setLoading(false);
    }
  }, [token, dbReady, isSchool, section, canReadNotices, canReadSms, canReadCerts, hasPermission]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openModal = (kind: typeof modalKind) => {
    setModalKind(kind);
    setF1('');
    setF2('');
    setF3('');
    setF4('');
    setF5('');
    setFBool(true);
    setSmsRecipientsText('');
    setSmsTemplateKey('');
    setSmsSandbox(kind === 'sms' && gatewayStatus?.readiness === 'awaiting_sender_approval');
    setFormErr(null);
    if (kind === 'sms') {
      const key =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `sms-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      setSmsIdempotencyKey(key);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !modalKind) return;
    setFormErr(null);
    setSaving(true);
    try {
      if (modalKind === 'notice') {
        await phase6Api.createNotice(token, {
          title: f1,
          body: f2,
          category: (f3 || 'announcement') as NoticeCategory,
          audience: (f4 || 'all') as NoticeAudience,
          targetClassId: f4 === 'class' ? f5 : undefined,
          publishNow: fBool,
        });
        toast.success(fBool ? 'Notice published.' : 'Draft notice saved.');
      } else if (modalKind === 'sms') {
        const trimmedPhones = smsRecipientsText.trim();
        let validatedRecipients: string[] | undefined;
        if (trimmedPhones.length > 0) {
          const checked = validateGhanaPhoneList(trimmedPhones);
          if (checked.invalid.length > 0) {
            const msg = `Invalid Ghanaian phone number(s): ${checked.invalid.slice(0, 3).join(', ')}.`;
            setFormErr(msg);
            toast.error(msg);
            return;
          }
          validatedRecipients = checked.valid;
        }
        const effectiveCount = validatedRecipients ? validatedRecipients.length : Number(f2);
        const res = await phase6Api.dispatchSmsBatch(token, {
          audience: (f1 || 'parents') as NoticeAudience,
          recipientCount: effectiveCount,
          ...(validatedRecipients ? { recipients: validatedRecipients } : {}),
          message: f3,
          ...(smsTemplateKey ? { templateKey: smsTemplateKey } : {}),
          ...(smsSandbox ? { sandbox: true } : {}),
          idempotencyKey: smsIdempotencyKey || undefined,
        });
        const label = SMS_DISPATCH_STATUS_LABELS[res.log.status] ?? res.log.status;
        if (res.deduplicated) {
          toast.info(`Duplicate submission skipped; existing batch status is "${label}".`);
        } else if (res.log.status === 'failed') {
          toast.error(res.log.providerNote ?? `SMS dispatch failed (${label}).`);
        } else if (res.log.status === 'queued_no_gateway' || res.log.status === 'queued') {
          toast.info(
            res.log.providerNote ??
              `Logged ${res.log.creditsUsed} credits (${label} — not yet delivered).`,
          );
        } else {
          toast.success(
            `SMS batch recorded with status "${label}" (${res.log.creditsUsed} credits).`,
          );
        }
      } else if (modalKind === 'award') {
        await phase6Api.createAward(token, {
          name: f1,
          category: (f2 || 'academic_excellence') as AwardCategory,
          description: f3 || undefined,
        });
        toast.success('Award definition created.');
      } else if (modalKind === 'cert') {
        await phase6Api.issueCertificate(token, {
          studentId: f1,
          termId: f2,
          awardId: f3 || undefined,
          title: f4,
          category: (f5 || 'academic_excellence') as AwardCategory,
          citation: undefined,
        });
        toast.success('Certificate issued with unique verification code.');
      } else if (modalKind === 'revoke' && revokeTarget) {
        await phase6Api.revokeCertificate(token, revokeTarget.id, f1);
        toast.success(`Certificate ${revokeTarget.certificateNumber} revoked.`);
      }
      setModalKind(null);
      await loadData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Request failed.';
      setFormErr(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (section === 'communications') {
    if (!canReadNotices) {
      return (
        <>
          <PageHeader
            meta="Phase 6 · Communications & SMS"
            title="Communications"
            description="School announcements, targeted class notices, and metered SMS credits."
          />
          {renderGate(
            session ? 'Communications permission required' : 'Sign in to manage notices',
            'Switch to an active school membership with school.notices.read permission.',
          )}
        </>
      );
    }

    const parsedPhoneCheck = smsRecipientsText.trim()
      ? validateGhanaPhoneList(smsRecipientsText)
      : { valid: [], invalid: [] };
    const effectiveRecipientCount =
      parsedPhoneCheck.valid.length > 0
        ? parsedPhoneCheck.valid.length
        : Number(f2) > 0
          ? Number(f2)
          : 0;
    const smsSegmentsPreview = calculateSmsSegments(f3);
    const estCredits = smsSegmentsPreview * effectiveRecipientCount;

    return (
      <>
        <PageHeader
          meta="Phase 6 · Communications & SMS"
          title="Communications"
          description="Publish announcements and exam notices to staff, parents, or specific classes, and track metered SMS credit usage."
          action={
            commsTab === 'notices' && canPublishNotices ? (
              <Button size="sm" onClick={() => openModal('notice')}>New notice</Button>
            ) : commsTab === 'sms' && canSendSms ? (
              <Button size="sm" onClick={() => openModal('sms')}>Queue SMS batch</Button>
            ) : undefined
          }
        />

        <Tabs
          ariaLabel="Communications tabs"
          activeValue={commsTab}
          onChange={setCommsTab}
          items={[
            { value: 'notices', label: 'Notices & Announcements' },
            ...(canReadSms ? [{ value: 'sms' as const, label: 'SMS Wallet & Usage' }] : []),
          ]}
        />

        {commsTab === 'notices' && (
          <Card title="School notices" padded={false}>
            <DataTable
              columns={[
                {
                  key: 'title',
                  header: 'Notice',
                  render: (n: NoticeDto) => (
                    <div>
                      <p className="font-medium text-slate-900">{n.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500 line-clamp-2">{n.body}</p>
                    </div>
                  ),
                },
                {
                  key: 'aud',
                  header: 'Audience',
                  render: (n: NoticeDto) => (
                    <span className="text-xs capitalize text-slate-600">
                      {n.audience === 'class' ? `Class · ${n.targetClassName ?? ''}` : n.audience}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (n: NoticeDto) => (
                    <span className={`text-xs font-medium capitalize ${n.status === 'published' ? 'text-brand-700' : 'text-slate-500'}`}>
                      {n.status}
                    </span>
                  ),
                },
                {
                  key: 'act',
                  header: 'Action',
                  render: (n: NoticeDto) =>
                    canPublishNotices && n.status === 'draft' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          void phase6Api
                            .updateNoticeStatus(token!, n.id, 'published')
                            .then(() => {
                              toast.success('Notice published.');
                              return loadData();
                            })
                            .catch((err) => {
                              toast.error(
                                err instanceof ApiClientError
                                  ? err.message
                                  : 'Unable to publish notice.',
                              );
                            })
                        }
                      >
                        Publish
                      </Button>
                    ) : canPublishNotices && n.status === 'published' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void phase6Api
                            .updateNoticeStatus(token!, n.id, 'archived')
                            .then(() => {
                              toast.success('Notice archived.');
                              return loadData();
                            })
                            .catch((err) => {
                              toast.error(
                                err instanceof ApiClientError
                                  ? err.message
                                  : 'Unable to archive notice.',
                              );
                            })
                        }
                      >
                        Archive
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    ),
                },
              ]}
              rows={notices}
              rowKey={(n) => n.id}
              loading={loading}
              error={error}
              onRetry={() => void loadData()}
              emptyTitle="No notices published yet"
              emptyDescription="Create an announcement, exam notice, or fee reminder for parents and teachers."
            />
          </Card>
        )}

        {commsTab === 'sms' && canReadSms && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">SMS credit balance</p>
                <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                  {wallet ? wallet.creditBalance.toLocaleString('en-GH') : '—'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Sender ID: {wallet?.senderId ?? 'Unassigned'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Unit rate</p>
                <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                  {wallet ? `GHS ${wallet.unitCostGhs.toFixed(4)}` : '—'}
                </p>
                <p className="mt-1 text-xs text-slate-500">Per SMS segment</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Gateway status</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">
                  {gatewayStatus?.readiness === 'awaiting_sender_approval'
                    ? 'Awaiting Sender ID'
                    : gatewayConfigured
                      ? 'Arkesel active'
                      : 'Not configured'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {gatewayStatus?.note ??
                    (gatewayConfigured
                      ? 'Provider acceptance does not guarantee delivery until reconciled'
                      : 'Batches queue locally without sending')}
                </p>
              </div>
            </div>

            {gatewayStatus && gatewayStatus.readiness !== 'live_configured' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p className="font-medium">
                  {gatewayStatus.readiness === 'awaiting_sender_approval'
                    ? `Arkesel Sender ID "${gatewayStatus.senderId ?? 'EDUVO'}" awaiting approval`
                    : 'Live Arkesel SMS delivery is not active yet'}
                </p>
                <p className="mt-0.5 text-xs text-amber-800">{gatewayStatus.note}</p>
              </div>
            )}

            <Card title="Monthly SMS billing records" padded={false}>
              <DataTable
                columns={[
                  { key: 'month', header: 'Month', render: (m: MonthlySmsBillingRecordDto) => <span className="font-mono text-xs font-medium text-slate-900">{m.month}</span> },
                  { key: 'batches', header: 'Batches', numeric: true, render: (m: MonthlySmsBillingRecordDto) => String(m.batchCount) },
                  { key: 'deliv', header: 'Delivered', numeric: true, render: (m: MonthlySmsBillingRecordDto) => String(m.deliveredCount) },
                  { key: 'failed', header: 'Failed', numeric: true, render: (m: MonthlySmsBillingRecordDto) => String(m.failedCount) },
                  { key: 'net', header: 'Net credits', numeric: true, render: (m: MonthlySmsBillingRecordDto) => m.netCreditsUsed.toLocaleString('en-GH') },
                  { key: 'cost', header: 'Usage cost', numeric: true, render: (m: MonthlySmsBillingRecordDto) => formatGhs(m.totalCostGhs) },
                  { key: 'topup', header: 'Top-ups', numeric: true, render: (m: MonthlySmsBillingRecordDto) => formatGhs(m.topUpAmountGhs) },
                ]}
                rows={monthlyBilling}
                rowKey={(m) => `${m.schoolId}-${m.month}`}
                loading={loading}
                error={null}
                emptyTitle="No monthly SMS records yet"
                emptyDescription="Credit top-ups and SMS dispatches will roll up automatically by month."
              />
            </Card>

            <Card title="SMS dispatch log" padded={false}>
              <DataTable
                columns={[
                  {
                    key: 'msg',
                    header: 'Message',
                    render: (l: SmsDispatchLogDto) => (
                      <div>
                        <p className="text-sm text-slate-900 line-clamp-1">{l.messagePreview}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {l.providerNote ?? ''}
                          {l.providerMessageId ? ` · Ref: ${l.providerMessageId}` : ''}
                        </p>
                      </div>
                    ),
                  },
                  { key: 'rec', header: 'Recipients', numeric: true, render: (l: SmsDispatchLogDto) => String(l.recipientCount) },
                  { key: 'cr', header: 'Credits', numeric: true, render: (l: SmsDispatchLogDto) => String(l.creditsUsed) },
                  { key: 'cost', header: 'Cost', numeric: true, render: (l: SmsDispatchLogDto) => formatGhs(l.totalCostGhs) },
                  {
                    key: 'st',
                    header: 'Status',
                    render: (l: SmsDispatchLogDto) => {
                      const tone =
                        l.status === 'delivered'
                          ? 'text-brand-700'
                          : l.status === 'failed'
                            ? 'text-rose-700'
                            : l.status === 'accepted_by_provider' || l.status === 'sent'
                              ? 'text-sky-700'
                              : 'text-amber-700';
                      return (
                        <span className={`text-xs font-medium ${tone}`}>
                          {SMS_DISPATCH_STATUS_LABELS[l.status] ?? l.status}
                        </span>
                      );
                    },
                  },
                ]}
                rows={smsLogs}
                rowKey={(l) => l.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No SMS dispatches yet"
              />
            </Card>

            <Card title="Credit ledger" padded={false}>
              <DataTable
                columns={[
                  { key: 'type', header: 'Type', render: (t: SmsTransactionDto) => <span className="font-mono text-xs uppercase">{t.type}</span> },
                  { key: 'cr', header: 'Credits', numeric: true, render: (t: SmsTransactionDto) => String(t.credits) },
                  { key: 'amt', header: 'Amount', numeric: true, render: (t: SmsTransactionDto) => formatGhs(t.amountGhs) },
                  { key: 'notes', header: 'Notes', render: (t: SmsTransactionDto) => t.notes ?? t.reference ?? '—' },
                ]}
                rows={smsTxs}
                rowKey={(t) => t.id}
                loading={loading}
                error={null}
                emptyTitle="No credit transactions yet"
              />
            </Card>
          </>
        )}

        <Modal
          open={modalKind === 'notice'}
          title="Create school notice"
          description="Target all users, parents, teachers, or a specific class."
          onClose={() => setModalKind(null)}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            {formErr && <p role="alert" className="text-sm text-rose-700">{formErr}</p>}
            <FormField id="nt-title" label="Title" required>
              <Input id="nt-title" value={f1} onChange={(e) => setF1(e.target.value)} />
            </FormField>
            <FormField id="nt-body" label="Message" required>
              <Textarea id="nt-body" value={f2} onChange={(e) => setF2(e.target.value)} />
            </FormField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField id="nt-cat" label="Category">
                <Select id="nt-cat" value={f3 || 'announcement'} onChange={(e) => setF3(e.target.value)}>
                  <option value="announcement">Announcement</option>
                  <option value="exam_notice">Examination notice</option>
                  <option value="fee_reminder">Fee reminder</option>
                  <option value="general">General</option>
                </Select>
              </FormField>
              <FormField id="nt-aud" label="Audience">
                <Select id="nt-aud" value={f4 || 'all'} onChange={(e) => setF4(e.target.value)}>
                  <option value="all">All school members</option>
                  <option value="parents">Parents & guardians</option>
                  <option value="teachers">Teachers</option>
                  <option value="class">Specific class</option>
                </Select>
              </FormField>
            </div>
            {f4 === 'class' && (
              <FormField id="nt-cls" label="Target class" required>
                <Select id="nt-cls" value={f5} onChange={(e) => setF5(e.target.value)}>
                  <option value="">Select class</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </FormField>
            )}
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={fBool} onChange={(e) => setFBool(e.target.checked)} />
              Publish immediately
            </label>
            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <Button type="button" variant="ghost" onClick={() => setModalKind(null)}>Cancel</Button>
              <Button type="submit" loading={saving}>Save notice</Button>
            </div>
          </form>
        </Modal>

        <Modal
          open={modalKind === 'sms'}
          title="Queue SMS batch"
          description="Supports Ghanaian phone numbers (024..., +23324...), Arkesel templates, and atomic wallet credit accounting."
          onClose={() => setModalKind(null)}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            {formErr && <p role="alert" className="text-sm text-rose-700">{formErr}</p>}
            <FormField id="sb-tpl" label="Message template (optional)">
              <Select
                id="sb-tpl"
                value={smsTemplateKey}
                onChange={(e) => {
                  const key = e.target.value;
                  setSmsTemplateKey(key);
                  const found = smsTemplates.find((t) => t.key === key);
                  if (found) {
                    setF3(found.body);
                  }
                }}
              >
                <option value="">Custom message</option>
                {smsTemplates.map((tpl) => (
                  <option key={tpl.key} value={tpl.key}>
                    {tpl.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField id="sb-aud" label="Audience">
                <Select id="sb-aud" value={f1 || 'parents'} onChange={(e) => setF1(e.target.value)}>
                  <option value="parents">Parents & guardians</option>
                  <option value="teachers">Teachers</option>
                  <option value="all">All</option>
                </Select>
              </FormField>
              <FormField
                id="sb-rec"
                label="Recipient count"
                required={parsedPhoneCheck.valid.length === 0}
                hint={parsedPhoneCheck.valid.length > 0 ? 'Auto-set from phone numbers below' : undefined}
              >
                <Input
                  id="sb-rec"
                  type="number"
                  disabled={parsedPhoneCheck.valid.length > 0}
                  value={parsedPhoneCheck.valid.length > 0 ? String(parsedPhoneCheck.valid.length) : f2}
                  onChange={(e) => setF2(e.target.value)}
                  placeholder="50"
                />
              </FormField>
            </div>
            <FormField
              id="sb-phones"
              label="Ghanaian phone numbers (optional for live Arkesel dispatch)"
              hint={
                smsRecipientsText.trim()
                  ? `${parsedPhoneCheck.valid.length} valid${parsedPhoneCheck.invalid.length > 0 ? ` · ${parsedPhoneCheck.invalid.length} invalid (${parsedPhoneCheck.invalid.slice(0, 2).join(', ')})` : ''}`
                  : 'Comma or newline separated, e.g. 0241234567, +233501234567'
              }
            >
              <Textarea
                id="sb-phones"
                value={smsRecipientsText}
                onChange={(e) => setSmsRecipientsText(e.target.value)}
                placeholder={'0241234567\n+233501234567'}
              />
            </FormField>
            <FormField id="sb-msg" label="Message" required hint={`${f3.length} chars · ${smsSegmentsPreview} segment(s) · est. ${estCredits} credits`}>
              <Textarea id="sb-msg" value={f3} onChange={(e) => setF3(e.target.value)} />
            </FormField>
            {gatewayConfigured && (
              <div className="space-y-1">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={smsSandbox}
                    onChange={(e) => setSmsSandbox(e.target.checked)}
                  />
                  Use Arkesel sandbox mode (no carrier delivery or billing)
                </label>
                {gatewayStatus?.readiness === 'awaiting_sender_approval' && !smsSandbox && (
                  <p className="text-xs text-amber-700">
                    Live dispatch is blocked on the server until Sender ID &ldquo;{gatewayStatus.senderId ?? 'EDUVO'}&rdquo; is approved.
                  </p>
                )}
              </div>
            )}
            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <Button type="button" variant="ghost" onClick={() => setModalKind(null)}>Cancel</Button>
              <Button type="submit" loading={saving}>Submit SMS batch</Button>
            </div>
          </form>
        </Modal>
      </>
    );
  }

  // Certificates & Academic Awards
  if (!canReadCerts) {
    return (
      <>
        <PageHeader
          meta="Phase 6 · Certificates & Awards"
          title="Certificates & Awards"
          description="Award catalogs, printable certificates, verification codes, and non-destructive revocations."
        />
        {renderGate(
          session ? 'Certificates permission required' : 'Sign in to view certificates',
          'Switch to an active school membership with school.certificates.read permission.',
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader
        meta="Phase 6 · Certificates & Awards"
        title="Certificates & Awards"
        description="Define school honours, issue verifiable certificates per term, print formal layouts, or revoke records with a logged reason."
        action={
          canManageCerts ? (
            <Button size="sm" onClick={() => openModal(certTab === 'awards' ? 'award' : 'cert')}>
              {certTab === 'awards' ? 'New award definition' : 'Issue certificate'}
            </Button>
          ) : undefined
        }
      />

      {previewCert && <CertificateView certificate={previewCert} onClose={() => setPreviewCert(null)} />}

      <Tabs
        ariaLabel="Certificates tabs"
        activeValue={certTab}
        onChange={setCertTab}
        items={[
          { value: 'issued', label: 'Issued Certificates' },
          { value: 'awards', label: 'Award Definitions' },
        ]}
      />

      {certTab === 'issued' && (
        <Card title="Certificates" padded={false}>
          <DataTable
            columns={[
              {
                key: 'student',
                header: 'Student & Code',
                render: (c: StudentCertificateDto) => (
                  <div>
                    <p className="font-medium text-slate-900">{c.studentName ?? c.studentId}</p>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">{c.certificateNumber}</p>
                  </div>
                ),
              },
              {
                key: 'title',
                header: 'Title',
                render: (c: StudentCertificateDto) => (
                  <div>
                    <p className="text-sm text-slate-900">{c.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{AWARD_CATEGORY_LABELS[c.category]}</p>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (c: StudentCertificateDto) => (
                  <span className={`text-xs font-medium capitalize ${c.status === 'issued' ? 'text-brand-700' : 'text-rose-700'}`}>
                    {c.status}
                  </span>
                ),
              },
              {
                key: 'act',
                header: 'Actions',
                render: (c: StudentCertificateDto) => (
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <Button variant="secondary" size="sm" onClick={() => setPreviewCert(c)}>
                      View / Print
                    </Button>
                    {canManageCerts && c.status === 'issued' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setRevokeTarget(c);
                          openModal('revoke');
                        }}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
            rows={certificates}
            rowKey={(c) => c.id}
            loading={loading}
            error={error}
            onRetry={() => void loadData()}
            emptyTitle="No certificates issued yet"
            emptyDescription="Issue academic honours or graduation certificates for enrolled students."
          />
        </Card>
      )}

      {certTab === 'awards' && (
        <Card title="Award definitions" padded={false}>
          <DataTable
            columns={[
              { key: 'name', header: 'Award name', render: (a: AwardDefinitionDto) => <span className="font-medium text-slate-900">{a.name}</span> },
              { key: 'cat', header: 'Category', render: (a: AwardDefinitionDto) => AWARD_CATEGORY_LABELS[a.category] },
              { key: 'desc', header: 'Description', render: (a: AwardDefinitionDto) => a.description ?? '—' },
            ]}
            rows={awards}
            rowKey={(a) => a.id}
            loading={loading}
            error={error}
            onRetry={() => void loadData()}
            emptyTitle="No award definitions yet"
          />
        </Card>
      )}

      <Modal open={modalKind === 'award'} title="Create award definition" onClose={() => setModalKind(null)}>
        <form onSubmit={handleSubmit} className="space-y-4">
          {formErr && <p role="alert" className="text-sm text-rose-700">{formErr}</p>}
          <FormField id="aw-name" label="Award name" required>
            <Input id="aw-name" value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Best in Mathematics" />
          </FormField>
          <FormField id="aw-cat" label="Category">
            <Select id="aw-cat" value={f2 || 'academic_excellence'} onChange={(e) => setF2(e.target.value)}>
              {AWARD_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{AWARD_CATEGORY_LABELS[cat]}</option>
              ))}
            </Select>
          </FormField>
          <FormField id="aw-desc" label="Description (optional)">
            <Input id="aw-desc" value={f3} onChange={(e) => setF3(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setModalKind(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save award</Button>
          </div>
        </form>
      </Modal>

      <Modal open={modalKind === 'cert'} title="Issue student certificate" onClose={() => setModalKind(null)}>
        <form onSubmit={handleSubmit} className="space-y-4">
          {formErr && <p role="alert" className="text-sm text-rose-700">{formErr}</p>}
          <FormField id="ct-st" label="Student" required>
            <Select id="ct-st" value={f1} onChange={(e) => setF1(e.target.value)}>
              <option value="">Select student</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>)}
            </Select>
          </FormField>
          <FormField id="ct-tm" label="Term" required>
            <Select id="ct-tm" value={f2} onChange={(e) => setF2(e.target.value)}>
              <option value="">Select term</option>
              {terms.map((t) => <option key={t.id} value={t.id}>{t.academicYearLabel} · {t.name.replace('_', ' ').toUpperCase()}</option>)}
            </Select>
          </FormField>
          <FormField id="ct-aw" label="Award template (optional)">
            <Select id="ct-aw" value={f3} onChange={(e) => setF3(e.target.value)}>
              <option value="">Custom certificate</option>
              {awards.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </FormField>
          <FormField id="ct-ti" label="Certificate title" required>
            <Input id="ct-ti" value={f4} onChange={(e) => setF4(e.target.value)} placeholder="Certificate of Academic Excellence" />
          </FormField>
          <FormField id="ct-cat" label="Category">
            <Select id="ct-cat" value={f5 || 'academic_excellence'} onChange={(e) => setF5(e.target.value)}>
              {AWARD_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{AWARD_CATEGORY_LABELS[cat]}</option>
              ))}
            </Select>
          </FormField>
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setModalKind(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Issue certificate</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={modalKind === 'revoke'}
        title={`Revoke ${revokeTarget?.certificateNumber ?? 'certificate'}`}
        description="Non-destructive revocation keeps the verification record with your logged reason."
        onClose={() => setModalKind(null)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formErr && <p role="alert" className="text-sm text-rose-700">{formErr}</p>}
          <FormField id="rv-rsn" label="Revocation reason" required>
            <Input id="rv-rsn" value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Issued in error to wrong student" />
          </FormField>
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setModalKind(null)}>Cancel</Button>
            <Button type="submit" variant="danger" loading={saving}>Revoke certificate</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
