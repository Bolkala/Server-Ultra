export type NavTab = 'home' | 'files' | 'chat' | 'project' | 'setting';

export interface AppUser {
  id: string;
  username: string;
  avatar_url: string | null;
  theme_preference: string;
  is_online: boolean;
  is_admin: boolean;
  is_blocked: boolean;
  created_at: string;
}

export interface AppItem {
  id: string;
  title: string;
  description: string;
  file_url: string;
  file_name: string;
  created_by: string;
  created_at: string;
}

export interface SystemSettings {
  id: number;
  allow_login: boolean;
  allow_register: boolean;
}

export interface DiagnosticProbeResult {
  ok: boolean;
  latencyMs: number;
  status: number;
  error?: string;
}

export interface DiagnosticsResponse {
  configured: boolean;
  checkedAt: string;
  db: DiagnosticProbeResult;
  storage: DiagnosticProbeResult;
}

export const AVATAR_PRESETS = [
  { name: 'Emerald', hex: '#10B981' },
  { name: 'Ocean Blue', hex: '#0284C7' },
  { name: 'Purple', hex: '#7C3AED' },
  { name: 'Amber', hex: '#D97706' },
  { name: 'Crimson', hex: '#E11D48' },
  { name: 'Slate', hex: '#475569' },
] as const;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
