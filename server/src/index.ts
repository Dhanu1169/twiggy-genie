import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express, { Express } from 'express';
import { config } from './config.js';
import { DbAdapter, createDb } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { mountMcpEndpoint } from './mcp/server.js';
import { mountApiRoutes } from './routes/api.js';
import { startOrderSimulator } from './services/simulator.js';

export interface AppInstance {
  app: Express;
  db: DbAdapter;
  start(port?: number): Promise<{ port: number; baseUrl: string; stop: () => Promise<void> }>;
}

export async function createApp(overrideSqlitePath?: string): Promise<AppInstance> {
  const db = createDb(overrideSqlitePath);
  await db.init();
  await seedDatabase(db);

  const app = express();
  app.use(
    cors({
      exposedHeaders: ['Mcp-Session-Id', 'WWW-Authenticate'],
    })
  );
  app.use(express.json({ limit: '2mb' }));

  let boundBaseUrl = `http://127.0.0.1:${config.port}`;
  const getBaseUrl = () => boundBaseUrl;

  mountApiRoutes(app, db, getBaseUrl);
  mountMcpEndpoint(app, db);

  // Serve built React frontend in production / single-server mode
  if (fs.existsSync(config.clientDistDir)) {
    app.use(express.static(config.clientDistDir));
    app.get(/^(?!\/api|\/mcp).*/, (_req, res) => {
      res.sendFile(path.join(config.clientDistDir, 'index.html'));
    });
  }

  return {
    app,
    db,
    async start(port = config.port) {
      const stopSim = startOrderSimulator(db);
      const server = await new Promise<http.Server>((resolve) => {
        const s = app.listen(port, '0.0.0.0', () => resolve(s));
      });
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      boundBaseUrl = `http://127.0.0.1:${actualPort}`;

      return {
        port: actualPort,
        baseUrl: boundBaseUrl,
        async stop() {
          stopSim();
          await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
          });
          await db.close();
        },
      };
    },
  };
}

// Start directly when invoked as entry point
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isMain) {
  createApp()
    .then((inst) => inst.start(config.port))
    .then(({ port, baseUrl }) => {
      console.log(`Twiggy Genie server listening on ${baseUrl} (port ${port})`);
      console.log(`Streamable HTTP MCP endpoint ready at ${baseUrl}/mcp`);
    })
    .catch((err) => {
      console.error('Failed to start Twiggy Genie server:', err);
      process.exit(1);
    });
}
