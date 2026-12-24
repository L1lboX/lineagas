import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';

const connectionString = process.env.DATABASE_URL ?? import.meta.env.DATABASE_URL;

// shortcut: pool global en memoria; en serverless conviene limitar conexiones o usar un proxy MySQL
export const pool: Pool | null = connectionString
  ? mysql.createPool(connectionString)
  : null;

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureSchemaColumns(): Promise<void> {
  if (!pool) return;
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      try {
        const [cols] = await pool.query<RowDataPacket[]>(
          `SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
           WHERE TABLE_SCHEMA = DATABASE()
             AND ((TABLE_NAME = 'productos' AND COLUMN_NAME = 'oferta_fin')
               OR (TABLE_NAME = 'publicidad' AND COLUMN_NAME = 'enlace'))`
        );
        const hasOfertaFin = cols.some((c) => c.TABLE_NAME === 'productos' && c.COLUMN_NAME === 'oferta_fin');
        const hasEnlace = cols.some((c) => c.TABLE_NAME === 'publicidad' && c.COLUMN_NAME === 'enlace');
        if (!hasOfertaFin) {
          await pool.query('ALTER TABLE productos ADD COLUMN oferta_fin DATETIME NULL AFTER precio_descuento');
        }
        if (!hasEnlace) {
          await pool.query('ALTER TABLE publicidad ADD COLUMN enlace VARCHAR(500) NULL AFTER titulo');
        }
      } catch (err) {
        console.error('[SchemaCheck]', err instanceof Error ? err.message : err);
        schemaReadyPromise = null;
      }
    })();
  }
  await schemaReadyPromise;
}

export function getPool(): Pool {
  if (!pool) {
    throw new Error('DATABASE_URL no está configurada en .env');
  }
  return pool;
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function dbError(err: unknown): Response {
  const message = err instanceof Error ? err.message : 'Error de base de datos';
  const status = message.includes('DATABASE_URL') ? 503 : 500;
  console.error('[Database]', message);
  return json({ error: 'Error interno del servidor' }, status);
}

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB máximo por imagen
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export async function parseImageFile(
  file: unknown
): Promise<{ buffer: Buffer; mime: string } | { error: string }> {
  if (!(file instanceof File) || file.size === 0) {
    return { error: 'Debes seleccionar una imagen válida' };
  }
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { error: 'Formato no permitido. Usa PNG, JPG o WebP' };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { error: 'La imagen supera el límite máximo de 2 MB' };
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  return { buffer, mime: file.type };
}
