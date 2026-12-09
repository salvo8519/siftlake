import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectConfigErrors, databaseConfig, securityConfig, serverConfig, validateConfig } from '../server/config.js';

describe('Centralized configuration (server/config.ts)', () => {
  it('accepts an empty environment outside production', () => {
    assert.deepEqual(collectConfigErrors({}), []);
  });

  it('lists every invalid variable at once', () => {
    const errors = collectConfigErrors({
      CONSOLE_PORT: 'abc',
      DATABASE_URL: 'mysql://db',
      APP_URL: 'siftlake.example.com',
      LOG_LEVEL: 'verbose',
    });
    const names = errors.map((e) => e.split(':')[0]);
    assert.deepEqual(names.sort(), ['APP_URL', 'CONSOLE_PORT', 'DATABASE_URL', 'LOG_LEVEL']);
    assert.throws(() => validateConfig({ CONSOLE_PORT: 'abc' }), /Invalid configuration:\n {2}- CONSOLE_PORT/);
  });

  it('requires an encryption root key in production only', () => {
    assert.equal(collectConfigErrors({ NODE_ENV: 'production' }).length, 1);
    assert.deepEqual(collectConfigErrors({ NODE_ENV: 'production', COLLECTOR_MASTER_KEY: 'k' }), []);
  });

  it('treats blank variables as unset', () => {
    assert.deepEqual(collectConfigErrors({ DATABASE_URL: '   ', CONSOLE_PORT: '' }), []);
    assert.equal(databaseConfig.url({ DATABASE_URL: '   ' }), '');
  });

  it('keeps DATABASE_URL precedence even when it is empty', () => {
    assert.equal(databaseConfig.url({ DATABASE_URL: '', COLLECTOR_POSTGRES_DSN: 'postgres://dsn' }), '');
    assert.equal(databaseConfig.url({ COLLECTOR_POSTGRES_DSN: 'postgres://dsn' }), 'postgres://dsn');
  });

  it('reads values at call time, so runtime changes are seen', () => {
    const env: NodeJS.ProcessEnv = {};
    assert.equal(databaseConfig.migrateOnStart(env), undefined);
    env.MIGRATE_ON_START = 'TRUE';
    assert.equal(databaseConfig.migrateOnStart(env), true);
    env.MIGRATE_ON_START = '0';
    assert.equal(databaseConfig.migrateOnStart(env), false);
  });

  it('applies the documented security rules', () => {
    assert.equal(securityConfig.sessionSecret({ COLLECTOR_SESSION_SECRET: 'short' }), undefined);
    assert.equal(
      securityConfig.sessionSecret({ COLLECTOR_SESSION_SECRET: '  0123456789abcdef  ' }),
      '0123456789abcdef',
    );
    assert.equal(securityConfig.demoLoginEnabled({ NODE_ENV: 'production' }), false);
    assert.equal(securityConfig.demoLoginEnabled({ NODE_ENV: 'production', COLLECTOR_DEMO_LOGIN: 'true' }), true);
    assert.equal(securityConfig.demoLoginEnabled({}), true);
    assert.equal(securityConfig.encryptionRootKey({ COLLECTOR_MASTER_KEY: 'm', COLLECTOR_SESSION_SECRET: 's' }), 'm');
  });

  it('uses port 3000 outside production and the configured port in production', () => {
    assert.equal(serverConfig.port({ CONSOLE_PORT: '4000' }), 3000);
    assert.equal(serverConfig.port({ NODE_ENV: 'production', PORT: '8080' }), 8080);
    assert.equal(serverConfig.port({ NODE_ENV: 'production', CONSOLE_PORT: '4000', PORT: '8080' }), 4000);
    assert.equal(serverConfig.appUrl({ APP_URL: 'https://siftlake.example.com///' }), 'https://siftlake.example.com');
  });
});
