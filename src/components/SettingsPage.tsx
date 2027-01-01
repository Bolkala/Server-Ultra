import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  Copy,
  Database,
  FileJson,
  HardDrive,
  Info,
  Loader2,
  RefreshCw,
  Upload,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { GOOGLE_APPS_SCRIPT_CODE } from '../lib/appsScriptTemplate';
import { formatBackupSize, formatDateTime } from '../lib/format';
import type {
  AppUser,
  BackupStatusRow,
  DiagnosticProbeResult,
  DiagnosticsResponse,
  NotificationPrefs,
  ToastItem,
} from '../types';

interface SettingsPageProps {
  currentUser: AppUser;
  notifPrefs: NotificationPrefs;
  onUpdateNotifPrefs: (next: NotificationPrefs) => void;
  onRefreshWorkspace: () => Promise<void>;
  onToast: (toast: Omit<ToastItem, 'id'>) => void;
}

const RESTORE_ORDER = [
  'app_users',
  'app_folders',
  'app_items',
  'chat_conversations',
  'chat_messages',
  'permission_requests',
  'system_settings',
] as const;

function DiagCard({
  title,
  subtitle,
  icon: Icon,
  probe,
  loading,
}: {
  title: string;
  subtitle: string;
  icon: typeof Database;
  probe: DiagnosticProbeResult | null;
  loading: boolean;
}) {
  const ok = probe?.ok === true;
  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#1F2937] bg-[#0B0F19] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1F2937] bg-[#111827] text-[#10B981]">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-[#F9FAFB]">{title}</h3>
            <p className="truncate font-mono text-[11px] text-[#9CA3AF]">{subtitle}</p>
          </div>
        </div>
        {loading ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#9CA3AF]" />
        ) : probe ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              ok
                ? 'border-[#065F46] bg-[#064E3B]/40 text-[#6EE7B7]'
                : 'border-[#7F1D1D] bg-[#450A0A] text-[#FCA5A5]'
            }`}
          >
            {ok ? (
              <CheckCircle2 className="h-3 w-3 text-[#10B981]" />
            ) : (
              <XCircle className="h-3 w-3 text-[#EF4444]" />
            )}
            <span>{ok ? 'Online' : 'Issue'}</span>
          </span>
        ) : null}
      </div>

      <div className="flex items-end justify-between gap-2 border-t border-[#1F2937] pt-2.5">
        <p className="line-clamp-2 text-[11px] text-[#9CA3AF]">
          {loading
            ? 'Testing connection...'
            : probe?.error || 'Healthy and responding normally.'}
        </p>
        <span className="shrink-0 font-mono text-xs text-[#F9FAFB] tabular-nums">
          {probe ? `${probe.latencyMs} ms` : '—'}
        </span>
      </div>
    </div>
  );
}

function DriveBackupDiagCard({
  status,
  latencyMs,
  loading,
  error,
}: {
  status: BackupStatusRow | null;
  latencyMs: number | null;
  loading: boolean;
  error: string | null;
}) {
  const isSynced = Boolean(status?.last_backup_at);
  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#1F2937] bg-[#0B0F19] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1F2937] bg-[#111827] ${
              error ? 'text-[#EF4444]' : isSynced ? 'text-[#10B981]' : 'text-[#F59E0B]'
            }`}
          >
            <Cloud className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-[#F9FAFB]">
              Google Drive Backup Sync
            </h3>
            <p className="truncate font-mono text-[11px] text-[#9CA3AF]">system_settings</p>
          </div>
        </div>
        {loading ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#9CA3AF]" />
        ) : error ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#7F1D1D] bg-[#450A0A] px-2 py-0.5 text-[11px] font-medium text-[#FCA5A5]">
            <XCircle className="h-3 w-3 text-[#EF4444]" />
            <span>Issue</span>
          </span>
        ) : isSynced ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#065F46] bg-[#064E3B]/40 px-2 py-0.5 text-[11px] font-medium text-[#6EE7B7]">
            <CheckCircle2 className="h-3 w-3 text-[#10B981]" />
            <span>Active / Synced</span>
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#78350F] bg-[#451A03]/70 px-2 py-0.5 text-[11px] font-medium text-[#FCD34D]">
            <Clock className="h-3 w-3 text-[#F59E0B]" />
            <span>Awaiting</span>
          </span>
        )}
      </div>

      <div className="flex items-end justify-between gap-2 border-t border-[#1F2937] pt-2.5">
        <p className="line-clamp-2 text-[11px] text-[#9CA3AF]">
          {loading
            ? 'Checking system_settings...'
            : error
              ? error
              : isSynced
                ? `Last sync: ${formatDateTime(status?.last_backup_at)}`
                : 'Ready — Awaiting First Trigger'}
        </p>
        <span className="shrink-0 font-mono text-xs text-[#F9FAFB] tabular-nums">
          {latencyMs !== null ? `${latencyMs} ms` : '—'}
        </span>
      </div>
    </div>
  );
}

