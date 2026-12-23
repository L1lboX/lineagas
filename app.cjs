const path = require('node:path');
const express = require('express');

process.loadEnvFile(path.join(__dirname, '.env'));
process.env.NODE_ENV = 'production';

async function start() {
  const { handler } = await import('./dist/server/entry.mjs');

  const app = express();

  app.disable('x-powered-by');

  app.use(express.static(
    path.join(__dirname, 'dist/client'),
    { index: false }
  ));

  app.use(handler);

  app.listen(process.env.PORT || 3000);
}

start().catch(error => {
  console.error('Error al iniciar Linea Gas:', error);
  process.exit(1);
});
