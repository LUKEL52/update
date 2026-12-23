import type { ReactNode } from 'react';

export interface PageHeaderProps {
  title: string;
  description?: string;
  meta?: string;
  action?: ReactNode;
}

export function PageHeader({ title, description, meta, action }: PageHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-6 border-b border-slate-200">
      <div className="min-w-0">
        {meta && (
          <p className="text-xs font-medium text-slate-500 mb-1.5">{meta}</p>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-3xl text-sm text-slate-600 leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}
