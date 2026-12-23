import { useCallback, useEffect, useState } from 'react';
import { CertificateView } from '../components/academics/CertificateView.tsx';
import { ReportCardView } from '../components/academics/ReportCardView.tsx';
import { PortalShell, type PortalNavItem } from '../components/layout/PortalShell.tsx';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  FormField,
  PageHeader,
  SchoolLogoBadge,
  Select,
} from '../components/ui/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ApiClientError } from '../services/apiClient.ts';
import { domainApi } from '../services/domainApi.ts';
import { phase6Api } from '../services/phase6Api.ts';
import type {
  ReportCardDto,
  StudentDto,
  StudentFeeInvoiceDto,
} from '../shared/domainTypes.ts';
import { formatGhs } from '../shared/domainValidation.ts';
import type { NoticeDto, StudentCertificateDto } from '../shared/phase6Types.ts';
import { AWARD_CATEGORY_LABELS } from '../shared/phase6Validation.ts';
import type { PortalId } from '../shared/types.ts';

const NAV_ITEMS: PortalNavItem[] = [
  { id: 'overview', label: 'Overview', section: 'Family Workspace' },
  { id: 'children', label: 'My Children', section: 'Family Workspace' },
  { id: 'reports', label: 'Academic Reports', section: 'Academics' },
  { id: 'certificates', label: 'Certificates & Awards', section: 'Academics' },
  { id: 'fees', label: 'Fees & Receipts', section: 'Finance' },
  { id: 'notices', label: 'School & Exam Notices', section: 'Communications' },
];

