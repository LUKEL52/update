import { useId } from 'react';

export type EduvoLogoSize = 'sm' | 'md' | 'lg' | 'xl';
export type EduvoLogoTone = 'light' | 'dark';

export interface EduvoMarkProps {
  className?: string;
  sizePx?: number;
  variant?: 'solid' | 'inverted';
}

/**
 * Geometric EDUVO brand emblem.
 * Architectural stylized "E" inspired by stacked academic pages with a warm
 * Ghana-gold keystone dot and diagonal accent representing student progression.
 */
export function EduvoMark({
  className = '',
  sizePx = 32,
  variant = 'solid',
}: EduvoMarkProps) {
  const uniqueId = useId();
  const isSolid = variant === 'solid';
  const glyphFill = isSolid ? '#FFFFFF' : '#0F5132';
  const goldFill = '#D49E1A';
  const bgId = `eduvo-mark-${isSolid ? 'solid' : 'inv'}-${uniqueId.replace(/:/g, '')}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      width={sizePx}
      height={sizePx}
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={isSolid ? '#156840' : '#FFFFFF'} />
          <stop offset="100%" stopColor={isSolid ? '#093520' : '#F1F5F9'} />
        </linearGradient>
      </defs>
      <rect
        width="40"
        height="40"
        rx="10"
        fill={`url(#${bgId})`}
      />
      {/* Clean geometric "E" representing three progressive academic tiers */}
      <path
        d="M10.5 11.75C10.5 10.7835 11.2835 10 12.25 10H29C29.5523 10 30 10.4477 30 11V13.6C30 14.1523 29.5523 14.6 29 14.6H15.6V17.8H24.6C25.1523 17.8 25.6 18.2477 25.6 18.8V21.2C25.6 21.7523 25.1523 22.2 24.6 22.2H15.6V25.4H29C29.5523 25.4 30 25.8477 30 26.4V29C30 29.5523 29.5523 30 29 30H12.25C11.2835 30 10.5 29.2165 10.5 28.25V11.75Z"
        fill={glyphFill}
      />
      {/* Subtle gold keystone accent inside the middle bar notch */}
      <rect x="27.2" y="17.8" width="2.8" height="4.4" rx="1.4" fill={goldFill} />
      {/* Gold upward wing accent on top bar */}
      <path
        d="M24.2 10H29C29.5523 10 30 10.4477 30 11V13.6C30 14.1523 29.5523 14.6 29 14.6H26.4L24.2 10Z"
        fill={goldFill}
      />
    </svg>
  );
}

export interface EduvoLogoProps {
  size?: EduvoLogoSize;
  tone?: EduvoLogoTone;
  showWordmark?: boolean;
  className?: string;
}

const SIZE_MAP: Record<EduvoLogoSize, { mark: number; text: string; gap: string }> = {
  sm: { mark: 26, text: 'text-[15px]', gap: 'gap-2' },
  md: { mark: 30, text: 'text-[17px]', gap: 'gap-2.5' },
  lg: { mark: 38, text: 'text-[22px]', gap: 'gap-3' },
  xl: { mark: 48, text: 'text-[28px]', gap: 'gap-3.5' },
};

export function EduvoLogo({
  size = 'md',
  tone = 'light',
  showWordmark = true,
  className = '',
}: EduvoLogoProps) {
  const cfg = SIZE_MAP[size];
  const isDark = tone === 'dark';

  return (
    <span className={`inline-flex items-center ${cfg.gap} whitespace-nowrap shrink-0 select-none ${className}`}>
      <EduvoMark sizePx={cfg.mark} variant={isDark ? 'inverted' : 'solid'} />
      {showWordmark && (
        <span
          className={`font-display font-bold leading-none tracking-[0.06em] ${cfg.text} ${
            isDark ? 'text-white' : 'text-slate-900'
          }`}
        >
          EDUV
          <span className={isDark ? 'text-amber-400' : 'text-brand-700'}>O</span>
        </span>
      )}
    </span>
  );
}
