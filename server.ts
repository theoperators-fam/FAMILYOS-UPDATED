import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { createApiHandler } from './src/server/app.ts';
import { applySecurityHeaders } from './src/server/router.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
};

async function startServer() {
  const apiHandler = createApiHandler();
  let viteMiddleware: ((req: unknown, res: unknown, next: () => void) => void) | null = null;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    viteMiddleware = vite.middlewares as unknown as (
      req: unknown,
      res: unknown,
      next: () => void
    ) => void;
  }

  const distDir = path.resolve(process.cwd(), 'dist');

  const server = createServer(async (req, res) => {
    applySecurityHeaders(res, req);
    const handledApi = await apiHandler(req, res);
    if (handledApi) return;

    if (viteMiddleware) {
      viteMiddleware(req, res, () => {
        if (!res.headersSent) {
          res.statusCode = 404;
          res.end('Not found');
        }
      });
      return;
    }

    const reqUrl = new URL(req.url || '/', 'http://localhost:3000');
    let filePath = path.join(distDir, reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname);
    if (!filePath.startsWith(distDir) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    createReadStream(filePath).pipe(res);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FAMILYOS server running on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
    console.log(
      `FAMILYOS security headers: ${
        isProd
          ? 'PRODUCTION ACTIVE (X-Frame-Options: DENY, strict CSP without unsafe-inline/unsafe-eval)'
          : 'DEVELOPMENT/PREVIEW (X-Frame-Options omitted, AI Studio iframe & Vite HMR allowed)'
      }`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start FAMILYOS server:', err);
  process.exit(1);
});