export function ParentPortal({
  onSwitchPortal,
}: {
  onSwitchPortal: (target: PortalId | 'selector') => void;
}) {
  const { token, session, bootstrapStatus, openAuthModal, hasPermission } = useAuth();
  const toast = useToast();
  const [activeNav, setActiveNav] = useState('overview');

  const dbReady = bootstrapStatus?.databaseConfigured === true;
  const isSchool = session?.activeMembership?.scope === 'school';
  const canParent = Boolean(token && dbReady && isSchool && hasPermission('parent.wards.read'));

  const [children, setChildren] = useState<StudentDto[]>([]);
  const [invoices, setInvoices] = useState<StudentFeeInvoiceDto[]>([]);
  const [notices, setNotices] = useState<NoticeDto[]>([]);
  const [certificates, setCertificates] = useState<StudentCertificateDto[]>([]);
  const [previewCert, setPreviewCert] = useState<StudentCertificateDto | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedTermId, setSelectedTermId] = useState('');
  const [report, setReport] = useState<ReportCardDto | null>(null);
  const [reportErr, setReportErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadChildren = useCallback(async () => {
    if (!token || !canParent) return;
    setLoading(true);
    setError(null);
    try {
      const [kids, inv, nt, ct] = await Promise.all([
        domainApi.listMyChildren(token),
        hasPermission('parent.fees.read') ? domainApi.listMyInvoices(token) : Promise.resolve([]),
        hasPermission('parent.notices.read') ? phase6Api.listMyNotices(token) : Promise.resolve([]),
        hasPermission('parent.certificates.read') ? phase6Api.listMyCertificates(token) : Promise.resolve([]),
      ]);
      setChildren(kids);
      setInvoices(inv);
      setNotices(nt);
      setCertificates(ct);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load family records.');
    } finally {
      setLoading(false);
    }
  }, [token, canParent, hasPermission]);

  useEffect(() => {
    if (['children', 'reports', 'fees', 'notices', 'certificates'].includes(activeNav)) {
      void loadChildren();
    }
  }, [activeNav, loadChildren]);

  const uniqueTerms = Array.from(
    new Map(
      invoices.map((i) => [i.termId, { id: i.termId, label: (i.termName ?? 'term').replace('_', ' ').toUpperCase() }]),
    ).values(),
  );

  const handleLoadReport = async () => {
    if (!token || !selectedStudentId || !selectedTermId) return;
    setReportErr(null);
    try {
      setReport(await domainApi.getReportCard(token, selectedStudentId, selectedTermId));
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to load published report card.';
      setReport(null);
      setReportErr(msg);
      toast.error(msg);
    }
  };

  const renderGate = () => (
    <Card padded={false}>
      <EmptyState
        title={!dbReady ? 'MySQL connection required' : session ? 'Parent membership required' : 'Sign in to Parent Portal'}
        description={
          !dbReady
            ? 'Configure DATABASE_URL in .env and run Prisma migrations to access linked children, published report cards, and fee statements.'
            : 'Switch to an active Parent / Guardian membership linked by your child’s school.'
        }
        action={
          !session || !dbReady ? (
            <Button size="sm" onClick={() => openAuthModal('login')}>
              {!dbReady ? 'View MySQL setup steps' : 'Sign in'}
            </Button>
          ) : undefined
        }
      />
    </Card>
  );

  return (
    <PortalShell
      portalId="parent"
      portalName="Parent & Guardian Portal"
      roleContextLabel="Parent / Guardian Workspace"
      navItems={NAV_ITEMS}
      activeNavId={activeNav}
      onSelectNav={setActiveNav}
      onSwitchPortal={onSwitchPortal}
    >
      {activeNav === 'overview' && (
        <>
          <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-5">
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
                Portal 04 · Family Workspace
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 truncate">
                {session?.activeMembership?.schoolName
                  ? `${session.activeMembership.schoolName} — Parent Portal`
                  : 'Parent & Guardian Portal'}
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                Private family workspace for viewing linked children, published terminal report
                cards, certificates, official announcements, and GHS fee statements.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Card title="Private guardian access">
              <p className="text-sm text-slate-600 leading-relaxed">
                Every query enforces your verified guardian link on the server. Parents only see
                published report cards and fee statements for their own linked wards.
              </p>
            </Card>
            <Card title="Mobile-friendly by default">
              <p className="text-sm text-slate-600 leading-relaxed">
                Built with responsive drawers, legible typography, and printable report cards so
                families across Ghana can follow school updates comfortably on any device.
              </p>
            </Card>
          </div>
        </>
      )}

      {activeNav === 'children' && (
        <>
          <PageHeader
            meta="Phase 3 · Linked Wards"
            title="My Children"
            description="Students explicitly linked to your verified account by the school."
          />
          {!canParent ? renderGate() : (
            <Card title="Enrolled wards" padded={false}>
              <DataTable
                columns={[
                  { key: 'name', header: 'Student', render: (r: StudentDto) => <span className="font-medium text-slate-900">{r.fullName}</span> },
                  { key: 'adm', header: 'Admission No.', render: (r: StudentDto) => <span className="font-mono text-xs">{r.admissionNumber}</span> },
                  { key: 'cls', header: 'Class', render: (r: StudentDto) => r.className ?? '—' },
                  { key: 'st', header: 'Status', render: (r: StudentDto) => <span className="text-xs font-medium text-brand-700 capitalize">{r.status}</span> },
                ]}
                rows={children}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadChildren()}
                emptyTitle="No linked children found"
                emptyDescription="Ask your school administrator to link your guardian profile to your child."
              />
            </Card>
          )}
        </>
      )}

      {activeNav === 'reports' && (
        <>
          <PageHeader
            meta="Phase 4 · Published Results"
            title="Academic Reports"
            description="View and print published terminal report cards strictly for your linked children."
          />
          {!canParent ? renderGate() : (
            <>
              <Card title="Choose child and term">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                  <FormField id="pr-st" label="Child">
                    <Select id="pr-st" value={selectedStudentId} onChange={(e) => setSelectedStudentId(e.target.value)}>
                      <option value="">Select child</option>
                      {children.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
                    </Select>
                  </FormField>
                  <FormField id="pr-tm" label="Term">
                    <Select id="pr-tm" value={selectedTermId} onChange={(e) => setSelectedTermId(e.target.value)}>
                      <option value="">Select term</option>
                      {uniqueTerms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </Select>
                  </FormField>
                  <Button disabled={!selectedStudentId || !selectedTermId} onClick={() => void handleLoadReport()}>
                    View report
                  </Button>
                </div>
                {reportErr && <p role="alert" className="mt-3 text-sm text-rose-700">{reportErr}</p>}
              </Card>
              {report && <ReportCardView report={report} />}
            </>
          )}
        </>
      )}

      {activeNav === 'fees' && (
        <>
          <PageHeader
            meta="Phase 5 · GHS Statements"
            title="Fees & Receipts"
            description="Review current term fee balances in Ghana Cedis (GHS) for your linked children."
          />
          {!canParent ? renderGate() : (
            <Card title="Fee invoices" padded={false}>
              <DataTable
                columns={[
                  {
                    key: 'inv',
                    header: 'Student & Invoice',
                    render: (r: StudentFeeInvoiceDto) => (
                      <div>
                        <p className="font-medium text-slate-900">{r.studentName ?? r.studentId}</p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500">{r.invoiceNumber}</p>
                      </div>
                    ),
                  },
                  { key: 'total', header: 'Billed', numeric: true, render: (r: StudentFeeInvoiceDto) => formatGhs(r.totalAmountGhs) },
                  { key: 'paid', header: 'Paid', numeric: true, render: (r: StudentFeeInvoiceDto) => formatGhs(r.paidAmountGhs) },
                  { key: 'bal', header: 'Balance', numeric: true, render: (r: StudentFeeInvoiceDto) => formatGhs(r.balanceGhs) },
                  { key: 'st', header: 'Status', render: (r: StudentFeeInvoiceDto) => <span className={`text-xs font-medium uppercase ${r.status === 'paid' ? 'text-brand-700' : 'text-amber-700'}`}>{r.status}</span> },
                ]}
                rows={invoices}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadChildren()}
                emptyTitle="No fee statements available yet"
              />
            </Card>
          )}
        </>
      )}

      {activeNav === 'certificates' && (
        <>
          <PageHeader
            meta="Phase 6 · Academic Honours"
            title="Certificates & Awards"
            description="View and print issued academic honours and certificates strictly for your linked children."
          />
          {!canParent ? renderGate() : (
            <>
              {previewCert && <CertificateView certificate={previewCert} onClose={() => setPreviewCert(null)} />}
              <Card title="Issued certificates" padded={false}>
                <DataTable
                  columns={[
                    {
                      key: 'student',
                      header: 'Child & Code',
                      render: (c: StudentCertificateDto) => (
                        <div>
                          <p className="font-medium text-slate-900">{c.studentName ?? c.studentId}</p>
                          <p className="mt-0.5 font-mono text-xs text-slate-500">{c.certificateNumber}</p>
                        </div>
                      ),
                    },
                    {
                      key: 'title',
                      header: 'Award',
                      render: (c: StudentCertificateDto) => (
                        <div>
                          <p className="text-sm text-slate-900">{c.title}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{AWARD_CATEGORY_LABELS[c.category]}</p>
                        </div>
                      ),
                    },
                    {
                      key: 'act',
                      header: 'Action',
                      render: (c: StudentCertificateDto) => (
                        <Button variant="secondary" size="sm" onClick={() => setPreviewCert(c)}>
                          View / Print
                        </Button>
                      ),
                    },
                  ]}
                  rows={certificates}
                  rowKey={(c) => c.id}
                  loading={loading}
                  error={error}
                  onRetry={() => void loadChildren()}
                  emptyTitle="No certificates issued yet"
                />
              </Card>
            </>
          )}
        </>
      )}

      {activeNav === 'notices' && (
        <>
          <PageHeader
            meta="Phase 6 · School & Exam Notices"
            title="School & Exam Notices"
            description="Announcements, examination schedules, and class notices sent to parents and guardians."
          />
          {!canParent ? renderGate() : (
            <Card title="Published notices" padded={false}>
              <DataTable
                columns={[
                  {
                    key: 'title',
                    header: 'Notice',
                    render: (n: NoticeDto) => (
                      <div>
                        <p className="font-medium text-slate-900">{n.title}</p>
                        <p className="mt-0.5 text-xs text-slate-600 whitespace-pre-line">{n.body}</p>
                      </div>
                    ),
                  },
                  {
                    key: 'cat',
                    header: 'Category',
                    render: (n: NoticeDto) => (
                      <span className="text-xs capitalize text-slate-600">{n.category.replace('_', ' ')}</span>
                    ),
                  },
                  {
                    key: 'date',
                    header: 'Published',
                    render: (n: NoticeDto) => (
                      <span className="font-mono text-xs text-slate-500">
                        {n.publishedAt ? new Date(n.publishedAt).toLocaleDateString('en-GH') : '—'}
                      </span>
                    ),
                  },
                ]}
                rows={notices}
                rowKey={(n) => n.id}
                loading={loading}
                error={error}
                onRetry={() => void loadChildren()}
                emptyTitle="No notices published yet"
              />
            </Card>
          )}
        </>
      )}
    </PortalShell>
  );
}
