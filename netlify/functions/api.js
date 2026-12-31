import crypto from 'node:crypto';

const STORAGE_BUCKET = 'app-files';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15 MB to accommodate base64 encoding
const SAFE_USER_FIELDS =
  'id,username,avatar_url,theme_preference,is_online,is_admin,is_blocked,created_at';
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRESET_COLOR_REGEX = /^color:#(10B981|0284C7|7C3AED|D97706|E11D48|475569)$/i;
const SESSION_COOKIE_NAME = 'pls_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 365; // 1 year persistent session

const FALLBACK_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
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
  'video/mp4',
  'video/webm',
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
  const rawUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL || '');
  const rawKey = (process.env.SUPABASE_ANON_KEY || '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
  const signingSecret =
    (process.env.SESSION_SECRET || '').trim() ||
    rawKey ||
    FALLBACK_SIGNING_SECRET;
  return { supabaseUrl: rawUrl, supabaseKey: rawKey, signingSecret };
}

function buildSupabaseHeaders(supabaseKey, extra = {}) {
  const headers = {
    apikey: supabaseKey,
    ...extra,
  };
  // Newer sb_publishable_... keys are opaque strings, NOT JWTs.
  // Only include Authorization: Bearer for legacy eyJ... JWT keys.
  if (supabaseKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${supabaseKey}`;
  }
  return headers;
}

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
  // Support legacy plaintext records stored directly in Supabase using timing-safe comparison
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
  if (origin.startsWith('https://')) return true;
  return false;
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
  if (!avatarUrl || typeof avatarUrl !== 'string') {
    return 'color:#10B981';
  }
  const trimmed = avatarUrl.trim();
  if (PRESET_COLOR_REGEX.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return 'color:#10B981';
    }
    if (supabaseUrl) {
      const supaHost = new URL(supabaseUrl).host;
      if (parsed.host !== supaHost) {
        return 'color:#10B981';
      }
    }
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

function extractStoragePathFromUrl(fileUrl, supabaseUrl) {
  if (!fileUrl || typeof fileUrl !== 'string') return null;
  const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const idx = fileUrl.indexOf(marker);
  if (idx === -1) return null;
  try {
    if (supabaseUrl && new URL(fileUrl).host !== new URL(supabaseUrl).host) {
      return null;
    }
  } catch {
    return null;
  }
  const rawPath = decodeURIComponent(fileUrl.slice(idx + marker.length).split('?')[0]);
  if (!rawPath || rawPath.includes('..') || rawPath.startsWith('/')) {
    return null;
  }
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

async function getAuthenticatedUser(headers, env) {
  const cookieHeader = headers.cookie || headers.Cookie || '';
  const cookies = parseCookies(cookieHeader);
  const token = cookies[SESSION_COOKIE_NAME];
  const userId = verifySessionToken(token, env.signingSecret);
  if (!userId) return null;
  const url = buildSupabaseUrl(
    env.supabaseUrl,
    `/rest/v1/app_users?id=eq.${encodeURIComponent(userId)}&select=${SAFE_USER_FIELDS}&limit=1`
  );
  const res = await fetch(url, {
    headers: buildSupabaseHeaders(env.supabaseKey),
  });
  if (!res.ok) return null;
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const user = rows[0];
  if (user.is_blocked) return null;
  return user;
}

async function fetchSystemSettings(env) {
  const url = buildSupabaseUrl(
    env.supabaseUrl,
    '/rest/v1/system_settings?id=eq.1&select=id,allow_login,allow_register&limit=1'
  );
  const res = await fetch(url, {
    headers: buildSupabaseHeaders(env.supabaseKey),
  });
  if (!res.ok) {
    const msg = await readSupabaseError(res, 'Failed to load system settings.');
    throw new Error(msg);
  }
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    return { id: 1, allow_login: true, allow_register: true };
  }
  return {
    id: 1,
    allow_login: rows[0].allow_login !== false,
    allow_register: rows[0].allow_register !== false,
  };
}

function normalizePath(rawPath) {
  const pathOnly = String(rawPath || '/').split('?')[0];
  let p = pathOnly.replace(/^\/(\.netlify\/functions\/api|api)(?=\/|$)/, '');
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/+$/, '');
  return p || '/';
}

async function handleApiRequest({ method, path, rawQuery, headers, bodyText }) {
  const env = getEnvConfig();
  const route = normalizePath(path);
  const _fullRouteWithQuery = rawQuery ? `${route}?${rawQuery}` : route;
  void _fullRouteWithQuery;
  const https = isRequestHttps(headers);

  if (method === 'OPTIONS') {
    return jsonResponse(204, {});
  }

  // CSRF check for state-changing requests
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
  // Health & Connection Diagnostics
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/health') {
    if (!env.supabaseUrl || !env.supabaseKey) {
      return jsonResponse(200, {
        configured: false,
        checkedAt: new Date().toISOString(),
        db: {
          ok: false,
          latencyMs: 0,
          status: 503,
          error: 'SUPABASE_URL or SUPABASE_ANON_KEY is not set in the server environment.',
        },
        storage: {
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
        const res = await fetch(
          buildSupabaseUrl(env.supabaseUrl, '/rest/v1/app_users?select=id&limit=1'),
          { headers: buildSupabaseHeaders(env.supabaseKey) }
        );
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          const msg = await readSupabaseError(res, `HTTP ${res.status} querying app_users`);
          return { ok: false, latencyMs, status: res.status, error: msg };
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
        const res = await fetch(
          buildSupabaseUrl(env.supabaseUrl, `/storage/v1/object/list/${STORAGE_BUCKET}`),
          {
            method: 'POST',
            headers: buildSupabaseHeaders(env.supabaseKey, {
              'Content-Type': 'application/json',
            }),
            body: JSON.stringify({ limit: 1, offset: 0, prefix: '' }),
          }
        );
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          const msg = await readSupabaseError(
            res,
            `HTTP ${res.status} accessing bucket "${STORAGE_BUCKET}"`
          );
          return { ok: false, latencyMs, status: res.status, error: msg };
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

    const [db, storage] = await Promise.all([dbCheck(), storageCheck()]);
    return jsonResponse(200, {
      configured: true,
      checkedAt: new Date().toISOString(),
      db,
      storage,
    });
  }

  // Ensure server secrets exist for all remaining routes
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

    const res = await fetch(`${env.supabaseUrl}/rest/v1/system_settings?on_conflict=id`, {
      method: 'POST',
      headers: buildSupabaseHeaders(env.supabaseKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=representation,resolution=merge-duplicates',
      }),
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const msg = await readSupabaseError(res, 'Failed to update system settings.');
      return jsonResponse(res.status, { error: msg });
    }
    const rows = await res.json();
    const updated = Array.isArray(rows) && rows[0] ? rows[0] : patch;
    return jsonResponse(200, {
      id: 1,
      allow_login: updated.allow_login !== false,
      allow_register: updated.allow_register !== false,
    });
  }

  // -----------------------------------------------------------------------
  // Avatar Upload (allowed during registration or while logged in)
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
    const base64Clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
    const buffer = Buffer.from(base64Clean, 'base64');
    if (buffer.length === 0) {
      return jsonResponse(400, { error: 'Uploaded image is empty.' });
    }
    if (buffer.length > MAX_FILE_BYTES) {
      return jsonResponse(413, { error: 'Image must be 10 MB or smaller.' });
    }
    const storedName = `avatars/${Date.now()}_${sanitizeFilename(fileName || 'avatar.png')}`;
    const uploadRes = await fetch(
      `${env.supabaseUrl}/storage/v1/object/${STORAGE_BUCKET}/${storedName}`,
      {
        method: 'POST',
        headers: buildSupabaseHeaders(env.supabaseKey, {
          'Content-Type': normalizedMime,
          'x-upsert': 'false',
        }),
        body: buffer,
      }
    );
    if (!uploadRes.ok) {
      const msg = await readSupabaseError(uploadRes, 'Failed to upload avatar image.');
      return jsonResponse(uploadRes.status, { error: msg });
    }
    const publicUrl = `${env.supabaseUrl}/storage/v1/object/public/${STORAGE_BUCKET}/${storedName}`;
    return jsonResponse(201, { url: publicUrl, fileName: storedName });
  }

  // -----------------------------------------------------------------------
  // Authentication: Register, Login, Logout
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
    if (!username) {
      return jsonResponse(400, { error: 'Name is required.' });
    }
    if (!password) {
      return jsonResponse(400, { error: 'Password is required.' });
    }

    const avatarUrl = validateAvatarUrl(body.avatar_url, env.supabaseUrl);
    const hashedPassword = hashPassword(password);

    const createRes = await fetch(`${env.supabaseUrl}/rest/v1/app_users`, {
      method: 'POST',
      headers: buildSupabaseHeaders(env.supabaseKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      }),
      body: JSON.stringify({
        username,
        password: hashedPassword,
        avatar_url: avatarUrl,
        theme_preference: 'dark',
        is_online: true,
        is_admin: true,
        is_blocked: false,
      }),
    });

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
    const user = stripPassword(Array.isArray(createdRows) ? createdRows[0] : createdRows);
    if (!user || !user.id) {
      return jsonResponse(502, { error: 'Account created but no user profile was returned.' });
    }

    const token = createSessionToken(user.id, env.signingSecret);
    return jsonResponse(
      201,
      { user },
      { 'Set-Cookie': buildSessionCookie(token, https) }
    );
  }

  if (method === 'POST' && route === '/auth/login') {
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) {
      return jsonResponse(400, { error: 'Please enter both Name and Password.' });
    }

    const lookupRes = await fetch(
      `${env.supabaseUrl}/rest/v1/app_users?username=eq.${encodeURIComponent(username)}&select=${SAFE_USER_FIELDS},password&limit=1`,
      { headers: buildSupabaseHeaders(env.supabaseKey) }
    );
    if (!lookupRes.ok) {
      const msg = await readSupabaseError(lookupRes, 'Unable to verify credentials.');
      return jsonResponse(502, { error: msg });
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

    let settings;
    try {
      settings = await fetchSystemSettings(env);
    } catch (err) {
      return jsonResponse(502, {
        error: err instanceof Error ? err.message : 'Unable to verify login availability.',
      });
    }

    if (!settings.allow_login && candidate.is_admin !== true) {
      return jsonResponse(403, { error: 'Logins are currently paused by Admin.' });
    }

    const updateRes = await fetch(
      `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(candidate.id)}`,
      {
        method: 'PATCH',
        headers: buildSupabaseHeaders(env.supabaseKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        }),
        body: JSON.stringify({ is_online: true }),
      }
    );

    if (!updateRes.ok) {
      const msg = await readSupabaseError(updateRes, 'Signed in, but could not update online status.');
      return jsonResponse(502, { error: msg });
    }

    const updatedRows = await updateRes.json();
    const user = stripPassword(
      Array.isArray(updatedRows) && updatedRows[0] ? updatedRows[0] : { ...candidate, is_online: true }
    );
    const token = createSessionToken(user.id, env.signingSecret);
    return jsonResponse(
      200,
      { user },
      { 'Set-Cookie': buildSessionCookie(token, https) }
    );
  }

  if (method === 'POST' && route === '/auth/logout') {
    const caller = await getAuthenticatedUser(headers, env);
    const targetId = caller?.id || (typeof body.id === 'string' && UUID_REGEX.test(body.id) ? body.id : null);
    if (targetId && caller?.id === targetId) {
      await fetch(
        `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(targetId)}`,
        {
          method: 'PATCH',
          headers: buildSupabaseHeaders(env.supabaseKey, {
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({ is_online: false }),
        }
      ).catch(() => {});
    }
    return jsonResponse(
      200,
      { ok: true },
      { 'Set-Cookie': buildSessionCookie('', https) }
    );
  }

  // -----------------------------------------------------------------------
  // Session Sync (every 6s from client)
  // -----------------------------------------------------------------------
  const sessionMatch = route.match(/^\/users\/session\/([^/]+)$/);
  if (method === 'GET' && sessionMatch) {
    const userId = decodeURIComponent(sessionMatch[1]);
    if (!UUID_REGEX.test(userId)) {
      return jsonResponse(404, { error: 'Account not found.', deleted: true });
    }
    try {
      const res = await fetch(
        `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(userId)}&select=${SAFE_USER_FIELDS}&limit=1`,
        { headers: buildSupabaseHeaders(env.supabaseKey) }
      );
      if (!res.ok) {
        const msg = await readSupabaseError(res, 'Temporary sync failure.');
        return jsonResponse(502, { error: msg, transient: true });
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
      // Refresh signed HttpOnly session cookie if caller matches persisted id after restart
      const extraHeaders = {};
      const existingCaller = await getAuthenticatedUser(headers, env);
      if (!existingCaller) {
        const refreshed = createSessionToken(user.id, env.signingSecret);
        extraHeaders['Set-Cookie'] = buildSessionCookie(refreshed, https);
      }
      return jsonResponse(200, { user, blocked: false }, extraHeaders);
    } catch (err) {
      return jsonResponse(503, {
        error: err instanceof Error ? err.message : 'Network error during session sync.',
        transient: true,
      });
    }
  }

  // -----------------------------------------------------------------------
  // Users Directory & Admin Operations
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/users') {
    const res = await fetch(
      `${env.supabaseUrl}/rest/v1/app_users?select=${SAFE_USER_FIELDS}&order=created_at.desc`,
      { headers: buildSupabaseHeaders(env.supabaseKey) }
    );
    if (!res.ok) {
      const msg = await readSupabaseError(res, 'Failed to load workspace members.');
      return jsonResponse(res.status, { error: msg });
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
    const avatarUrl = validateAvatarUrl(body.avatar_url, env.supabaseUrl);
    const hashedPassword = hashPassword(password);

    const createRes = await fetch(`${env.supabaseUrl}/rest/v1/app_users`, {
      method: 'POST',
      headers: buildSupabaseHeaders(env.supabaseKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      }),
      body: JSON.stringify({
        username,
        password: hashedPassword,
        avatar_url: avatarUrl,
        theme_preference: 'dark',
        is_online: false,
        is_admin: body.is_admin !== false,
        is_blocked: false,
      }),
    });

    if (!createRes.ok) {
      if (createRes.status === 409) {
        return jsonResponse(409, { error: 'A member with that Name already exists.' });
      }
      const msg = await readSupabaseError(createRes, 'Failed to add member.');
      return jsonResponse(createRes.status, { error: msg });
    }
    const rows = await createRes.json();
    return jsonResponse(201, { user: stripPassword(Array.isArray(rows) ? rows[0] : rows) });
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
        if (body.is_blocked === true) {
          patch.is_online = false;
        }
      }
      if (typeof body.is_online === 'boolean') {
        patch.is_online = body.is_online;
      }
      if (typeof body.avatar_url === 'string') {
        patch.avatar_url = validateAvatarUrl(body.avatar_url, env.supabaseUrl);
      }
      if (Object.keys(patch).length === 0) {
        return jsonResponse(400, { error: 'No valid fields provided for update.' });
      }
      const res = await fetch(
        `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(targetId)}`,
        {
          method: 'PATCH',
          headers: buildSupabaseHeaders(env.supabaseKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          }),
          body: JSON.stringify(patch),
        }
      );
      if (!res.ok) {
        const msg = await readSupabaseError(res, 'Failed to update member.');
        return jsonResponse(res.status, { error: msg });
      }
      const rows = await res.json();
      if (!Array.isArray(rows) || rows.length === 0) {
        return jsonResponse(404, { error: 'Member not found.' });
      }
      return jsonResponse(200, { user: stripPassword(rows[0]) });
    }

    if (method === 'DELETE') {
      const res = await fetch(
        `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(targetId)}`,
        {
          method: 'DELETE',
          headers: buildSupabaseHeaders(env.supabaseKey, {
            Prefer: 'return=representation',
          }),
        }
      );
      if (!res.ok) {
        const msg = await readSupabaseError(res, 'Failed to remove member.');
        return jsonResponse(res.status, { error: msg });
      }
      return jsonResponse(200, { ok: true, id: targetId });
    }
  }

  // -----------------------------------------------------------------------
  // Files / App Items
  // -----------------------------------------------------------------------
  if (method === 'GET' && route === '/items') {
    const res = await fetch(
      `${env.supabaseUrl}/rest/v1/app_items?select=id,title,description,file_url,file_name,created_by,created_at&order=created_at.desc`,
      { headers: buildSupabaseHeaders(env.supabaseKey) }
    );
    if (!res.ok) {
      const msg = await readSupabaseError(res, 'Failed to load files.');
      return jsonResponse(res.status, { error: msg });
    }
    const items = await res.json();
    return jsonResponse(200, { items: Array.isArray(items) ? items : [] });
  }

  if (method === 'POST' && route === '/items') {
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) {
      return jsonResponse(401, { error: 'Please sign in to upload files.' });
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64 : '';
    const originalFileName = typeof body.fileName === 'string' ? body.fileName : '';
    const mimeType = String(body.mimeType || 'application/octet-stream').toLowerCase();

    if (!title) {
      return jsonResponse(400, { error: 'Title is required.' });
    }
    if (!fileBase64 || !originalFileName) {
      return jsonResponse(400, { error: 'Please choose a file to upload.' });
    }

    const normalizedMime = ALLOWED_UPLOAD_MIMES.has(mimeType)
      ? mimeType
      : 'application/octet-stream';
    const base64Clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
    const buffer = Buffer.from(base64Clean, 'base64');

    if (buffer.length === 0) {
      return jsonResponse(400, { error: 'The selected file is empty.' });
    }
    if (buffer.length > MAX_FILE_BYTES) {
      return jsonResponse(413, { error: 'File exceeds the 10 MB maximum size limit.' });
    }

    const storedName = `${Date.now()}_${sanitizeFilename(originalFileName)}`;
    const uploadRes = await fetch(
      `${env.supabaseUrl}/storage/v1/object/${STORAGE_BUCKET}/${storedName}`,
      {
        method: 'POST',
        headers: buildSupabaseHeaders(env.supabaseKey, {
          'Content-Type': normalizedMime,
          'x-upsert': 'false',
        }),
        body: buffer,
      }
    );

    if (!uploadRes.ok) {
      const msg = await readSupabaseError(uploadRes, 'Failed to upload file to storage.');
      return jsonResponse(uploadRes.status, { error: msg });
    }

    const publicUrl = `${env.supabaseUrl}/storage/v1/object/public/${STORAGE_BUCKET}/${storedName}`;

    const insertRes = await fetch(`${env.supabaseUrl}/rest/v1/app_items`, {
      method: 'POST',
      headers: buildSupabaseHeaders(env.supabaseKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      }),
      body: JSON.stringify({
        title,
        description,
        file_url: publicUrl,
        file_name: storedName,
        created_by: caller.username,
      }),
    });

    if (!insertRes.ok) {
      // Attempt cleanup of orphaned storage file
      await fetch(
        `${env.supabaseUrl}/storage/v1/object/${STORAGE_BUCKET}/${storedName}`,
        {
          method: 'DELETE',
          headers: buildSupabaseHeaders(env.supabaseKey),
        }
      ).catch(() => {});
      const msg = await readSupabaseError(insertRes, 'Failed to save file metadata.');
      return jsonResponse(insertRes.status, { error: msg });
    }

    const rows = await insertRes.json();
    return jsonResponse(201, { item: Array.isArray(rows) ? rows[0] : rows });
  }

  const itemIdMatch = route.match(/^\/items\/([^/]+)$/);
  if (method === 'DELETE' && itemIdMatch) {
    const itemId = decodeURIComponent(itemIdMatch[1]);
    if (!UUID_REGEX.test(itemId)) {
      return jsonResponse(400, { error: 'Invalid file ID.' });
    }
    const caller = await getAuthenticatedUser(headers, env);
    if (!caller) {
      return jsonResponse(401, { error: 'Please sign in to delete files.' });
    }

    const lookupRes = await fetch(
      `${env.supabaseUrl}/rest/v1/app_items?id=eq.${encodeURIComponent(itemId)}&select=id,file_url,file_name&limit=1`,
      { headers: buildSupabaseHeaders(env.supabaseKey) }
    );
    if (!lookupRes.ok) {
      const msg = await readSupabaseError(lookupRes, 'Failed to locate file record.');
      return jsonResponse(lookupRes.status, { error: msg });
    }
    const rows = await lookupRes.json();
    const record = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (!record) {
      return jsonResponse(404, { error: 'File record not found.' });
    }

    const delDbRes = await fetch(
      `${env.supabaseUrl}/rest/v1/app_items?id=eq.${encodeURIComponent(itemId)}`,
      {
        method: 'DELETE',
        headers: buildSupabaseHeaders(env.supabaseKey),
      }
    );
    if (!delDbRes.ok) {
      const msg = await readSupabaseError(delDbRes, 'Failed to delete file record.');
      return jsonResponse(delDbRes.status, { error: msg });
    }

    const storagePath =
      extractStoragePathFromUrl(record.file_url, env.supabaseUrl) ||
      (record.file_name && !String(record.file_name).includes('..')
        ? String(record.file_name).replace(/^\/+/, '')
        : null);

    if (storagePath) {
      await fetch(
        `${env.supabaseUrl}/storage/v1/object/${STORAGE_BUCKET}/${storagePath}`,
        {
          method: 'DELETE',
          headers: buildSupabaseHeaders(env.supabaseKey),
        }
      ).catch(() => {});
    }

    return jsonResponse(200, { ok: true, id: itemId });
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
