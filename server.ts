import http from 'http';
import path from 'path';
import express from 'express';
import dotenv from 'dotenv';
import { createExpressApp } from './src/server/app.ts';
import { initRealtimeServer } from './src/server/realtime.ts';

dotenv.config();

async function startServer() {
  const app = createExpressApp();
  const PORT = Number(process.env.PORT || 3000);

  const server = http.createServer(app);
  initRealtimeServer(server);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath, { dotfiles: 'deny' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`E-RAPOR PQPS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start E-RAPOR PQPS server:', err);
  process.exit(1);
});
