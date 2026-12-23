import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext.tsx';

/**
 * Accessible global toast notification stack.
 * - Success toasts display a green indicator and auto-dismiss after ~3 seconds.
 * - Error toasts display a red indicator, stay visible longer, and support manual dismissal.
 */
export function ToastContainer() {
  const { toasts, dismiss } = useToast();

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-label="Notifications"
      className="pointer-events-none fixed right-4 top-4 z-[90] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 sm:right-6 sm:top-6"
    >
      {toasts.map((toast) => {
        const isError = toast.tone === 'error';
        const isSuccess = toast.tone === 'success';
        return (
          <div
            key={toast.id}
            role={isError ? 'alert' : 'status'}
            aria-live={isError ? 'assertive' : 'polite'}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg transition-all duration-200 ${
              isSuccess
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : isError
                  ? 'border-rose-200 bg-rose-50 text-rose-900'
                  : 'border-sky-200 bg-sky-50 text-sky-900'
            }`}
          >
            {isSuccess ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            ) : isError ? (
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
            ) : (
              <Info className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" aria-hidden="true" />
            )}
            <p className="min-w-0 flex-1 font-medium leading-snug">{toast.message}</p>
            {isError && (
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Dismiss error notification"
                className="shrink-0 rounded-md p-0.5 text-rose-500 transition hover:bg-rose-100 hover:text-rose-800"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
