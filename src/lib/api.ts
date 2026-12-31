import type { AppItem, AppUser, DiagnosticsResponse, SystemSettings } from '../types';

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
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export const api = {
  getHealth: () => request<DiagnosticsResponse>('/api/health'),

  getSettings: () => request<SystemSettings>('/api/settings'),

  updateSettings: (patch: Partial<Pick<SystemSettings, 'allow_login' | 'allow_register'>>) =>
    request<SystemSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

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

  getUsers: () => request<{ users: AppUser[] }>('/api/users'),

  addMember: (payload: { username: string; password: string; avatar_url?: string }) =>
    request<{ user: AppUser }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMember: (
    id: string,
    patch: Partial<Pick<AppUser, 'is_blocked' | 'is_online' | 'avatar_url'>>
  ) =>
    request<{ user: AppUser }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  removeMember: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getItems: () => request<{ items: AppItem[] }>('/api/items'),

  uploadItem: async (payload: { title: string; description: string; file: File }) => {
    const fileBase64 = await fileToBase64(payload.file);
    return request<{ item: AppItem }>('/api/items', {
      method: 'POST',
      body: JSON.stringify({
        title: payload.title,
        description: payload.description,
        fileBase64,
        fileName: payload.file.name,
        mimeType: payload.file.type || 'application/octet-stream',
      }),
    });
  },

  deleteItem: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
