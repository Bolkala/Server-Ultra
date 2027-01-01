import crypto from 'node:crypto';

const STORAGE_BUCKET = 'app-files';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15 MB for base64 payloads
const SAFE_USER_FIELDS =
  'id,username,avatar_url,theme_preference,is_online,is_admin,is_blocked,created_at';
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRESET_COLOR_REGEX = /^color:#(10B981|0284C7|7C3AED|D97706|E11D48|475569)$/i;
const SESSION_COOKIE_NAME = 'pls_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 365;
const FALLBACK_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'text/html',
  'text/javascript',
  'text/css',
  'application/json',
  'application/xml',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/octet-stream',
]);

const ALLOWED_AVATAR_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);

function normalizeSupabaseUrl(rawValue) {
  return String(rawValue || '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(rest|storage|auth|graphql|functions|realtime)\/v1$/i, '')
    .replace(/\/+$/, '');
}

function buildSupabaseUrl(supabaseUrl, relativePath) {
  const cleanBase = normalizeSupabaseUrl(supabaseUrl);
  const cleanPath = String(relativePath || '/').startsWith('/')
    ? String(relativePath || '/')
    : `/${String(relativePath || '/')}`;
  return `${cleanBase}${cleanPath}`;
}

function getEnvConfig() {
  const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL || '');
  const supabaseKey = (process.env.SUPABASE_ANON_KEY || '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
  const signingSecret =
    (process.env.SESSION_SECRET || '').trim() ||
    supabaseKey ||
    FALLBACK_SIGNING_SECRET;
  return { supabaseUrl, supabaseKey, signingSecret };
}

function buildSupabaseHeaders(supabaseKey, extra = {}) {
  const headers = {
    apikey: supabaseKey,
    ...extra,
  };
  if (supabaseKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${supabaseKey}`;
  }
  return headers;
}

const RESTORE_ALLOWED_TABLES = new Set([
  'app_users',
  'app_folders',
  'app_items',
  'chat_conversations',
  'chat_messages',
  'permission_requests',
  'system_settings',
]);

function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plainPassword, storedPassword) {
  if (typeof storedPassword !== 'string' || typeof plainPassword !== 'string') {
    return false;
  }
  if (storedPassword.startsWith('scrypt$')) {
    const parts = storedPassword.split('$');
    if (parts.length !== 3) return false;
    const [, salt, storedHash] = parts;
    try {
      const derived = crypto.scryptSync(plainPassword, salt, 64);
      const expected = Buffer.from(storedHash, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  const a = crypto.createHash('sha256').update(plainPassword).digest();
  const b = crypto.createHash('sha256').update(storedPassword).digest();
  return crypto.timingSafeEqual(a, b);
}

function createSessionToken(userId, signingSecret) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `${userId}.${exp}`;
  const sig = crypto
    .createHmac('sha256', signingSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token, signingSecret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userId, expStr, sig] = parts;
  if (!UUID_REGEX.test(userId)) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return null;
  const expectedSig = crypto
    .createHmac('sha256', signingSecret)
    .update(`${userId}.${expStr}`)
    .digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return userId;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function buildSessionCookie(token, isHttps) {
  if (!token) {
    return isHttps
      ? `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
      : `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  }
  return isHttps
    ? `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_TTL_SECONDS}`
    : `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

function isRequestHttps(headers) {
  const proto = String(headers['x-forwarded-proto'] || headers['X-Forwarded-Proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  const origin = String(headers.origin || headers.Origin || '').toLowerCase();
  return origin.startsWith('https://');
}

function isSameOriginOrCustomHeader(headers) {
  const xrw = String(headers['x-requested-with'] || headers['X-Requested-With'] || '');
  if (xrw === 'ProjectLiveServer') return true;
  const origin = headers.origin || headers.Origin;
  const host = headers['x-forwarded-host'] || headers['X-Forwarded-Host'] || headers.host || headers.Host;
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function sanitizeFilename(name) {
  const base = String(name || 'file')
    .replace(/[/\\]/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 120);
  return base || 'file';
}

function validateAvatarUrl(avatarUrl, supabaseUrl) {
  if (!avatarUrl || typeof avatarUrl !== 'string') return 'color:#10B981';
  const trimmed = avatarUrl.trim();
  if (PRESET_COLOR_REGEX.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return 'color:#10B981';
    if (supabaseUrl && parsed.host !== new URL(supabaseUrl).host) return 'color:#10B981';
    return trimmed;
  } catch {
    return 'color:#10B981';
  }
}

function stripPassword(user) {
  if (!user || typeof user !== 'object') return null;
  const { password: _removed, ...safe } = user;
  return safe;
}

function toStringArray(val) {
  if (!Array.isArray(val)) return [];
  return [...new Set(val.filter((x) => typeof x === 'string' && x.length > 0))];
}

function extractStoragePathFromUrl(fileUrl, supabaseUrl) {
  if (!fileUrl || typeof fileUrl !== 'string') return null;
  const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const idx = fileUrl.indexOf(marker);
  if (idx === -1) return null;
  try {
    if (supabaseUrl && new URL(fileUrl).host !== new URL(supabaseUrl).host) return null;
  } catch {
    return null;
  }
  const rawPath = decodeURIComponent(fileUrl.slice(idx + marker.length).split('?')[0]);
  if (!rawPath || rawPath.includes('..') || rawPath.startsWith('/')) return null;
  return rawPath;
}

function jsonResponse(statusCode, payload, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
  };
}

async function readSupabaseError(res, fallback) {
  try {
    const text = await res.text();
    if (!text) return fallback;
    try {
      const parsed = JSON.parse(text);
      return parsed.message || parsed.error || parsed.hint || fallback;
    } catch {
      return text.slice(0, 300);
    }
  } catch {
    return fallback;
  }
}

async function sbFetch(env, relativePath, init = {}) {
  const { headers: extraHeaders, ...rest } = init;
  return fetch(buildSupabaseUrl(env.supabaseUrl, relativePath), {
    ...rest,
    headers: buildSupabaseHeaders(env.supabaseKey, extraHeaders || {}),
  });
}

async function getAuthenticatedUser(headers, env) {
  const cookieHeader = headers.cookie || headers.Cookie || '';
  const cookies = parseCookies(cookieHeader);
  const token = cookies[SESSION_COOKIE_NAME];
  const userId = verifySessionToken(token, env.signingSecret);
  if (!userId) return null;
  const res = await sbFetch(
    env,
    `/rest/v1/app_users?id=eq.${encodeURIComponent(userId)}&select=${SAFE_USER_FIELDS}&limit=1`
  );
  if (!res.ok) return null;
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const user = rows[0];
  if (user.is_blocked) return null;
  return user;
}

async function fetchSystemSettings(env) {
  const res = await sbFetch(env, '/rest/v1/system_settings?id=eq.1&select=*&limit=1');
  if (!res.ok) {
    throw new Error(await readSupabaseError(res, 'Failed to load system settings.'));
  }
  const rows = await res.json();
  const row = Array.isArray(rows) && rows[0] ? rows[0] : {};
  return {
    id: 1,
    allow_login: row.allow_login !== false,
    allow_register: row.allow_register !== false,
    last_backup_at: typeof row.last_backup_at === 'string' ? row.last_backup_at : null,
    last_backup_size:
      typeof row.last_backup_size === 'string' || typeof row.last_backup_size === 'number'
        ? row.last_backup_size
        : null,
    backup_history: Array.isArray(row.backup_history) ? row.backup_history.slice(0, 3) : [],
  };
}

function normalizeItemRow(row) {
  if (!row || typeof row !== 'object') return row;
  return {
    ...row,
    mime_type: row.mime_type || row.file_type || null,
    ...(typeof row.is_draft === 'boolean' ? { is_draft: row.is_draft } : {}),
  };
}

function isMissingColumnError(errText) {
  const lower = String(errText || '').toLowerCase();
  return (
    (lower.includes('column') && lower.includes('does not exist')) ||
    (lower.includes('could not find the') && lower.includes('column') && lower.includes('schema cache'))
  );
}

async function ensureUserRootFolder(env, user) {
  if (!user || !user.id || !user.username) return null;
  const checkRes = await sbFetch(
    env,
    `/rest/v1/app_folders?owner_id=eq.${encodeURIComponent(user.id)}&folder_type=eq.user_root&limit=1`
  );
  if (!checkRes.ok) return null;
  const existing = await checkRes.json();
  if (Array.isArray(existing) && existing[0]) return existing[0];

  const createRes = await sbFetch(env, '/rest/v1/app_folders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      name: user.username,
      description: `${user.username}'s personal root folder`,
      parent_id: null,
      folder_type: 'user_root',
      owner_id: user.id,
      owner_name: user.username,
      approved_editors: [],
      members: [user.id],
    }),
  });
  if (!createRes.ok) return null;
  const rows = await createRes.json();
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function fetchFolderById(env, folderId) {
  if (!UUID_REGEX.test(folderId)) return null;
  const res = await sbFetch(
    env,
    `/rest/v1/app_folders?id=eq.${encodeURIComponent(folderId)}&select=*&limit=1`
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

function canEditFolder(user, folder) {
  if (!user || !folder) return false;
  if (user.is_admin === true) return true;
  if (folder.owner_id === user.id) return true;
  if (toStringArray(folder.approved_editors).includes(user.id)) return true;
  if (folder.folder_type === 'project' && toStringArray(folder.members).includes(user.id)) return true;
  return false;
}

async function canEditFolderWithAncestors(env, user, folder) {
  let current = folder;
  const visited = new Set();
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (canEditFolder(user, current)) return true;
    if (!current.parent_id) break;
    current = await fetchFolderById(env, current.parent_id);
  }
  return false;
}

async function findOrCreateDmConversation(env, userA, userB) {
  const res = await sbFetch(
    env,
    `/rest/v1/chat_conversations?type=eq.dm&select=*`
  );
  if (!res.ok) {
    throw new Error(await readSupabaseError(res, 'Failed to check direct conversations.'));
  }
  const convs = await res.json();
  if (Array.isArray(convs)) {
    const existing = convs.find((c) => {
      const m = toStringArray(c.members);
      return m.includes(userA.id) && m.includes(userB.id);
    });
    if (existing) return existing;
  }

  const createRes = await sbFetch(env, '/rest/v1/chat_conversations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      type: 'dm',
      name: `${userA.username} & ${userB.username}`,
      description: '',
      require_approval: false,
      created_by: userA.id,
      members: [userA.id, userB.id],
      admins: [userA.id, userB.id],
      pending_members: [],
    }),
  });
  if (!createRes.ok) {
    throw new Error(await readSupabaseError(createRes, 'Failed to create direct chat.'));
  }
  const rows = await createRes.json();
  return Array.isArray(rows) ? rows[0] : rows;
}

