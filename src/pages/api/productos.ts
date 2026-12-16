import type { APIRoute } from 'astro';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { dbError, getPool, json, parseImageFile } from '../../lib/db';
import { requireAuth } from '../../lib/auth';

export const prerender = false;

const CATEGORIAS = new Set(['balon_10kg_normal', 'balon_10kg_premium', 'balon_45kg', 'kit']);

function parsePrice(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

function mapProduct(row: RowDataPacket) {
  const ts = row.actualizado_en ? new Date(row.actualizado_en).getTime() : Date.now();
  return {
    id: row.id,
    marca_id: row.marca_id,
    marca_nombre: row.marca_nombre ?? null,
    categoria: row.categoria,
    precio: row.precio,
    precio_descuento: row.precio_descuento,
    url_imagen: `/api/imagen?tipo=producto&id=${row.id}&v=${ts}`,
    activo: Boolean(row.activo),
    orden: row.orden,
  };
}

export const GET: APIRoute = async () => {
  try {
    const [rows] = await getPool().query<RowDataPacket[]>(
      `SELECT p.id, p.marca_id, m.nombre AS marca_nombre, p.categoria,
              p.precio, p.precio_descuento, p.activo, p.orden, p.actualizado_en
       FROM productos p
       LEFT JOIN marcas m ON m.id = p.marca_id
       ORDER BY p.orden ASC, p.id ASC`
    );
    return json(rows.map(mapProduct));
  } catch (err) {
    return dbError(err);
  }
};

export const POST: APIRoute = async ({ request }) => {
  const denied = requireAuth(request);
  if (denied) return denied;
  try {
    const form = await request.formData();
    const categoria = String(form.get('categoria') ?? '');
    const precio = parsePrice(form.get('precio'));
    const precioDescuento = parsePrice(form.get('precio_descuento'));
    const marcaRaw = form.get('marca_id');
    const marcaId = marcaRaw ? Number(marcaRaw) : null;

    if (!CATEGORIAS.has(categoria)) return json({ error: 'Categoría inválida' }, 400);
    if (precio === null || Number.isNaN(precio)) return json({ error: 'Precio inválido' }, 400);
    if (Number.isNaN(precioDescuento) || (precioDescuento !== null && precioDescuento >= precio)) {
      return json({ error: 'El precio de descuento debe ser menor al precio normal' }, 400);
    }

    const parsedImg = await parseImageFile(form.get('imagen'));
    if ('error' in parsedImg) return json({ error: parsedImg.error }, 400);

    const pool = getPool();
    const [res] = await pool.query<ResultSetHeader>(
      `INSERT INTO productos (marca_id, categoria, precio, precio_descuento, imagen, imagen_tipo, activo, orden)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [marcaId, categoria, precio, precioDescuento, parsedImg.buffer, parsedImg.mime, true, 0]
    );
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT p.id, p.marca_id, m.nombre AS marca_nombre, p.categoria,
              p.precio, p.precio_descuento, p.activo, p.orden, p.actualizado_en
       FROM productos p LEFT JOIN marcas m ON m.id = p.marca_id
       WHERE p.id = ?`,
      [res.insertId]
    );
    return json(mapProduct(rows[0]), 201);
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
    let body: Record<string, unknown> = {};
    let fileEntry: unknown = null;

    if (isMultipart) {
      const form = await request.formData();
      id = Number(form.get('id'));
      body = {
        marca_id: form.get('marca_id'),
        categoria: form.get('categoria'),
        precio: form.get('precio'),
        precio_descuento: form.get('precio_descuento'),
      };
      fileEntry = form.get('imagen');
    } else {
      body = await request.json();
      id = Number(body?.id);
    }

    if (!Number.isInteger(id) || id <= 0) return json({ error: 'ID inválido' }, 400);

    const precio = body.precio !== undefined ? parsePrice(body.precio) : undefined;
    const precioDescuento =
      body.precio_descuento !== undefined ? parsePrice(body.precio_descuento) : undefined;

    if (precio !== undefined && (precio === null || Number.isNaN(precio))) {
      return json({ error: 'Precio inválido' }, 400);
    }
    if (precioDescuento !== undefined && Number.isNaN(precioDescuento)) {
      return json({ error: 'Precio de descuento inválido' }, 400);
    }

    const sets: string[] = [];
    const params: unknown[] = [];
    const addSet = (col: string, val: unknown) => {
      sets.push(`${col} = ?`);
      params.push(val);
    };

    if (body.marca_id !== undefined) addSet('marca_id', body.marca_id ? Number(body.marca_id) : null);
    if (body.categoria !== undefined) {
      if (!CATEGORIAS.has(String(body.categoria))) return json({ error: 'Categoría inválida' }, 400);
      addSet('categoria', String(body.categoria));
    }
    if (precio !== undefined) addSet('precio', precio);
    if (precioDescuento !== undefined) addSet('precio_descuento', precioDescuento);
    if (typeof body.activo === 'boolean') addSet('activo', body.activo);

    if (fileEntry instanceof File && fileEntry.size > 0) {
      const parsedImg = await parseImageFile(fileEntry);
      if ('error' in parsedImg) return json({ error: parsedImg.error }, 400);
      addSet('imagen', parsedImg.buffer);
      addSet('imagen_tipo', parsedImg.mime);
    }

    if (sets.length === 0) return json({ error: 'Nada que actualizar' }, 400);

    params.push(id);
    const pool = getPool();
    const [res] = await pool.query<ResultSetHeader>(
      `UPDATE productos SET ${sets.join(', ')} WHERE id = ?`,
      params
    );
    if (res.affectedRows === 0) return json({ error: 'Producto no encontrado' }, 404);

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT p.id, p.marca_id, m.nombre AS marca_nombre, p.categoria,
              p.precio, p.precio_descuento, p.activo, p.orden, p.actualizado_en
       FROM productos p LEFT JOIN marcas m ON m.id = p.marca_id
       WHERE p.id = ?`,
      [id]
    );
    return json(mapProduct(rows[0]));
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

    const [res] = await getPool().query<ResultSetHeader>('DELETE FROM productos WHERE id = ?', [id]);
    if (res.affectedRows === 0) return json({ error: 'Producto no encontrado' }, 404);
    return json({ ok: true, id });
  } catch (err) {
    return dbError(err);
  }
};
