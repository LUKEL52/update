import type { ReactNode } from 'react';

export interface CardProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}

/**
 * Single-elevation flat surface container with hairline border.
 * Avoid nesting Cards inside other Cards; prefer whitespace and hairline dividers.
 */
export function Card({
  title,
  description,
  action,
  children,
  className = '',
  padded = true,
}: CardProps) {
  const hasHeader = Boolean(title || description || action);

  return (
    <section
      className={`bg-white border border-slate-200 rounded-lg ${className}`}
    >
      {hasHeader && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div className="min-w-0">
            {title && (
              <h2 className="text-base font-semibold text-slate-900 tracking-tight">
                {title}
              </h2>
            )}
            {description && (
              <p className="mt-0.5 text-sm text-slate-500">{description}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={padded ? 'p-6' : ''}>{children}</div>
    </section>
  );
}
