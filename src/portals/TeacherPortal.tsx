import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ReportCardView } from '../components/academics/ReportCardView.tsx';
import { PortalShell, type PortalNavItem } from '../components/layout/PortalShell.tsx';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  FormField,
  Input,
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
  AcademicTermDto,
  ClassSubjectAssignmentDto,
  ExamDto,
  ExamScoreDto,
  ReportCardDto,
  StudentDto,
} from '../shared/domainTypes.ts';
import type { NoticeDto } from '../shared/phase6Types.ts';
import type { PortalId } from '../shared/types.ts';

const NAV_ITEMS: PortalNavItem[] = [
  { id: 'overview', label: 'Overview', section: 'Teaching Workspace' },
  { id: 'classes', label: 'My Classes & Subjects', section: 'Teaching Workspace' },
  { id: 'assessments', label: 'Examinations & Score Entry', section: 'Academics' },
  { id: 'reports', label: 'Report Cards', section: 'Academics' },
  { id: 'students', label: 'Student Directory', section: 'Academics' },
  { id: 'messages', label: 'Notices & Exam Updates', section: 'Communications' },
];

export function TeacherPortal({
  onSwitchPortal,
}: {
  onSwitchPortal: (target: PortalId | 'selector') => void;
}) {
  const { token, session, bootstrapStatus, openAuthModal, hasPermission } = useAuth();
  const toast = useToast();
  const [activeNav, setActiveNav] = useState('overview');

  const dbReady = bootstrapStatus?.databaseConfigured === true;
  const isSchool = session?.activeMembership?.scope === 'school';
  const canTeach = Boolean(token && dbReady && isSchool && hasPermission('school.exams.score_entry'));

  const [assignments, setAssignments] = useState<ClassSubjectAssignmentDto[]>([]);
  const [students, setStudents] = useState<StudentDto[]>([]);
  const [exams, setExams] = useState<ExamDto[]>([]);
  const [terms, setTerms] = useState<AcademicTermDto[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [scores, setScores] = useState<ExamScoreDto[]>([]);
  const [scoreStudentId, setScoreStudentId] = useState('');
  const [caScore, setCaScore] = useState('');
  const [examScore, setExamScore] = useState('');
  const [scoreMsg, setScoreMsg] = useState<string | null>(null);
  const [scoreErr, setScoreErr] = useState<string | null>(null);
  const [savingScore, setSavingScore] = useState(false);

  const [repStudentId, setRepStudentId] = useState('');
  const [repTermId, setRepTermId] = useState('');
  const [report, setReport] = useState<ReportCardDto | null>(null);
  const [remarkText, setRemarkText] = useState('');
  const [remarkMsg, setRemarkMsg] = useState<string | null>(null);
  const [notices, setNotices] = useState<NoticeDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!token || !canTeach) return;
    setLoading(true);
    setError(null);
    try {
      const [as, st, ex, tm, nt] = await Promise.all([
        domainApi.listAssignments(token),
        domainApi.listStudents(token),
        domainApi.listExams(token),
        domainApi.listTerms(token),
        hasPermission('school.notices.read') ? phase6Api.listNotices(token) : Promise.resolve([]),
      ]);
      setAssignments(as);
      setStudents(st);
      setExams(ex);
      setTerms(tm);
      setNotices(nt);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load teaching workspace.');
    } finally {
      setLoading(false);
    }
  }, [token, canTeach, hasPermission]);

  useEffect(() => {
    if (['classes', 'assessments', 'reports', 'students', 'messages'].includes(activeNav)) {
      void loadWorkspace();
    }
  }, [activeNav, loadWorkspace]);

  useEffect(() => {
    if (!token || !selectedExamId) {
      setScores([]);
      return;
    }
    void domainApi.listScores(token, selectedExamId).then(setScores).catch(() => setScores([]));
  }, [token, selectedExamId]);

  const handleSaveScore = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !selectedExamId || !scoreStudentId) return;
    setScoreErr(null);
    setScoreMsg(null);
    setSavingScore(true);
    try {
      const saved = await domainApi.saveScore(token, selectedExamId, {
        studentId: scoreStudentId,
        caScore: Number(caScore || 0),
        examScore: Number(examScore || 0),
      });
      const msg = `Saved: total ${saved.totalScore} (Grade ${saved.gradeLabel} · ${saved.remark}).`;
      setScoreMsg(msg);
      toast.success(msg);
      setScores(await domainApi.listScores(token, selectedExamId));
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not save score.';
      setScoreErr(msg);
      toast.error(msg);
    } finally {
      setSavingScore(false);
    }
  };

  const handleLoadReport = async () => {
    if (!token || !repStudentId || !repTermId) return;
    try {
      const loaded = await domainApi.getReportCard(token, repStudentId, repTermId);
      setReport(loaded);
      setRemarkText(loaded.classTeacherRemark ?? '');
      setRemarkMsg(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to load report card.');
    }
  };

  const handleSaveRemark = async () => {
    if (!token || !repStudentId || !repTermId) return;
    try {
      await domainApi.saveReportRemarks(token, repStudentId, repTermId, {
        classTeacherRemark: remarkText,
      });
      setRemarkMsg('Class teacher remark saved.');
      toast.success('Class teacher remark saved.');
      setReport(await domainApi.getReportCard(token, repStudentId, repTermId));
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to save remark.');
    }
  };

  const renderGate = () => (
    <Card padded={false}>
      <EmptyState
        title={!dbReady ? 'MySQL connection required' : session ? 'Teaching membership required' : 'Sign in to access Teacher Portal'}
        description={
          !dbReady
            ? 'Configure DATABASE_URL in .env and run Prisma migrations to load assigned classes and enter examination scores.'
            : 'Switch to an active teacher or academic leadership membership.'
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

  const selectedExam = exams.find((x) => x.id === selectedExamId);

  return (
    <PortalShell
      portalId="teacher"
      portalName="Teacher Portal"
      roleContextLabel="Teaching Staff Workspace"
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
                Portal 03 · Teaching Staff Workspace
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 truncate">
                {session?.activeMembership?.schoolName
                  ? `${session.activeMembership.schoolName} — Teacher Portal`
                  : 'Teacher Portal'}
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                Focused classroom workspace for assigned classes, examination score entry, terminal
                report card remarks, and school notices.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Card title="Scoped classroom access">
              <p className="text-sm text-slate-600 leading-relaxed">
                Score entry verifies on the server that the exam is open and assigned to your class
                and subject. Published exams lock automatically.
              </p>
            </Card>
            <Card title="Multi-role friendly">
              <p className="text-sm text-slate-600 leading-relaxed">
                Switch between your Teacher and Parent memberships directly from the top bar when
                you also have a child enrolled at a participating school.
              </p>
            </Card>
          </div>
        </>
      )}

      {activeNav === 'classes' && (
        <>
          <PageHeader
            meta="Phase 3 · Assigned Classes"
            title="My Classes & Subjects"
            description="Class and subject allocations verified by your school administration."
          />
          {!canTeach ? renderGate() : (
            <Card title="Subject allocations" padded={false}>
              <DataTable
                columns={[
                  { key: 'class', header: 'Class', render: (r: ClassSubjectAssignmentDto) => <span className="font-medium text-slate-900">{r.className ?? '—'}</span> },
                  { key: 'subject', header: 'Subject', render: (r: ClassSubjectAssignmentDto) => `${r.subjectName ?? ''} (${r.subjectCode ?? ''})` },
                  { key: 'teacher', header: 'Assigned teacher', render: (r: ClassSubjectAssignmentDto) => r.teacherName ?? '—' },
                ]}
                rows={assignments}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadWorkspace()}
                emptyTitle="No classes assigned yet"
                emptyDescription="Ask your Headteacher or Academic Officer to assign you to a class and subject."
              />
            </Card>
          )}
        </>
      )}

      {activeNav === 'assessments' && (
        <>
          <PageHeader
            meta="Phase 4 · Score Entry"
            title="Examinations & Score Entry"
            description="Enter continuous assessment and examination marks. Totals, grades, and remarks are computed on the server."
          />
          {!canTeach ? renderGate() : (
            <>
              <Card title="Enter or update student score">
                <form onSubmit={handleSaveScore} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField id="tx-ex" label="Examination">
                      <Select id="tx-ex" value={selectedExamId} onChange={(e) => setSelectedExamId(e.target.value)}>
                        <option value="">Select exam</option>
                        {exams.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {ex.className} · {ex.subjectName} — {ex.title} ({ex.status})
                          </option>
                        ))}
                      </Select>
                    </FormField>
                    <FormField id="tx-st" label="Student">
                      <Select id="tx-st" value={scoreStudentId} onChange={(e) => setScoreStudentId(e.target.value)}>
                        <option value="">Select student</option>
                        {students
                          .filter((s) => !selectedExam || s.classId === selectedExam.classId)
                          .map((s) => (
                            <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
                          ))}
                      </Select>
                    </FormField>
                    <FormField id="tx-ca" label={`CA score (max ${selectedExam?.caMaxScore ?? 30})`}>
                      <Input id="tx-ca" type="number" step="0.5" value={caScore} onChange={(e) => setCaScore(e.target.value)} />
                    </FormField>
                    <FormField id="tx-em" label={`Exam score (max ${selectedExam?.examMaxScore ?? 70})`}>
                      <Input id="tx-em" type="number" step="0.5" value={examScore} onChange={(e) => setExamScore(e.target.value)} />
                    </FormField>
                  </div>
                  {scoreErr && <p role="alert" className="text-sm text-rose-700">{scoreErr}</p>}
                  {scoreMsg && <p role="status" className="text-sm text-brand-700">{scoreMsg}</p>}
                  <div className="flex justify-end">
                    <Button type="submit" loading={savingScore} disabled={!selectedExamId || !scoreStudentId}>
                      Save score
                    </Button>
                  </div>
                </form>
              </Card>

              <Card title="Recorded scores" padded={false}>
                <DataTable
                  columns={[
                    { key: 'student', header: 'Student', render: (r: ExamScoreDto) => <span className="font-medium text-slate-900">{r.studentName ?? r.studentId}</span> },
                    { key: 'ca', header: 'CA', numeric: true, render: (r: ExamScoreDto) => r.caScore.toFixed(1) },
                    { key: 'ex', header: 'Exam', numeric: true, render: (r: ExamScoreDto) => r.examScore.toFixed(1) },
                    { key: 'tot', header: 'Total', numeric: true, render: (r: ExamScoreDto) => r.totalScore.toFixed(1) },
                    { key: 'gr', header: 'Grade', render: (r: ExamScoreDto) => <span className="font-mono text-brand-700">{r.gradeLabel} · {r.remark}</span> },
                  ]}
                  rows={scores}
                  rowKey={(r) => r.id}
                  loading={false}
                  error={null}
                  emptyTitle={selectedExamId ? 'No scores entered yet' : 'Select an examination above'}
                />
              </Card>
            </>
          )}
        </>
      )}

      {activeNav === 'reports' && (
        <>
          <PageHeader
            meta="Phase 4 · Terminal Remarks"
            title="Report Cards"
            description="Review student terminal reports and add class teacher remarks."
          />
          {!canTeach ? renderGate() : (
            <>
              <Card title="Load student report">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                  <FormField id="tr-st" label="Student">
                    <Select id="tr-st" value={repStudentId} onChange={(e) => setRepStudentId(e.target.value)}>
                      <option value="">Select student</option>
                      {students.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                    </Select>
                  </FormField>
                  <FormField id="tr-tm" label="Term">
                    <Select id="tr-tm" value={repTermId} onChange={(e) => setRepTermId(e.target.value)}>
                      <option value="">Select term</option>
                      {terms.map((t) => <option key={t.id} value={t.id}>{t.academicYearLabel} · {t.name.replace('_', ' ').toUpperCase()}</option>)}
                    </Select>
                  </FormField>
                  <Button disabled={!repStudentId || !repTermId} onClick={() => void handleLoadReport()}>
                    Load report
                  </Button>
                </div>
              </Card>
              {report && (
                <>
                  <ReportCardView report={report} />
                  <Card title="Update class teacher remark">
                    <div className="flex flex-col sm:flex-row gap-3 items-end">
                      <div className="flex-1 w-full">
                        <FormField id="tr-rm" label="Remark">
                          <Input id="tr-rm" value={remarkText} onChange={(e) => setRemarkText(e.target.value)} placeholder="Diligent and participates actively in class." />
                        </FormField>
                      </div>
                      <Button onClick={() => void handleSaveRemark()}>Save remark</Button>
                    </div>
                    {remarkMsg && <p role="status" className="mt-2 text-sm text-brand-700">{remarkMsg}</p>}
                  </Card>
                </>
              )}
            </>
          )}
        </>
      )}

      {activeNav === 'students' && (
        <>
          <PageHeader
            meta="Phase 3 · Directory"
            title="Student Directory"
            description="Profiles strictly within your school tenant."
          />
          {!canTeach ? renderGate() : (
            <Card title="Students" padded={false}>
              <DataTable
                columns={[
                  { key: 'name', header: 'Student', render: (r: StudentDto) => <span className="font-medium text-slate-900">{r.fullName}</span> },
                  { key: 'adm', header: 'Admission No.', render: (r: StudentDto) => <span className="font-mono text-xs">{r.admissionNumber}</span> },
                  { key: 'cls', header: 'Class', render: (r: StudentDto) => r.className ?? '—' },
                ]}
                rows={students}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadWorkspace()}
                emptyTitle="No students enrolled yet"
              />
            </Card>
          )}
        </>
      )}

      {activeNav === 'messages' && (
        <>
          <PageHeader
            meta="Phase 6 · School Notices"
            title="Notices & Exam Updates"
            description="Published announcements and examination notices addressed to teaching staff."
          />
          {!canTeach ? renderGate() : (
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
                onRetry={() => void loadWorkspace()}
                emptyTitle="No notices posted yet"
              />
            </Card>
          )}
        </>
      )}
    </PortalShell>
  );
}
