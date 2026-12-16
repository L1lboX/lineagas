import type { APIRoute } from 'astro';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { dbError, getPool, json, parseImageFile } from '../../lib/db';
import { requireAuth } from '../../lib/auth';

export const prerender = false;

function mapAd(row: RowDataPacket | undefined) {
  if (!row) return null;
  const ts = row.actualizado_en ? new Date(row.actualizado_en).getTime() : Date.now();
  return {
    id: row.id,
    titulo: row.titulo,
    url_imagen: `/api/imagen?tipo=publicidad&id=${row.id}&v=${ts}`,
    activo: Boolean(row.activo),
  };
}

export const GET: APIRoute = async () => {
  try {
    const [rows] = await getPool().query<RowDataPacket[]>(
      'SELECT id, titulo, activo, actualizado_en FROM publicidad ORDER BY id DESC LIMIT 1'
    );
    return json(mapAd(rows[0]));
  } catch (err) {
    return dbError(err);
  }
};

export const POST: APIRoute = async ({ request }) => {
  const denied = requireAuth(request);
  if (denied) return denied;
  try {
    const form = await request.formData();
    const titulo = String(form.get('titulo') ?? '').trim();
    const activo = String(form.get('activo') ?? 'false') === 'true';

    const parsedImg = await parseImageFile(form.get('imagen'));
    if ('error' in parsedImg) return json({ error: parsedImg.error }, 400);

    const pool = getPool();
    if (activo) {
      await pool.query('UPDATE publicidad SET activo = FALSE WHERE activo = TRUE');
    }

    const [res] = await pool.query<ResultSetHeader>(
      'INSERT INTO publicidad (titulo, imagen, imagen_tipo, activo) VALUES (?, ?, ?, ?)',
      [titulo, parsedImg.buffer, parsedImg.mime, activo]
    );
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, titulo, activo, actualizado_en FROM publicidad WHERE id = ?',
      [res.insertId]
    );
    return json(mapAd(rows[0]), 201);
  } catch (err) {
    return dbError(err);
  }
};

export const PATCH: APIRoute = async ({ request }) => {
  const denied = requireAuth(request);
  if (denied) return denied;
  try {
    const contentType = request.headers.get('content-type') ?? '';
    const isMultipart = contentType.includes('multipart/form-data');

    let id = 0;
    let titulo: string | undefined;
    let activo: boolean | undefined;
    let fileEntry: unknown = null;

    if (isMultipart) {
      const form = await request.formData();
      id = Number(form.get('id'));
      titulo = form.get('titulo') !== null ? String(form.get('titulo')).trim() : undefined;
      activo = form.get('activo') !== null ? String(form.get('activo')) === 'true' : undefined;
      fileEntry = form.get('imagen');
    } else {
      const body = await request.json();
      id = Number(body?.id);
      if (body?.titulo !== undefined) titulo = String(body.titulo).trim();
      if (typeof body?.activo === 'boolean') activo = body.activo;
    }

    if (!Number.isInteger(id) || id <= 0) return json({ error: 'ID inválido' }, 400);

    const sets: string[] = [];
    const params: unknown[] = [];
    const addSet = (col: string, val: unknown) => {
      sets.push(`${col} = ?`);
      params.push(val);
    };

    if (titulo !== undefined) addSet('titulo', titulo);
    if (activo !== undefined) addSet('activo', activo);

    if (fileEntry instanceof File && fileEntry.size > 0) {
      const parsedImg = await parseImageFile(fileEntry);
      if ('error' in parsedImg) return json({ error: parsedImg.error }, 400);
      addSet('imagen', parsedImg.buffer);
      addSet('imagen_tipo', parsedImg.mime);
    }

    if (sets.length === 0) return json({ error: 'Nada que actualizar' }, 400);

    const pool = getPool();
    if (activo === true) {
      await pool.query('UPDATE publicidad SET activo = FALSE WHERE id <> ? AND activo = TRUE', [id]);
    }

    params.push(id);
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE publicidad SET ${sets.join(', ')} WHERE id = ?`,
      params
    );
    if (res.affectedRows === 0) return json({ error: 'Publicidad no encontrada' }, 404);

    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, titulo, activo, actualizado_en FROM publicidad WHERE id = ?',
      [id]
    );
    return json(mapAd(rows[0]));
  } catch (err) {
    return dbError(err);
  }
};