export function SettingsPage({
  currentUser,
  notifPrefs,
  onUpdateNotifPrefs,
  onRefreshWorkspace,
  onToast,
}: SettingsPageProps) {
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [diagLoading, setDiagLoading] = useState(true);
  const [diagError, setDiagError] = useState<string | null>(null);

  const [backupStatus, setBackupStatus] = useState<BackupStatusRow | null>(null);
  const [backupLoading, setBackupLoading] = useState(true);
  const [backupLatencyMs, setBackupLatencyMs] = useState<number | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const [setupOpen, setSetupOpen] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const loadBackupStatus = useCallback(async (showToast = false) => {
    setBackupLoading(true);
    setBackupError(null);
    const start = Date.now();
    try {
      const data = await api.getBackupStatus();
      setBackupLatencyMs(Date.now() - start);
      setBackupStatus(data);
      if (showToast) {
        onToast({
          tone: 'success',
          title: 'Backup status refreshed',
          message: data.last_backup_at
            ? `Last backup synced ${formatDateTime(data.last_backup_at)}.`
            : 'Ready — awaiting first Google Apps Script trigger.',
        });
      }
    } catch (err) {
      setBackupLatencyMs(Date.now() - start);
      const message =
        err instanceof Error ? err.message : 'Unable to read backup status from system_settings.';
      setBackupError(message);
      if (showToast) {
        onToast({ tone: 'error', title: 'Refresh failed', message });
      }
    } finally {
      setBackupLoading(false);
    }
  }, [onToast]);

  const runDiagnostics = useCallback(async () => {
    setDiagLoading(true);
    setDiagError(null);
    try {
      const [healthData] = await Promise.all([api.getHealth(), loadBackupStatus(false)]);
      setDiag(healthData);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Unable to run diagnostics.');
    } finally {
      setDiagLoading(false);
    }
  }, [loadBackupStatus]);

  useEffect(() => {
    void runDiagnostics();
  }, [runDiagnostics]);

  const handleRestoreFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.json')) {
      onToast({
        tone: 'error',
        title: 'Invalid file type',
        message: 'Please choose a valid .json backup file downloaded from Google Drive.',
      });
      return;
    }

    setRestoring(true);
    try {
      const rawText = await file.text();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        throw new Error('The selected file is not valid JSON.');
      }

      const candidate =
        parsed && typeof parsed.tables === 'object' && parsed.tables !== null
          ? (parsed.tables as Record<string, unknown>)
          : parsed;

      const tablesToRestore = RESTORE_ORDER.filter(
        (table) => Array.isArray(candidate[table]) && (candidate[table] as unknown[]).length > 0
      );

      if (tablesToRestore.length === 0) {
        throw new Error('Backup JSON does not contain any recognized workspace tables.');
      }

      let totalRows = 0;
      const failedTables: string[] = [];

      for (const table of tablesToRestore) {
        const rows = candidate[table] as unknown[];
        try {
          await api.restoreTableViaRest(table, rows);
          totalRows += rows.length;
        } catch {
          failedTables.push(table);
        }
      }

      await Promise.all([onRefreshWorkspace(), loadBackupStatus(false)]);

      if (failedTables.length > 0) {
        onToast({
          tone: 'warning',
          title: 'Restore partially completed',
          message: `Restored ${totalRows} rows. Skipped: ${failedTables.join(', ')}.`,
        });
      } else {
        onToast({
          tone: 'success',
          title: 'Workspace restored',
          message: `Restored ${totalRows} rows across ${tablesToRestore.length} tables from ${file.name}.`,
        });
      }
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Restore failed',
        message: err instanceof Error ? err.message : 'Could not restore backup file.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleCopyScript = async () => {
    await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE).catch(() => {});
    setCopiedScript(true);
    onToast({ tone: 'success', title: 'Google Apps Script copied!' });
    window.setTimeout(() => setCopiedScript(false), 2000);
  };

  const history = (backupStatus?.backup_history || []).slice(0, 3);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F9FAFB] sm:text-2xl">
          Settings
        </h1>
        <p className="mt-1 text-sm text-[#9CA3AF]">
          Live diagnostics, automated Google Drive backup status, and notification preferences.
        </p>
      </div>

      {/* 1. Connection Diagnostics (4 Live Cards) */}
      <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#1F2937] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F9FAFB]">Connection Diagnostics</h2>
            <p className="mt-0.5 text-xs text-[#9CA3AF] tabular-nums">
              {diag?.checkedAt
                ? `Last checked ${formatDateTime(diag.checkedAt)}`
                : 'Probing backend services via /api proxy...'}
            </p>
          </div>
          <button
            type="button"
            disabled={diagLoading}
            onClick={() => void runDiagnostics()}
            className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-[#374151] bg-[#1F2937] px-3.5 text-xs font-medium text-[#F9FAFB] hover:bg-[#374151] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${diagLoading ? 'animate-spin' : ''}`} />
            <span>Re-run Diagnostics</span>
          </button>
        </div>

        {diagError && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#7F1D1D] bg-[#450A0A] px-3.5 py-2.5 text-xs text-[#FCA5A5]">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
            <span>{diagError}</span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <DiagCard
            title="PostgreSQL Database"
            subtitle="app_users"
            icon={Database}
            probe={diag?.db || null}
            loading={diagLoading}
          />
          <DiagCard
            title="Supabase Storage"
            subtitle="app-files"
            icon={HardDrive}
            probe={diag?.storage || null}
            loading={diagLoading}
          />
          <DiagCard
            title="Realtime Sync Engine"
            subtitle="live-sync"
            icon={Activity}
            probe={diag?.realtime || null}
            loading={diagLoading}
          />
          <DriveBackupDiagCard
            status={backupStatus}
            latencyMs={backupLatencyMs}
            loading={backupLoading}
            error={backupError}
          />
        </div>
      </section>

      {/* 2. WhatsApp-Style Google Drive Backup & Restore Card (URL-Free) */}
      <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
        <div className="flex flex-col gap-4 border-b border-[#1F2937] pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#10B981]/15 text-[#10B981]">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#F9FAFB]">Google Drive Backup</h2>
              <p className="mt-1 text-xs text-[#9CA3AF]">
                Automated URL-free daily snapshots saved to Google Drive via Apps Script (retains the last 3 backups).
              </p>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs tabular-nums">
                <span className="text-[#9CA3AF]">
                  Last Backup:{' '}
                  <strong className="font-semibold text-[#F9FAFB]">
                    {backupStatus?.last_backup_at
                      ? formatDateTime(backupStatus.last_backup_at)
                      : 'Awaiting first trigger'}
                  </strong>
                </span>
                <span className="text-[#9CA3AF]">
                  File Size:{' '}
                  <strong className="font-semibold text-[#F9FAFB]">
                    {formatBackupSize(backupStatus?.last_backup_size)}
                  </strong>
                </span>
                <span className="text-[#9CA3AF]">
                  Status:{' '}
                  <strong
                    className={`font-semibold ${
                      backupStatus?.last_backup_at ? 'text-[#10B981]' : 'text-[#F59E0B]'
                    }`}
                  >
                    {backupStatus?.last_backup_at
                      ? 'Active / Synced'
                      : 'Ready — Awaiting First Trigger'}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Last 3 Saved Backups List (read from system_settings.backup_history) */}
        <div className="mt-5">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#9CA3AF]">
              Last 3 Saved Backups
            </h3>
            <span className="text-xs text-[#6B7280] tabular-nums">{history.length} / 3</span>
          </div>

          {backupLoading ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#1F2937] bg-[#0B0F19] px-4 py-4 text-xs text-[#9CA3AF]">
              <Loader2 className="h-4 w-4 animate-spin text-[#10B981]" />
              <span>Loading backup history...</span>
            </div>
          ) : history.length === 0 ? (
            <div className="rounded-lg border border-[#1F2937] bg-[#0B0F19] px-4 py-4 text-xs text-[#9CA3AF]">
              No backup snapshots recorded yet. Run <code className="font-mono text-[#F9FAFB]">setupDailyTrigger</code> or{' '}
              <code className="font-mono text-[#F9FAFB]">runBackupNow</code> inside Google Apps Script, then click{' '}
              <strong className="text-[#F9FAFB]">Refresh Backup Status</strong>.
            </div>
          ) : (
            <div className="divide-y divide-[#1F2937] overflow-hidden rounded-lg border border-[#1F2937] bg-[#0B0F19]">
              {history.map((entry, idx) => (
                <div
                  key={entry.id || `${entry.name}-${idx}`}
                  className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FileJson className="h-4 w-4 shrink-0 text-[#10B981]" />
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-medium text-[#F9FAFB]">
                        {entry.name}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF] tabular-nums">
                        {formatDateTime(entry.createdAt)}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-[#9CA3AF] tabular-nums sm:pl-4">
                    {formatBackupSize(entry.size, entry.bytes)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <input
          ref={restoreInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleRestoreFileChange}
          className="hidden"
        />

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={backupLoading}
            onClick={() => void loadBackupStatus(true)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-sm font-semibold text-white hover:bg-[#059669] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${backupLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Backup Status</span>
          </button>

          <button
            type="button"
            disabled={!currentUser.is_admin || restoring}
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#374151] bg-[#1F2937] px-4 py-2 text-sm font-medium text-[#F9FAFB] hover:bg-[#374151] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {restoring ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#10B981]" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>{restoring ? 'Restoring...' : 'Restore from Backup File (.json)'}</span>
          </button>
        </div>

        {/* Helpful Apps Script Direct Restore Note */}
        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#1F2937] bg-[#0B0F19] px-3.5 py-2.5 text-xs text-[#9CA3AF]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
          <p>
            You can upload any downloaded <code className="font-mono text-[#F9FAFB]">.json</code> backup file from Google Drive above, or click{' '}
            <strong className="text-[#F9FAFB]">Run → restoreLatestBackup</strong> directly inside Google Apps Script to restore the newest snapshot automatically.
          </p>
        </div>

        {/* Collapsible Google Apps Script Setup Board (URL-Free) */}
        <div className="mt-5 overflow-hidden rounded-xl border border-[#1F2937] bg-[#0B0F19]">
          <button
            type="button"
            onClick={() => setSetupOpen((p) => !p)}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-[#F9FAFB] hover:bg-[#111827]"
          >
            <span>Google Apps Script Setup Board</span>
            {setupOpen ? (
              <ChevronUp className="h-4 w-4 text-[#9CA3AF]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#9CA3AF]" />
            )}
          </button>

          {setupOpen && (
            <div className="space-y-4 border-t border-[#1F2937] p-4">
              <p className="text-xs text-[#9CA3AF]">
                No Web App URL or deployment required. Paste this script into{' '}
                <strong className="text-[#F9FAFB]">script.google.com</strong>, set{' '}
                <code className="font-mono text-[#F9FAFB]">SUPABASE_URL</code> and{' '}
                <code className="font-mono text-[#F9FAFB]">SUPABASE_ANON_KEY</code> in Project Settings → Script Properties, then run{' '}
                <code className="font-mono text-[#10B981]">setupDailyTrigger</code> once.
              </p>

              <div className="overflow-hidden rounded-lg border border-[#1F2937] bg-[#070A12]">
                <div className="flex items-center justify-between border-b border-[#1F2937] bg-[#111827] px-3.5 py-2">
                  <span className="font-mono text-[11px] text-[#9CA3AF]">
                    DailyDriveBackup.gs
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyScript()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#374151] bg-[#1F2937] px-2.5 py-1 text-xs font-medium text-[#F9FAFB] hover:bg-[#374151]"
                  >
                    {copiedScript ? (
                      <Check className="h-3.5 w-3.5 text-[#10B981]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedScript ? 'Copied' : 'Copy Script'}</span>
                  </button>
                </div>
                <pre className="max-h-80 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-[#D1D5DB]">
                  {GOOGLE_APPS_SCRIPT_CODE}
                </pre>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. Notifications Preferences Card */}
      <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
        <div className="flex items-center gap-3 border-b border-[#1F2937] pb-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#1F2937] bg-[#0B0F19] text-[#10B981]">
            <Bell className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#F9FAFB]">Notifications</h2>
            <p className="text-xs text-[#9CA3AF]">
              Customize in-app sounds and toast alerts for workspace activity.
            </p>
          </div>
        </div>

        <div className="mt-4 divide-y divide-[#1F2937]">
          {(
            [
              {
                key: 'soundEnabled',
                label: 'In-App Notification Sound',
                desc: 'Play a subtle chime when alerts arrive.',
              },
              {
                key: 'chatAlerts',
                label: 'New Chat Messages',
                desc: 'Show toast alerts for incoming direct and group messages.',
              },
              {
                key: 'permissionAlerts',
                label: 'Folder Permission Requests',
                desc: 'Notify when someone requests edit access to your folders.',
              },
              {
                key: 'projectAlerts',
                label: 'Project Invites & Shares',
                desc: 'Notify when a collaborative project is shared with you.',
              },
            ] as const
          ).map((row) => (
            <div key={row.key} className="flex items-center justify-between gap-4 py-3.5">
              <div>
                <p className="text-sm font-medium text-[#F9FAFB]">{row.label}</p>
                <p className="text-xs text-[#9CA3AF]">{row.desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notifPrefs[row.key]}
                onClick={() =>
                  onUpdateNotifPrefs({ ...notifPrefs, [row.key]: !notifPrefs[row.key] })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  notifPrefs[row.key] ? 'bg-[#10B981]' : 'bg-[#374151]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    notifPrefs[row.key] ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
