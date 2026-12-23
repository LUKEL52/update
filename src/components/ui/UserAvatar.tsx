import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { getUserAvatarInitial } from '../../shared/validation.ts';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface UserAvatarProps {
  userId?: string | null;
  fullName?: string | null;
  hasAvatar?: boolean;
  avatarUrl?: string | null;
  previewUrl?: string | null;
  size?: AvatarSize;
  version?: number;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-9 w-9 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-20 w-20 text-2xl',
};

const ICON_SIZES: Record<AvatarSize, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-4 w-4',
  lg: 'h-6 w-6',
  xl: 'h-9 w-9',
};

/**
 * Displays a user's authorized private profile picture fetched via Bearer auth,
 * falling back cleanly to a circular avatar containing the uppercase first letter
 * of their first name (e.g. "Lukel Mensah" -> "L"), or a generic user icon if unnamed.
 */
export function UserAvatar({
  userId,
  fullName,
  hasAvatar,
  avatarUrl,
  previewUrl,
  size = 'md',
  version,
  className = '',
}: UserAvatarProps) {
  const { token, avatarVersion, session } = useAuth();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const isCurrentUser = Boolean(userId && session?.user.id === userId);
  const effectiveVersion = version ?? (isCurrentUser ? avatarVersion : 0);
  const resolvedUrl =
    avatarUrl ?? (userId && hasAvatar ? `/api/v1/media/users/${encodeURIComponent(userId)}/avatar` : null);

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
        if (!res.ok) throw new Error('avatar_unavailable');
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
  const initial = getUserAvatarInitial(fullName);
  const label = fullName?.trim() || 'User';

  if (src) {
    return (
      <img
        src={src}
        alt={`${label} profile picture`}
        onError={() => setFailed(true)}
        className={`inline-block shrink-0 rounded-full object-cover ring-1 ring-slate-200 ${SIZE_CLASSES[size]} ${className}`}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={`${label} avatar`}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-indigo-900 font-semibold text-white ring-1 ring-indigo-950/10 select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      {initial ?? <User className={ICON_SIZES[size]} aria-hidden="true" />}
    </span>
  );
}
