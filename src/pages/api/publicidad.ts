import type { APIRoute } from 'astro';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { dbError, ensureSchemaColumns, getPool, json, parseImageFile } from '../../lib/db';
import { requireAuth } from '../../lib/auth';

export const prerender = false;

function parseLink(val: unknown): string | null | undefined {
  if (val === undefined) return undefined;
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return null;
  if (/^(https?:\/\/|\/)/i.test(trimmed)) return trimmed.slice(0, 500);
  return undefined;
}

function isValidLink(val: unknown): boolean {
  const trimmed = String(val ?? '').trim();
  return !trimmed || /^(https?:\/\/|\/)/i.test(trimmed);
}

function mapAd(row: RowDataPacket | undefined) {
  if (!row) return null;
  const ts = row.actualizado_en ? new Date(row.actualizado_en).getTime() : Date.now();
  return {
    id: row.id,
    titulo: row.titulo,
    enlace: row.enlace ? String(row.enlace) : null,
    url_imagen: `/api/imagen?tipo=publicidad&id=${row.id}&v=${ts}`,
    activo: Boolean(row.activo),
  };
}

export const GET: APIRoute = async () => {
  try {
    await ensureSchemaColumns();
    const [rows] = await getPool().query<RowDataPacket[]>(
      'SELECT id, titulo, enlace, activo, actualizado_en FROM publicidad ORDER BY id DESC LIMIT 1'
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
    await ensureSchemaColumns();
    const form = await request.formData();
    const titulo = String(form.get('titulo') ?? '').trim();
    const rawEnlace = form.get('enlace');
    if (rawEnlace !== null && !isValidLink(rawEnlace)) {
      return json({ error: 'El enlace debe empezar con https://, http:// o /' }, 400);
    }
    const enlace = rawEnlace !== null ? parseLink(rawEnlace) ?? null : null;
    const activo = String(form.get('activo') ?? 'false') === 'true';

    const parsedImg = await parseImageFile(form.get('imagen'));
    if ('error' in parsedImg) return json({ error: parsedImg.error }, 400);

    const pool = getPool();
    if (activo) {
      await pool.query('UPDATE publicidad SET activo = FALSE WHERE activo = TRUE');
    }

    const [res] = await pool.query<ResultSetHeader>(
      'INSERT INTO publicidad (titulo, enlace, imagen, imagen_tipo, activo) VALUES (?, ?, ?, ?, ?)',
      [titulo, enlace, parsedImg.buffer, parsedImg.mime, activo]
    );
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT id, titulo, enlace, activo, actualizado_en FROM publicidad WHERE id = ?',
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
    await ensureSchemaColumns();
    const contentType = request.headers.get('content-type') ?? '';
    const isMultipart = contentType.includes('multipart/form-data');

    let id = 0;
    let titulo: string | undefined;
    let enlace: string | null | undefined;
    let activo: boolean | undefined;
    let fileEntry: unknown = null;

    if (isMultipart) {
      const form = await request.formData();
      id = Number(form.get('id'));
      titulo = form.get('titulo') !== null ? String(form.get('titulo')).trim() : undefined;
      if (form.get('enlace') !== null) {
        if (!isValidLink(form.get('enlace'))) {
          return json({ error: 'El enlace debe empezar con https://, http:// o /' }, 400);
        }
        enlace = parseLink(form.get('enlace')) ?? null;
      }
      activo = form.get('activo') !== null ? String(form.get('activo')) === 'true' : undefined;
      fileEntry = form.get('imagen');
    } else {
      const body = await request.json();
      id = Number(body?.id);
      if (body?.titulo !== undefined) titulo = String(body.titulo).trim();
      if (body?.enlace !== undefined) {
        if (!isValidLink(body.enlace)) {
          return json({ error: 'El enlace debe empezar con https://, http:// o /' }, 400);
        }
        enlace = parseLink(body.enlace) ?? null;
      }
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
    if (enlace !== undefined) addSet('enlace', enlace);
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
      'SELECT id, titulo, enlace, activo, actualizado_en FROM publicidad WHERE id = ?',
      [id]
    );
    return json(mapAd(rows[0]));
  } catch (err) {
    return dbError(err);
  }
};
