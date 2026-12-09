import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema/core.ts',
  out: './migrations',
  strict: true,
  verbose: true,
});
