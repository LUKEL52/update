import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { getSchoolInitials } from '../../shared/validation.ts';

export type SchoolLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface SchoolLogoBadgeProps {
  schoolId?: string | null;
  schoolName?: string | null;
  hasLogo?: boolean;
  logoUrl?: string | null;
  previewUrl?: string | null;
  size?: SchoolLogoSize;
  version?: number;
  className?: string;
}

const SIZE_CLASSES: Record<SchoolLogoSize, string> = {
  xs: 'h-7 w-7 text-[10px] rounded-lg',
  sm: 'h-8 w-8 text-[11px] rounded-lg',
  md: 'h-10 w-10 text-xs rounded-xl',
  lg: 'h-14 w-14 text-base rounded-xl',
  xl: 'h-20 w-20 text-xl rounded-2xl',
};

/**
 * Displays a school's authorized logo fetched via Bearer auth, with a clean
 * fallback containing the school's initials if missing or unavailable.
 */
export function SchoolLogoBadge({
  schoolId,
  schoolName,
  hasLogo,
  logoUrl,
  previewUrl,
  size = 'md',
  version,
  className = '',
}: SchoolLogoBadgeProps) {
  const { token, logoVersion } = useAuth();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const effectiveVersion = version ?? logoVersion;
  const resolvedUrl =
    logoUrl ??
    (schoolId && hasLogo ? `/api/v1/media/schools/${encodeURIComponent(schoolId)}/logo` : null);

  useEffect(() => {
    setFailed(false);
    if (previewUrl || !resolvedUrl || !token) {
      setBlobUrl(null);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;
    const controller = new AbortController();
    const fetchUrl = effectiveVersion > 0 ? `${resolvedUrl}?v=${effectiveVersion}` : resolvedUrl;

    fetch(fetchUrl, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error('logo_unavailable');
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        createdObjectUrl = URL.createObjectURL(blob);
        setBlobUrl(createdObjectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setBlobUrl(null);
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [resolvedUrl, token, effectiveVersion, previewUrl]);

  const src = previewUrl ?? (!failed ? blobUrl : null);
  const initials = getSchoolInitials(schoolName);
  const label = schoolName?.trim() || 'School';

  if (src) {
    return (
      <img
        src={src}
        alt={`${label} logo`}
        onError={() => setFailed(true)}
        className={`inline-block shrink-0 bg-white object-cover ring-1 ring-slate-200 ${SIZE_CLASSES[size]} ${className}`}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={`${label} initials`}
      className={`inline-flex shrink-0 items-center justify-center bg-slate-100 font-bold tracking-tight text-indigo-950 ring-1 ring-slate-200 select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      {initials}
    </span>
  );
}
