import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Falta DATABASE_URL en .env');
  process.exit(1);
}

const root = process.cwd();
const conn = await mysql.createConnection({ uri: url, multipleStatements: true });

try {
  await conn.query(fs.readFileSync(path.join(root, 'db/schema.sql'), 'utf8'));
  await conn.query(fs.readFileSync(path.join(root, 'db/seed.sql'), 'utf8'));
  const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM productos');
  console.log(`Base de datos inicializada correctamente (${total} productos).`);
} finally {
  await conn.end();
}
