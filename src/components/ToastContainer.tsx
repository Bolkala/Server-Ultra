import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastItem } from '../types';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed left-4 right-4 top-20 z-[70] flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:w-96"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const styles =
          toast.tone === 'success'
            ? 'border-[#065F46] bg-[#064E3B]/95 text-[#ECFDF5]'
            : toast.tone === 'error'
              ? 'border-[#7F1D1D] bg-[#450A0A]/95 text-[#FEE2E2]'
              : toast.tone === 'warning'
                ? 'border-[#78350F] bg-[#451A03]/95 text-[#FEF3C7]'
                : 'border-[#374151] bg-[#1E293B]/95 text-[#F9FAFB]';

        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'error' || toast.tone === 'warning'
              ? AlertCircle
              : Info;

        const iconColor =
          toast.tone === 'success'
            ? 'text-[#10B981]'
            : toast.tone === 'error'
              ? 'text-[#EF4444]'
              : toast.tone === 'warning'
                ? 'text-[#F59E0B]'
                : 'text-[#38BDF8]';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-2xl backdrop-blur-sm ${styles}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-snug">{toast.title}</p>
              {toast.message && (
                <p className="mt-0.5 text-xs opacity-90">{toast.message}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="shrink-0 opacity-75 transition-opacity hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
