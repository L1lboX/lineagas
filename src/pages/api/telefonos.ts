import type { APIRoute } from 'astro';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { dbError, getPool, json } from '../../lib/db';
import { requireAuth } from '../../lib/auth';

export const prerender = false;

export const GET: APIRoute = async () => {
  try {
    const [rows] = await getPool().query<RowDataPacket[]>(
      'SELECT id, etiqueta, numero, whatsapp, activo FROM telefonos ORDER BY id ASC'
    );
    return json(rows);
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

    const numero = body?.numero !== undefined ? String(body.numero).trim() : null;
    if (numero !== null && !numero) return json({ error: 'El número no puede estar vacío' }, 400);

    const pool = getPool();
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE telefonos
       SET numero = COALESCE(?, numero),
           activo = COALESCE(?, activo)
       WHERE id = ?`,
      [numero, typeof body?.activo === 'boolean' ? body.activo : null, id]
    );
    if (res.affectedRows === 0) return json({ error: 'Teléfono no encontrado' }, 404);

    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, etiqueta, numero, whatsapp, activo FROM telefonos WHERE id = ?',
      [id]
    );
    return json(rows[0]);
  } catch (err) {
    return dbError(err);
  }
};
