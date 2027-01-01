export type NavTab = 'home' | 'files' | 'chat' | 'project' | 'setting';

export type FolderType = 'user_root' | 'subfolder' | 'project';

export interface AppUser {
  id: string;
  username: string;
  avatar_url: string | null;
  theme_preference: string;
  is_online: boolean;
  is_admin: boolean;
  is_blocked: boolean;
  last_login_at?: string | null;
  created_at: string;
}

export interface AppFolder {
  id: string;
  name: string;
  description?: string | null;
  parent_id: string | null;
  folder_type: FolderType;
  owner_id: string;
  owner_name: string;
  approved_editors: string[];
  members: string[];
  created_at: string;
  updated_at?: string;
}

export interface AppItem {
  id: string;
  title: string;
  description: string;
  file_url: string;
  file_name: string;
  file_size?: number | null;
  file_type?: string | null;
  mime_type?: string | null;
  folder_id?: string | null;
  owner_id?: string | null;
  is_draft?: boolean;
  created_by: string;
  created_at: string;
}

export interface StagedFile {
  id: string;
  file_url: string;
  file_name: string;
  original_name: string;
  file_size: number;
  mime_type: string;
}

export interface PermissionRequest {
  id: string;
  folder_id: string;
  folder_name: string;
  folder_type: FolderType;
  requester_id: string;
  requester_name: string;
  owner_id: string;
  status: 'pending' | 'approved' | 'declined';
  created_at: string;
}

export type ConversationType = 'dm' | 'private_group' | 'public_group';

export interface ChatConversation {
  id: string;
  type: ConversationType;
  name: string;
  description?: string | null;
  avatar_url?: string | null;
  require_approval: boolean;
  created_by: string;
  members: string[];
  admins: string[];
  pending_members: string[];
  typing_users?: Record<string, string | { name?: string; at?: string }> | null;
  created_at: string;
  updated_at: string;
}

export type MessageType = 'text' | 'file' | 'project' | 'permission_request';

export interface ChatMessageMetadata {
  // File card
  file_id?: string;
  file_url?: string;
  file_name?: string;
  file_title?: string;
  file_size?: number;
  mime_type?: string;
  caption?: string;
  // Project card
  project_id?: string;
  project_name?: string;
  project_description?: string;
  project_owner_name?: string;
  // Permission request card
  request_id?: string;
  folder_id?: string;
  folder_name?: string;
  folder_type?: FolderType;
  requester_id?: string;
  requester_name?: string;
  owner_id?: string;
  status?: 'pending' | 'approved' | 'declined';
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  sender_avatar?: string | null;
  message_type: MessageType;
  content: string;
  metadata?: ChatMessageMetadata;
  deleted_for: string[];
  deleted_for_everyone: boolean;
  read_by: string[];
  created_at: string;
  client_status?: 'sending' | 'delivered';
}

export interface DriveBackupEntry {
  id?: string;
  name: string;
  createdAt: string;
  size: number | string;
  bytes?: number;
}

export interface BackupStatusRow {
  last_backup_at: string | null;
  last_backup_size: number | string | null;
  backup_history: DriveBackupEntry[];
}

export interface SystemSettings {
  id: number;
  allow_login: boolean;
  allow_register: boolean;
  last_backup_at?: string | null;
  last_backup_size?: number | string | null;
  backup_history?: DriveBackupEntry[];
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
  realtime: DiagnosticProbeResult;
  driveBackup: DiagnosticProbeResult;
}

export interface NotificationPrefs {
  soundEnabled: boolean;
  chatAlerts: boolean;
  permissionAlerts: boolean;
  projectAlerts: boolean;
}

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  tone: 'success' | 'error' | 'info' | 'warning';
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
