import type { IncomingMessage, ServerResponse } from 'node:http';

export interface RouteRequest {
  method: string;
  url: string;
  pathname: string;
  query: URLSearchParams;
  params: Record<string, string>;
  headers: IncomingMessage['headers'];
  body: unknown;
  rawReq: IncomingMessage;
}

export interface RouteResponse {
  status(code: number): RouteResponse;
  json(payload: unknown): void;
  send(content: string | Buffer, contentType?: string): void;
  setHeader(name: string, value: string): void;
}

export type RouteHandler = (req: RouteRequest, res: RouteResponse) => Promise<void> | void;

interface RegisteredRoute {
  method: string;
  segments: string[];
  handler: RouteHandler;
}

export class ApiRouter {
  private routes: RegisteredRoute[] = [];

  add(method: string, path: string, handler: RouteHandler) {
    const segments = path.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    this.routes.push({ method: method.toUpperCase(), segments, handler });
  }

  get(path: string, handler: RouteHandler) {
    this.add('GET', path, handler);
  }
  post(path: string, handler: RouteHandler) {
    this.add('POST', path, handler);
  }
  patch(path: string, handler: RouteHandler) {
    this.add('PATCH', path, handler);
  }
  delete(path: string, handler: RouteHandler) {
    this.add('DELETE', path, handler);
  }

  match(method: string, pathname: string): { handler: RouteHandler; params: Record<string, string> } | null {
    const reqSegs = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    const upper = method.toUpperCase();
    for (const route of this.routes) {
      if (route.method !== upper) continue;
      if (route.segments.length !== reqSegs.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < route.segments.length; i++) {
        const expected = route.segments[i];
        const actual = decodeURIComponent(reqSegs[i]);
        if (expected.startsWith(':')) {
          params[expected.slice(1)] = actual;
        } else if (expected !== actual) {
          ok = false;
          break;
        }
      }
      if (ok) return { handler: route.handler, params };
    }
    return null;
  }
}

export async function readJsonBody(req: IncomingMessage, maxBytes = 12 * 1024 * 1024): Promise<unknown> {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'DELETE') return {};
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function resolvePreviewOrigin(req?: IncomingMessage): string | null {
  if (!req) return null;
  const rawHost = req.headers['x-forwarded-host'] || req.headers.host;
  const hostVal = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  if (!hostVal || typeof hostVal !== 'string') return null;
  const cleanHost = hostVal.split(',')[0].trim();
  if (!/^[a-zA-Z0-9.-]+(:\d+)?$/.test(cleanHost)) return null;
  const rawProto = req.headers['x-forwarded-proto'];
  const protoVal = Array.isArray(rawProto) ? rawProto[0] : rawProto;
  const proto =
    protoVal === 'http' || cleanHost.startsWith('localhost') || cleanHost.startsWith('127.0.0.1')
      ? 'http'
      : 'https';
  return `${proto}://${cleanHost}`;
}

export function buildContentSecurityPolicy(req?: IncomingMessage): string {
  const isProd = process.env.NODE_ENV === 'production';
  const firebaseAuthSrc =
    'https://accounts.google.com https://apis.google.com https://*.firebaseapp.com https://www.gstatic.com';
  const mapsScriptSrc = 'https://maps.googleapis.com https://maps.gstatic.com';

  if (isProd) {
    return [
      "default-src 'self'",
      `script-src 'self' ${firebaseAuthSrc} ${mapsScriptSrc}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.ggpht.com https://lh3.googleusercontent.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self' https://*.googleapis.com https://*.gstatic.com https://*.firebaseio.com https://*.firebaseapp.com https://accounts.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com",
      `frame-src 'self' ${firebaseAuthSrc}`,
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join('; ');
  }

  const previewOrigin = resolvePreviewOrigin(req);
  const frameAncestors = Array.from(
    new Set([
      "'self'",
      'https://aistudio.google.com',
      'https://*.aistudio.google.com',
      'https://*.run.app',
      ...(previewOrigin ? [previewOrigin] : []),
    ])
  ).join(' ');

  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${firebaseAuthSrc} ${mapsScriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.ggpht.com https://lh3.googleusercontent.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self' https://*.googleapis.com https://*.gstatic.com https://*.firebaseio.com https://*.firebaseapp.com https://accounts.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com ws: wss:",
    `frame-src 'self' ${firebaseAuthSrc}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join('; ');
}

export const BASE_SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export function applySecurityHeaders(res: ServerResponse, req?: IncomingMessage) {
  if (res.headersSent) return;
  for (const [k, v] of Object.entries(BASE_SECURITY_HEADERS)) {
    res.setHeader(k, v);
  }
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('X-Frame-Options', 'DENY');
  } else {
    res.removeHeader('X-Frame-Options');
  }
  res.setHeader('Content-Security-Policy', buildContentSecurityPolicy(req));
}

export function wrapResponse(res: ServerResponse, req?: IncomingMessage): RouteResponse {
  applySecurityHeaders(res, req);
  let code = 200;
  const api: RouteResponse = {
    status(nextCode: number) {
      code = nextCode;
      return api;
    },
    setHeader(name: string, value: string) {
      res.setHeader(name, value);
    },
    json(payload: unknown) {
      if (!res.headersSent) {
        res.statusCode = code;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify(payload));
    },
    send(content: string | Buffer, contentType = 'text/plain; charset=utf-8') {
      if (!res.headersSent) {
        res.statusCode = code;
        res.setHeader('Content-Type', contentType);
      }
      res.end(content);
    },
  };
  return api;
}
