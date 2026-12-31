import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type {IncomingMessage, ServerResponse} from 'node:http';
import path from 'node:path';
import {defineConfig, loadEnv, type Plugin} from 'vite';

const STORAGE_BUCKET = 'app-files';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15 MB to accommodate base64 encoding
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

function buildSupabaseHeaders(supabaseKey: string, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = {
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

function hashPassword(plainPassword: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plainPassword: string, storedPassword: unknown) {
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

function createSessionToken(userId: string, signingSecret: string) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `${userId}.${exp}`;
  const sig = crypto
    .createHmac('sha256', signingSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined, signingSecret: string) {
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

function parseCookies(cookieHeader: string) {
  const cookies: Record<string, string> = {};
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

function buildSessionCookie(token: string, isHttps: boolean) {
  if (!token) {
    return isHttps
      ? `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
      : `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  }
  return isHttps
    ? `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_TTL_SECONDS}`
    : `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

function headerValue(headers: IncomingMessage['headers'], key: string): string {
  const raw = headers[key.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] || '';
  return raw || '';
}

function isRequestHttps(headers: IncomingMessage['headers']) {
  const proto = headerValue(headers, 'x-forwarded-proto').toLowerCase();
  if (proto.includes('https')) return true;
  const origin = headerValue(headers, 'origin').toLowerCase();
  if (origin.startsWith('https://')) return true;
  return false;
}

function isSameOriginOrCustomHeader(headers: IncomingMessage['headers']) {
  if (headerValue(headers, 'x-requested-with') === 'ProjectLiveServer') return true;
  const origin = headerValue(headers, 'origin');
  const host = headerValue(headers, 'x-forwarded-host') || headerValue(headers, 'host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function sanitizeFilename(name: string) {
  const base = String(name || 'file')
    .replace(/[/\\]/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 120);
  return base || 'file';
}

function validateAvatarUrl(avatarUrl: unknown, supabaseUrl: string) {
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
    if (supabaseUrl && parsed.host !== new URL(supabaseUrl).host) {
      return 'color:#10B981';
    }
    return trimmed;
  } catch {
    return 'color:#10B981';
  }
}

function stripPassword(user: Record<string, unknown> | null) {
  if (!user || typeof user !== 'object') return null;
  const {password: _removed, ...safe} = user;
  return safe;
}

function extractStoragePathFromUrl(fileUrl: unknown, supabaseUrl: string) {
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

async function readSupabaseError(res: Response, fallback: string) {
  try {
    const text = await res.text();
    if (!text) return fallback;
    try {
      const parsed = JSON.parse(text) as Record<string, string>;
      return parsed.message || parsed.error || parsed.hint || fallback;
    } catch {
      return text.slice(0, 300);
    }
  } catch {
    return fallback;
  }
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {}
) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function normalizeSupabaseUrl(rawValue: string) {
  return String(rawValue || '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(rest|storage|auth|graphql|functions|realtime)\/v1$/i, '')
    .replace(/\/+$/, '');
}

function buildSupabaseUrl(supabaseUrl: string, relativePath: string) {
  const cleanBase = normalizeSupabaseUrl(supabaseUrl);
  const cleanPath = String(relativePath || '/').startsWith('/')
    ? String(relativePath || '/')
    : `/${String(relativePath || '/')}`;
  return `${cleanBase}${cleanPath}`;
}

function createSupabaseProxyPlugin(envFile: Record<string, string>): Plugin {
  const getEnv = () => {
    const supabaseUrl = normalizeSupabaseUrl(
      process.env.SUPABASE_URL || envFile.SUPABASE_URL || ''
    );
    const supabaseKey = (
      process.env.SUPABASE_ANON_KEY ||
      envFile.SUPABASE_ANON_KEY ||
      ''
    )
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
      .trim();
    const signingSecret =
      (process.env.SESSION_SECRET || envFile.SESSION_SECRET || '').trim() ||
      supabaseKey ||
      FALLBACK_SIGNING_SECRET;
    return {supabaseUrl, supabaseKey, signingSecret};
  };

  const getAuthenticatedUser = async (
    headers: IncomingMessage['headers'],
    env: ReturnType<typeof getEnv>
  ) => {
    const cookies = parseCookies(headerValue(headers, 'cookie'));
    const userId = verifySessionToken(cookies[SESSION_COOKIE_NAME], env.signingSecret);
    if (!userId) return null;
    const res = await fetch(
      buildSupabaseUrl(
        env.supabaseUrl,
        `/rest/v1/app_users?id=eq.${encodeURIComponent(userId)}&select=${SAFE_USER_FIELDS}&limit=1`
      ),
      {headers: buildSupabaseHeaders(env.supabaseKey)}
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    if (rows[0].is_blocked) return null;
    return rows[0];
  };

  const fetchSystemSettings = async (env: ReturnType<typeof getEnv>) => {
    const res = await fetch(
      buildSupabaseUrl(
        env.supabaseUrl,
        '/rest/v1/system_settings?id=eq.1&select=id,allow_login,allow_register&limit=1'
      ),
      {headers: buildSupabaseHeaders(env.supabaseKey)}
    );
    if (!res.ok) {
      throw new Error(await readSupabaseError(res, 'Failed to load system settings.'));
    }
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(rows) || rows.length === 0) {
      return {id: 1, allow_login: true, allow_register: true};
    }
    return {
      id: 1,
      allow_login: rows[0].allow_login !== false,
      allow_register: rows[0].allow_register !== false,
    };
  };

  const middleware = async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ) => {
    // When mounted on '/api', Connect strips '/api' from req.url.
    // Handle both stripped and unstripped URLs safely without new URL().
    const rawUrl = req.url || '/';
    const stripped = rawUrl.replace(/^\/api(?=\/|$|\?)/, '');
    const normalizedUrl = stripped.startsWith('/') ? stripped : `/${stripped}`;
    const pathname = normalizedUrl.split('?')[0].replace(/\/+$/, '') || '/';
    const method = (req.method || 'GET').toUpperCase();
    const env = getEnv();
    const https = isRequestHttps(req.headers);
    void next;

    if (method === 'OPTIONS') {
      sendJson(res, 204, {});
      return;
    }

    try {
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
        if (!isSameOriginOrCustomHeader(req.headers)) {
          sendJson(res, 403, {error: 'Forbidden request origin.'});
          return;
        }
      }

      let body: Record<string, unknown> = {};
      if (['POST', 'PATCH', 'PUT'].includes(method)) {
        let rawBody = '';
        try {
          rawBody = await readRequestBody(req);
        } catch (err) {
          if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
            sendJson(res, 413, {error: 'Upload payload exceeds the 10 MB file size limit.'});
            return;
          }
          throw err;
        }
        if (rawBody.trim().length > 0) {
          try {
            const parsed = JSON.parse(rawBody);
            if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
              sendJson(res, 400, {error: 'Invalid JSON payload.'});
              return;
            }
            body = parsed as Record<string, unknown>;
          } catch {
            sendJson(res, 400, {error: 'Malformed JSON request body.'});
            return;
          }
        }
      }

      // Health & Connection Diagnostics
      if (method === 'GET' && pathname === '/health') {
        if (!env.supabaseUrl || !env.supabaseKey) {
          sendJson(res, 200, {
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
          return;
        }

        const dbCheck = async () => {
          const start = Date.now();
          try {
            const r = await fetch(
              buildSupabaseUrl(env.supabaseUrl, '/rest/v1/app_users?select=id&limit=1'),
              {headers: buildSupabaseHeaders(env.supabaseKey)}
            );
            const latencyMs = Date.now() - start;
            if (!r.ok) {
              return {
                ok: false,
                latencyMs,
                status: r.status,
                error: await readSupabaseError(r, `HTTP ${r.status} querying app_users`),
              };
            }
            return {ok: true, latencyMs, status: r.status};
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
            const r = await fetch(
              buildSupabaseUrl(env.supabaseUrl, `/storage/v1/object/list/${STORAGE_BUCKET}`),
              {
                method: 'POST',
                headers: buildSupabaseHeaders(env.supabaseKey, {
                  'Content-Type': 'application/json',
                }),
                body: JSON.stringify({limit: 1, offset: 0, prefix: ''}),
              }
            );
            const latencyMs = Date.now() - start;
            if (!r.ok) {
              return {
                ok: false,
                latencyMs,
                status: r.status,
                error: await readSupabaseError(
                  r,
                  `HTTP ${r.status} accessing bucket "${STORAGE_BUCKET}"`
                ),
              };
            }
            return {ok: true, latencyMs, status: r.status};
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
        sendJson(res, 200, {
          configured: true,
          checkedAt: new Date().toISOString(),
          db,
          storage,
        });
        return;
      }

      if (!env.supabaseUrl || !env.supabaseKey) {
        sendJson(res, 503, {
          error: 'Backend connection is not configured. Missing server credentials.',
        });
        return;
      }

      // System Settings
      if (method === 'GET' && pathname === '/settings') {
        try {
          const settings = await fetchSystemSettings(env);
          sendJson(res, 200, settings);
        } catch (err) {
          sendJson(res, 502, {
            error: err instanceof Error ? err.message : 'Could not fetch system settings.',
          });
        }
        return;
      }

      if (method === 'PATCH' && pathname === '/settings') {
        const caller = await getAuthenticatedUser(req.headers, env);
        if (!caller || !caller.is_admin) {
          sendJson(res, 403, {error: 'Admin privileges required.'});
          return;
        }
        const patch: Record<string, unknown> = {id: 1};
        if (typeof body.allow_login === 'boolean') patch.allow_login = body.allow_login;
        if (typeof body.allow_register === 'boolean') patch.allow_register = body.allow_register;

        const r = await fetch(`${env.supabaseUrl}/rest/v1/system_settings?on_conflict=id`, {
          method: 'POST',
          headers: buildSupabaseHeaders(env.supabaseKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=representation,resolution=merge-duplicates',
          }),
          body: JSON.stringify(patch),
        });
        if (!r.ok) {
          sendJson(res, r.status, {
            error: await readSupabaseError(r, 'Failed to update system settings.'),
          });
          return;
        }
        const rows = (await r.json()) as Array<Record<string, unknown>>;
        const updated = Array.isArray(rows) && rows[0] ? rows[0] : patch;
        sendJson(res, 200, {
          id: 1,
          allow_login: updated.allow_login !== false,
          allow_register: updated.allow_register !== false,
        });
        return;
      }

      // Avatar Upload
      if (method === 'POST' && pathname === '/avatars') {
        const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64 : '';
        const fileName = typeof body.fileName === 'string' ? body.fileName : 'avatar.png';
        const mimeType = String(body.mimeType || 'image/png').toLowerCase();
        if (!fileBase64) {
          sendJson(res, 400, {error: 'Image data is required.'});
          return;
        }
        if (!ALLOWED_AVATAR_MIMES.has(mimeType)) {
          sendJson(res, 400, {error: 'Only PNG, JPEG, GIF, or WebP images are allowed.'});
          return;
        }
        const clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
        const buffer = Buffer.from(clean, 'base64');
        if (buffer.length === 0) {
          sendJson(res, 400, {error: 'Uploaded image is empty.'});
          return;
        }
        if (buffer.length > MAX_FILE_BYTES) {
          sendJson(res, 413, {error: 'Image must be 10 MB or smaller.'});
          return;
        }
        const storedName = `avatars/${Date.now()}_${sanitizeFilename(fileName)}`;
        const uploadRes = await fetch(
          `${env.supabaseUrl}/storage/v1/object/${STORAGE_BUCKET}/${storedName}`,
          {
            method: 'POST',
            headers: buildSupabaseHeaders(env.supabaseKey, {
              'Content-Type': mimeType,
              'x-upsert': 'false',
            }),
            body: buffer,
          }
        );
        if (!uploadRes.ok) {
          sendJson(res, uploadRes.status, {
            error: await readSupabaseError(uploadRes, 'Failed to upload avatar image.'),
          });
          return;
        }
        sendJson(res, 201, {
          url: `${env.supabaseUrl}/storage/v1/object/public/${STORAGE_BUCKET}/${storedName}`,
          fileName: storedName,
        });
        return;
      }

      // Auth: Register
      if (method === 'POST' && pathname === '/auth/register') {
        let settings;
        try {
          settings = await fetchSystemSettings(env);
        } catch (err) {
          sendJson(res, 502, {
            error: err instanceof Error ? err.message : 'Unable to verify registration availability.',
          });
          return;
        }
        if (!settings.allow_register) {
          sendJson(res, 403, {error: 'Registration is currently closed by Admin.'});
          return;
        }

        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (!username) {
          sendJson(res, 400, {error: 'Name is required.'});
          return;
        }
        if (!password) {
          sendJson(res, 400, {error: 'Password is required.'});
          return;
        }

        const avatarUrl = validateAvatarUrl(body.avatar_url, env.supabaseUrl);
        const createRes = await fetch(`${env.supabaseUrl}/rest/v1/app_users`, {
          method: 'POST',
          headers: buildSupabaseHeaders(env.supabaseKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          }),
          body: JSON.stringify({
            username,
            password: hashPassword(password),
            avatar_url: avatarUrl,
            theme_preference: 'dark',
            is_online: true,
            is_admin: true,
            is_blocked: false,
          }),
        });

        if (!createRes.ok) {
          if (createRes.status === 409) {
            sendJson(res, 409, {error: 'That Name is already registered. Please sign in.'});
            return;
          }
          const msg = await readSupabaseError(createRes, 'Could not create account.');
          if (msg.toLowerCase().includes('duplicate') || msg.toLowerCase().includes('unique')) {
            sendJson(res, 409, {error: 'That Name is already registered. Please sign in.'});
            return;
          }
          sendJson(res, createRes.status, {error: msg});
          return;
        }

        const createdRows = (await createRes.json()) as Array<Record<string, unknown>>;
        const user = stripPassword(Array.isArray(createdRows) ? createdRows[0] : null);
        if (!user || typeof user.id !== 'string') {
          sendJson(res, 502, {error: 'Account created but no user profile was returned.'});
          return;
        }
        const token = createSessionToken(user.id, env.signingSecret);
        sendJson(res, 201, {user}, {'Set-Cookie': buildSessionCookie(token, https)});
        return;
      }

      // Auth: Login
      if (method === 'POST' && pathname === '/auth/login') {
        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (!username || !password) {
          sendJson(res, 400, {error: 'Please enter both Name and Password.'});
          return;
        }

        const lookupRes = await fetch(
          `${env.supabaseUrl}/rest/v1/app_users?username=eq.${encodeURIComponent(username)}&select=${SAFE_USER_FIELDS},password&limit=1`,
          {headers: buildSupabaseHeaders(env.supabaseKey)}
        );
        if (!lookupRes.ok) {
          sendJson(res, 502, {
            error: await readSupabaseError(lookupRes, 'Unable to verify credentials.'),
          });
          return;
        }

        const rows = (await lookupRes.json()) as Array<Record<string, unknown>>;
        if (!Array.isArray(rows) || rows.length === 0) {
          sendJson(res, 401, {error: 'Invalid Name or Password.'});
          return;
        }

        const candidate = rows[0];
        if (!verifyPassword(password, candidate.password)) {
          sendJson(res, 401, {error: 'Invalid Name or Password.'});
          return;
        }

        if (candidate.is_blocked === true) {
          sendJson(res, 403, {error: 'Your account has been blocked by the Admin.'});
          return;
        }

        let settings;
        try {
          settings = await fetchSystemSettings(env);
        } catch (err) {
          sendJson(res, 502, {
            error: err instanceof Error ? err.message : 'Unable to verify login availability.',
          });
          return;
        }

        if (!settings.allow_login && candidate.is_admin !== true) {
          sendJson(res, 403, {error: 'Logins are currently paused by Admin.'});
          return;
        }

        const updateRes = await fetch(
          `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(String(candidate.id))}`,
          {
            method: 'PATCH',
            headers: buildSupabaseHeaders(env.supabaseKey, {
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            }),
            body: JSON.stringify({is_online: true}),
          }
        );

        if (!updateRes.ok) {
          sendJson(res, 502, {
            error: await readSupabaseError(updateRes, 'Could not update online status.'),
          });
          return;
        }

        const updatedRows = (await updateRes.json()) as Array<Record<string, unknown>>;
        const user = stripPassword(
          Array.isArray(updatedRows) && updatedRows[0]
            ? updatedRows[0]
            : {...candidate, is_online: true}
        );
        const token = createSessionToken(String(candidate.id), env.signingSecret);
        sendJson(res, 200, {user}, {'Set-Cookie': buildSessionCookie(token, https)});
        return;
      }

      // Auth: Logout
      if (method === 'POST' && pathname === '/auth/logout') {
        const caller = await getAuthenticatedUser(req.headers, env);
        if (caller && typeof caller.id === 'string') {
          await fetch(
            `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(caller.id)}`,
            {
              method: 'PATCH',
              headers: buildSupabaseHeaders(env.supabaseKey, {
                'Content-Type': 'application/json',
              }),
              body: JSON.stringify({is_online: false}),
            }
          ).catch(() => {});
        }
        sendJson(res, 200, {ok: true}, {'Set-Cookie': buildSessionCookie('', https)});
        return;
      }

      // Session Sync (every 6 seconds)
      const sessionMatch = pathname.match(/^\/users\/session\/([^/]+)$/);
      if (method === 'GET' && sessionMatch) {
        const userId = decodeURIComponent(sessionMatch[1]);
        if (!UUID_REGEX.test(userId)) {
          sendJson(res, 404, {error: 'Account not found.', deleted: true});
          return;
        }
        const r = await fetch(
          `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(userId)}&select=${SAFE_USER_FIELDS}&limit=1`,
          {headers: buildSupabaseHeaders(env.supabaseKey)}
        );
        if (!r.ok) {
          sendJson(res, 502, {
            error: await readSupabaseError(r, 'Temporary sync failure.'),
            transient: true,
          });
          return;
        }
        const rows = (await r.json()) as Array<Record<string, unknown>>;
        if (!Array.isArray(rows) || rows.length === 0) {
          sendJson(res, 404, {error: 'Account has been removed.', deleted: true});
          return;
        }
        const user = rows[0];
        if (user.is_blocked === true) {
          sendJson(
            res,
            200,
            {user, blocked: true},
            {'Set-Cookie': buildSessionCookie('', https)}
          );
          return;
        }
        const extraHeaders: Record<string, string> = {};
        const existingCaller = await getAuthenticatedUser(req.headers, env);
        if (!existingCaller && typeof user.id === 'string') {
          extraHeaders['Set-Cookie'] = buildSessionCookie(
            createSessionToken(user.id, env.signingSecret),
            https
          );
        }
        sendJson(res, 200, {user, blocked: false}, extraHeaders);
        return;
      }

      // Users list
      if (method === 'GET' && pathname === '/users') {
        const r = await fetch(
          `${env.supabaseUrl}/rest/v1/app_users?select=${SAFE_USER_FIELDS}&order=created_at.desc`,
          {headers: buildSupabaseHeaders(env.supabaseKey)}
        );
        if (!r.ok) {
          sendJson(res, r.status, {
            error: await readSupabaseError(r, 'Failed to load workspace members.'),
          });
          return;
        }
        const users = await r.json();
        sendJson(res, 200, {users: Array.isArray(users) ? users : []});
        return;
      }

      // Admin: Add member
      if (method === 'POST' && pathname === '/users') {
        const caller = await getAuthenticatedUser(req.headers, env);
        if (!caller || !caller.is_admin) {
          sendJson(res, 403, {error: 'Admin privileges required to add members.'});
          return;
        }
        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (!username || !password) {
          sendJson(res, 400, {error: 'Name and Password are required.'});
          return;
        }
        const createRes = await fetch(`${env.supabaseUrl}/rest/v1/app_users`, {
          method: 'POST',
          headers: buildSupabaseHeaders(env.supabaseKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          }),
          body: JSON.stringify({
            username,
            password: hashPassword(password),
            avatar_url: validateAvatarUrl(body.avatar_url, env.supabaseUrl),
            theme_preference: 'dark',
            is_online: false,
            is_admin: body.is_admin !== false,
            is_blocked: false,
          }),
        });
        if (!createRes.ok) {
          if (createRes.status === 409) {
            sendJson(res, 409, {error: 'A member with that Name already exists.'});
            return;
          }
          sendJson(res, createRes.status, {
            error: await readSupabaseError(createRes, 'Failed to add member.'),
          });
          return;
        }
        const rows = (await createRes.json()) as Array<Record<string, unknown>>;
        sendJson(res, 201, {user: stripPassword(Array.isArray(rows) ? rows[0] : null)});
        return;
      }

      // Admin: Block / Unblock / Remove member
      const userIdMatch = pathname.match(/^\/users\/([^/]+)$/);
      if (userIdMatch && (method === 'PATCH' || method === 'DELETE')) {
        const targetId = decodeURIComponent(userIdMatch[1]);
        if (!UUID_REGEX.test(targetId)) {
          sendJson(res, 400, {error: 'Invalid user ID.'});
          return;
        }
        const caller = await getAuthenticatedUser(req.headers, env);
        if (!caller || !caller.is_admin) {
          sendJson(res, 403, {error: 'Admin privileges required.'});
          return;
        }

        if (method === 'PATCH') {
          const patch: Record<string, unknown> = {};
          if (typeof body.is_blocked === 'boolean') {
            patch.is_blocked = body.is_blocked;
            if (body.is_blocked === true) patch.is_online = false;
          }
          if (typeof body.is_online === 'boolean') patch.is_online = body.is_online;
          if (typeof body.avatar_url === 'string') {
            patch.avatar_url = validateAvatarUrl(body.avatar_url, env.supabaseUrl);
          }
          if (Object.keys(patch).length === 0) {
            sendJson(res, 400, {error: 'No valid fields provided for update.'});
            return;
          }
          const r = await fetch(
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
          if (!r.ok) {
            sendJson(res, r.status, {
              error: await readSupabaseError(r, 'Failed to update member.'),
            });
            return;
          }
          const rows = (await r.json()) as Array<Record<string, unknown>>;
          if (!Array.isArray(rows) || rows.length === 0) {
            sendJson(res, 404, {error: 'Member not found.'});
            return;
          }
          sendJson(res, 200, {user: stripPassword(rows[0])});
          return;
        }

        const r = await fetch(
          `${env.supabaseUrl}/rest/v1/app_users?id=eq.${encodeURIComponent(targetId)}`,
          {
            method: 'DELETE',
            headers: buildSupabaseHeaders(env.supabaseKey, {
              Prefer: 'return=representation',
            }),
          }
        );
        if (!r.ok) {
          sendJson(res, r.status, {
            error: await readSupabaseError(r, 'Failed to remove member.'),
          });
          return;
        }
        sendJson(res, 200, {ok: true, id: targetId});
        return;
      }

      // Files / App Items
      if (method === 'GET' && pathname === '/items') {
        const r = await fetch(
          `${env.supabaseUrl}/rest/v1/app_items?select=id,title,description,file_url,file_name,created_by,created_at&order=created_at.desc`,
          {headers: buildSupabaseHeaders(env.supabaseKey)}
        );
        if (!r.ok) {
          sendJson(res, r.status, {
            error: await readSupabaseError(r, 'Failed to load files.'),
          });
          return;
        }
        const items = await r.json();
        sendJson(res, 200, {items: Array.isArray(items) ? items : []});
        return;
      }

      if (method === 'POST' && pathname === '/items') {
        const caller = await getAuthenticatedUser(req.headers, env);
        if (!caller) {
          sendJson(res, 401, {error: 'Please sign in to upload files.'});
          return;
        }

        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : '';
        const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64 : '';
        const originalFileName = typeof body.fileName === 'string' ? body.fileName : '';
        const mimeType = String(body.mimeType || 'application/octet-stream').toLowerCase();

        if (!title) {
          sendJson(res, 400, {error: 'Title is required.'});
          return;
        }
        if (!fileBase64 || !originalFileName) {
          sendJson(res, 400, {error: 'Please choose a file to upload.'});
          return;
        }

        const normalizedMime = ALLOWED_UPLOAD_MIMES.has(mimeType)
          ? mimeType
          : 'application/octet-stream';
        const clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
        const buffer = Buffer.from(clean, 'base64');

        if (buffer.length === 0) {
          sendJson(res, 400, {error: 'The selected file is empty.'});
          return;
        }
        if (buffer.length > MAX_FILE_BYTES) {
          sendJson(res, 413, {error: 'File exceeds the 10 MB maximum size limit.'});
          return;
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
          sendJson(res, uploadRes.status, {
            error: await readSupabaseError(uploadRes, 'Failed to upload file to storage.'),
          });
          return;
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
          await fetch(
            `${env.supabaseUrl}/storage/v1/object/${STORAGE_BUCKET}/${storedName}`,
            {
              method: 'DELETE',
              headers: buildSupabaseHeaders(env.supabaseKey),
            }
          ).catch(() => {});
          sendJson(res, insertRes.status, {
            error: await readSupabaseError(insertRes, 'Failed to save file metadata.'),
          });
          return;
        }

        const rows = (await insertRes.json()) as Array<Record<string, unknown>>;
        sendJson(res, 201, {item: Array.isArray(rows) ? rows[0] : rows});
        return;
      }

      const itemIdMatch = pathname.match(/^\/items\/([^/]+)$/);
      if (method === 'DELETE' && itemIdMatch) {
        const itemId = decodeURIComponent(itemIdMatch[1]);
        if (!UUID_REGEX.test(itemId)) {
          sendJson(res, 400, {error: 'Invalid file ID.'});
          return;
        }
        const caller = await getAuthenticatedUser(req.headers, env);
        if (!caller) {
          sendJson(res, 401, {error: 'Please sign in to delete files.'});
          return;
        }

        const lookupRes = await fetch(
          `${env.supabaseUrl}/rest/v1/app_items?id=eq.${encodeURIComponent(itemId)}&select=id,file_url,file_name&limit=1`,
          {headers: buildSupabaseHeaders(env.supabaseKey)}
        );
        if (!lookupRes.ok) {
          sendJson(res, lookupRes.status, {
            error: await readSupabaseError(lookupRes, 'Failed to locate file record.'),
          });
          return;
        }
        const rows = (await lookupRes.json()) as Array<Record<string, unknown>>;
        const record = Array.isArray(rows) && rows[0] ? rows[0] : null;
        if (!record) {
          sendJson(res, 404, {error: 'File record not found.'});
          return;
        }

        const delDbRes = await fetch(
          `${env.supabaseUrl}/rest/v1/app_items?id=eq.${encodeURIComponent(itemId)}`,
          {
            method: 'DELETE',
            headers: buildSupabaseHeaders(env.supabaseKey),
          }
        );
        if (!delDbRes.ok) {
          sendJson(res, delDbRes.status, {
            error: await readSupabaseError(delDbRes, 'Failed to delete file record.'),
          });
          return;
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

        sendJson(res, 200, {ok: true, id: itemId});
        return;
      }

      sendJson(res, 404, {error: `API route not found: ${method} ${pathname}`});
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Unexpected server proxy error.',
      });
    }
  };

  return {
    name: 'supabase-api-proxy',
    configureServer(server) {
      server.middlewares.use('/api', middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api', middleware);
    },
  };
}

export default defineConfig(({mode}) => {
  const envFile = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      createSupabaseProxyPlugin(envFile),
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
