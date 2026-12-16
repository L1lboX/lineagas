import type { APIRoute } from 'astro';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { dbError, getPool, json } from '../../lib/db';
import { requireAuth } from '../../lib/auth';

export const prerender = false;

export const GET: APIRoute = async () => {
  try {
    const [rows] = await getPool().query<RowDataPacket[]>(
      'SELECT id, nombre, activo, orden FROM marcas ORDER BY orden ASC, id ASC'
    );
    return json(rows);
  } catch (err) {
    return dbError(err);
  }
};

export const POST: APIRoute = async ({ request }) => {
  const denied = requireAuth(request);
  if (denied) return denied;
  try {
    const body = await request.json();
    const nombre = String(body?.nombre ?? '').trim().replace(/\s+/g, ' ');
    if (!nombre) return json({ error: 'El nombre de la marca es obligatorio' }, 400);

    const pool = getPool();
    const [dup] = await pool.query<RowDataPacket[]>(
      'SELECT id FROM marcas WHERE LOWER(TRIM(nombre)) = LOWER(?)',
      [nombre]
    );
    if (dup.length > 0) {
      return json({ error: `La marca "${nombre}" ya existe` }, 409);
    }

    const [res] = await pool.query<ResultSetHeader>(
      'INSERT INTO marcas (nombre, activo, orden) VALUES (?, ?, ?)',
      [nombre, body?.activo ?? true, Number(body?.orden ?? 0)]
    );
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, nombre, activo, orden FROM marcas WHERE id = ?',
      [res.insertId]
    );
    return json(rows[0], 201);
  } catch (err) {
    return dbError(err);
  }
};

export const PATCH: APIRoute = async ({ request }) => {
  const denied = requireAuth(request);
  if (denied) return denied;
  try {
    const body = await request.json();
    const id = Number(body?.id);
    if (!Number.isInteger(id) || id <= 0) return json({ error: 'ID inválido' }, 400);

    const pool = getPool();
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE marcas
       SET activo = COALESCE(?, activo),
           orden = COALESCE(?, orden)
       WHERE id = ?`,
      [typeof body?.activo === 'boolean' ? body.activo : null, body?.orden ?? null, id]
    );
    if (res.affectedRows === 0) return json({ error: 'Marca no encontrada' }, 404);

    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, nombre, activo, orden FROM marcas WHERE id = ?',
      [id]
    );
    return json(rows[0]);
  } catch (err) {
    return dbError(err);
  }
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const denied = requireAuth(request);
  if (denied) return denied;
  try {
    let id = Number(url.searchParams.get('id'));
    if (!id) {
      const body = await request.json().catch(() => ({}));
      id = Number(body?.id);
    }
    if (!Number.isInteger(id) || id <= 0) return json({ error: 'ID inválido' }, 400);

    const [res] = await getPool().query<ResultSetHeader>('DELETE FROM marcas WHERE id = ?', [id]);
    if (res.affectedRows === 0) return json({ error: 'Marca no encontrada' }, 404);
    return json({ ok: true, id });
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'errno' in err && (err as { errno: number }).errno === 1451) {
      return json({ error: 'No puedes eliminar esta marca porque tiene productos asociados' }, 409);
    }
    return dbError(err);
  }
};