function normalizePath(rawPath) {
  const pathOnly = String(rawPath || '/').split('?')[0];
  let p = pathOnly.replace(/^\/(\.netlify\/functions\/api|api)(?=\/|$)/, '');
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/+$/, '');
  return p || '/';
}

function parseQuery(rawQuery) {
  const params = new URLSearchParams(rawQuery || '');
  return params;
}

async function handleApiRequest({ method, path, rawQuery, headers, bodyText }) {
  const env = getEnvConfig();
  const route = normalizePath(path);
  const query = parseQuery(rawQuery);
  const https = isRequestHttps(headers);

  if (method === 'OPTIONS') {
    return jsonResponse(204, {});
  }

  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
    if (!isSameOriginOrCustomHeader(headers)) {
      return jsonResponse(403, { error: 'Forbidden request origin.' });
    }
  }

  if (bodyText && Buffer.byteLength(bodyText, 'utf8') > MAX_BODY_BYTES) {
    return jsonResponse(413, { error: 'Upload payload exceeds the 10 MB file size limit.' });
  }

  let body = {};
  if (bodyText && bodyText.trim().length > 0) {
    try {
      body = JSON.parse(bodyText);
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        return jsonResponse(400, { error: 'Invalid JSON payload.' });
      }
    } catch {
      return jsonResponse(400, { error: 'Malformed JSON request body.' });
    }
  }

  // -----------------------------------------------------------------------
  // Live Realtime Heartbeat / Ping
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/realtime/ping') {
    if (!env.supabaseUrl || !env.supabaseKey) {
      return jsonResponse(200, { ok: false, latencyMs: 0, error: 'Missing server credentials.' });
    }
    const start = Date.now();
    try {
      const r = await sbFetch(env, '/rest/v1/app_users?select=id&limit=1');
      const latencyMs = Date.now() - start;
      if (!r.ok) {
        return jsonResponse(200, {
          ok: false,
          latencyMs,
          status: r.status,
          error: await readSupabaseError(r, `HTTP ${r.status} checking realtime sync`),
        });
      }
      return jsonResponse(200, {
        ok: true,
        latencyMs,
        status: r.status,
        timestamp: new Date().toISOString(),
        mode: 'live-proxy-sync',
      });
    } catch (err) {
      return jsonResponse(200, {
        ok: false,
        latencyMs: Date.now() - start,
        status: 0,
        error: err instanceof Error ? err.message : 'Realtime sync check failed.',
      });
    }
  }

  // -----------------------------------------------------------------------
  // Health & 4-Card Connection Diagnostics
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/health') {
    if (!env.supabaseUrl || !env.supabaseKey) {
      const missing = {
        ok: false,
        latencyMs: 0,
        status: 503,
        error: 'SUPABASE_URL or SUPABASE_ANON_KEY is not set in the server environment.',
      };
      return jsonResponse(200, {
        configured: false,
        checkedAt: new Date().toISOString(),
        db: missing,
        storage: missing,
        realtime: missing,
        driveBackup: {
          ok: false,
          latencyMs: 0,
          status: 503,
          error: 'SUPABASE_URL or SUPABASE_ANON_KEY is not set in the server environment.',
        },
      });
    }

    const dbCheck = async () => {
      const start = Date.now();
      try {
        const res = await sbFetch(env, '/rest/v1/app_users?select=id&limit=1');
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          return {
            ok: false,
            latencyMs,
            status: res.status,
            error: await readSupabaseError(res, `HTTP ${res.status} querying app_users`),
          };
        }
        return { ok: true, latencyMs, status: res.status };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          status: 0,
          error: err instanceof Error ? err.message : 'Unable to reach Supabase PostgreSQL.',
        };
      }
    };

    const storageCheck = async () => {
      const start = Date.now();
      try {
        const res = await sbFetch(env, `/storage/v1/object/list/${STORAGE_BUCKET}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ limit: 1, offset: 0, prefix: '' }),
        });
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          return {
            ok: false,
            latencyMs,
            status: res.status,
            error: await readSupabaseError(
              res,
              `HTTP ${res.status} accessing bucket "${STORAGE_BUCKET}"`
            ),
          };
        }
        return { ok: true, latencyMs, status: res.status };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          status: 0,
          error: err instanceof Error ? err.message : 'Unable to reach Supabase Storage.',
        };
      }
    };

    const realtimeCheck = async () => {
      const start = Date.now();
      try {
        const wsCheckRes = await sbFetch(env, '/rest/v1/app_folders?select=id&limit=1');
        const latencyMs = Date.now() - start;
        if (!wsCheckRes.ok) {
          // Fall back to app_users check if app_folders table is not yet created
          const fallbackRes = await sbFetch(env, '/rest/v1/app_users?select=id&limit=1');
          const fbLatency = Date.now() - start;
          if (!fallbackRes.ok) {
            return {
              ok: false,
              latencyMs: fbLatency,
              status: fallbackRes.status,
              error: await readSupabaseError(fallbackRes, 'Realtime sync engine unreachable.'),
            };
          }
          return {
            ok: true,
            latencyMs: fbLatency,
            status: fallbackRes.status,
          };
        }
        return { ok: true, latencyMs, status: wsCheckRes.status };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          status: 0,
          error: err instanceof Error ? err.message : 'Realtime sync check failed.',
        };
      }
    };

    const driveBackupCheck = async () => {
      const start = Date.now();
      try {
        let res = await sbFetch(
          env,
          '/rest/v1/system_settings?id=eq.1&select=last_backup_at,last_backup_size,backup_history'
        );
        if (!res.ok) {
          res = await sbFetch(
            env,
            '/rest/v1/system_settings?id=eq.1&select=last_backup_at,last_backup_size'
          );
        }
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          return {
            ok: false,
            latencyMs,
            status: res.status,
            error: await readSupabaseError(res, 'Could not read backup sync status from system_settings.'),
          };
        }
        const rows = await res.json();
        const row = Array.isArray(rows) && rows[0] ? rows[0] : {};
        const lastBackupAt = typeof row.last_backup_at === 'string' ? row.last_backup_at : null;
        if (lastBackupAt) {
          return {
            ok: true,
            latencyMs,
            status: res.status,
          };
        }
        return {
          ok: false,
          latencyMs,
          status: 200,
          error: 'Ready — Awaiting First Trigger',
        };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          status: 0,
          error: err instanceof Error ? err.message : 'Unable to check backup sync status.',
        };
      }
    };

    const [db, storage, realtime, driveBackup] = await Promise.all([
      dbCheck(),
      storageCheck(),
      realtimeCheck(),
      driveBackupCheck(),
    ]);
    return jsonResponse(200, {
      configured: true,
      checkedAt: new Date().toISOString(),
      db,
      storage,
      realtime,
      driveBackup,
    });
  }

  if (!env.supabaseUrl || !env.supabaseKey) {
    return jsonResponse(503, {
      error: 'Backend connection is not configured. Missing server credentials.',
    });
  }

  // -----------------------------------------------------------------------
  // System Settings
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/settings') {
    try {
      const settings = await fetchSystemSettings(env);
      return jsonResponse(200, settings);
    } catch (err) {
      return jsonResponse(502, {
        error: err instanceof Error ? err.message : 'Could not fetch system settings.',
      });
    }
  }

  if (method === 'PATCH' && route === '/settings') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller || !caller.is_admin) {
      return jsonResponse(403, { error: 'Admin privileges required.' });
    }
    const patch = { id: 1 };
    if (typeof body.allow_login === 'boolean') patch.allow_login = body.allow_login;
    if (typeof body.allow_register === 'boolean') patch.allow_register = body.allow_register;

    const res = await sbFetch(env, '/rest/v1/system_settings?on_conflict=id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation,resolution=merge-duplicates',
      },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to update system settings.'),
      });
    }
    const updated = await fetchSystemSettings(env);
    return jsonResponse(200, updated);
  }

  // -----------------------------------------------------------------------
  // Avatar Upload
  // -----------------------------------------------------------------------
  if (method === 'POST' && route === '/avatars') {
    const { fileBase64, fileName, mimeType } = body;
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      return jsonResponse(400, { error: 'Image data is required.' });
    }
    const normalizedMime = String(mimeType || 'image/png').toLowerCase();
    if (!ALLOWED_AVATAR_MIMES.has(normalizedMime)) {
      return jsonResponse(400, { error: 'Only PNG, JPEG, GIF, or WebP images are allowed.' });
    }
    const clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
    const buffer = Buffer.from(clean, 'base64');
    if (buffer.length === 0) return jsonResponse(400, { error: 'Uploaded image is empty.' });
    if (buffer.length > MAX_FILE_BYTES) {
      return jsonResponse(413, { error: 'Image must be 10 MB or smaller.' });
    }
    const storedName = `avatars/${Date.now()}_${sanitizeFilename(fileName || 'avatar.png')}`;
    const uploadRes = await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${storedName}`, {
      method: 'POST',
      headers: {
        'Content-Type': normalizedMime,
        'x-upsert': 'false',
      },
      body: buffer,
    });
    if (!uploadRes.ok) {
      return jsonResponse(uploadRes.status, {
        error: await readSupabaseError(uploadRes, 'Failed to upload avatar image.'),
      });
    }
    return jsonResponse(201, {
      url: buildSupabaseUrl(env.supabaseUrl, `/storage/v1/object/public/${STORAGE_BUCKET}/${storedName}`),
      fileName: storedName,
    });
  }

  // -----------------------------------------------------------------------
  // Auth: Register, Login, Logout
  // -----------------------------------------------------------------------
  if (method === 'POST' && route === '/auth/register') {
    let settings;
    try {
      settings = await fetchSystemSettings(env);
    } catch (err) {
      return jsonResponse(502, {
        error: err instanceof Error ? err.message : 'Unable to verify registration availability.',
      });
    }
    if (!settings.allow_register) {
      return jsonResponse(403, { error: 'Registration is currently closed by Admin.' });
    }
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username) return jsonResponse(400, { error: 'Name is required.' });
    if (!password) return jsonResponse(400, { error: 'Password is required.' });

    const nowIso = new Date().toISOString();
    let createRes = await sbFetch(env, '/rest/v1/app_users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        username,
        password: hashPassword(password),
        avatar_url: validateAvatarUrl(body.avatar_url, env.supabaseUrl),
        theme_preference: 'dark',
        is_online: true,
        is_admin: false,
        is_blocked: false,
        last_login_at: nowIso,
      }),
    });

    if (!createRes.ok) {
      const firstErr = await readSupabaseError(createRes, '');
      if (firstErr.toLowerCase().includes('last_login_at')) {
        createRes = await sbFetch(env, '/rest/v1/app_users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify({
            username,
            password: hashPassword(password),
            avatar_url: validateAvatarUrl(body.avatar_url, env.supabaseUrl),
            theme_preference: 'dark',
            is_online: true,
            is_admin: false,
            is_blocked: false,
          }),
        });
      }
    }

    if (!createRes.ok) {
      if (createRes.status === 409) {
        return jsonResponse(409, { error: 'That Name is already registered. Please sign in.' });
      }
      const msg = await readSupabaseError(createRes, 'Could not create account.');
      if (msg.toLowerCase().includes('duplicate') || msg.toLowerCase().includes('unique')) {
        return jsonResponse(409, { error: 'That Name is already registered. Please sign in.' });
      }
      return jsonResponse(createRes.status, { error: msg });
    }

    const createdRows = await createRes.json();
    const rawUser = stripPassword(Array.isArray(createdRows) ? createdRows[0] : createdRows);
    if (!rawUser || !rawUser.id) {
      return jsonResponse(502, { error: 'Account created but no user profile was returned.' });
    }
    const user = { ...rawUser, last_login_at: rawUser.last_login_at || nowIso };

    // Automatically create personal root folder
    await ensureUserRootFolder(env, user).catch(() => {});

    const token = createSessionToken(user.id, env.signingSecret);
    return jsonResponse(201, { user }, { 'Set-Cookie': buildSessionCookie(token, https) });
  }

  if (method === 'POST' && route === '/auth/login') {
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) {
      return jsonResponse(400, { error: 'Please enter both Name and Password.' });
    }

    let lookupRes = await sbFetch(
      env,
      `/rest/v1/app_users?username=eq.${encodeURIComponent(username)}&select=${SAFE_USER_FIELDS},last_login_at,password&limit=1`
    );
    if (!lookupRes.ok) {
      lookupRes = await sbFetch(
        env,
        `/rest/v1/app_users?username=eq.${encodeURIComponent(username)}&select=${SAFE_USER_FIELDS},password&limit=1`
      );
    }
    if (!lookupRes.ok) {
      return jsonResponse(502, {
        error: await readSupabaseError(lookupRes, 'Unable to verify credentials.'),
      });
    }
    const rows = await lookupRes.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return jsonResponse(401, { error: 'Invalid Name or Password.' });
    }
    const candidate = rows[0];
    if (!verifyPassword(password, candidate.password)) {
      return jsonResponse(401, { error: 'Invalid Name or Password.' });
    }
    if (candidate.is_blocked === true) {
      return jsonResponse(403, { error: 'Your account has been blocked by the Admin.' });
    }

    const settings = await fetchSystemSettings(env);
    if (!settings.allow_login && candidate.is_admin !== true) {
      return jsonResponse(403, { error: 'Logins are currently paused by Admin.' });
    }

    // Block duplicate logins when already online and last_login_at is within 10 minutes
    const SESSION_WINDOW_MS = 10 * 60 * 1000;
    const prevLoginMs =
      typeof candidate.last_login_at === 'string'
        ? new Date(candidate.last_login_at).getTime()
        : NaN;
    if (
      candidate.is_online === true &&
      Number.isFinite(prevLoginMs) &&
      Date.now() - prevLoginMs < SESSION_WINDOW_MS
    ) {
      return jsonResponse(409, {
        error:
          'This account is already logged in on another session. Please wait until that session logs out or expires.',
      });
    }

    const nowIso = new Date().toISOString();
    let updateRes = await sbFetch(
      env,
      `/rest/v1/app_users?id=eq.${encodeURIComponent(candidate.id)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({ is_online: true, last_login_at: nowIso }),
      }
    );
    if (!updateRes.ok) {
      const firstErr = await readSupabaseError(updateRes, '');
      if (firstErr.toLowerCase().includes('last_login_at')) {
        updateRes = await sbFetch(
          env,
          `/rest/v1/app_users?id=eq.${encodeURIComponent(candidate.id)}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            },
            body: JSON.stringify({ is_online: true }),
          }
        );
      }
    }
    if (!updateRes.ok) {
      return jsonResponse(502, {
        error: await readSupabaseError(updateRes, 'Signed in, but could not update online status.'),
      });
    }
    const updatedRows = await updateRes.json();
    const rawUpdated = stripPassword(
      Array.isArray(updatedRows) && updatedRows[0] ? updatedRows[0] : { ...candidate, is_online: true }
    );
    const user = { ...rawUpdated, last_login_at: nowIso };
    await ensureUserRootFolder(env, user).catch(() => {});

    const token = createSessionToken(user.id, env.signingSecret);
    return jsonResponse(200, { user }, { 'Set-Cookie': buildSessionCookie(token, https) });
  }

  if (method === 'POST' && route === '/auth/logout') {
    const caller = await getAuthenticatedUser(headers, env);
    if (caller && caller.id) {
      await sbFetch(env, `/rest/v1/app_users?id=eq.${encodeURIComponent(caller.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_online: false }),
      }).catch(() => {});
    }
    return jsonResponse(200, { ok: true }, { 'Set-Cookie': buildSessionCookie('', https) });
  }

  // -----------------------------------------------------------------------
  // Session Timer Reset (updates last_login_at to now)
  // -----------------------------------------------------------------------
  if (method === 'POST' && route === '/users/session/reset') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller || !caller.id) {
      return jsonResponse(401, { error: 'Please sign in first.' });
    }
    const nowIso = new Date().toISOString();
    let res = await sbFetch(
      env,
      `/rest/v1/app_users?id=eq.${encodeURIComponent(caller.id)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({ is_online: true, last_login_at: nowIso }),
      }
    );
    if (!res.ok) {
      const firstErr = await readSupabaseError(res, '');
      if (firstErr.toLowerCase().includes('last_login_at')) {
        res = await sbFetch(
          env,
          `/rest/v1/app_users?id=eq.${encodeURIComponent(caller.id)}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            },
            body: JSON.stringify({ is_online: true }),
          }
        );
      }
    }
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to reset session timer.'),
      });
    }
    const rows = await res.json();
    const rawUser = stripPassword(Array.isArray(rows) && rows[0] ? rows[0] : caller);
    return jsonResponse(200, {
      ok: true,
      last_login_at: nowIso,
      user: { ...rawUser, last_login_at: nowIso },
    });
  }

  // -----------------------------------------------------------------------
  // Session Sync (every 6s)
  // -----------------------------------------------------------------------
  const sessionMatch = route.match(/^\/users\/session\/([^/]+)$/);
  if (method === 'GET' && sessionMatch) {
    const userId = decodeURIComponent(sessionMatch[1]);
    if (!UUID_REGEX.test(userId)) {
      return jsonResponse(404, { error: 'Account not found.', deleted: true });
    }
    let res = await sbFetch(
      env,
      `/rest/v1/app_users?id=eq.${encodeURIComponent(userId)}&select=${SAFE_USER_FIELDS},last_login_at&limit=1`
    );
    if (!res.ok) {
      res = await sbFetch(
        env,
        `/rest/v1/app_users?id=eq.${encodeURIComponent(userId)}&select=${SAFE_USER_FIELDS}&limit=1`
      );
    }
    if (!res.ok) {
      return jsonResponse(502, {
        error: await readSupabaseError(res, 'Temporary sync failure.'),
        transient: true,
      });
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return jsonResponse(404, { error: 'Account has been removed.', deleted: true });
    }
    const user = rows[0];
    if (user.is_blocked === true) {
      return jsonResponse(
        200,
        { user, blocked: true },
        { 'Set-Cookie': buildSessionCookie('', https) }
      );
    }
    const extraHeaders = {};
    const existingCaller = await getAuthenticatedUser(headers, env);
    if (!existingCaller) {
      extraHeaders['Set-Cookie'] = buildSessionCookie(
        createSessionToken(user.id, env.signingSecret),
        https
      );
    }
    return jsonResponse(200, { user, blocked: false }, extraHeaders);
  }

  // -----------------------------------------------------------------------
  // Users Directory & Admin Member Management
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/users') {
    const res = await sbFetch(
      env,
      `/rest/v1/app_users?select=${SAFE_USER_FIELDS}&order=created_at.desc`
    );
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to load workspace members.'),
      });
    }
    const users = await res.json();
    return jsonResponse(200, { users: Array.isArray(users) ? users : [] });
  }

  if (method === 'POST' && route === '/users') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller || !caller.is_admin) {
      return jsonResponse(403, { error: 'Admin privileges required to add members.' });
    }
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) {
      return jsonResponse(400, { error: 'Name and Password are required.' });
    }
    const createRes = await sbFetch(env, '/rest/v1/app_users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        username,
        password: hashPassword(password),
        avatar_url: validateAvatarUrl(body.avatar_url, env.supabaseUrl),
        theme_preference: 'dark',
        is_online: false,
        is_admin: body.is_admin === true,
        is_blocked: false,
      }),
    });
    if (!createRes.ok) {
      if (createRes.status === 409) {
        return jsonResponse(409, { error: 'A member with that Name already exists.' });
      }
      return jsonResponse(createRes.status, {
        error: await readSupabaseError(createRes, 'Failed to add member.'),
      });
    }
    const rows = await createRes.json();
    const user = stripPassword(Array.isArray(rows) ? rows[0] : rows);
    if (user) {
      await ensureUserRootFolder(env, user).catch(() => {});
    }
    return jsonResponse(201, { user });
  }

  const userIdMatch = route.match(/^\/users\/([^/]+)$/);
  if (userIdMatch && (method === 'PATCH' || method === 'DELETE')) {
    const targetId = decodeURIComponent(userIdMatch[1]);
    if (!UUID_REGEX.test(targetId)) {
      return jsonResponse(400, { error: 'Invalid user ID.' });
    }
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller || !caller.is_admin) {
      return jsonResponse(403, { error: 'Admin privileges required.' });
    }

    if (method === 'PATCH') {
      const patch = {};
      if (typeof body.is_blocked === 'boolean') {
        patch.is_blocked = body.is_blocked;
        if (body.is_blocked) patch.is_online = false;
      }
      if (typeof body.is_admin === 'boolean') patch.is_admin = body.is_admin;
      if (typeof body.is_online === 'boolean') patch.is_online = body.is_online;
      if (typeof body.avatar_url === 'string') {
        patch.avatar_url = validateAvatarUrl(body.avatar_url, env.supabaseUrl);
      }
      if (Object.keys(patch).length === 0) {
        return jsonResponse(400, { error: 'No valid fields provided.' });
      }
      const res = await sbFetch(env, `/rest/v1/app_users?id=eq.${encodeURIComponent(targetId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        return jsonResponse(res.status, {
          error: await readSupabaseError(res, 'Failed to update member.'),
        });
      }
      const rows = await res.json();
      if (!Array.isArray(rows) || rows.length === 0) {
        return jsonResponse(404, { error: 'Member not found.' });
      }
      return jsonResponse(200, { user: stripPassword(rows[0]) });
    }

    const res = await sbFetch(env, `/rest/v1/app_users?id=eq.${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=representation' },
    });
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to remove member.'),
      });
    }
    return jsonResponse(200, { ok: true, id: targetId });
  }

  // -----------------------------------------------------------------------
  // Folders & Projects (app_folders)
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/folders') {
    const caller = await getAuthenticatedUser(headers, env);
    const typeFilter = query.get('type');
    let pathQuery = '/rest/v1/app_folders?select=*&order=created_at.asc';
    if (typeFilter && ['user_root', 'subfolder', 'project'].includes(typeFilter)) {
      pathQuery += `&folder_type=eq.${encodeURIComponent(typeFilter)}`;
    }
    const res = await sbFetch(env, pathQuery);
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to load folders.'),
      });
    }
    let folders = await res.json();
    if (!Array.isArray(folders)) folders = [];

    // Lazily ensure current signed-in user has their personal root folder
    if (caller && !typeFilter) {
      const hasRoot = folders.some(
        (f) => f.folder_type === 'user_root' && f.owner_id === caller.id
      );
      if (!hasRoot) {
        const created = await ensureUserRootFolder(env, caller).catch(() => null);
        if (created) folders = [...folders, created];
      }
    }

    return jsonResponse(200, { folders });
  }

  if (method === 'POST' && route === '/folders') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) return jsonResponse(400, { error: 'Folder name is required.' });
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const folderType = ['user_root', 'subfolder', 'project'].includes(body.folder_type)
      ? body.folder_type
      : 'subfolder';
    const parentId =
      typeof body.parent_id === 'string' && UUID_REGEX.test(body.parent_id)
        ? body.parent_id
        : null;

    if (folderType === 'subfolder' && parentId) {
      const parent = await fetchFolderById(env, parentId);
      if (!parent) return jsonResponse(404, { error: 'Parent folder not found.' });
      const allowed = await canEditFolderWithAncestors(env, caller, parent);
      if (!allowed) {
        return jsonResponse(403, { error: 'You do not have permission to create subfolders here.' });
      }
    }

    const ownerId =
      caller.is_admin && typeof body.owner_id === 'string' && UUID_REGEX.test(body.owner_id)
        ? body.owner_id
        : caller.id;
    const ownerName =
      caller.is_admin && typeof body.owner_name === 'string' && body.owner_name.trim()
        ? body.owner_name.trim()
        : caller.username;

    const initialMembers =
      folderType === 'project'
        ? toStringArray([...(Array.isArray(body.members) ? body.members : []), ownerId])
        : [ownerId];

    const res = await sbFetch(env, '/rest/v1/app_folders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        name,
        description,
        parent_id: folderType === 'project' || folderType === 'user_root' ? null : parentId,
        folder_type: folderType,
        owner_id: ownerId,
        owner_name: ownerName,
        approved_editors: toStringArray(body.approved_editors),
        members: initialMembers,
      }),
    });
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to create folder.'),
      });
    }
    const rows = await res.json();
    return jsonResponse(201, { folder: Array.isArray(rows) ? rows[0] : rows });
  }

  const folderJoinMatch = route.match(/^\/folders\/([^/]+)\/join$/);
  if (method === 'POST' && folderJoinMatch) {
    const folderId = decodeURIComponent(folderJoinMatch[1]);
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in to join a project.' });
    const folder = await fetchFolderById(env, folderId);
    if (!folder) return jsonResponse(404, { error: 'Project folder not found.' });
    if (folder.folder_type !== 'project') {
      return jsonResponse(400, { error: 'Only project folders support direct joining.' });
    }
    const nextMembers = toStringArray([...toStringArray(folder.members), caller.id]);
    const nextEditors = toStringArray([...toStringArray(folder.approved_editors), caller.id]);
    const res = await sbFetch(
      env,
      `/rest/v1/app_folders?id=eq.${encodeURIComponent(folderId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          members: nextMembers,
          approved_editors: nextEditors,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to join project.'),
      });
    }
    const rows = await res.json();
    return jsonResponse(200, { folder: Array.isArray(rows) ? rows[0] : rows });
  }

  const folderMemberRemoveMatch = route.match(/^\/folders\/([^/]+)\/members\/([^/]+)$/);
  if (method === 'DELETE' && folderMemberRemoveMatch) {
    const folderId = decodeURIComponent(folderMemberRemoveMatch[1]);
    const targetUserId = decodeURIComponent(folderMemberRemoveMatch[2]);
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });
    const folder = await fetchFolderById(env, folderId);
    if (!folder) return jsonResponse(404, { error: 'Project folder not found.' });
    const allowed =
      caller.is_admin ||
      folder.owner_id === caller.id ||
      toStringArray(folder.members).includes(caller.id);
    if (!allowed) {
      return jsonResponse(403, { error: 'Only project members or admins can remove members.' });
    }
    const nextMembers = toStringArray(folder.members).filter((id) => id !== targetUserId);
    const nextEditors = toStringArray(folder.approved_editors).filter((id) => id !== targetUserId);
    const res = await sbFetch(
      env,
      `/rest/v1/app_folders?id=eq.${encodeURIComponent(folderId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          members: nextMembers,
          approved_editors: nextEditors,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to remove project member.'),
      });
    }
    const rows = await res.json();
    return jsonResponse(200, { folder: Array.isArray(rows) ? rows[0] : rows });
  }

  const folderIdMatch = route.match(/^\/folders\/([^/]+)$/);
  if (folderIdMatch && (method === 'PATCH' || method === 'DELETE')) {
    const folderId = decodeURIComponent(folderIdMatch[1]);
    if (!UUID_REGEX.test(folderId)) return jsonResponse(400, { error: 'Invalid folder ID.' });
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });
    const folder = await fetchFolderById(env, folderId);
    if (!folder) return jsonResponse(404, { error: 'Folder not found.' });

    const allowed = await canEditFolderWithAncestors(env, caller, folder);
    if (!allowed) {
      return jsonResponse(403, { error: 'You do not have permission to modify this folder.' });
    }

    if (method === 'PATCH') {
      const patch = { updated_at: new Date().toISOString() };
      if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
      if (typeof body.description === 'string') patch.description = body.description.trim();
      if (body.parent_id === null) {
        patch.parent_id = null;
      } else if (typeof body.parent_id === 'string' && UUID_REGEX.test(body.parent_id)) {
        if (body.parent_id === folderId) {
          return jsonResponse(400, { error: 'A folder cannot be moved into itself.' });
        }
        patch.parent_id = body.parent_id;
      }
      if (Array.isArray(body.approved_editors)) {
        patch.approved_editors = toStringArray(body.approved_editors);
      }
      if (Array.isArray(body.members)) {
        patch.members = toStringArray(body.members);
      }

      const res = await sbFetch(
        env,
        `/rest/v1/app_folders?id=eq.${encodeURIComponent(folderId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify(patch),
        }
      );
      if (!res.ok) {
        return jsonResponse(res.status, {
          error: await readSupabaseError(res, 'Failed to update folder.'),
        });
      }
      const rows = await res.json();
      return jsonResponse(200, { folder: Array.isArray(rows) ? rows[0] : rows });
    }

    // Delete files inside folder from storage first (best-effort)
    const itemsRes = await sbFetch(
      env,
      `/rest/v1/app_items?folder_id=eq.${encodeURIComponent(folderId)}&select=id,file_url,file_name`
    );
    if (itemsRes.ok) {
      const folderItems = await itemsRes.json();
      if (Array.isArray(folderItems)) {
        for (const item of folderItems) {
          const sp = extractStoragePathFromUrl(item.file_url, env.supabaseUrl);
          if (sp) {
            await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${sp}`, {
              method: 'DELETE',
            }).catch(() => {});
          }
        }
        await sbFetch(
          env,
          `/rest/v1/app_items?folder_id=eq.${encodeURIComponent(folderId)}`,
          { method: 'DELETE' }
        ).catch(() => {});
      }
    }

    const delRes = await sbFetch(
      env,
      `/rest/v1/app_folders?id=eq.${encodeURIComponent(folderId)}`,
      { method: 'DELETE' }
    );
    if (!delRes.ok) {
      return jsonResponse(delRes.status, {
        error: await readSupabaseError(delRes, 'Failed to delete folder.'),
      });
    }
    return jsonResponse(200, { ok: true, id: folderId });
  }

  // -----------------------------------------------------------------------
  // Files / App Items (app_items)
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/items') {
    const folderFilter = query.get('folder_id');
    let pathQuery = '/rest/v1/app_items?select=*&order=created_at.desc';
    if (folderFilter && UUID_REGEX.test(folderFilter)) {
      pathQuery += `&folder_id=eq.${encodeURIComponent(folderFilter)}`;
    }
    const res = await sbFetch(env, pathQuery);
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to load files.'),
      });
    }
    const items = await res.json();
    return jsonResponse(200, {
      items: Array.isArray(items) ? items.map(normalizeItemRow) : [],
    });
  }

  // Upload raw file into app-files storage (used by floating staging dock & chat attachment)
  if (method === 'POST' && route === '/storage/upload') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in to upload files.' });
    const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64 : '';
    const originalFileName = typeof body.fileName === 'string' ? body.fileName : 'file';
    const mimeType = String(body.mimeType || 'application/octet-stream').toLowerCase();
    if (!fileBase64) return jsonResponse(400, { error: 'File data is required.' });
    const normalizedMime = ALLOWED_UPLOAD_MIMES.has(mimeType)
      ? mimeType
      : 'application/octet-stream';
    const clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
    const buffer = Buffer.from(clean, 'base64');
    if (buffer.length === 0) return jsonResponse(400, { error: 'The selected file is empty.' });
    if (buffer.length > MAX_FILE_BYTES) {
      return jsonResponse(413, { error: 'File exceeds the 10 MB maximum size limit.' });
    }
    const storedName = `${Date.now()}_${sanitizeFilename(originalFileName)}`;
    const uploadRes = await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${storedName}`, {
      method: 'POST',
      headers: {
        'Content-Type': normalizedMime,
        'x-upsert': 'false',
      },
      body: buffer,
    });
    if (!uploadRes.ok) {
      return jsonResponse(uploadRes.status, {
        error: await readSupabaseError(uploadRes, 'Failed to upload file to storage.'),
      });
    }
    const publicUrl = buildSupabaseUrl(
      env.supabaseUrl,
      `/storage/v1/object/public/${STORAGE_BUCKET}/${storedName}`
    );
    return jsonResponse(201, {
      file_url: publicUrl,
      file_name: storedName,
      original_name: originalFileName,
      file_size: buffer.length,
      mime_type: normalizedMime,
    });
  }

  // Delete un-committed staged file from storage
  if (method === 'DELETE' && route === '/storage/object') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });
    const rawFileName = query.get('file_name') || (typeof body.file_name === 'string' ? body.file_name : '');
    const safeName = String(rawFileName).replace(/^\/+/, '');
    if (!safeName || safeName.includes('..') || safeName.includes('\\')) {
      return jsonResponse(400, { error: 'Invalid storage object path.' });
    }
    await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${safeName}`, {
      method: 'DELETE',
    }).catch(() => {});
    return jsonResponse(200, { ok: true });
  }

  if (method === 'POST' && route === '/items') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in to upload files.' });

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const folderId =
      typeof body.folder_id === 'string' && UUID_REGEX.test(body.folder_id)
        ? body.folder_id
        : null;

    if (folderId) {
      const folder = await fetchFolderById(env, folderId);
      if (!folder) return jsonResponse(404, { error: 'Target folder not found.' });
      const allowed = await canEditFolderWithAncestors(env, caller, folder);
      if (!allowed) {
        return jsonResponse(403, { error: 'You do not have edit permission for this folder.' });
      }
    }

    let publicUrl = '';
    let storedName = '';
    let fileSize = 0;
    let normalizedMime = 'application/octet-stream';
    let uploadedNow = false;

    if (typeof body.file_url === 'string' && body.file_url.trim()) {
      // Committing an already-staged or copied file URL
      publicUrl = body.file_url.trim();
      storedName = sanitizeFilename(body.file_name || title || 'file');
      fileSize = Number(body.file_size) || 0;
      normalizedMime = String(body.file_type || body.mime_type || 'application/octet-stream');
    } else {
      const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64 : '';
      const originalFileName = typeof body.fileName === 'string' ? body.fileName : '';
      const mimeType = String(body.mimeType || 'application/octet-stream').toLowerCase();
      if (!fileBase64 || !originalFileName) {
        return jsonResponse(400, { error: 'Please choose a file to upload.' });
      }
      normalizedMime = ALLOWED_UPLOAD_MIMES.has(mimeType)
        ? mimeType
        : 'application/octet-stream';
      const clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
      const buffer = Buffer.from(clean, 'base64');
      if (buffer.length === 0) return jsonResponse(400, { error: 'The selected file is empty.' });
      if (buffer.length > MAX_FILE_BYTES) {
        return jsonResponse(413, { error: 'File exceeds the 10 MB maximum size limit.' });
      }
      fileSize = buffer.length;
      storedName = `${Date.now()}_${sanitizeFilename(originalFileName)}`;
      const uploadRes = await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${storedName}`, {
        method: 'POST',
        headers: {
          'Content-Type': normalizedMime,
          'x-upsert': 'false',
        },
        body: buffer,
      });
      if (!uploadRes.ok) {
        return jsonResponse(uploadRes.status, {
          error: await readSupabaseError(uploadRes, 'Failed to upload file to storage.'),
        });
      }
      publicUrl = buildSupabaseUrl(
        env.supabaseUrl,
        `/storage/v1/object/public/${STORAGE_BUCKET}/${storedName}`
      );
      uploadedNow = true;
    }

    const isDraft = body.is_draft === true;
    const effectiveFolderId = isDraft ? null : folderId;
    const finalTitle = title || storedName.replace(/^\d+_/, '');
    const extendedPayload = {
      title: finalTitle,
      description,
      file_url: publicUrl,
      file_name: storedName,
      created_by: caller.username,
      folder_id: effectiveFolderId,
      file_size: fileSize,
      file_type: normalizedMime,
      owner_id: caller.id,
      is_draft: isDraft,
    };

    let insertRes = await sbFetch(env, '/rest/v1/app_items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify(extendedPayload),
    });

    if (!insertRes.ok) {
      const errText = await readSupabaseError(insertRes, 'Failed to save file metadata.');
      if (isMissingColumnError(errText)) {
        // Retry without optional is_draft while preserving owner_id/file_size/file_type if possible
        const withoutDraft = {
          title: finalTitle,
          description,
          file_url: publicUrl,
          file_name: storedName,
          created_by: caller.username,
          folder_id: effectiveFolderId,
          file_size: fileSize,
          file_type: normalizedMime,
          owner_id: caller.id,
        };
        insertRes = await sbFetch(env, '/rest/v1/app_items', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify(withoutDraft),
        });
        if (!insertRes.ok) {
          const errText2 = await readSupabaseError(insertRes, 'Failed to save file metadata.');
          if (isMissingColumnError(errText2)) {
            insertRes = await sbFetch(env, '/rest/v1/app_items', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Prefer: 'return=representation',
              },
              body: JSON.stringify({
                title: finalTitle,
                description,
                file_url: publicUrl,
                file_name: storedName,
                created_by: caller.username,
                ...(effectiveFolderId ? { folder_id: effectiveFolderId } : {}),
              }),
            });
          } else {
            if (uploadedNow) {
              await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${storedName}`, {
                method: 'DELETE',
              }).catch(() => {});
            }
            return jsonResponse(insertRes.status, { error: errText2 });
          }
        }
      } else {
        if (uploadedNow) {
          await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${storedName}`, {
            method: 'DELETE',
          }).catch(() => {});
        }
        return jsonResponse(insertRes.status, { error: errText });
      }
    }

    if (!insertRes.ok) {
      if (uploadedNow) {
        await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${storedName}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
      return jsonResponse(insertRes.status, {
        error: await readSupabaseError(insertRes, 'Failed to save file metadata.'),
      });
    }

    const rows = await insertRes.json();
    const item = Array.isArray(rows) ? rows[0] : rows;
    return jsonResponse(201, { item: normalizeItemRow(item) });
  }

  const itemIdMatch = route.match(/^\/items\/([^/]+)$/);
  if (itemIdMatch && (method === 'PATCH' || method === 'DELETE')) {
    const itemId = decodeURIComponent(itemIdMatch[1]);
    if (!UUID_REGEX.test(itemId)) return jsonResponse(400, { error: 'Invalid file ID.' });
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const lookupRes = await sbFetch(
      env,
      `/rest/v1/app_items?id=eq.${encodeURIComponent(itemId)}&select=*&limit=1`
    );
    if (!lookupRes.ok) {
      return jsonResponse(lookupRes.status, {
        error: await readSupabaseError(lookupRes, 'Failed to locate file record.'),
      });
    }
    const rows = await lookupRes.json();
    const record = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (!record) return jsonResponse(404, { error: 'File record not found.' });

    let allowed = caller.is_admin === true || record.owner_id === caller.id || record.created_by === caller.username;
    if (!allowed && record.folder_id) {
      const folder = await fetchFolderById(env, record.folder_id);
      if (folder) {
        allowed = await canEditFolderWithAncestors(env, caller, folder);
      }
    }
    if (!allowed) {
      return jsonResponse(403, { error: 'You do not have permission to modify this file.' });
    }

    if (method === 'PATCH') {
      const patch = {};
      if (typeof body.title === 'string' && body.title.trim()) patch.title = body.title.trim();
      if (typeof body.description === 'string') patch.description = body.description.trim();
      if (typeof body.is_draft === 'boolean') patch.is_draft = body.is_draft;
      if (body.folder_id === null) {
        patch.folder_id = null;
      } else if (typeof body.folder_id === 'string' && UUID_REGEX.test(body.folder_id)) {
        const targetFolder = await fetchFolderById(env, body.folder_id);
        if (!targetFolder) return jsonResponse(404, { error: 'Destination folder not found.' });
        const canDest = await canEditFolderWithAncestors(env, caller, targetFolder);
        if (!canDest) return jsonResponse(403, { error: 'No edit permission for destination folder.' });
        patch.folder_id = body.folder_id;
        if (typeof body.is_draft !== 'boolean') {
          patch.is_draft = false;
        }
      }
      if (Object.keys(patch).length === 0) {
        return jsonResponse(400, { error: 'No valid fields provided for update.' });
      }
      let updRes = await sbFetch(env, `/rest/v1/app_items?id=eq.${encodeURIComponent(itemId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(patch),
      });
      if (!updRes.ok) {
        const errText = await readSupabaseError(updRes, 'Failed to update file.');
        if (isMissingColumnError(errText) && 'is_draft' in patch) {
          const fallbackPatch = { ...patch };
          delete fallbackPatch.is_draft;
          if (Object.keys(fallbackPatch).length === 0) {
            return jsonResponse(200, { item: normalizeItemRow(record) });
          }
          updRes = await sbFetch(env, `/rest/v1/app_items?id=eq.${encodeURIComponent(itemId)}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            },
            body: JSON.stringify(fallbackPatch),
          });
        } else {
          return jsonResponse(updRes.status, { error: errText });
        }
      }
      if (!updRes.ok) {
        return jsonResponse(updRes.status, {
          error: await readSupabaseError(updRes, 'Failed to update file.'),
        });
      }
      const updatedRows = await updRes.json();
      const updatedItem = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
      return jsonResponse(200, { item: normalizeItemRow(updatedItem) });
    }

    const delDbRes = await sbFetch(env, `/rest/v1/app_items?id=eq.${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
    if (!delDbRes.ok) {
      return jsonResponse(delDbRes.status, {
        error: await readSupabaseError(delDbRes, 'Failed to delete file record.'),
      });
    }

    // Only delete storage object if no other app_items row shares the same file_url (e.g. from Copy)
    const refsRes = await sbFetch(
      env,
      `/rest/v1/app_items?file_url=eq.${encodeURIComponent(record.file_url)}&select=id&limit=1`
    );
    const refs = refsRes.ok ? await refsRes.json() : [];
    if (!Array.isArray(refs) || refs.length === 0) {
      const storagePath =
        extractStoragePathFromUrl(record.file_url, env.supabaseUrl) ||
        (record.file_name && !String(record.file_name).includes('..')
          ? String(record.file_name).replace(/^\/+/, '')
          : null);
      if (storagePath) {
        await sbFetch(env, `/storage/v1/object/${STORAGE_BUCKET}/${storagePath}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
    }
    return jsonResponse(200, { ok: true, id: itemId });
  }

  // -----------------------------------------------------------------------
  // Permission Requests (permission_requests) + Auto-DM Card
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/permission-requests') {
    const res = await sbFetch(env, '/rest/v1/permission_requests?select=*&order=created_at.desc');
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to load permission requests.'),
      });
    }
    const requests = await res.json();
    return jsonResponse(200, { requests: Array.isArray(requests) ? requests : [] });
  }

  if (method === 'POST' && route === '/permission-requests') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const folderId = typeof body.folder_id === 'string' ? body.folder_id : '';
    if (!UUID_REGEX.test(folderId)) return jsonResponse(400, { error: 'Invalid folder ID.' });
    const folder = await fetchFolderById(env, folderId);
    if (!folder) return jsonResponse(404, { error: 'Folder not found.' });
    if (folder.owner_id === caller.id) {
      return jsonResponse(400, { error: 'You already own this folder.' });
    }
    if (toStringArray(folder.approved_editors).includes(caller.id)) {
      return jsonResponse(400, { error: 'You already have edit permission for this folder.' });
    }

    const ownerRes = await sbFetch(
      env,
      `/rest/v1/app_users?id=eq.${encodeURIComponent(folder.owner_id)}&select=${SAFE_USER_FIELDS}&limit=1`
    );
    const ownerRows = ownerRes.ok ? await ownerRes.json() : [];
    const owner = Array.isArray(ownerRows) && ownerRows[0] ? ownerRows[0] : null;
    if (!owner) return jsonResponse(404, { error: 'Folder owner could not be found.' });

    const createRes = await sbFetch(env, '/rest/v1/permission_requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        folder_id: folder.id,
        folder_name: folder.name,
        folder_type: folder.folder_type,
        requester_id: caller.id,
        requester_name: caller.username,
        owner_id: owner.id,
        status: 'pending',
      }),
    });
    if (!createRes.ok) {
      return jsonResponse(createRes.status, {
        error: await readSupabaseError(createRes, 'Failed to create permission request.'),
      });
    }
    const createdRows = await createRes.json();
    const requestRecord = Array.isArray(createdRows) ? createdRows[0] : createdRows;

    // Send interactive Yes/No approval card via Direct Message in Chat
    try {
      const dm = await findOrCreateDmConversation(env, caller, owner);
      await sbFetch(env, '/rest/v1/chat_messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: dm.id,
          sender_id: caller.id,
          sender_name: caller.username,
          sender_avatar: caller.avatar_url || 'color:#10B981',
          message_type: 'permission_request',
          content: `${caller.username} requested edit access to "${folder.name}".`,
          metadata: {
            request_id: requestRecord.id,
            folder_id: folder.id,
            folder_name: folder.name,
            folder_type: folder.folder_type,
            requester_id: caller.id,
            requester_name: caller.username,
            owner_id: owner.id,
            status: 'pending',
          },
          deleted_for: [],
          deleted_for_everyone: false,
          read_by: [caller.id],
        }),
      });
    } catch {
      // Request is still saved even if chat notification fails
    }

    return jsonResponse(201, { request: requestRecord });
  }

  const permIdMatch = route.match(/^\/permission-requests\/([^/]+)$/);
  if (method === 'PATCH' && permIdMatch) {
    const reqId = decodeURIComponent(permIdMatch[1]);
    if (!UUID_REGEX.test(reqId)) return jsonResponse(400, { error: 'Invalid request ID.' });
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const decision = body.status === 'approved' ? 'approved' : body.status === 'declined' ? 'declined' : null;
    if (!decision) return jsonResponse(400, { error: 'Status must be "approved" or "declined".' });

    const lookupRes = await sbFetch(
      env,
      `/rest/v1/permission_requests?id=eq.${encodeURIComponent(reqId)}&select=*&limit=1`
    );
    if (!lookupRes.ok) {
      return jsonResponse(lookupRes.status, {
        error: await readSupabaseError(lookupRes, 'Failed to locate request.'),
      });
    }
    const rows = await lookupRes.json();
    const record = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (!record) return jsonResponse(404, { error: 'Permission request not found.' });
    if (record.owner_id !== caller.id && caller.is_admin !== true) {
      return jsonResponse(403, { error: 'Only the folder owner or admin can respond.' });
    }

    const updRes = await sbFetch(
      env,
      `/rest/v1/permission_requests?id=eq.${encodeURIComponent(reqId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({ status: decision }),
      }
    );
    if (!updRes.ok) {
      return jsonResponse(updRes.status, {
        error: await readSupabaseError(updRes, 'Failed to update permission request.'),
      });
    }
    const updatedRows = await updRes.json();
    const updatedReq = Array.isArray(updatedRows) ? updatedRows[0] : record;

    // If approved, grant requester edit rights in app_folders.approved_editors (and members for projects)
    if (decision === 'approved') {
      const folder = await fetchFolderById(env, record.folder_id);
      if (folder) {
        const nextEditors = toStringArray([...toStringArray(folder.approved_editors), record.requester_id]);
        const patchFolder = {
          approved_editors: nextEditors,
          updated_at: new Date().toISOString(),
        };
        if (folder.folder_type === 'project') {
          patchFolder.members = toStringArray([...toStringArray(folder.members), record.requester_id]);
        }
        await sbFetch(env, `/rest/v1/app_folders?id=eq.${encodeURIComponent(folder.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchFolder),
        }).catch(() => {});
      }
    }

    // Update any matching permission_request message card metadata
    const msgRes = await sbFetch(
      env,
      `/rest/v1/chat_messages?message_type=eq.permission_request&select=id,metadata`
    );
    if (msgRes.ok) {
      const msgs = await msgRes.json();
      if (Array.isArray(msgs)) {
        for (const m of msgs) {
          if (m.metadata && m.metadata.request_id === reqId) {
            await sbFetch(env, `/rest/v1/chat_messages?id=eq.${encodeURIComponent(m.id)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                metadata: { ...m.metadata, status: decision },
              }),
            }).catch(() => {});
          }
        }
      }
    }

    return jsonResponse(200, { request: updatedReq });
  }

  // -----------------------------------------------------------------------
  // Chat Conversations (chat_conversations)
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/conversations') {
    const res = await sbFetch(env, '/rest/v1/chat_conversations?select=*&order=updated_at.desc');
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to load conversations.'),
      });
    }
    const conversations = await res.json();
    return jsonResponse(200, { conversations: Array.isArray(conversations) ? conversations : [] });
  }

  if (method === 'POST' && route === '/conversations') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const type = ['dm', 'private_group', 'public_group'].includes(body.type) ? body.type : 'dm';
    if (type === 'dm') {
      const targetUserId = typeof body.target_user_id === 'string' ? body.target_user_id : '';
      if (!UUID_REGEX.test(targetUserId)) {
        return jsonResponse(400, { error: 'Valid target user ID is required.' });
      }
      const userRes = await sbFetch(
        env,
        `/rest/v1/app_users?id=eq.${encodeURIComponent(targetUserId)}&select=${SAFE_USER_FIELDS}&limit=1`
      );
      const userRows = userRes.ok ? await userRes.json() : [];
      const targetUser = Array.isArray(userRows) && userRows[0] ? userRows[0] : null;
      if (!targetUser) return jsonResponse(404, { error: 'User not found.' });
      const dm = await findOrCreateDmConversation(env, caller, targetUser);
      return jsonResponse(201, { conversation: dm });
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) return jsonResponse(400, { error: 'Group name is required.' });
    const members = toStringArray([
      caller.id,
      ...(Array.isArray(body.members) ? body.members : []),
    ]);

    const res = await sbFetch(env, '/rest/v1/chat_conversations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        type,
        name,
        description: typeof body.description === 'string' ? body.description.trim() : '',
        avatar_url: validateAvatarUrl(body.avatar_url, env.supabaseUrl),
        require_approval: type === 'public_group' && body.require_approval === true,
        created_by: caller.id,
        members,
        admins: [caller.id],
        pending_members: [],
      }),
    });
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to create group.'),
      });
    }
    const rows = await res.json();
    return jsonResponse(201, { conversation: Array.isArray(rows) ? rows[0] : rows });
  }

  const convJoinMatch = route.match(/^\/conversations\/([^/]+)\/join$/);
  if (method === 'POST' && convJoinMatch) {
    const convId = decodeURIComponent(convJoinMatch[1]);
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });
    const cRes = await sbFetch(
      env,
      `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}&select=*&limit=1`
    );
    const cRows = cRes.ok ? await cRes.json() : [];
    const conv = Array.isArray(cRows) && cRows[0] ? cRows[0] : null;
    if (!conv) return jsonResponse(404, { error: 'Group not found.' });
    if (conv.type !== 'public_group') {
      return jsonResponse(400, { error: 'Only public groups allow open joining.' });
    }

    const members = toStringArray(conv.members);
    const pending = toStringArray(conv.pending_members);
    if (members.includes(caller.id)) {
      return jsonResponse(200, { conversation: conv, status: 'joined' });
    }

    const patch = conv.require_approval
      ? { pending_members: toStringArray([...pending, caller.id]), updated_at: new Date().toISOString() }
      : { members: toStringArray([...members, caller.id]), updated_at: new Date().toISOString() };

    const updRes = await sbFetch(
      env,
      `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(patch),
      }
    );
    if (!updRes.ok) {
      return jsonResponse(updRes.status, {
        error: await readSupabaseError(updRes, 'Failed to join group.'),
      });
    }
    const rows = await updRes.json();
    return jsonResponse(200, {
      conversation: Array.isArray(rows) ? rows[0] : rows,
      status: conv.require_approval ? 'pending' : 'joined',
    });
  }

  const convExitMatch = route.match(/^\/conversations\/([^/]+)\/exit$/);
  if (method === 'POST' && convExitMatch) {
    const convId = decodeURIComponent(convExitMatch[1]);
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });
    const cRes = await sbFetch(
      env,
      `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}&select=*&limit=1`
    );
    const cRows = cRes.ok ? await cRes.json() : [];
    const conv = Array.isArray(cRows) && cRows[0] ? cRows[0] : null;
    if (!conv) return jsonResponse(404, { error: 'Conversation not found.' });

    const members = toStringArray(conv.members).filter((id) => id !== caller.id);
    const admins = toStringArray(conv.admins).filter((id) => id !== caller.id);
    const pending = toStringArray(conv.pending_members).filter((id) => id !== caller.id);
    const updRes = await sbFetch(
      env,
      `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          members,
          admins,
          pending_members: pending,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    if (!updRes.ok) {
      return jsonResponse(updRes.status, {
        error: await readSupabaseError(updRes, 'Failed to exit group.'),
      });
    }
    const rows = await updRes.json();
    return jsonResponse(200, { conversation: Array.isArray(rows) ? rows[0] : rows });
  }

  const convTypingMatch = route.match(/^\/conversations\/([^/]+)\/typing$/);
  if (method === 'POST' && convTypingMatch) {
    const convId = decodeURIComponent(convTypingMatch[1]);
    if (!UUID_REGEX.test(convId)) return jsonResponse(400, { error: 'Invalid conversation ID.' });
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const cRes = await sbFetch(
      env,
      `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}&select=*&limit=1`
    );
    if (!cRes.ok) return jsonResponse(200, { ok: true, unsupported: true });
    const cRows = await cRes.json();
    const conv = Array.isArray(cRows) && cRows[0] ? cRows[0] : null;
    if (!conv) return jsonResponse(404, { error: 'Conversation not found.' });
    if (!('typing_users' in conv)) {
      return jsonResponse(200, { ok: true, unsupported: true });
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const rawTyping =
      conv.typing_users && typeof conv.typing_users === 'object' && !Array.isArray(conv.typing_users)
        ? conv.typing_users
        : {};
    const nextTyping = {};
    for (const [uid, val] of Object.entries(rawTyping)) {
      if (uid === caller.id) continue;
      const ts = typeof val === 'string' ? val : val && typeof val === 'object' ? val.at : null;
      const ms = ts ? new Date(ts).getTime() : NaN;
      if (Number.isFinite(ms) && nowMs - ms < 8000) {
        nextTyping[uid] = val;
      }
    }
    if (body.is_typing === true) {
      nextTyping[caller.id] = { name: caller.username, at: nowIso };
    }

    const updRes = await sbFetch(
      env,
      `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ typing_users: nextTyping }),
      }
    );
    if (!updRes.ok) {
      const errText = await readSupabaseError(updRes, '');
      if (isMissingColumnError(errText)) {
        return jsonResponse(200, { ok: true, unsupported: true });
      }
      return jsonResponse(updRes.status, { error: errText });
    }
    return jsonResponse(200, { ok: true, typing_users: nextTyping });
  }

  const convReadMatch = route.match(/^\/conversations\/([^/]+)\/read$/);
  if (method === 'POST' && convReadMatch) {
    const convId = decodeURIComponent(convReadMatch[1]);
    if (!UUID_REGEX.test(convId)) return jsonResponse(400, { error: 'Invalid conversation ID.' });
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const msgsRes = await sbFetch(
      env,
      `/rest/v1/chat_messages?conversation_id=eq.${encodeURIComponent(convId)}&sender_id=neq.${encodeURIComponent(caller.id)}&select=id,read_by`
    );
    if (!msgsRes.ok) {
      return jsonResponse(msgsRes.status, {
        error: await readSupabaseError(msgsRes, 'Failed to mark messages as read.'),
      });
    }
    const msgs = await msgsRes.json();
    let updatedCount = 0;
    if (Array.isArray(msgs)) {
      const unread = msgs.filter((m) => !toStringArray(m.read_by).includes(caller.id));
      for (const m of unread) {
        const nextReadBy = toStringArray([...toStringArray(m.read_by), caller.id]);
        const r = await sbFetch(
          env,
          `/rest/v1/chat_messages?id=eq.${encodeURIComponent(m.id)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ read_by: nextReadBy }),
          }
        );
        if (r.ok) updatedCount += 1;
      }
    }
    return jsonResponse(200, { ok: true, updated: updatedCount });
  }

  const convIdMatch = route.match(/^\/conversations\/([^/]+)$/);
  if (convIdMatch && (method === 'PATCH' || method === 'DELETE')) {
    const convId = decodeURIComponent(convIdMatch[1]);
    if (!UUID_REGEX.test(convId)) return jsonResponse(400, { error: 'Invalid conversation ID.' });
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const cRes = await sbFetch(
      env,
      `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}&select=*&limit=1`
    );
    const cRows = cRes.ok ? await cRes.json() : [];
    const conv = Array.isArray(cRows) && cRows[0] ? cRows[0] : null;
    if (!conv) return jsonResponse(404, { error: 'Conversation not found.' });

    const isConvAdmin = caller.is_admin === true || toStringArray(conv.admins).includes(caller.id);
    if (!isConvAdmin && method === 'PATCH') {
      return jsonResponse(403, { error: 'Group admin privileges required.' });
    }
    if (!caller.is_admin && !toStringArray(conv.members).includes(caller.id) && method === 'DELETE') {
      return jsonResponse(403, { error: 'Not authorized to delete this conversation.' });
    }

    if (method === 'PATCH') {
      const patch = { updated_at: new Date().toISOString() };
      if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
      if (typeof body.description === 'string') patch.description = body.description.trim();
      if (typeof body.require_approval === 'boolean') patch.require_approval = body.require_approval;
      if (Array.isArray(body.members)) patch.members = toStringArray(body.members);
      if (Array.isArray(body.admins)) patch.admins = toStringArray(body.admins);
      if (Array.isArray(body.pending_members)) patch.pending_members = toStringArray(body.pending_members);

      const updRes = await sbFetch(
        env,
        `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify(patch),
        }
      );
      if (!updRes.ok) {
        return jsonResponse(updRes.status, {
          error: await readSupabaseError(updRes, 'Failed to update group.'),
        });
      }
      const rows = await updRes.json();
      return jsonResponse(200, { conversation: Array.isArray(rows) ? rows[0] : rows });
    }

    await sbFetch(
      env,
      `/rest/v1/chat_messages?conversation_id=eq.${encodeURIComponent(convId)}`,
      { method: 'DELETE' }
    ).catch(() => {});
    const delRes = await sbFetch(
      env,
      `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}`,
      { method: 'DELETE' }
    );
    if (!delRes.ok) {
      return jsonResponse(delRes.status, {
        error: await readSupabaseError(delRes, 'Failed to delete conversation.'),
      });
    }
    return jsonResponse(200, { ok: true, id: convId });
  }

  // -----------------------------------------------------------------------
  // Chat Messages (chat_messages)
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/messages') {
    const convId = query.get('conversation_id');
    let pathQuery = '/rest/v1/chat_messages?select=*&order=created_at.asc';
    if (convId && UUID_REGEX.test(convId)) {
      pathQuery += `&conversation_id=eq.${encodeURIComponent(convId)}`;
    }
    const res = await sbFetch(env, pathQuery);
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to load messages.'),
      });
    }
    const messages = await res.json();
    return jsonResponse(200, { messages: Array.isArray(messages) ? messages : [] });
  }

  if (method === 'POST' && route === '/messages') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });
    const convId = typeof body.conversation_id === 'string' ? body.conversation_id : '';
    if (!UUID_REGEX.test(convId)) return jsonResponse(400, { error: 'Invalid conversation ID.' });

    const messageType = ['text', 'file', 'project', 'permission_request'].includes(body.message_type)
      ? body.message_type
      : 'text';
    const content = typeof body.content === 'string' ? body.content : '';
    const metadata = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};

    const res = await sbFetch(env, '/rest/v1/chat_messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        conversation_id: convId,
        sender_id: caller.id,
        sender_name: caller.username,
        sender_avatar: caller.avatar_url || 'color:#10B981',
        message_type: messageType,
        content,
        metadata,
        deleted_for: [],
        deleted_for_everyone: false,
        read_by: [caller.id],
      }),
    });
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to send message.'),
      });
    }
    await sbFetch(env, `/rest/v1/chat_conversations?id=eq.${encodeURIComponent(convId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updated_at: new Date().toISOString() }),
    }).catch(() => {});

    const rows = await res.json();
    return jsonResponse(201, { message: Array.isArray(rows) ? rows[0] : rows });
  }

  const msgIdMatch = route.match(/^\/messages\/([^/]+)$/);
  if (msgIdMatch && (method === 'PATCH' || method === 'DELETE')) {
    const msgId = decodeURIComponent(msgIdMatch[1]);
    if (!UUID_REGEX.test(msgId)) return jsonResponse(400, { error: 'Invalid message ID.' });
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) return jsonResponse(401, { error: 'Please sign in first.' });

    const lookupRes = await sbFetch(
      env,
      `/rest/v1/chat_messages?id=eq.${encodeURIComponent(msgId)}&select=*&limit=1`
    );
    const rows = lookupRes.ok ? await lookupRes.json() : [];
    const msg = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (!msg) return jsonResponse(404, { error: 'Message not found.' });

    if (method === 'DELETE') {
      if (caller.is_admin !== true && msg.sender_id !== caller.id) {
        return jsonResponse(403, { error: 'Not authorized to delete this message.' });
      }
      const delRes = await sbFetch(env, `/rest/v1/chat_messages?id=eq.${encodeURIComponent(msgId)}`, {
        method: 'DELETE',
      });
      if (!delRes.ok) {
        return jsonResponse(delRes.status, {
          error: await readSupabaseError(delRes, 'Failed to delete message.'),
        });
      }
      return jsonResponse(200, { ok: true, id: msgId });
    }

    const patch = {};
    if (body.action === 'delete_for_me') {
      patch.deleted_for = toStringArray([...toStringArray(msg.deleted_for), caller.id]);
    } else if (body.action === 'delete_for_everyone') {
      if (msg.sender_id !== caller.id && caller.is_admin !== true) {
        return jsonResponse(403, { error: 'Only sender or admin can delete for everyone.' });
      }
      patch.deleted_for_everyone = true;
      patch.content = '';
    } else if (body.action === 'mark_read') {
      patch.read_by = toStringArray([...toStringArray(msg.read_by), caller.id]);
    } else {
      return jsonResponse(400, { error: 'Unknown message action.' });
    }

    const updRes = await sbFetch(env, `/rest/v1/chat_messages?id=eq.${encodeURIComponent(msgId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify(patch),
    });
    if (!updRes.ok) {
      return jsonResponse(updRes.status, {
        error: await readSupabaseError(updRes, 'Failed to update message.'),
      });
    }
    const updatedRows = await updRes.json();
    return jsonResponse(200, { message: Array.isArray(updatedRows) ? updatedRows[0] : updatedRows });
  }

  // -----------------------------------------------------------------------
  // Scoped REST Proxy for URL-Free Backup Status & Admin JSON Restore
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/rest/v1/system_settings') {
    const safeQuery = rawQuery ? `?${rawQuery}` : '?id=eq.1&select=last_backup_at,last_backup_size,backup_history';
    const res = await sbFetch(env, `/rest/v1/system_settings${safeQuery}`);
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, 'Failed to fetch system_settings.'),
      });
    }
    const text = await res.text();
    let parsed = [];
    try {
      parsed = text ? JSON.parse(text) : [];
    } catch {
      parsed = [];
    }
    return jsonResponse(200, parsed);
  }

  if (method === 'POST' && route === '/rest/v1/rpc/run_admin_sql') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller || caller.is_admin !== true) {
      return jsonResponse(403, {
        ok: false,
        error: 'Admin privileges are required to execute SQL commands.',
      });
    }
    const queryText = typeof body?.query_text === 'string' ? body.query_text.trim() : '';
    if (!queryText) {
      return jsonResponse(400, {
        ok: false,
        error: 'Please enter a SQL query before running.',
      });
    }
    const res = await sbFetch(env, '/rest/v1/rpc/run_admin_sql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query_text: queryText }),
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const errorMsg =
        (parsed && typeof parsed === 'object' && (parsed.error || parsed.message || parsed.hint)) ||
        text ||
        `HTTP ${res.status} calling run_admin_sql.`;
      return jsonResponse(res.status, { ok: false, error: String(errorMsg) });
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (parsed.ok === false) {
        return jsonResponse(200, {
          ok: false,
          error: String(parsed.error || parsed.message || 'SQL execution failed.'),
        });
      }
      return jsonResponse(200, {
        ok: true,
        message: String(parsed.message || 'SQL executed successfully and schema reloaded!'),
      });
    }
    return jsonResponse(200, {
      ok: true,
      message:
        typeof parsed === 'string' && parsed
          ? parsed
          : 'SQL executed successfully and schema reloaded!',
    });
  }

  const restRestoreMatch = route.match(/^\/rest\/v1\/([a-z_]+)$/);
  if (method === 'POST' && restRestoreMatch) {
    const table = restRestoreMatch[1];
    if (!RESTORE_ALLOWED_TABLES.has(table)) {
      return jsonResponse(403, { error: `Table "${table}" is not allowed for restore.` });
    }
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller || !caller.is_admin) {
      return jsonResponse(403, { error: 'Admin privileges required to restore backups.' });
    }
    const rows = Array.isArray(body) ? body : [];
    if (rows.length === 0) {
      return jsonResponse(200, { ok: true, table, restored: 0 });
    }
    const normalizedRows =
      table === 'app_items'
        ? rows.map((row) => {
            if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
            const copy = { ...row };
            if ('mime_type' in copy) {
              if (!copy.file_type && copy.mime_type) {
                copy.file_type = copy.mime_type;
              }
              delete copy.mime_type;
            }
            return copy;
          })
        : rows;
    const targetQuery = rawQuery ? `?${rawQuery}` : '?on_conflict=id';
    const res = await sbFetch(env, `/rest/v1/${table}${targetQuery}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(normalizedRows),
    });
    if (!res.ok) {
      return jsonResponse(res.status, {
        error: await readSupabaseError(res, `Failed to restore table "${table}".`),
      });
    }
    return jsonResponse(200, { ok: true, table, restored: rows.length });
  }

  if (method === 'POST' && route === '/backup/restore') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller || !caller.is_admin) {
      return jsonResponse(403, { error: 'Admin privileges required to restore backups.' });
    }
    const tables = body?.tables;
    if (!tables || typeof tables !== 'object') {
      return jsonResponse(400, { error: 'Backup JSON does not contain valid workspace tables.' });
    }
    const restoreOrder = [
      'app_users',
      'app_folders',
      'app_items',
      'chat_conversations',
      'chat_messages',
      'permission_requests',
      'system_settings',
    ];
    const results = {};
    for (const table of restoreOrder) {
      const rows = tables[table];
      if (!Array.isArray(rows) || rows.length === 0) {
        results[table] = 0;
        continue;
      }
      const r = await sbFetch(env, `/rest/v1/${table}?on_conflict=id`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify(rows),
      });
      results[table] = r.ok ? rows.length : -1;
    }
    return jsonResponse(200, { ok: true, restored: results });
  }

  return jsonResponse(404, { error: `API route not found: ${method} ${route}` });
}

export async function handler(event) {
  const method = String(event.httpMethod || 'GET').toUpperCase();
  const bodyText = event.body
    ? event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : String(event.body)
    : '';
  const strippedPath = String(event.path || '/').replace(
    /^\/(\.netlify\/functions\/api|api)(?=\/|$)/,
    ''
  );
  const cleanPath = strippedPath.startsWith('/') ? strippedPath : `/${strippedPath}`;
  const rawQuery = event.rawQuery ? String(event.rawQuery) : '';
  try {
    return await handleApiRequest({
      method,
      path: cleanPath,
      rawQuery,
      headers: event.headers || {},
      bodyText,
    });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Unexpected server proxy error.',
    });
  }
}
