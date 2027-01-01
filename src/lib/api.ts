import type {
  AppFolder,
  AppItem,
  AppUser,
  BackupStatusRow,
  ChatConversation,
  ChatMessage,
  ChatMessageMetadata,
  ConversationType,
  DiagnosticsResponse,
  DriveBackupEntry,
  FolderType,
  MessageType,
  PermissionRequest,
  StagedFile,
  SystemSettings,
} from '../types';

export class ApiError extends Error {
  status: number;
  payload: Record<string, unknown>;

  constructor(message: string, status: number, payload: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ProjectLiveServer',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiError(
      'Network connection interrupted. Please check your connection and try again.',
      0,
      { transient: true }
    );
  }

  let data: Record<string, unknown> = {};
  try {
    const text = await res.text();
    if (text) {
      data = JSON.parse(text) as Record<string, unknown>;
    }
  } catch {
    data = {};
  }

  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error.trim().length > 0
        ? data.error
        : `Request failed with status ${res.status}.`;
    throw new ApiError(message, res.status, data);
  }

  return data as T;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected file.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export const api = {
  // Diagnostics & Settings
  getHealth: () => request<DiagnosticsResponse>('/api/health'),
  realtimePing: () => request<{ ok: boolean; latencyMs: number; timestamp?: string }>('/api/realtime/ping'),
  getSettings: () => request<SystemSettings>('/api/settings'),
  updateSettings: (
    patch: Partial<Pick<SystemSettings, 'allow_login' | 'allow_register'>>
  ) =>
    request<SystemSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  // Avatars & Auth
  uploadAvatar: async (file: File) => {
    const fileBase64 = await fileToBase64(file);
    return request<{ url: string; fileName: string }>('/api/avatars', {
      method: 'POST',
      body: JSON.stringify({
        fileBase64,
        fileName: file.name,
        mimeType: file.type || 'image/png',
      }),
    });
  },
  register: (payload: { username: string; password: string; avatar_url: string }) =>
    request<{ user: AppUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { username: string; password: string }) =>
    request<{ user: AppUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: (id: string) =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  syncSession: (id: string) =>
    request<{ user: AppUser; blocked: boolean }>(`/api/users/session/${encodeURIComponent(id)}`),
  resetSessionTimer: (timestamp: string) =>
    request<{ ok: boolean; last_login_at: string; user?: AppUser }>('/api/users/session/reset', {
      method: 'POST',
      body: JSON.stringify({ last_login_at: timestamp }),
    }),

  // Users
  getUsers: () => request<{ users: AppUser[] }>('/api/users'),
  addMember: (payload: {
    username: string;
    password: string;
    avatar_url?: string;
    is_admin?: boolean;
  }) =>
    request<{ user: AppUser }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMember: (
    id: string,
    patch: Partial<Pick<AppUser, 'is_blocked' | 'is_online' | 'is_admin' | 'avatar_url'>>
  ) =>
    request<{ user: AppUser }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  removeMember: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Folders & Projects
  getFolders: (type?: FolderType) =>
    request<{ folders: AppFolder[] }>(
      type ? `/api/folders?type=${encodeURIComponent(type)}` : '/api/folders'
    ),
  createFolder: (payload: {
    name: string;
    description?: string;
    parent_id?: string | null;
    folder_type?: FolderType;
    owner_id?: string;
    owner_name?: string;
    members?: string[];
  }) =>
    request<{ folder: AppFolder }>('/api/folders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateFolder: (
    id: string,
    patch: Partial<
      Pick<AppFolder, 'name' | 'description' | 'parent_id' | 'approved_editors' | 'members'>
    >
  ) =>
    request<{ folder: AppFolder }>(`/api/folders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteFolder: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/folders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  joinProject: (id: string) =>
    request<{ folder: AppFolder }>(`/api/folders/${encodeURIComponent(id)}/join`, {
      method: 'POST',
    }),
  removeProjectMember: (folderId: string, userId: string) =>
    request<{ folder: AppFolder }>(
      `/api/folders/${encodeURIComponent(folderId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),

  // Storage & Files
  uploadRawFile: async (file: File): Promise<Omit<StagedFile, 'id'>> => {
    const fileBase64 = await fileToBase64(file);
    return request<Omit<StagedFile, 'id'>>('/api/storage/upload', {
      method: 'POST',
      body: JSON.stringify({
        fileBase64,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
      }),
    });
  },
  deleteStorageObject: (fileName: string) =>
    request<{ ok: boolean }>(
      `/api/storage/object?file_name=${encodeURIComponent(fileName)}`,
      { method: 'DELETE' }
    ),
  getItems: (folderId?: string) =>
    request<{ items: AppItem[] }>(
      folderId ? `/api/items?folder_id=${encodeURIComponent(folderId)}` : '/api/items'
    ),
  commitItem: (payload: {
    title: string;
    description?: string;
    folder_id: string | null;
    file_url: string;
    file_name: string;
    file_size?: number;
    mime_type?: string;
    is_draft?: boolean;
  }) =>
    request<{ item: AppItem }>('/api/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadItem: async (payload: {
    title: string;
    description: string;
    file: File;
    folder_id?: string | null;
    is_draft?: boolean;
  }) => {
    const fileBase64 = await fileToBase64(payload.file);
    return request<{ item: AppItem }>('/api/items', {
      method: 'POST',
      body: JSON.stringify({
        title: payload.title,
        description: payload.description,
        folder_id: payload.folder_id ?? null,
        is_draft: payload.is_draft === true,
        fileBase64,
        fileName: payload.file.name,
        mimeType: payload.file.type || 'application/octet-stream',
      }),
    });
  },
  updateItem: (
    id: string,
    patch: Partial<Pick<AppItem, 'title' | 'description' | 'folder_id' | 'is_draft'>>
  ) =>
    request<{ item: AppItem }>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteItem: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Permission Requests
  getPermissionRequests: () =>
    request<{ requests: PermissionRequest[] }>('/api/permission-requests'),
  createPermissionRequest: (folderId: string) =>
    request<{ request: PermissionRequest }>('/api/permission-requests', {
      method: 'POST',
      body: JSON.stringify({ folder_id: folderId }),
    }),
  respondPermissionRequest: (id: string, status: 'approved' | 'declined') =>
    request<{ request: PermissionRequest }>(`/api/permission-requests/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  // Chat Conversations & Messages
  getConversations: () =>
    request<{ conversations: ChatConversation[] }>('/api/conversations'),
  createConversation: (payload: {
    type: ConversationType;
    target_user_id?: string;
    name?: string;
    description?: string;
    require_approval?: boolean;
    members?: string[];
  }) =>
    request<{ conversation: ChatConversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateConversation: (
    id: string,
    patch: Partial<
      Pick<
        ChatConversation,
        'name' | 'description' | 'require_approval' | 'members' | 'admins' | 'pending_members'
      >
    >
  ) =>
    request<{ conversation: ChatConversation }>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteConversation: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  joinGroup: (id: string) =>
    request<{ conversation: ChatConversation; status: 'joined' | 'pending' }>(
      `/api/conversations/${encodeURIComponent(id)}/join`,
      { method: 'POST' }
    ),
  exitGroup: (id: string) =>
    request<{ conversation: ChatConversation }>(
      `/api/conversations/${encodeURIComponent(id)}/exit`,
      { method: 'POST' }
    ),
  setTyping: (id: string, isTyping: boolean) =>
    request<{ ok: boolean; unsupported?: boolean }>(
      `/api/conversations/${encodeURIComponent(id)}/typing`,
      {
        method: 'POST',
        body: JSON.stringify({ is_typing: isTyping }),
      }
    ),
  markConversationRead: (id: string) =>
    request<{ ok: boolean; updated: number }>(
      `/api/conversations/${encodeURIComponent(id)}/read`,
      { method: 'POST' }
    ),

  getMessages: (conversationId?: string) =>
    request<{ messages: ChatMessage[] }>(
      conversationId
        ? `/api/messages?conversation_id=${encodeURIComponent(conversationId)}`
        : '/api/messages'
    ),
  sendMessage: (payload: {
    conversation_id: string;
    message_type?: MessageType;
    content?: string;
    metadata?: ChatMessageMetadata;
  }) =>
    request<{ message: ChatMessage }>('/api/messages', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  messageAction: (
    id: string,
    action: 'delete_for_me' | 'delete_for_everyone' | 'mark_read'
  ) =>
    request<{ message: ChatMessage }>(`/api/messages/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    }),
  deleteMessage: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/messages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // URL-Free Google Drive Backup Status & JSON File Restore (via /api/rest/v1/*)
  getBackupStatus: async (): Promise<BackupStatusRow> => {
    try {
      const rows = await request<Array<Partial<BackupStatusRow>>>(
        '/api/rest/v1/system_settings?id=eq.1&select=last_backup_at,last_backup_size,backup_history'
      );
      const row = Array.isArray(rows) && rows[0] ? rows[0] : {};
      return {
        last_backup_at: typeof row.last_backup_at === 'string' ? row.last_backup_at : null,
        last_backup_size:
          typeof row.last_backup_size === 'string' || typeof row.last_backup_size === 'number'
            ? row.last_backup_size
            : null,
        backup_history: Array.isArray(row.backup_history)
          ? (row.backup_history as DriveBackupEntry[]).slice(0, 3)
          : [],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('backup_history') || msg.includes('column')) {
        const rows = await request<Array<Partial<BackupStatusRow>>>(
          '/api/rest/v1/system_settings?id=eq.1&select=last_backup_at,last_backup_size'
        );
        const row = Array.isArray(rows) && rows[0] ? rows[0] : {};
        return {
          last_backup_at: typeof row.last_backup_at === 'string' ? row.last_backup_at : null,
          last_backup_size:
            typeof row.last_backup_size === 'string' || typeof row.last_backup_size === 'number'
              ? row.last_backup_size
              : null,
          backup_history: [],
        };
      }
      throw err;
    }
  },
  restoreTableViaRest: (table: string, rows: unknown[]) =>
    request<unknown>(`/api/rest/v1/${encodeURIComponent(table)}?on_conflict=id`, {
      method: 'POST',
      headers: {
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(rows),
    }),
  runAdminSql: (queryText: string) =>
    request<{ ok?: boolean; message?: string; error?: string }>(
      '/api/rest/v1/rpc/run_admin_sql',
      {
        method: 'POST',
        body: JSON.stringify({ query_text: queryText }),
      }
    ),
};
