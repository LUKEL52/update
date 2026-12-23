import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ReportCardView } from '../../components/academics/ReportCardView.tsx';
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
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { ApiClientError } from '../../services/apiClient.ts';
import { domainApi } from '../../services/domainApi.ts';
import type {
  AcademicTermDto,
  ExamDto,
  FeeItemDto,
  FeePaymentDto,
  PaymentMethod,
  ReportCardDto,
  SchoolClassDto,
  SchoolSubscriptionDto,
  StudentDto,
  StudentFeeInvoiceDto,
  SubjectDto,
} from '../../shared/domainTypes.ts';
import { formatGhs } from '../../shared/domainValidation.ts';

export function SchoolExamsFeesViews({
  section,
  renderGate,
}: {
  section: 'exams' | 'reports' | 'fees' | 'subscription';
  renderGate: (title: string, description: string) => React.ReactNode;
}) {
  const { token, session, bootstrapStatus, hasPermission } = useAuth();
  const toast = useToast();
  const dbReady = bootstrapStatus?.databaseConfigured === true;
  const isSchool = session?.activeMembership?.scope === 'school';

  const [exams, setExams] = useState<ExamDto[]>([]);
  const [terms, setTerms] = useState<AcademicTermDto[]>([]);
  const [classes, setClasses] = useState<SchoolClassDto[]>([]);
  const [subjects, setSubjects] = useState<SubjectDto[]>([]);
  const [students, setStudents] = useState<StudentDto[]>([]);
  const [feeItems, setFeeItems] = useState<FeeItemDto[]>([]);
  const [invoices, setInvoices] = useState<StudentFeeInvoiceDto[]>([]);
  const [payments, setPayments] = useState<FeePaymentDto[]>([]);
  const [subscriptions, setSubscriptions] = useState<SchoolSubscriptionDto[]>([]);
  const [feesTab, setFeesTab] = useState<'invoices' | 'items' | 'payments'>('invoices');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Report viewer state
  const [repStudentId, setRepStudentId] = useState('');
  const [repTermId, setRepTermId] = useState('');
  const [report, setReport] = useState<ReportCardDto | null>(null);
  const [repLoading, setRepLoading] = useState(false);
  const [repError, setRepError] = useState<string | null>(null);

  // Modal state
  const [modalKind, setModalKind] = useState<null | 'exam' | 'feeItem' | 'generate' | 'payment' | 'reverse'>(null);
  const [activeInvoice, setActiveInvoice] = useState<StudentFeeInvoiceDto | null>(null);
  const [activePayment, setActivePayment] = useState<FeePaymentDto | null>(null);
  const [f1, setF1] = useState('');
  const [f2, setF2] = useState('');
  const [f3, setF3] = useState('');
  const [f4, setF4] = useState('');
  const [f5, setF5] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canLoad =
    Boolean(token && dbReady && isSchool) &&
    ((section === 'exams' && hasPermission('school.reports.read')) ||
      (section === 'reports' && hasPermission('school.reports.read')) ||
      (section === 'fees' && hasPermission('school.fees.read')) ||
      (section === 'subscription' && hasPermission('school.subscriptions.read')));

  const loadData = useCallback(async () => {
    if (!token || !canLoad) return;
    setLoading(true);
    setError(null);
    try {
      if (section === 'exams') {
        const [ex, t, c, s] = await Promise.all([
          domainApi.listExams(token),
          hasPermission('school.classes.read') ? domainApi.listTerms(token) : Promise.resolve([]),
          hasPermission('school.classes.read') ? domainApi.listClasses(token) : Promise.resolve([]),
          hasPermission('school.classes.read') ? domainApi.listSubjects(token) : Promise.resolve([]),
        ]);
        setExams(ex);
        setTerms(t);
        setClasses(c);
        setSubjects(s);
      } else if (section === 'reports') {
        const [st, t] = await Promise.all([
          hasPermission('school.students.read') ? domainApi.listStudents(token) : Promise.resolve([]),
          hasPermission('school.classes.read') ? domainApi.listTerms(token) : Promise.resolve([]),
        ]);
        setStudents(st);
        setTerms(t);
      } else if (section === 'fees') {
        const [items, inv, pay, t] = await Promise.all([
          domainApi.listFeeItems(token),
          domainApi.listInvoices(token),
          domainApi.listPayments(token),
          hasPermission('school.classes.read') ? domainApi.listTerms(token) : Promise.resolve([]),
        ]);
        setFeeItems(items);
        setInvoices(inv);
        setPayments(pay);
        setTerms(t);
      } else if (section === 'subscription') {
        setSubscriptions(await domainApi.listMySchoolSubscriptions(token));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load records.');
    } finally {
      setLoading(false);
    }
  }, [token, canLoad, section, hasPermission]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadReport = async () => {
    if (!token || !repStudentId || !repTermId) return;
    setRepLoading(true);
    setRepError(null);
    try {
      setReport(await domainApi.getReportCard(token, repStudentId, repTermId));
      toast.success('Report card generated.');
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not load report card.';
      setRepError(msg);
      setReport(null);
      toast.error(msg);
    } finally {
      setRepLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !modalKind) return;
    setFormErr(null);
    setSaving(true);
    try {
      let successMessage = 'Operation completed successfully.';
      if (modalKind === 'exam') {
        await domainApi.createExam(token, {
          termId: f1,
          classId: f2,
          subjectId: f3,
          title: f4,
          caMaxScore: Number(f5 || 30),
          examMaxScore: 100 - Number(f5 || 30),
        });
        successMessage = 'Examination created successfully.';
      } else if (modalKind === 'feeItem') {
        await domainApi.createFeeItem(token, {
          termId: f1,
          name: f2,
          amountGhs: Number(f3),
          isMandatory: true,
        });
        successMessage = 'Fee item added successfully.';
      } else if (modalKind === 'generate') {
        await domainApi.generateInvoices(token, f1, f2 || undefined);
        successMessage = 'Term invoices generated successfully.';
      } else if (modalKind === 'payment' && activeInvoice) {
        await domainApi.recordPayment(token, {
          invoiceId: activeInvoice.id,
          amountGhs: Number(f1),
          method: (f2 || 'mobile_money') as PaymentMethod,
          reference: f3 || undefined,
        });
        successMessage = 'Payment recorded successfully.';
      } else if (modalKind === 'reverse' && activePayment) {
        await domainApi.reversePayment(token, activePayment.id, f1);
        successMessage = 'Payment reversed and invoice balance updated.';
      }
      setModalKind(null);
      setF1('');
      setF2('');
      setF3('');
      setF4('');
      setF5('');
      toast.success(successMessage);
      await loadData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Operation failed.';
      setFormErr(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (!dbReady || !canLoad) {
    return (
      <>
        <PageHeader
          meta={section === 'fees' || section === 'subscription' ? 'Phase 5 · Finance & Billing' : 'Phase 4 · Examinations & Results'}
          title={
            section === 'exams'
              ? 'Exams & Results'
              : section === 'reports'
                ? 'Report Cards'
                : section === 'fees'
                  ? 'Fees & Payments'
                  : 'Subscription Status'
          }
          description="Protected school-scoped module backed by MySQL via Prisma."
        />
        {renderGate(
          session ? 'Permission required' : 'Sign in to access this workspace',
          'Switch to an authorized school membership (for example Headteacher, Academic Officer, or Accountant).',
        )}
      </>
    );
  }

  return (
    <>
      {section === 'exams' && (
        <>
          <PageHeader
            meta="Phase 4 · Assessments"
            title="Exams & Results"
            description="Create term examinations, monitor score entry status, and publish approved results to lock further edits."
            action={
              hasPermission('school.exams.approve') ? (
                <Button size="sm" onClick={() => { setFormErr(null); setModalKind('exam'); }}>
                  Create exam
                </Button>
              ) : undefined
            }
          />
          <Card title="Examinations" padded={false}>
            <DataTable
              columns={[
                {
                  key: 'title',
                  header: 'Examination',
                  render: (r: ExamDto) => (
                    <div>
                      <p className="font-medium text-slate-900">{r.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {r.className ?? ''} · {r.subjectName ?? ''} ({r.caMaxScore}/{r.examMaxScore})
                      </p>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (r: ExamDto) => (
                    <span className={`text-xs font-medium capitalize ${r.status === 'published' ? 'text-brand-700' : r.status === 'open' ? 'text-amber-700' : 'text-slate-500'}`}>
                      {r.status}
                    </span>
                  ),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  render: (r: ExamDto) =>
                    hasPermission('school.exams.approve') && r.status !== 'published' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          void domainApi
                            .updateExamStatus(token!, r.id, 'published')
                            .then(() => {
                              toast.success(`Published and locked "${r.title}".`);
                              return loadData();
                            })
                            .catch((err) => {
                              toast.error(
                                err instanceof ApiClientError
                                  ? err.message
                                  : 'Unable to publish examination.',
                              );
                            })
                        }
                      >
                        Publish & lock
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {r.status === 'published' ? 'Locked' : 'Read only'}
                      </span>
                    ),
                },
              ]}
              rows={exams}
              rowKey={(r) => r.id}
              loading={loading}
              error={error}
              onRetry={() => void loadData()}
              emptyTitle="No examinations created yet"
              emptyDescription="Create an exam for an active term, class, and subject so teachers can enter marks."
            />
          </Card>
        </>
      )}

      {section === 'reports' && (
        <>
          <PageHeader
            meta="Phase 4 · Terminal Reports"
            title="Report Cards"
            description="Generate printable terminal report cards with server-computed totals, averages, grades, and class positions."
          />
          <Card title="Select student and term">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <FormField id="rp-st" label="Student">
                <Select id="rp-st" value={repStudentId} onChange={(e) => setRepStudentId(e.target.value)}>
                  <option value="">Select student</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
                  ))}
                </Select>
              </FormField>
              <FormField id="rp-tm" label="Term">
                <Select id="rp-tm" value={repTermId} onChange={(e) => setRepTermId(e.target.value)}>
                  <option value="">Select term</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.academicYearLabel ?? ''} · {t.name.replace('_', ' ').toUpperCase()}
                    </option>
                  ))}
                </Select>
              </FormField>
              <Button loading={repLoading} disabled={!repStudentId || !repTermId} onClick={() => void handleLoadReport()}>
                Generate report
              </Button>
            </div>
            {repError && <p role="alert" className="mt-3 text-sm text-rose-700">{repError}</p>}
          </Card>
          {report && <ReportCardView report={report} />}
        </>
      )}

      {section === 'fees' && (
        <>
          <PageHeader
            meta="Phase 5 · GHS Billing & Receipts"
            title="Fees & Payments"
            description="Define term fee schedules in Ghana Cedis (GHS), generate student invoices, record payments, and audit reversals."
            action={
              hasPermission('school.fees.manage') ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => { setFormErr(null); setModalKind('feeItem'); }}>
                    Add fee item
                  </Button>
                  <Button size="sm" onClick={() => { setFormErr(null); setModalKind('generate'); }}>
                    Generate invoices
                  </Button>
                </div>
              ) : undefined
            }
          />
          <Tabs
            ariaLabel="Fee management views"
            activeValue={feesTab}
            onChange={setFeesTab}
            items={[
              { value: 'invoices', label: 'Invoices' },
              { value: 'items', label: 'Fee Items' },
              { value: 'payments', label: 'Payments & Receipts' },
            ]}
          />
          {feesTab === 'invoices' && (
            <Card title="Student fee invoices" padded={false}>
              <DataTable
                columns={[
                  {
                    key: 'inv',
                    header: 'Invoice',
                    render: (r: StudentFeeInvoiceDto) => (
                      <div>
                        <p className="font-medium text-slate-900">{r.studentName ?? r.studentId}</p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500">{r.invoiceNumber}</p>
                      </div>
                    ),
                  },
                  { key: 'total', header: 'Billed', numeric: true, render: (r: StudentFeeInvoiceDto) => formatGhs(r.totalAmountGhs) },
                  { key: 'balance', header: 'Balance', numeric: true, render: (r: StudentFeeInvoiceDto) => formatGhs(r.balanceGhs) },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (r: StudentFeeInvoiceDto) => (
                      <span className={`text-xs font-medium uppercase ${r.status === 'paid' ? 'text-brand-700' : 'text-amber-700'}`}>
                        {r.status}
                      </span>
                    ),
                  },
                  {
                    key: 'act',
                    header: 'Actions',
                    render: (r: StudentFeeInvoiceDto) =>
                      hasPermission('school.fees.manage') && r.balanceGhs > 0 ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setActiveInvoice(r);
                            setF1(String(r.balanceGhs));
                            setF2('mobile_money');
                            setF3('');
                            setFormErr(null);
                            setModalKind('payment');
                          }}
                        >
                          Record payment
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-400">{r.balanceGhs === 0 ? 'Settled' : 'Read only'}</span>
                      ),
                  },
                ]}
                rows={invoices}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No invoices generated yet"
                emptyDescription="Add mandatory fee items for a term and generate student invoices."
              />
            </Card>
          )}
          {feesTab === 'items' && (
            <Card title="Term fee schedule" padded={false}>
              <DataTable
                columns={[
                  { key: 'name', header: 'Fee item', render: (r: FeeItemDto) => <span className="font-medium text-slate-900">{r.name}</span> },
                  { key: 'term', header: 'Term', render: (r: FeeItemDto) => (r.termName ?? '').replace('_', ' ').toUpperCase() },
                  { key: 'amount', header: 'Amount', numeric: true, render: (r: FeeItemDto) => formatGhs(r.amountGhs) },
                ]}
                rows={feeItems}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No fee items defined yet"
              />
            </Card>
          )}
          {feesTab === 'payments' && (
            <Card title="Recorded payments & official receipts" padded={false}>
              <DataTable
                columns={[
                  {
                    key: 'rcp',
                    header: 'Receipt',
                    render: (r: FeePaymentDto) => (
                      <div>
                        <p className="font-mono text-xs font-medium text-slate-900">{r.receiptNumber}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{r.studentName ?? r.invoiceNumber}</p>
                      </div>
                    ),
                  },
                  { key: 'method', header: 'Method', render: (r: FeePaymentDto) => <span className="capitalize">{r.method.replace('_', ' ')}</span> },
                  { key: 'amount', header: 'Amount', numeric: true, render: (r: FeePaymentDto) => formatGhs(r.amountGhs) },
                  {
                    key: 'state',
                    header: 'State',
                    render: (r: FeePaymentDto) =>
                      r.reversedAt ? (
                        <span className="text-xs text-rose-700">Reversed</span>
                      ) : hasPermission('school.fees.manage') ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setActivePayment(r);
                            setF1('');
                            setFormErr(null);
                            setModalKind('reverse');
                          }}
                        >
                          Reverse
                        </Button>
                      ) : (
                        <span className="text-xs text-brand-700">Valid</span>
                      ),
                  },
                ]}
                rows={payments}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No payments recorded yet"
              />
            </Card>
          )}
        </>
      )}

      {section === 'subscription' && (
        <>
          <PageHeader
            meta="Phase 5 · EDUVO SaaS Plan"
            title="Subscription Status"
            description="Read-only view of your school's current SaaS subscription plan assigned by the Platform Super Admin."
          />
          <Card title="Assigned subscriptions" padded={false}>
            <DataTable
              columns={[
                { key: 'plan', header: 'Plan', render: (r: SchoolSubscriptionDto) => <span className="font-medium text-slate-900">{r.planName ?? r.planCode}</span> },
                { key: 'cycle', header: 'Billing Cycle', render: (r: SchoolSubscriptionDto) => <span className="capitalize">{r.billingCycle ?? '—'}</span> },
                { key: 'dates', header: 'Period', render: (r: SchoolSubscriptionDto) => <span className="font-mono text-xs">{r.startDate} → {r.endDate}</span> },
                { key: 'amt', header: 'Fee', numeric: true, render: (r: SchoolSubscriptionDto) => formatGhs(r.amountGhs) },
                { key: 'st', header: 'Status', render: (r: SchoolSubscriptionDto) => <span className="text-xs font-medium uppercase text-brand-700">{r.status}</span> },
              ]}
              rows={subscriptions}
              rowKey={(r) => r.id}
              loading={loading}
              error={error}
              onRetry={() => void loadData()}
              emptyTitle="No subscription assigned yet"
              emptyDescription="Contact the Platform Super Admin to activate your school's subscription plan."
            />
          </Card>
        </>
      )}

      <Modal
        open={Boolean(modalKind)}
        title={
          modalKind === 'exam'
            ? 'Create examination'
            : modalKind === 'feeItem'
              ? 'Add fee item (GHS)'
              : modalKind === 'generate'
                ? 'Generate term invoices'
                : modalKind === 'payment'
                  ? 'Record payment'
                  : 'Reverse payment'
        }
        onClose={() => setModalKind(null)}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {formErr && (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              {formErr}
            </p>
          )}
          {modalKind === 'exam' && (
            <>
              <FormField id="ex-tm" label="Term" required>
                <Select id="ex-tm" value={f1} onChange={(e) => setF1(e.target.value)}>
                  <option value="">Select term</option>
                  {terms.map((t) => <option key={t.id} value={t.id}>{t.academicYearLabel ?? ''} · {t.name.replace('_', ' ').toUpperCase()}</option>)}
                </Select>
              </FormField>
              <FormField id="ex-cl" label="Class" required>
                <Select id="ex-cl" value={f2} onChange={(e) => setF2(e.target.value)}>
                  <option value="">Select class</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </FormField>
              <FormField id="ex-sb" label="Subject" required>
                <Select id="ex-sb" value={f3} onChange={(e) => setF3(e.target.value)}>
                  <option value="">Select subject</option>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </FormField>
              <FormField id="ex-tl" label="Title" required>
                <Input id="ex-tl" value={f4} onChange={(e) => setF4(e.target.value)} placeholder="End of Term Examination" />
              </FormField>
              <FormField id="ex-ca" label="CA Max Score (Exam Max = 100 - CA)">
                <Input id="ex-ca" type="number" value={f5 || '30'} onChange={(e) => setF5(e.target.value)} />
              </FormField>
            </>
          )}
          {modalKind === 'feeItem' && (
            <>
              <FormField id="fi-tm" label="Term" required>
                <Select id="fi-tm" value={f1} onChange={(e) => setF1(e.target.value)}>
                  <option value="">Select term</option>
                  {terms.map((t) => <option key={t.id} value={t.id}>{t.academicYearLabel ?? ''} · {t.name.replace('_', ' ').toUpperCase()}</option>)}
                </Select>
              </FormField>
              <FormField id="fi-nm" label="Fee name" required>
                <Input id="fi-nm" value={f2} onChange={(e) => setF2(e.target.value)} placeholder="Tuition Fee" />
              </FormField>
              <FormField id="fi-am" label="Amount (GHS)" required>
                <Input id="fi-am" type="number" step="0.01" value={f3} onChange={(e) => setF3(e.target.value)} placeholder="850.00" />
              </FormField>
            </>
          )}
          {modalKind === 'generate' && (
            <>
              <FormField id="gn-tm" label="Term" required>
                <Select id="gn-tm" value={f1} onChange={(e) => setF1(e.target.value)}>
                  <option value="">Select term</option>
                  {terms.map((t) => <option key={t.id} value={t.id}>{t.academicYearLabel ?? ''} · {t.name.replace('_', ' ').toUpperCase()}</option>)}
                </Select>
              </FormField>
              <FormField id="gn-due" label="Due date (optional)">
                <Input id="gn-due" type="date" value={f2} onChange={(e) => setF2(e.target.value)} />
              </FormField>
            </>
          )}
          {modalKind === 'payment' && activeInvoice && (
            <>
              <p className="text-xs text-slate-500">
                Invoice {activeInvoice.invoiceNumber} · Remaining balance: {formatGhs(activeInvoice.balanceGhs)}
              </p>
              <FormField id="py-am" label="Amount (GHS)" required>
                <Input id="py-am" type="number" step="0.01" value={f1} onChange={(e) => setF1(e.target.value)} />
              </FormField>
              <FormField id="py-mt" label="Method" required>
                <Select id="py-mt" value={f2 || 'mobile_money'} onChange={(e) => setF2(e.target.value)}>
                  <option value="mobile_money">Mobile Money</option>
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </Select>
              </FormField>
              <FormField id="py-rf" label="Reference (optional)">
                <Input id="py-rf" value={f3} onChange={(e) => setF3(e.target.value)} placeholder="MoMo transaction ID" />
              </FormField>
            </>
          )}
          {modalKind === 'reverse' && activePayment && (
            <>
              <p className="text-xs text-slate-500">
                Reversing receipt {activePayment.receiptNumber} ({formatGhs(activePayment.amountGhs)}) preserves audit history and restores the invoice balance.
              </p>
              <FormField id="rv-rs" label="Reason for reversal" required>
                <Input id="rv-rs" value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Duplicate entry" />
              </FormField>
            </>
          )}
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setModalKind(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Confirm</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
