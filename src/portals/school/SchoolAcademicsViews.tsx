import { useCallback, useEffect, useState, type FormEvent } from 'react';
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
  AcademicYearDto,
  ClassSubjectAssignmentDto,
  Gender,
  GuardianDto,
  SchoolClassDto,
  StudentDto,
  StudentGuardianLinkDto,
  SubjectDto,
  TeacherProfileDto,
  TermName,
} from '../../shared/domainTypes.ts';
import {
  validateAcademicTerm,
  validateAcademicYear,
  validateGuardian,
  validateSchoolClass,
  validateStudent,
  validateSubject,
  validateTeacherProfile,
} from '../../shared/domainValidation.ts';

export function SchoolAcademicsViews({
  section,
  renderGate,
}: {
  section: 'students' | 'teachers' | 'parents' | 'classes';
  renderGate: (title: string, description: string) => React.ReactNode;
}) {
  const { token, session, bootstrapStatus, hasPermission } = useAuth();
  const toast = useToast();
  const dbReady = bootstrapStatus?.databaseConfigured === true;
  const isSchool = session?.activeMembership?.scope === 'school';

  const [classesTab, setClassesTab] = useState<'classes' | 'subjects' | 'years' | 'assignments'>(
    'classes',
  );
  const [years, setYears] = useState<AcademicYearDto[]>([]);
  const [terms, setTerms] = useState<AcademicTermDto[]>([]);
  const [classes, setClasses] = useState<SchoolClassDto[]>([]);
  const [subjects, setSubjects] = useState<SubjectDto[]>([]);
  const [assignments, setAssignments] = useState<ClassSubjectAssignmentDto[]>([]);
  const [students, setStudents] = useState<StudentDto[]>([]);
  const [teachers, setTeachers] = useState<TeacherProfileDto[]>([]);
  const [guardians, setGuardians] = useState<GuardianDto[]>([]);
  const [links, setLinks] = useState<StudentGuardianLinkDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [modalKind, setModalKind] = useState<
    null | 'student' | 'teacher' | 'guardian' | 'link' | 'class' | 'subject' | 'year' | 'term' | 'assignment'
  >(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [fieldErrs, setFieldErrs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Generic form fields
  const [f1, setF1] = useState('');
  const [f2, setF2] = useState('');
  const [f3, setF3] = useState('');
  const [f4, setF4] = useState('');
  const [f5, setF5] = useState('');
  const [f6, setF6] = useState('');

  const resetModal = (kind: typeof modalKind) => {
    setF1('');
    setF2('');
    setF3('');
    setF4('');
    setF5('');
    setF6('');
    setFormErr(null);
    setFieldErrs({});
    setModalKind(kind);
  };

  const canLoad =
    Boolean(token && dbReady && isSchool) &&
    ((section === 'students' && hasPermission('school.students.read')) ||
      (section === 'teachers' && hasPermission('school.teachers.read')) ||
      (section === 'parents' && hasPermission('school.students.read')) ||
      (section === 'classes' && hasPermission('school.classes.read')));

  const loadData = useCallback(async () => {
    if (!token || !canLoad) return;
    setLoading(true);
    setError(null);
    try {
      if (section === 'students') {
        const [st, cl] = await Promise.all([
          domainApi.listStudents(token),
          hasPermission('school.classes.read') ? domainApi.listClasses(token) : Promise.resolve([]),
        ]);
        setStudents(st);
        setClasses(cl);
      } else if (section === 'teachers') {
        setTeachers(await domainApi.listTeachers(token));
      } else if (section === 'parents') {
        const [g, l, st] = await Promise.all([
          domainApi.listGuardians(token),
          domainApi.listGuardianLinks(token),
          domainApi.listStudents(token),
        ]);
        setGuardians(g);
        setLinks(l);
        setStudents(st);
      } else if (section === 'classes') {
        const [y, t, c, s, a, tc] = await Promise.all([
          domainApi.listYears(token),
          domainApi.listTerms(token),
          domainApi.listClasses(token),
          domainApi.listSubjects(token),
          domainApi.listAssignments(token),
          hasPermission('school.teachers.read') ? domainApi.listTeachers(token) : Promise.resolve([]),
        ]);
        setYears(y);
        setTerms(t);
        setClasses(c);
        setSubjects(s);
        setAssignments(a);
        setTeachers(tc);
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !modalKind) return;
    setFormErr(null);
    setFieldErrs({});
    setSaving(true);
    try {
      let successMessage = 'Record saved successfully.';
      if (modalKind === 'student') {
        const v = validateStudent({
          admissionNumber: f1,
          firstName: f2,
          lastName: f3,
          gender: (f4 || 'female') as Gender,
          classId: f5,
          house: f6 || undefined,
        });
        if (!v.ok || !v.value) {
          setFieldErrs(v.errors);
          toast.error('Please fix the highlighted student fields.');
          return;
        }
        await domainApi.createStudent(token, v.value);
        successMessage = 'Student enrolled successfully.';
      } else if (modalKind === 'teacher') {
        const v = validateTeacherProfile({
          staffCode: f1,
          fullName: f2,
          email: f3 || undefined,
          phone: f4 || undefined,
          qualification: f5 || undefined,
        });
        if (!v.ok || !v.value) {
          setFieldErrs(v.errors);
          toast.error('Please fix the highlighted teacher fields.');
          return;
        }
        await domainApi.createTeacher(token, v.value);
        successMessage = 'Teacher profile added successfully.';
      } else if (modalKind === 'guardian') {
        const v = validateGuardian({
          fullName: f1,
          phone: f2,
          email: f3 || undefined,
          occupation: f4 || undefined,
        });
        if (!v.ok || !v.value) {
          setFieldErrs(v.errors);
          toast.error('Please fix the highlighted guardian fields.');
          return;
        }
        await domainApi.createGuardian(token, v.value);
        successMessage = 'Guardian added successfully.';
      } else if (modalKind === 'link') {
        await domainApi.linkGuardian(token, {
          studentId: f1,
          guardianId: f2,
          relationship: f3 || 'Parent',
          isPrimary: true,
        });
        successMessage = 'Guardian linked to student.';
      } else if (modalKind === 'class') {
        const v = validateSchoolClass({
          name: f1,
          level: f2,
          stream: f3 || undefined,
          capacity: f4 ? Number(f4) : undefined,
        });
        if (!v.ok || !v.value) {
          setFieldErrs(v.errors);
          toast.error('Please fix the highlighted class fields.');
          return;
        }
        await domainApi.createClass(token, v.value);
        successMessage = 'Class created successfully.';
      } else if (modalKind === 'subject') {
        const v = validateSubject({ code: f1, name: f2, isCore: f3 !== 'elective' });
        if (!v.ok || !v.value) {
          setFieldErrs(v.errors);
          toast.error('Please fix the highlighted subject fields.');
          return;
        }
        await domainApi.createSubject(token, v.value);
        successMessage = 'Subject added successfully.';
      } else if (modalKind === 'year') {
        const v = validateAcademicYear({
          label: f1,
          startDate: f2,
          endDate: f3,
          isCurrent: f4 === 'yes',
        });
        if (!v.ok || !v.value) {
          setFieldErrs(v.errors);
          toast.error('Please fix the highlighted academic year fields.');
          return;
        }
        await domainApi.createYear(token, v.value);
        successMessage = 'Academic year created successfully.';
      } else if (modalKind === 'term') {
        const v = validateAcademicTerm({
          academicYearId: f1,
          name: (f2 || 'term_1') as TermName,
          startDate: f3,
          endDate: f4,
          isCurrent: f5 === 'yes',
        });
        if (!v.ok || !v.value) {
          setFieldErrs(v.errors);
          toast.error('Please fix the highlighted term fields.');
          return;
        }
        await domainApi.createTerm(token, v.value);
        successMessage = 'Academic term added successfully.';
      } else if (modalKind === 'assignment') {
        await domainApi.createAssignment(token, { classId: f1, subjectId: f2, teacherId: f3 });
        successMessage = 'Teacher assigned successfully.';
      }
      resetModal(null);
      toast.success(successMessage);
      await loadData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) setFieldErrs(err.fields);
        setFormErr(err.message);
        toast.error(err.message);
      } else {
        const msg = 'Could not save record.';
        setFormErr(msg);
        toast.error(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  if (!dbReady || !canLoad) {
    return (
      <>
        <PageHeader
          meta="Phase 3 · People & Academics"
          title={
            section === 'students'
              ? 'Students & Admissions'
              : section === 'teachers'
                ? 'Teachers & Staff'
                : section === 'parents'
                  ? 'Parents & Guardians'
                  : 'Classes & Subjects'
          }
          description="Tenant-scoped records backed by MySQL via Prisma with composite foreign key isolation."
        />
        {renderGate(
          session ? 'School role permission required' : 'Sign in to access this workspace',
          'Switch to an authorized school membership to manage academic years, classes, students, teachers, and guardians.',
        )}
      </>
    );
  }

  const studentCols: DataTableColumn<StudentDto>[] = [
    {
      key: 'name',
      header: 'Student',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.fullName}</p>
          <p className="mt-0.5 font-mono text-xs text-slate-500">{r.admissionNumber}</p>
        </div>
      ),
    },
    { key: 'class', header: 'Class', render: (r) => r.className ?? '—' },
    { key: 'gender', header: 'Gender', render: (r) => <span className="capitalize">{r.gender}</span> },
    { key: 'status', header: 'Status', render: (r) => <span className="text-xs font-medium text-brand-700 capitalize">{r.status}</span> },
  ];

  const teacherCols: DataTableColumn<TeacherProfileDto>[] = [
    {
      key: 'name',
      header: 'Teacher',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.fullName}</p>
          <p className="mt-0.5 font-mono text-xs text-slate-500">{r.staffCode}</p>
        </div>
      ),
    },
    { key: 'contact', header: 'Contact', render: (r) => r.email ?? r.phone ?? '—' },
    { key: 'qual', header: 'Qualification', render: (r) => r.qualification ?? '—' },
    { key: 'status', header: 'Status', render: (r) => <span className="text-xs font-medium text-brand-700 capitalize">{r.status.replace('_', ' ')}</span> },
  ];

  const guardianCols: DataTableColumn<GuardianDto>[] = [
    { key: 'name', header: 'Guardian', render: (r) => <span className="font-medium text-slate-900">{r.fullName}</span> },
    { key: 'phone', header: 'Phone', render: (r) => <span className="font-mono text-xs">{r.phone}</span> },
    { key: 'email', header: 'Email', render: (r) => r.email ?? '—' },
    { key: 'occupation', header: 'Occupation', render: (r) => r.occupation ?? '—' },
  ];

  const linkCols: DataTableColumn<StudentGuardianLinkDto>[] = [
    { key: 'student', header: 'Student', render: (r) => <span className="font-medium text-slate-900">{r.studentName ?? r.studentId}</span> },
    { key: 'guardian', header: 'Guardian', render: (r) => r.guardianName ?? r.guardianId },
    { key: 'rel', header: 'Relationship', render: (r) => r.relationship },
  ];

  return (
    <>
      {section === 'students' && (
        <>
          <PageHeader
            meta="Phase 3 · Admissions"
            title="Students & Admissions"
            description="Tenant-scoped student profiles with admission numbers, class enrollment, and photo storage keys."
            action={
              hasPermission('school.students.manage') ? (
                <Button size="sm" onClick={() => resetModal('student')}>
                  Enroll student
                </Button>
              ) : undefined
            }
          />
          <Card title="Enrolled students" padded={false}>
            <DataTable
              columns={studentCols}
              rows={students}
              rowKey={(r) => r.id}
              loading={loading}
              error={error}
              onRetry={() => void loadData()}
              emptyTitle="No students enrolled yet"
              emptyDescription="Create a class first under Classes & Subjects, then enroll your first student."
            />
          </Card>
        </>
      )}

      {section === 'teachers' && (
        <>
          <PageHeader
            meta="Phase 3 · Teaching Staff"
            title="Teachers & Staff"
            description="Staff rosters, staff codes, qualifications, and tenant-isolated photo storage keys."
            action={
              hasPermission('school.teachers.manage') ? (
                <Button size="sm" onClick={() => resetModal('teacher')}>
                  Add teacher
                </Button>
              ) : undefined
            }
          />
          <Card title="Teaching staff" padded={false}>
            <DataTable
              columns={teacherCols}
              rows={teachers}
              rowKey={(r) => r.id}
              loading={loading}
              error={error}
              onRetry={() => void loadData()}
              emptyTitle="No teachers added yet"
              emptyDescription="Add teacher profiles to assign them to classes and subjects."
            />
          </Card>
        </>
      )}

      {section === 'parents' && (
        <>
          <PageHeader
            meta="Phase 3 · Guardians"
            title="Parents & Guardians"
            description="Manage guardian contact profiles and verified links to enrolled students."
            action={
              hasPermission('school.students.manage') ? (
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => resetModal('link')}>
                    Link ward
                  </Button>
                  <Button size="sm" onClick={() => resetModal('guardian')}>
                    Add guardian
                  </Button>
                </div>
              ) : undefined
            }
          />
          <Card title="Guardian directory" padded={false}>
            <DataTable
              columns={guardianCols}
              rows={guardians}
              rowKey={(r) => r.id}
              loading={loading}
              error={error}
              onRetry={() => void loadData()}
              emptyTitle="No guardians added yet"
              emptyDescription="Add parents and guardians, then link them to their children."
            />
          </Card>
          <Card title="Verified student-guardian links" padded={false}>
            <DataTable
              columns={linkCols}
              rows={links}
              rowKey={(r) => r.id}
              loading={loading}
              error={null}
              emptyTitle="No links created yet"
              emptyDescription="Link a guardian to a student to enable private Parent Portal access."
            />
          </Card>
        </>
      )}

      {section === 'classes' && (
        <>
          <PageHeader
            meta="Phase 3 · Academic Structure"
            title="Classes & Subjects"
            description="Configure academic years, Ghana 3-term calendars, class streams, subjects, and teacher allocations."
            action={
              hasPermission('school.classes.manage') ? (
                <div className="flex flex-wrap items-center gap-2">
                  {classesTab === 'classes' && (
                    <Button size="sm" onClick={() => resetModal('class')}>Add class</Button>
                  )}
                  {classesTab === 'subjects' && (
                    <Button size="sm" onClick={() => resetModal('subject')}>Add subject</Button>
                  )}
                  {classesTab === 'years' && (
                    <>
                      <Button variant="secondary" size="sm" onClick={() => resetModal('term')}>Add term</Button>
                      <Button size="sm" onClick={() => resetModal('year')}>Add year</Button>
                    </>
                  )}
                  {classesTab === 'assignments' && (
                    <Button size="sm" onClick={() => resetModal('assignment')}>Assign teacher</Button>
                  )}
                </div>
              ) : undefined
            }
          />
          <Tabs
            ariaLabel="Academic configuration sections"
            activeValue={classesTab}
            onChange={setClassesTab}
            items={[
              { value: 'classes', label: 'Classes' },
              { value: 'subjects', label: 'Subjects' },
              { value: 'years', label: 'Years & Terms' },
              { value: 'assignments', label: 'Teacher Assignments' },
            ]}
          />
          {classesTab === 'classes' && (
            <Card title="Class streams" padded={false}>
              <DataTable
                columns={[
                  { key: 'name', header: 'Class', render: (r: SchoolClassDto) => <span className="font-medium text-slate-900">{r.name}</span> },
                  { key: 'level', header: 'Level', render: (r: SchoolClassDto) => r.level },
                  { key: 'stream', header: 'Stream', render: (r: SchoolClassDto) => r.stream ?? '—' },
                  { key: 'count', header: 'Students', numeric: true, render: (r: SchoolClassDto) => String(r.studentCount ?? 0) },
                ]}
                rows={classes}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No classes created yet"
                emptyDescription="Create class streams like Primary 4A or JHS 1B to enroll students."
              />
            </Card>
          )}
          {classesTab === 'subjects' && (
            <Card title="Subjects catalog" padded={false}>
              <DataTable
                columns={[
                  { key: 'code', header: 'Code', render: (r: SubjectDto) => <span className="font-mono text-xs">{r.code}</span> },
                  { key: 'name', header: 'Subject', render: (r: SubjectDto) => <span className="font-medium text-slate-900">{r.name}</span> },
                  { key: 'type', header: 'Type', render: (r: SubjectDto) => (r.isCore ? 'Core' : 'Elective') },
                ]}
                rows={subjects}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No subjects yet"
                emptyDescription="Add core and elective subjects for score entry and report cards."
              />
            </Card>
          )}
          {classesTab === 'years' && (
            <div className="space-y-5">
              <Card title="Academic years" padded={false}>
                <DataTable
                  columns={[
                    { key: 'label', header: 'Academic Year', render: (r: AcademicYearDto) => <span className="font-medium text-slate-900">{r.label}</span> },
                    { key: 'range', header: 'Dates', render: (r: AcademicYearDto) => <span className="font-mono text-xs">{r.startDate} → {r.endDate}</span> },
                    { key: 'current', header: 'Current', render: (r: AcademicYearDto) => (r.isCurrent ? 'Current year' : '—') },
                  ]}
                  rows={years}
                  rowKey={(r) => r.id}
                  loading={loading}
                  error={error}
                  onRetry={() => void loadData()}
                  emptyTitle="No academic years yet"
                />
              </Card>
              <Card title="Academic terms" padded={false}>
                <DataTable
                  columns={[
                    { key: 'year', header: 'Year', render: (r: AcademicTermDto) => r.academicYearLabel ?? '—' },
                    { key: 'name', header: 'Term', render: (r: AcademicTermDto) => r.name.replace('_', ' ').toUpperCase() },
                    { key: 'range', header: 'Dates', render: (r: AcademicTermDto) => <span className="font-mono text-xs">{r.startDate} → {r.endDate}</span> },
                    { key: 'current', header: 'Current', render: (r: AcademicTermDto) => (r.isCurrent ? 'Active term' : '—') },
                  ]}
                  rows={terms}
                  rowKey={(r) => r.id}
                  loading={loading}
                  error={null}
                  emptyTitle="No terms added yet"
                />
              </Card>
            </div>
          )}
          {classesTab === 'assignments' && (
            <Card title="Class-subject teacher allocations" padded={false}>
              <DataTable
                columns={[
                  { key: 'class', header: 'Class', render: (r: ClassSubjectAssignmentDto) => r.className ?? '—' },
                  { key: 'subject', header: 'Subject', render: (r: ClassSubjectAssignmentDto) => `${r.subjectName ?? ''} (${r.subjectCode ?? ''})` },
                  { key: 'teacher', header: 'Teacher', render: (r: ClassSubjectAssignmentDto) => r.teacherName ?? '—' },
                ]}
                rows={assignments}
                rowKey={(r) => r.id}
                loading={loading}
                error={error}
                onRetry={() => void loadData()}
                emptyTitle="No teacher assignments yet"
                emptyDescription="Assign teachers to specific class-subject pairs to scope score entry."
              />
            </Card>
          )}
        </>
      )}

      <Modal
        open={Boolean(modalKind)}
        title={
          modalKind === 'student'
            ? 'Enroll student'
            : modalKind === 'teacher'
              ? 'Add teacher profile'
              : modalKind === 'guardian'
                ? 'Add parent / guardian'
                : modalKind === 'link'
                  ? 'Link guardian to student'
                  : modalKind === 'class'
                    ? 'Add class'
                    : modalKind === 'subject'
                      ? 'Add subject'
                      : modalKind === 'year'
                        ? 'Add academic year'
                        : modalKind === 'term'
                          ? 'Add academic term'
                          : 'Assign teacher to class & subject'
        }
        onClose={() => resetModal(null)}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {formErr && (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              {formErr}
            </p>
          )}

          {modalKind === 'student' && (
            <>
              <FormField id="st-adm" label="Admission number" required error={fieldErrs.admissionNumber}>
                <Input id="st-adm" value={f1} onChange={(e) => setF1(e.target.value.toUpperCase())} placeholder="ADM-2026-001" />
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField id="st-fn" label="First name" required error={fieldErrs.firstName}>
                  <Input id="st-fn" value={f2} onChange={(e) => setF2(e.target.value)} />
                </FormField>
                <FormField id="st-ln" label="Last name" required error={fieldErrs.lastName}>
                  <Input id="st-ln" value={f3} onChange={(e) => setF3(e.target.value)} />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField id="st-gen" label="Gender" required error={fieldErrs.gender}>
                  <Select id="st-gen" value={f4 || 'female'} onChange={(e) => setF4(e.target.value)}>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </Select>
                </FormField>
                <FormField id="st-cls" label="Class" required error={fieldErrs.classId}>
                  <Select id="st-cls" value={f5} onChange={(e) => setF5(e.target.value)}>
                    <option value="">Select class</option>
                    {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </FormField>
              </div>
              <FormField id="st-house" label="House (optional)">
                <Input id="st-house" value={f6} onChange={(e) => setF6(e.target.value)} />
              </FormField>
            </>
          )}

          {modalKind === 'teacher' && (
            <>
              <FormField id="tc-code" label="Staff code" required error={fieldErrs.staffCode}>
                <Input id="tc-code" value={f1} onChange={(e) => setF1(e.target.value.toUpperCase())} placeholder="TCH-001" />
              </FormField>
              <FormField id="tc-name" label="Full name" required error={fieldErrs.fullName}>
                <Input id="tc-name" value={f2} onChange={(e) => setF2(e.target.value)} />
              </FormField>
              <FormField id="tc-email" label="Email" error={fieldErrs.email}>
                <Input id="tc-email" type="email" value={f3} onChange={(e) => setF3(e.target.value)} />
              </FormField>
              <FormField id="tc-phone" label="Phone">
                <Input id="tc-phone" value={f4} onChange={(e) => setF4(e.target.value)} />
              </FormField>
              <FormField id="tc-qual" label="Qualification">
                <Input id="tc-qual" value={f5} onChange={(e) => setF5(e.target.value)} placeholder="B.Ed Mathematics" />
              </FormField>
            </>
          )}

          {modalKind === 'guardian' && (
            <>
              <FormField id="gd-name" label="Full name" required error={fieldErrs.fullName}>
                <Input id="gd-name" value={f1} onChange={(e) => setF1(e.target.value)} />
              </FormField>
              <FormField id="gd-phone" label="Phone" required error={fieldErrs.phone}>
                <Input id="gd-phone" value={f2} onChange={(e) => setF2(e.target.value)} placeholder="+233 ..." />
              </FormField>
              <FormField id="gd-email" label="Email" error={fieldErrs.email}>
                <Input id="gd-email" type="email" value={f3} onChange={(e) => setF3(e.target.value)} />
              </FormField>
              <FormField id="gd-occ" label="Occupation">
                <Input id="gd-occ" value={f4} onChange={(e) => setF4(e.target.value)} />
              </FormField>
            </>
          )}

          {modalKind === 'link' && (
            <>
              <FormField id="lk-st" label="Student" required>
                <Select id="lk-st" value={f1} onChange={(e) => setF1(e.target.value)}>
                  <option value="">Select student</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>)}
                </Select>
              </FormField>
              <FormField id="lk-gd" label="Guardian" required>
                <Select id="lk-gd" value={f2} onChange={(e) => setF2(e.target.value)}>
                  <option value="">Select guardian</option>
                  {guardians.map((g) => <option key={g.id} value={g.id}>{g.fullName} ({g.phone})</option>)}
                </Select>
              </FormField>
              <FormField id="lk-rel" label="Relationship">
                <Input id="lk-rel" value={f3} onChange={(e) => setF3(e.target.value)} placeholder="Mother / Father / Guardian" />
              </FormField>
            </>
          )}

          {modalKind === 'class' && (
            <>
              <FormField id="cl-name" label="Class name" required error={fieldErrs.name}>
                <Input id="cl-name" value={f1} onChange={(e) => setF1(e.target.value)} placeholder="JHS 1A" />
              </FormField>
              <FormField id="cl-lvl" label="Level" required error={fieldErrs.level}>
                <Input id="cl-lvl" value={f2} onChange={(e) => setF2(e.target.value)} placeholder="JHS 1" />
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField id="cl-str" label="Stream">
                  <Input id="cl-str" value={f3} onChange={(e) => setF3(e.target.value)} placeholder="A" />
                </FormField>
                <FormField id="cl-cap" label="Capacity" error={fieldErrs.capacity}>
                  <Input id="cl-cap" type="number" value={f4} onChange={(e) => setF4(e.target.value)} placeholder="40" />
                </FormField>
              </div>
            </>
          )}

          {modalKind === 'subject' && (
            <>
              <FormField id="sb-code" label="Subject code" required error={fieldErrs.code}>
                <Input id="sb-code" value={f1} onChange={(e) => setF1(e.target.value.toUpperCase())} placeholder="MATH" />
              </FormField>
              <FormField id="sb-name" label="Subject name" required error={fieldErrs.name}>
                <Input id="sb-name" value={f2} onChange={(e) => setF2(e.target.value)} placeholder="Mathematics" />
              </FormField>
              <FormField id="sb-type" label="Category">
                <Select id="sb-type" value={f3 || 'core'} onChange={(e) => setF3(e.target.value)}>
                  <option value="core">Core</option>
                  <option value="elective">Elective</option>
                </Select>
              </FormField>
            </>
          )}

          {modalKind === 'year' && (
            <>
              <FormField id="yr-lbl" label="Academic year label" required error={fieldErrs.label}>
                <Input id="yr-lbl" value={f1} onChange={(e) => setF1(e.target.value)} placeholder="2026/2027" />
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField id="yr-st" label="Start date" required error={fieldErrs.startDate}>
                  <Input id="yr-st" type="date" value={f2} onChange={(e) => setF2(e.target.value)} />
                </FormField>
                <FormField id="yr-en" label="End date" required error={fieldErrs.endDate}>
                  <Input id="yr-en" type="date" value={f3} onChange={(e) => setF3(e.target.value)} />
                </FormField>
              </div>
              <FormField id="yr-cur" label="Set as current academic year?">
                <Select id="yr-cur" value={f4 || 'yes'} onChange={(e) => setF4(e.target.value)}>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              </FormField>
            </>
          )}

          {modalKind === 'term' && (
            <>
              <FormField id="tm-yr" label="Academic year" required error={fieldErrs.academicYearId}>
                <Select id="tm-yr" value={f1} onChange={(e) => setF1(e.target.value)}>
                  <option value="">Select year</option>
                  {years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
                </Select>
              </FormField>
              <FormField id="tm-name" label="Term" required error={fieldErrs.name}>
                <Select id="tm-name" value={f2 || 'term_1'} onChange={(e) => setF2(e.target.value)}>
                  <option value="term_1">Term 1</option>
                  <option value="term_2">Term 2</option>
                  <option value="term_3">Term 3</option>
                </Select>
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField id="tm-st" label="Start date" required error={fieldErrs.startDate}>
                  <Input id="tm-st" type="date" value={f3} onChange={(e) => setF3(e.target.value)} />
                </FormField>
                <FormField id="tm-en" label="End date" required error={fieldErrs.endDate}>
                  <Input id="tm-en" type="date" value={f4} onChange={(e) => setF4(e.target.value)} />
                </FormField>
              </div>
              <FormField id="tm-cur" label="Set as active term?">
                <Select id="tm-cur" value={f5 || 'yes'} onChange={(e) => setF5(e.target.value)}>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              </FormField>
            </>
          )}

          {modalKind === 'assignment' && (
            <>
              <FormField id="as-cl" label="Class" required>
                <Select id="as-cl" value={f1} onChange={(e) => setF1(e.target.value)}>
                  <option value="">Select class</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </FormField>
              <FormField id="as-sb" label="Subject" required>
                <Select id="as-sb" value={f2} onChange={(e) => setF2(e.target.value)}>
                  <option value="">Select subject</option>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
                </Select>
              </FormField>
              <FormField id="as-tc" label="Teacher" required>
                <Select id="as-tc" value={f3} onChange={(e) => setF3(e.target.value)}>
                  <option value="">Select teacher</option>
                  {teachers.map((t) => <option key={t.id} value={t.id}>{t.fullName} ({t.staffCode})</option>)}
                </Select>
              </FormField>
            </>
          )}

          <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => resetModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
