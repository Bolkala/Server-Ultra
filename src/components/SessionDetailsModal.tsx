import { useEffect } from 'react';
import { Clock, LogOut, RotateCcw, X } from 'lucide-react';
import {
  formatDateTime,
  formatElapsedMMSS,
  formatRemainingMMSS,
  SESSION_MAX_SECONDS,
} from '../lib/format';

interface SessionDetailsModalProps {
  open: boolean;
  loginTimestamp: string;
  elapsedSeconds: number;
  resetting: boolean;
  onClose: () => void;
  onResetSession: () => Promise<void>;
  onLogout: () => void;
}

export function SessionDetailsModal({
  open,
  loginTimestamp,
  elapsedSeconds,
  resetting,
  onClose,
  onResetSession,
  onLogout,
}: SessionDetailsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const clampedElapsed = Math.max(0, Math.min(SESSION_MAX_SECONDS, elapsedSeconds));
  const remainingSeconds = Math.max(0, SESSION_MAX_SECONDS - clampedElapsed);
  const progressPct = (remainingSeconds / SESSION_MAX_SECONDS) * 100;

  const toneText =
    remainingSeconds <= 30
      ? 'text-[#EF4444]'
      : remainingSeconds <= 120
        ? 'text-[#F59E0B]'
        : 'text-[#10B981]';
  const toneBar =
    remainingSeconds <= 30
      ? 'bg-[#EF4444]'
      : remainingSeconds <= 120
        ? 'bg-[#F59E0B]'
        : 'bg-[#10B981]';

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-details-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-xl border border-[#374151] bg-[#1E293B] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#334155] bg-[#111827] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#10B981]/15 text-[#10B981]">
              <Clock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="session-details-title" className="text-sm font-bold text-[#F9FAFB]">
                Session Details
              </h2>
              <p className="text-xs text-[#9CA3AF]">10-minute automatic inactivity timeout</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Session Details"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#374151] bg-[#1F2937] text-[#9CA3AF] hover:text-[#F9FAFB]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 bg-[#0B0F19] p-5">
          {/* Countdown Hero */}
          <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4 text-center">
            <p className="text-xs font-medium text-[#9CA3AF]">Time Remaining</p>
            <p className={`mt-1 font-mono text-4xl font-bold tracking-tight tabular-nums ${toneText}`}>
              {formatRemainingMMSS(clampedElapsed)}
            </p>
            <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#1F2937]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${toneBar}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-[#9CA3AF] tabular-nums">
              <span>00:00</span>
              <span>10:00</span>
            </div>
          </div>

          {/* Metadata Rows */}
          <div className="divide-y divide-[#1F2937] rounded-xl border border-[#1F2937] bg-[#111827] text-sm">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-xs text-[#9CA3AF]">Logged In / Reset At</span>
              <span className="text-right text-xs font-semibold text-[#F9FAFB] tabular-nums">
                {formatDateTime(loginTimestamp)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-xs text-[#9CA3AF]">Elapsed Time</span>
              <span className="font-mono text-xs font-semibold text-[#F9FAFB] tabular-nums">
                {formatElapsedMMSS(clampedElapsed)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-xs text-[#9CA3AF]">Time Remaining</span>
              <span className={`font-mono text-xs font-semibold tabular-nums ${toneText}`}>
                {formatRemainingMMSS(clampedElapsed)}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={resetting}
              onClick={() => void onResetSession()}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#059669] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw
                className={`h-4 w-4 ${resetting ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{resetting ? 'Resetting...' : 'Reset Session'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-4 text-xs font-semibold text-[#FCA5A5] transition-colors hover:bg-[#7F1D1D]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
