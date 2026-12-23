import { useAuth } from '../../context/AuthContext.tsx';
import { AWARD_CATEGORY_LABELS } from '../../shared/phase6Validation.ts';
import type { StudentCertificateDto } from '../../shared/phase6Types.ts';
import { Button, SchoolLogoBadge } from '../ui/index.ts';

function formatTerm(term?: string): string {
  if (!term) return '';
  return term.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function CertificateView({
  certificate,
  onClose,
}: {
  certificate: StudentCertificateDto;
  onClose?: () => void;
}) {
  const { session } = useAuth();
  const schoolId = certificate.schoolId ?? session?.activeMembership?.schoolId ?? null;
  const hasLogo = Boolean(
    session?.activeMembership?.schoolId === schoolId &&
      (session?.activeMembership?.schoolLogoObjectKey || session?.activeMembership?.schoolLogoUrl),
  );
  const issuedDate = new Date(certificate.issuedAt).toLocaleDateString('en-GH', {
    dateStyle: 'long',
  });

  return (
    <div className="rounded-lg border border-slate-300 bg-white p-8 sm:p-10 space-y-6">
      <div className="flex items-start justify-between gap-4 print:hidden">
        <p className="text-xs font-mono text-slate-500">
          Certificate preview · {certificate.certificateNumber}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            Print certificate
          </Button>
          {onClose && (
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-md border-2 border-brand-800 px-6 py-10 sm:px-12 text-center space-y-5">
        <div className="flex flex-col items-center gap-2.5">
          <SchoolLogoBadge
            schoolId={schoolId}
            schoolName={certificate.schoolName ?? 'EDUVO Partner School'}
            hasLogo={hasLogo}
            size="lg"
          />
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-brand-700">
            {certificate.schoolName ?? 'EDUVO Partner School'}
          </p>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs uppercase tracking-[0.16em] text-slate-500">
            {AWARD_CATEGORY_LABELS[certificate.category]}
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900">
            {certificate.title}
          </h2>
        </div>

        <div className="py-3 space-y-2">
          <p className="text-sm text-slate-500">This certifies that</p>
          <p className="font-display text-2xl sm:text-3xl font-semibold text-brand-900 border-b border-slate-300 inline-block px-6 pb-1">
            {certificate.studentName}
          </p>
          <p className="font-mono text-xs text-slate-500">
            Admission No: {certificate.admissionNumber ?? '—'}
          </p>
        </div>

        {certificate.citation && (
          <p className="max-w-xl mx-auto text-sm text-slate-700 leading-relaxed">
            {certificate.citation}
          </p>
        )}

        <div className="pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600">
          <div>
            <p className="font-medium text-slate-900">Academic Period</p>
            <p className="mt-0.5">
              {[formatTerm(certificate.termName), certificate.academicYearLabel]
                .filter(Boolean)
                .join(' · ') || '—'}
            </p>
          </div>
          <div>
            <p className="font-medium text-slate-900">Date Issued</p>
            <p className="mt-0.5">{issuedDate}</p>
          </div>
          <div>
            <p className="font-medium text-slate-900">Verification Code</p>
            <p className="mt-0.5 font-mono text-slate-900">{certificate.certificateNumber}</p>
          </div>
        </div>

        {certificate.status === 'revoked' && (
          <p className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-800">
            REVOKED: {certificate.revocationReason ?? 'Withdrawn by school administration.'}
          </p>
        )}
      </div>
    </div>
  );
}
