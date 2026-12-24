import crypto from 'node:crypto';
import { json } from './db';

const COOKIE_NAME = 'lg_admin';
// shortcut: secreto de respaldo solo para dev local; definir SESSION_SECRET en .env en producción
const SECRET = process.env.SESSION_SECRET ?? import.meta.env.SESSION_SECRET;

if (!SECRET || SECRET.length < 32) {
  throw new Error('SESSION_SECRET no configurado o inseguro');
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function signSession(userId: number, usuario: string): string {
  const exp = Date.now() + 1000 * 60 * 60 * 12; // 12 horas
  const payload = Buffer.from(JSON.stringify({ id: userId, u: usuario, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function isAuthenticated(request: Request): boolean {
  const cookieHeader = request.headers.get('cookie') ?? '';
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`));
  if (!match) return false;

  const [payload, sig] = match[1].split('.');
  if (!payload || !sig) return false;

  const expectedSig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof data?.exp === 'number' && data.exp > Date.now();
  } catch {
    return false;
  }
}

export function requireAuth(request: Request): Response | null {
  if (!isAuthenticated(request)) {
    return json({ error: 'Sesión requerida' }, 401);
  }
  return null;
}

export function sessionCookieHeader(value: string, maxAgeSeconds = 60 * 60 * 12): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

// Protección contra fuerza bruta
// shortcut: rate limit en memoria por proceso; en multi-instancia mover a Redis o tabla MySQL
const MAX_ATTEMPTS = 5;
const LOCK_MS = 5 * 60 * 1000; // 5 minutos de bloqueo
const attempts = new Map<string, { count: number; lockedUntil: number }>();

export function getClientIp(request: Request, clientAddress?: string): string {
  const fwd = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || clientAddress || 'local';
}

export function checkLoginLock(key: string): { locked: boolean; retryAfterSeconds: number; remaining: number } {
  const entry = attempts.get(key);
  if (!entry) return { locked: false, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS };

  const now = Date.now();
  if (entry.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000),
      remaining: 0,
    };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    attempts.delete(key);
    return { locked: false, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS };
  }
  return { locked: false, retryAfterSeconds: 0, remaining: Math.max(0, MAX_ATTEMPTS - entry.count) };
}

export function recordFailedLogin(key: string): { locked: boolean; retryAfterSeconds: number; remaining: number } {
  const current = attempts.get(key);
  const count = (current?.count ?? 0) + 1;
  if (count >= MAX_ATTEMPTS) {
    const lockedUntil = Date.now() + LOCK_MS;
    attempts.set(key, { count, lockedUntil });
    return { locked: true, retryAfterSeconds: Math.ceil(LOCK_MS / 1000), remaining: 0 };
  }
  attempts.set(key, { count, lockedUntil: 0 });
  return { locked: false, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS - count };
}

export function clearLoginAttempts(key: string): void {
  attempts.delete(key);
}
