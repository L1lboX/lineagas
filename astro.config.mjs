import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import node from '@astrojs/node';

export default defineConfig({
  site: 'https://lineagascix.com',
  output: 'server',
  adapter: node({
    mode: 'middleware',
  }),
  integrations: [
    sitemap({
      filter: (page) =>
        !new URL(page).pathname.startsWith('/admin') &&
        !new URL(page).pathname.startsWith('/api/'),
    }),
  ],
});
