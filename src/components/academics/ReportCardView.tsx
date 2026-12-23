import { Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { ReportCardDto } from '../../shared/domainTypes.ts';
import { Button, EduvoLogo, SchoolLogoBadge } from '../ui/index.ts';

function formatTermLabel(term: string): string {
  if (term === 'term_1') return 'Term 1';
  if (term === 'term_2') return 'Term 2';
  if (term === 'term_3') return 'Term 3';
  return term;
}

export function ReportCardView({ report }: { report: ReportCardDto }) {
  const { session } = useAuth();
  const schoolId = report.schoolId ?? session?.activeMembership?.schoolId ?? null;
  const hasLogo = Boolean(
    session?.activeMembership?.schoolId === schoolId &&
      (session?.activeMembership?.schoolLogoObjectKey || session?.activeMembership?.schoolLogoUrl),
  );

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="flex items-start gap-3.5">
          <SchoolLogoBadge
            schoolId={schoolId}
            schoolName={report.schoolName}
            hasLogo={hasLogo}
            size="lg"
          />
          <div className="space-y-1">
            <h3 className="text-xl font-semibold text-slate-900">{report.schoolName}</h3>
            <p className="text-xs text-slate-500">
              Terminal Academic Report · {report.academicYearLabel} · {formatTermLabel(report.termName)}
            </p>
            <div className="pt-0.5">
              <EduvoLogo size="sm" tone="light" />
            </div>
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          iconLeft={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => window.print()}
        >
          Print report
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
        <div>
          <p className="text-xs text-slate-500">Student</p>
          <p className="font-medium text-slate-900 mt-0.5">{report.studentName}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Admission No.</p>
          <p className="font-mono text-slate-900 mt-0.5">{report.admissionNumber}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Class</p>
          <p className="font-medium text-slate-900 mt-0.5">{report.className}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Class position</p>
          <p className="font-mono text-slate-900 mt-0.5 tabular-nums">
            {report.classPosition ? `${report.classPosition} of ${report.classSize}` : '—'}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto border-y border-slate-200">
        <table className="min-w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
              <th className="py-3 pr-4">Subject</th>
              <th className="py-3 px-3 text-right">CA</th>
              <th className="py-3 px-3 text-right">Exam</th>
              <th className="py-3 px-3 text-right">Total</th>
              <th className="py-3 px-3 text-right">Grade</th>
              <th className="py-3 pl-3">Remark</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.subjects.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-sm text-slate-500">
                  No published examination scores recorded for this term yet.
                </td>
              </tr>
            ) : (
              report.subjects.map((line) => (
                <tr key={line.examId}>
                  <td className="py-3 pr-4">
                    <span className="font-medium text-slate-900">{line.subjectName}</span>
                    <span className="ml-2 font-mono text-xs text-slate-400">{line.subjectCode}</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                    {line.caScore.toFixed(1)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                    {line.examScore.toFixed(1)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                    {line.totalScore.toFixed(1)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-medium text-brand-700">
                    {line.gradeLabel}
                  </td>
                  <td className="py-3 pl-3 text-xs text-slate-600">{line.remark}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
        <div>
          <p className="text-xs text-slate-500">Total score</p>
          <p className="font-mono text-lg font-semibold tabular-nums text-slate-900 mt-0.5">
            {report.totalScore.toFixed(1)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Average score</p>
          <p className="font-mono text-lg font-semibold tabular-nums text-slate-900 mt-0.5">
            {report.averageScore.toFixed(1)}%
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Next term begins</p>
          <p className="font-mono text-sm text-slate-900 mt-1">{report.nextTermBegins ?? '—'}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-sm">
        <div>
          <p className="text-xs font-medium text-slate-500">Class teacher remark</p>
          <p className="mt-1 text-slate-700">{report.classTeacherRemark ?? '—'}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Headteacher remark</p>
          <p className="mt-1 text-slate-700">{report.headteacherRemark ?? '—'}</p>
        </div>
      </div>
    </div>
  );
}
