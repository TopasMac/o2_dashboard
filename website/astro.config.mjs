import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
  site: 'https://www.myhausin.com',
  devToolbar: { enabled: false },
  vite: {
    server: {
      strictPort: true,
      proxy: { '^/api/public/website/inquiries$': 'http://127.0.0.1:8002' },
    },
    preview: { strictPort: true },
  },
  server: { host: '127.0.0.1', port: 4322 },
});
