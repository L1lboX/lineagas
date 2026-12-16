import type { APIRoute } from 'astro';
import type { RowDataPacket } from 'mysql2/promise';
import { dbError, getPool } from '../../lib/db';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  try {
    const tipo = url.searchParams.get('tipo');
    const id = Number(url.searchParams.get('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return new Response('ID inválido', { status: 400 });
    }

    const table = tipo === 'producto' ? 'productos' : tipo === 'publicidad' ? 'publicidad' : null;
    if (!table) {
      return new Response('Tipo inválido', { status: 400 });
    }

    const [rows] = await getPool().query<RowDataPacket[]>(
      `SELECT imagen, imagen_tipo FROM ${table} WHERE id = ?`,
      [id]
    );
    const row = rows[0];
    if (!row?.imagen) {
      return new Response('Imagen no encontrada', { status: 404 });
    }

    return new Response(new Uint8Array(row.imagen as Buffer), {
      status: 200,
      headers: {
        'Content-Type': String(row.imagen_tipo || 'image/webp'),
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch (err) {
    return dbError(err);
  }
};
