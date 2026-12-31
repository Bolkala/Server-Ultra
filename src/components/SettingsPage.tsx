import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Database,
  HardDrive,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { DiagnosticProbeResult, DiagnosticsResponse } from '../types';

function ProbeRow({
  label,
  target,
  icon: Icon,
  probe,
  loading,
}: {
  label: string;
  target: string;
  icon: typeof Database;
  probe: DiagnosticProbeResult | null;
  loading: boolean;
}) {
  const ok = probe?.ok === true;

  return (
    <div className="flex flex-col gap-3 border-t border-[#1F2937] py-4 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1F2937] bg-[#0B0F19] text-[#9CA3AF]">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="text-sm font-semibold text-[#F9FAFB]">{label}</h3>
            <span className="text-xs text-[#9CA3AF] font-mono">{target}</span>
          </div>
          {!loading && probe?.error && (
            <p className="mt-1 text-xs text-[#FCA5A5]">{probe.error}</p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-4">
        {loading ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-[#9CA3AF]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Checking...
          </span>
        ) : probe ? (
          <>
            <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">
              {probe.latencyMs} ms
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                ok
                  ? 'border-[#065F46] bg-[#064E3B]/40 text-[#6EE7B7]'
                  : 'border-[#7F1D1D] bg-[#450A0A] text-[#FCA5A5]'
              }`}
            >
              {ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-[#EF4444]" aria-hidden="true" />
              )}
              <span>{ok ? 'Connected' : 'Error'}</span>
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
}

export function SettingsPage() {
  const [result, setResult] = useState<DiagnosticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const runDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getHealth();
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run connection diagnostics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runDiagnostics();
  }, [runDiagnostics]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F9FAFB] sm:text-2xl">
          Settings
        </h1>
        <p className="mt-1 text-sm text-[#9CA3AF]">
          Verify backend service health and review upcoming workspace preferences.
        </p>
      </div>

      <div className="space-y-5">
        {/* 1. Connection Diagnostics Block */}
        <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
          <div className="flex flex-col gap-3 border-b border-[#1F2937] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#F9FAFB]">
                Connection Diagnostics
              </h2>
              <p className="mt-1 text-xs text-[#9CA3AF] tabular-nums">
                {result?.checkedAt
                  ? `Last checked ${formatDateTime(result.checkedAt)}`
                  : 'Checking database and storage availability through /api proxy'}
              </p>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void runDiagnostics()}
              className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-3.5 py-2 text-xs font-medium text-[#F9FAFB] transition-colors hover:bg-[#374151] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Re-run Diagnostics</span>
            </button>
          </div>

          {error && (
            <div
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3.5 py-3 text-sm text-[#FCA5A5]"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-5">
            <ProbeRow
              label="Supabase PostgreSQL"
              target="app_users"
              icon={Database}
              probe={result?.db || null}
              loading={loading}
            />
            <ProbeRow
              label="Supabase Storage"
              target="app-files"
              icon={HardDrive}
              probe={result?.storage || null}
              loading={loading}
            />
          </div>
        </section>

        {/* 2. Backup Block (Placeholder) */}
        <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1F2937] bg-[#0B0F19] text-[#9CA3AF]">
                <Database className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#F9FAFB]">Backup</h2>
                <p className="mt-1 text-sm text-[#9CA3AF]">
                  Automated snapshots and manual workspace exports will be available here.
                </p>
              </div>
            </div>
            <span className="shrink-0 whitespace-nowrap rounded-full border border-[#374151] bg-[#1F2937] px-2.5 py-1 text-xs font-medium text-[#9CA3AF]">
              Coming Soon
            </span>
          </div>
        </section>

        {/* 3. Notification Block (Placeholder) */}
        <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1F2937] bg-[#0B0F19] text-[#9CA3AF]">
                <Bell className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#F9FAFB]">Notifications</h2>
                <p className="mt-1 text-sm text-[#9CA3AF]">
                  Alerts for new file uploads, member logins, and admin updates will be configurable here.
                </p>
              </div>
            </div>
            <span className="shrink-0 whitespace-nowrap rounded-full border border-[#374151] bg-[#1F2937] px-2.5 py-1 text-xs font-medium text-[#9CA3AF]">
              Coming Soon
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
