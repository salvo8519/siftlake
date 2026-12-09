import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApp } from './server/app.js';
import { isProduction, serverConfig, validateConfig } from './server/config.js';
import { ensureEncryptionKeyRingLoaded } from './server/crypto.js';
import { closeDb, getDbHandle } from './server/db/client.js';
import { runMigrations, shouldMigrateOnStart } from './server/db/migrate.js';
import { logger } from './server/logger.js';
import { jsonErrorHandler } from './server/middleware/errorHandler.js';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  const { app, authStore, scheduler } = createApp({ rootDir: ROOT_DIR, startScheduler: false });

  let dbReady = false;
  let dbReadyPromise: Promise<void> | null = null;

  const initDatabaseOnce = async () => {
    const maxLockAttempts = 10;
    let dbHandle: Awaited<ReturnType<typeof getDbHandle>> | null = null;
    for (let attempt = 1; attempt <= maxLockAttempts; attempt++) {
      try {
        dbHandle = await getDbHandle();
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('already locked by running process') && attempt < maxLockAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 300));
          continue;
        }
        throw err;
      }
    }
    if (!dbHandle) {
      throw new Error('Failed to acquire database handle during startup.');
    }
    if (shouldMigrateOnStart(dbHandle.driver)) {
      const mig = await runMigrations({ handle: dbHandle });
      logger.info(
        { driver: mig.driver, migrations: mig.migrationsAppliedCount, demoTables: mig.demoTablesEnabled },
        'database ready',
      );
    }
    await ensureEncryptionKeyRingLoaded(true);
    await authStore.ensureEnvAdminSeeded();
    scheduler.start();
    dbReady = true;
  };

  const ensureDbReady = (): Promise<void> => {
    if (dbReady) return Promise.resolve();
    if (!dbReadyPromise) {
      dbReadyPromise = initDatabaseOnce().catch((err) => {
        const normalized = err instanceof Error ? err : new Error(String(err));
        logger.error({ err: normalized }, 'database initialization failed');
        dbReadyPromise = null;
        throw normalized;
      });
    }
    return dbReadyPromise;
  };

  // In production (including characterization/CI tests), await DB readiness before accepting connections.
  // In dev mode (AI Studio preview), bind port 3000 and initialize Vite FIRST so cold PGlite WASM
  // instantiation never blocks TCP listen or the initial HTTP health probe.
  if (isProduction()) {
    await ensureDbReady();
  }

  const port = serverConfig.port();

  let viteServerRef: { close: () => Promise<void> } | null = null;
  const serverApp = express();
  serverApp.disable('x-powered-by');

  // Gate API/metrics requests behind DB initialization so early browser requests wait cleanly for PGlite startup.
  serverApp.use((req, _res, next) => {
    if (dbReady) {
      next();
      return;
    }
    if (req.path.startsWith('/api') || req.path === '/metrics') {
      ensureDbReady()
        .then(() => next())
        .catch(next);
      return;
    }
    next();
  });

  serverApp.use(app);

  const httpServer = serverApp.listen(port, '0.0.0.0', () => {
    logger.info({ port }, `SiftLake Console & API v1 running on http://0.0.0.0:${port}`);
  });

  if (!isProduction()) {
    // Initialize Vite asynchronously so Express binds port 3000 immediately on cold boot.
    // Attach HMR to the existing HTTP server so no separate port (24678) can collide on restart.
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          hmr: serverConfig.hmrDisabled() ? false : { server: httpServer },
        },
        appType: 'spa',
      }),
    );
    vitePromise
      .then((vite) => {
        viteServerRef = vite;
      })
      .catch((err) => {
        logger.error({ err }, 'failed to initialize Vite dev middleware');
      })
      .finally(() => {
        // Warm up PGlite in the background once Vite is ready (or earlier if an /api request arrives first).
        setTimeout(() => {
          ensureDbReady().catch(() => {
            // Logged in ensureDbReady; next API request can retry cleanly without crashing the dev server.
          });
        }, 50);
      });
    serverApp.use((req, res, next) => {
      vitePromise
        .then((vite) => {
          vite.middlewares(req, res, next);
        })
        .catch(next);
    });
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    serverApp.use(express.static(distDir));
    serverApp.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  serverApp.use(jsonErrorHandler);

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    scheduler.stop();
    const forceTimer = setTimeout(() => {
      process.exit(0);
    }, 4000);
    if (typeof forceTimer.unref === 'function') {
      forceTimer.unref();
    }
    Promise.resolve()
      .then(() => viteServerRef?.close())
      .catch((err) => logger.warn({ err }, 'Vite server did not close cleanly'))
      .finally(() => {
        httpServer.close(() => {
          Promise.resolve()
            .then(() => closeDb())
            .catch((err) => logger.warn({ err }, 'database did not close cleanly'))
            .finally(() => {
              clearTimeout(forceTimer);
              process.exit(0);
            });
        });
      });
    logger.info({ signal }, 'shutting down');
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

// Last-resort handlers: record the cause as a structured event, then exit as Node would.
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled promise rejection');
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception');
  process.exit(1);
});

try {
  validateConfig();
} catch (err) {
  logger.fatal({ err }, 'invalid configuration');
  process.exit(1);
}

startServer().catch((err) => {
  logger.fatal({ err }, 'failed to start server');
  closeDb()
    .catch(() => {})
    .finally(() => process.exit(1));
});
