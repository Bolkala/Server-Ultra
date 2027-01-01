import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import type {IncomingMessage, ServerResponse} from 'node:http';
import path from 'node:path';
import {defineConfig, loadEnv, type Plugin} from 'vite';
import {handler as apiHandler} from './netlify/functions/api.js';

const MAX_BODY_BYTES = 15 * 1024 * 1024;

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

function createSupabaseProxyPlugin(envFile: Record<string, string>): Plugin {
  const syncEnv = () => {
    if (!process.env.SUPABASE_URL && envFile.SUPABASE_URL) {
      process.env.SUPABASE_URL = envFile.SUPABASE_URL;
    }
    if (!process.env.SUPABASE_ANON_KEY && envFile.SUPABASE_ANON_KEY) {
      process.env.SUPABASE_ANON_KEY = envFile.SUPABASE_ANON_KEY;
    }
    if (!process.env.SESSION_SECRET && envFile.SESSION_SECRET) {
      process.env.SESSION_SECRET = envFile.SESSION_SECRET;
    }
  };

  const middleware = async (req: IncomingMessage, res: ServerResponse) => {
    syncEnv();
    const rawUrl = req.url || '/';
    const stripped = rawUrl.replace(/^\/api(?=\/|$|\?)/, '');
    const normalized = stripped.startsWith('/') ? stripped : `/${stripped}`;
    const qIndex = normalized.indexOf('?');
    const pathPart = qIndex === -1 ? normalized : normalized.slice(0, qIndex);
    const rawQuery = qIndex === -1 ? '' : normalized.slice(qIndex + 1);
    const method = (req.method || 'GET').toUpperCase();

    let body = '';
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
      try {
        body = await readRequestBody(req);
      } catch (err) {
        res.statusCode = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error:
              err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE'
                ? 'Upload payload exceeds the 10 MB file size limit.'
                : 'Could not read request body.',
          })
        );
        return;
      }
    }

    const headers: Record<string, string> = {};
    for (const [key, val] of Object.entries(req.headers)) {
      if (typeof val === 'string') {
        headers[key] = val;
      } else if (Array.isArray(val)) {
        headers[key] = val.join('; ');
      }
    }

    try {
      const result = await apiHandler({
        httpMethod: method,
        path: pathPart.startsWith('/') ? pathPart : `/${pathPart}`,
        rawQuery,
        headers,
        body,
        isBase64Encoded: false,
      });

      res.statusCode = result.statusCode || 200;
      if (result.headers) {
        for (const [k, v] of Object.entries(result.headers)) {
          res.setHeader(k, String(v));
        }
      }
      res.end(result.body || '');
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Unexpected server proxy error.',
        })
      );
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
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
