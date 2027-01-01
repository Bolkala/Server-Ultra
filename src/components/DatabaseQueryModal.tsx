import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Play, Terminal, X } from 'lucide-react';
import { api } from '../lib/api';

interface DatabaseQueryModalProps {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onRefreshAll: () => Promise<void>;
}

export function DatabaseQueryModal({
  open,
  isAdmin,
  onClose,
  onRefreshAll,
}: DatabaseQueryModalProps) {
  const [sqlInput, setSqlInput] = useState('');
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlResult, setSqlResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || isAdmin !== true) return null;

  const handleRunSql = async () => {
    const query = sqlInput.trim();
    if (!query) {
      setSqlResult({ ok: false, text: 'Please enter a SQL command before running.' });
      return;
    }
    setSqlRunning(true);
    setSqlResult(null);
    try {
      const res = await api.runAdminSql(query);
      if (res.ok === true) {
        setSqlResult({
          ok: true,
          text: res.message || 'SQL executed successfully and schema reloaded!',
        });
        await onRefreshAll();
      } else {
        setSqlResult({
          ok: false,
          text: res.error || res.message || 'SQL query returned an error.',
        });
      }
    } catch (err) {
      setSqlResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to execute SQL query.',
      });
    } finally {
      setSqlRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex h-screen w-screen flex-col overflow-hidden bg-[#0B0F19]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="database-query-title"
    >
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[#1F2937] bg-[#111827] px-4 py-3.5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0284C7]/15 text-[#38BDF8]">
            <Terminal className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id="database-query-title" className="truncate text-base font-bold text-[#F9FAFB] sm:text-lg">
              Database Query
            </h2>
            <p className="truncate text-xs text-[#9CA3AF]">
              Execute SQL schema updates via{' '}
              <code className="font-mono text-[#D1D5DB]">run_admin_sql</code>. Restricted to Admins.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Database Query"
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-[#374151] bg-[#1F2937] px-3.5 text-xs font-medium text-[#F9FAFB] transition-colors hover:bg-[#374151]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Close</span>
        </button>
      </header>

      {/* Body */}
      <div className="flex-1 overflow-y-auto bg-[#0B0F19]">
        <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-8 sm:py-8">
          <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-7">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#F9FAFB] sm:text-base">
                  SQL Command Editor
                </h3>
                <p className="mt-1 text-xs text-[#9CA3AF]">
                  Paste commands such as{' '}
                  <code className="font-mono text-[#D1D5DB]">ALTER TABLE</code> or{' '}
                  <code className="font-mono text-[#D1D5DB]">CREATE TABLE</code>. Results and output text remain selectable.
                </p>
              </div>
              <button
                type="button"
                disabled={sqlRunning || !sqlInput.trim()}
                onClick={() => void handleRunSql()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#10B981] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#059669] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sqlRunning ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{sqlRunning ? 'Running...' : 'Run SQL Query'}</span>
              </button>
            </div>

            <textarea
              rows={16}
              value={sqlInput}
              onChange={(e) => setSqlInput(e.target.value)}
              placeholder={
                '-- Paste SQL commands here\nALTER TABLE public.app_items\nADD COLUMN IF NOT EXISTS is_draft boolean DEFAULT false;\n\nALTER TABLE public.chat_conversations\nADD COLUMN IF NOT EXISTS typing_users jsonb DEFAULT \'{}\'::jsonb;'
              }
              spellCheck={false}
              aria-label="SQL command editor"
              className="mt-5 min-h-[360px] w-full resize-y rounded-xl border border-[#374151] bg-[#070A12] p-5 font-mono text-sm leading-relaxed text-[#F9FAFB] placeholder-[#4B5563] focus:border-[#10B981] focus:outline-none"
            />

            {sqlResult && (
              <div
                role={sqlResult.ok ? 'status' : 'alert'}
                className={`mt-5 flex items-start gap-3 rounded-xl border-2 px-5 py-4 shadow-lg ${
                  sqlResult.ok
                    ? 'border-[#10B981] bg-[#064E3B]/70 text-[#D1FAE5]'
                    : 'border-[#EF4444] bg-[#450A0A]/90 text-[#FEE2E2]'
                }`}
              >
                {sqlResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#34D399]" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-6 w-6 shrink-0 text-[#F87171]" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-bold">
                    {sqlResult.ok
                      ? 'SQL executed successfully and schema reloaded!'
                      : 'SQL execution failed'}
                  </p>
                  {(!sqlResult.ok ||
                    sqlResult.text !== 'SQL executed successfully and schema reloaded!') && (
                    <pre className="select-text whitespace-pre-wrap break-words font-mono text-xs leading-relaxed opacity-95">
                      {sqlResult.text}
                    </pre>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
