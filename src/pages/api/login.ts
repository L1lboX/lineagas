import type { APIRoute } from 'astro';
import type { RowDataPacket } from 'mysql2/promise';
import { dbError, getPool, json } from '../../lib/db';
import {
  checkLoginLock,
  clearLoginAttempts,
  getClientIp,
  isAuthenticated,
  recordFailedLogin,
  sessionCookieHeader,
  signSession,
  verifyPassword,
} from '../../lib/auth';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  return json({ authenticated: isAuthenticated(request) });
};

export const POST: APIRoute = async ({ request, clientAddress }) => {
  try {
    const body = await request.json();
    const usuario = String(body?.usuario ?? '').trim();
    const password = String(body?.password ?? '');
    const key = `${getClientIp(request, clientAddress)}:${usuario.toLowerCase() || '*'}`;

    const lockState = checkLoginLock(key);
    if (lockState.locked) {
      return new Response(
        JSON.stringify({
          error: 'Demasiados intentos fallidos. Acceso bloqueado temporalmente.',
          locked: true,
          retryAfterSeconds: lockState.retryAfterSeconds,
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(lockState.retryAfterSeconds),
          },
        }
      );
    }

    if (!usuario || !password) {
      return json({ error: 'Ingresa usuario y contraseña' }, 400);
    }

    const [rows] = await getPool().query<RowDataPacket[]>(
      'SELECT id, nombre, usuario, password_hash, activo FROM usuarios WHERE usuario = ? LIMIT 1',
      [usuario]
    );
    const user = rows[0];
    if (!user || !user.activo || !verifyPassword(password, String(user.password_hash))) {
      const fail = recordFailedLogin(key);
      if (fail.locked) {
        return new Response(
          JSON.stringify({
            error: 'Demasiados intentos fallidos. Acceso bloqueado por 5 minutos.',
            locked: true,
            retryAfterSeconds: fail.retryAfterSeconds,
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': String(fail.retryAfterSeconds),
            },
          }
        );
      }
      return json(
        {
          error: `Usuario o contraseña incorrectos (te quedan ${fail.remaining} ${fail.remaining === 1 ? 'intento' : 'intentos'})`,
          remaining: fail.remaining,
          locked: false,
        },
        401
      );
    }

    clearLoginAttempts(key);
    const token = signSession(Number(user.id), String(user.usuario));
    return new Response(JSON.stringify({ ok: true, nombre: user.nombre, usuario: user.usuario }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': sessionCookieHeader(token),
      },
    });
  } catch (err) {
    return dbError(err);
  }
};

export const DELETE: APIRoute = async () => {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': sessionCookieHeader('', 0),
    },
  });
};
