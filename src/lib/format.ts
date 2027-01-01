import type { NotificationPrefs } from '../types';

export function getInitials(name: string): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Unknown date';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatBackupSize(
  size: number | string | null | undefined,
  bytes?: number | null
): string {
  if (typeof size === 'string' && size.trim().length > 0) return size.trim();
  if (typeof size === 'number' && size > 0) return formatFileSize(size);
  if (typeof bytes === 'number' && bytes > 0) return formatFileSize(bytes);
  return '—';
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isImageFile(fileName: string, fileUrl = '', mimeType = ''): boolean {
  if (mimeType.toLowerCase().startsWith('image/')) return true;
  const target = `${fileName} ${fileUrl}`.toLowerCase().split('?')[0];
  return /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/.test(target);
}

export function isPdfFile(fileName: string, fileUrl = '', mimeType = ''): boolean {
  if (mimeType.toLowerCase() === 'application/pdf') return true;
  const target = `${fileName} ${fileUrl}`.toLowerCase().split('?')[0];
  return /\.pdf$/.test(target);
}

export function isVideoFile(fileName: string, fileUrl = '', mimeType = ''): boolean {
  if (mimeType.toLowerCase().startsWith('video/')) return true;
  const target = `${fileName} ${fileUrl}`.toLowerCase().split('?')[0];
  return /\.(mp4|webm|mov|m4v|ogv)$/.test(target);
}

export function isAudioFile(fileName: string, fileUrl = '', mimeType = ''): boolean {
  if (mimeType.toLowerCase().startsWith('audio/')) return true;
  const target = `${fileName} ${fileUrl}`.toLowerCase().split('?')[0];
  return /\.(mp3|wav|ogg|m4a|flac|aac)$/.test(target);
}

export function isTextFile(fileName: string, fileUrl = '', mimeType = ''): boolean {
  const m = mimeType.toLowerCase();
  if (
    m.startsWith('text/') ||
    m === 'application/json' ||
    m === 'application/javascript' ||
    m === 'application/xml'
  ) {
    return true;
  }
  const target = `${fileName} ${fileUrl}`.toLowerCase().split('?')[0];
  return /\.(txt|md|json|csv|xml|log|js|ts|tsx|jsx|css|html|sql|yml|yaml|env|py|java|c|cpp|go|rs)$/.test(
    target
  );
}

export function displayFileName(storedName: string): string {
  return String(storedName || '').replace(/^\d+_/, '');
}

const SESSION_KEY = 'pls_user_session';
const NOTIF_KEY = 'pls_notification_prefs_v2';
const AUTO_BACKUP_DAY_KEY = 'pls_last_auto_backup_day';

export const SESSION_MAX_MS = 10 * 60 * 1000;
export const SESSION_MAX_SECONDS = 10 * 60;

export function formatElapsedMMSS(totalSeconds: number): string {
  const clamped = Math.max(0, Math.min(SESSION_MAX_SECONDS, Math.floor(totalSeconds)));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRemainingMMSS(elapsedSeconds: number): string {
  const remaining = Math.max(0, SESSION_MAX_SECONDS - Math.floor(elapsedSeconds));
  return formatElapsedMMSS(remaining);
}

export interface StoredSession {
  id: string;
  username: string;
  last_login_at?: string;
}

export function readStoredSession(): StoredSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.id === 'string' && typeof parsed.username === 'string') {
      return {
        id: parsed.id,
        username: parsed.username,
        last_login_at: typeof parsed.last_login_at === 'string' ? parsed.last_login_at : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredSession(session: StoredSession): void {
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export function clearStoredSession(): void {
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

export const DEFAULT_NOTIF_PREFS: NotificationPrefs = {
  soundEnabled: false,
  chatAlerts: true,
  permissionAlerts: true,
  projectAlerts: true,
};

export function readNotifPrefs(): NotificationPrefs {
  try {
    const raw = window.localStorage.getItem(NOTIF_KEY);
    if (!raw) return DEFAULT_NOTIF_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      soundEnabled: parsed.soundEnabled === true,
      chatAlerts: parsed.chatAlerts !== false,
      permissionAlerts: parsed.permissionAlerts !== false,
      projectAlerts: parsed.projectAlerts !== false,
    };
  } catch {
    return DEFAULT_NOTIF_PREFS;
  }
}

export function writeNotifPrefs(prefs: NotificationPrefs): void {
  try {
    window.localStorage.setItem(NOTIF_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function getLastAutoBackupDay(): string | null {
  try {
    return window.localStorage.getItem(AUTO_BACKUP_DAY_KEY);
  } catch {
    return null;
  }
}

export function setLastAutoBackupDay(day: string): void {
  try {
    window.localStorage.setItem(AUTO_BACKUP_DAY_KEY, day);
  } catch {
    // ignore
  }
}

export function playNotificationChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // Audio playback blocked before user gesture
  }
}

export function canUserEditFolder(
  user: { id: string; is_admin?: boolean } | null | undefined,
  folder: {
    id: string;
    owner_id: string;
    folder_type: string;
    parent_id: string | null;
    approved_editors?: string[];
    members?: string[];
  } | null | undefined,
  allFolders: Array<{
    id: string;
    owner_id: string;
    folder_type: string;
    parent_id: string | null;
    approved_editors?: string[];
    members?: string[];
  }>
): boolean {
  if (!user || !folder) return false;
  if (user.is_admin) return true;

  const map = new Map(allFolders.map((f) => [f.id, f]));
  let current: typeof folder | undefined = folder;
  const visited = new Set<string>();
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.owner_id === user.id) return true;
    if (Array.isArray(current.approved_editors) && current.approved_editors.includes(user.id)) {
      return true;
    }
    if (
      current.folder_type === 'project' &&
      Array.isArray(current.members) &&
      current.members.includes(user.id)
    ) {
      return true;
    }
    current = current.parent_id ? map.get(current.parent_id) : undefined;
  }
  return false;
}
