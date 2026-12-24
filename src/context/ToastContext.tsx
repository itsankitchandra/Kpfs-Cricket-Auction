import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { generateId } from '../utils/formatters';

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const id = generateId('toast');
      setToasts((prev) => [...prev.slice(-1), { id, message, variant }]);
      window.setTimeout(() => {
        dismiss(id);
      }, 2000);
    },
    [dismiss]
  );

  const value = useMemo(() => ({ showToast }), [showToast]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="no-print fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-1.5 max-w-md w-full pointer-events-none px-4">
        <AnimatePresence>
          {toasts.map((toast) => {
            const styles =
              toast.variant === 'success'
                ? 'border-emerald-500/45 bg-emerald-950/95 text-emerald-100'
                : toast.variant === 'error'
                  ? 'border-red-500/45 bg-red-950/95 text-red-100'
                  : toast.variant === 'warning'
                    ? 'border-amber-500/45 bg-amber-950/95 text-amber-100'
                    : 'border-sky-500/45 bg-slate-900/95 text-slate-100';

            const Icon =
              toast.variant === 'success'
                ? CheckCircle2
                : toast.variant === 'error' || toast.variant === 'warning'
                  ? AlertCircle
                  : Info;

            return (
              <motion.div
                key={toast.id}
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.12 }}
                className={`pointer-events-auto flex items-center gap-2.5 rounded-full border px-4 py-2 shadow-2xl w-fit max-w-full ${styles}`}
              >
                <Icon className="h-4 w-4 shrink-0 opacity-90" />
                <p className="text-xs sm:text-sm font-semibold leading-snug truncate">{toast.message}</p>
                <button
                  onClick={() => dismiss(toast.id)}
                  className="rounded-full p-0.5 opacity-60 hover:opacity-100 transition-opacity"
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
