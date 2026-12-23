import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
  createdAt: number;
}

export interface ToastContextValue {
  toasts: ToastItem[];
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  dismiss: (id: string) => void;
}

const SUCCESS_DURATION_MS = 3000;
const INFO_DURATION_MS = 3500;
const ERROR_DURATION_MS = 6500;
const MAX_VISIBLE_TOASTS = 4;

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (tone: ToastTone, rawMessage: string) => {
      const message = rawMessage.trim();
      if (!message) return;

      const duration =
        tone === 'success'
          ? SUCCESS_DURATION_MS
          : tone === 'error'
            ? ERROR_DURATION_MS
            : INFO_DURATION_MS;

      setToasts((prev) => {
        // Deduplicate identical active messages
        const duplicate = prev.find((item) => item.tone === tone && item.message === message);
        if (duplicate) {
          const existingTimer = timersRef.current.get(duplicate.id);
          if (existingTimer !== undefined) {
            window.clearTimeout(existingTimer);
          }
          const nextTimer = window.setTimeout(() => dismiss(duplicate.id), duration);
          timersRef.current.set(duplicate.id, nextTimer);
          return prev;
        }

        const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const timer = window.setTimeout(() => dismiss(id), duration);
        timersRef.current.set(id, timer);

        const next = [...prev, { id, tone, message, createdAt: Date.now() }];
        if (next.length > MAX_VISIBLE_TOASTS) {
          const dropped = next.shift();
          if (dropped) {
            const droppedTimer = timersRef.current.get(dropped.id);
            if (droppedTimer !== undefined) {
              window.clearTimeout(droppedTimer);
              timersRef.current.delete(dropped.id);
            }
          }
        }
        return next;
      });
    },
    [dismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const success = useCallback((message: string) => pushToast('success', message), [pushToast]);
  const error = useCallback((message: string) => pushToast('error', message), [pushToast]);
  const info = useCallback((message: string) => pushToast('info', message), [pushToast]);

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, success, error, info, dismiss }),
    [toasts, success, error, info, dismiss],
  );

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside a ToastProvider.');
  }
  return ctx;
}
