import path from 'node:path';
import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

for (const envPath of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '.env'),
]) {
  try {
    process.loadEnvFile?.(envPath);
  } catch {
    // Ignore missing env file
  }
}

process.env.DATABASE_URL ||= 'postgresql://postgres:postgres@localhost:5432/accesspulse';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: env('DATABASE_URL') },
});
