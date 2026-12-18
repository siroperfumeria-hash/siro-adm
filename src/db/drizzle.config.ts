import { defineConfig } from "drizzle-kit";
import * as dotenv from "dotenv";

dotenv.config();

const databaseUrl = process.env.DATABASE_URL?.trim();
const sqlHost = process.env.SQL_HOST?.trim();
const sqlPort = Number(process.env.SQL_PORT) || 5432;
const sqlDbName = process.env.SQL_DB_NAME?.trim();
const user = (process.env.SQL_ADMIN_USER || process.env.SQL_USER || '').trim();
const password = (process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD || '').trim();

if (!databaseUrl && (!sqlHost || !sqlDbName || !user || !password)) {
  throw new Error(
    "Faltan variables de conexión PostgreSQL para Drizzle. Configure DATABASE_URL o SQL_HOST, SQL_DB_NAME, SQL_USER y SQL_PASSWORD."
  );
}

const isSupabaseOrVercel =
  process.env.VERCEL === '1' ||
  process.env.VERCEL === 'true' ||
  /supabase\.(?:co|com)/i.test(databaseUrl || sqlHost || '');

const useSsl =
  process.env.PG_SSL !== 'false' &&
  (process.env.PG_SSL === 'true' ||
    isSupabaseOrVercel ||
    (Boolean(databaseUrl) && /sslmode=(require|verify-ca|verify-full|prefer)/i.test(databaseUrl || '')));

const rawRejectUnauthorized = (process.env.PG_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase();
const rejectUnauthorized =
  rawRejectUnauthorized === 'true' || rawRejectUnauthorized === '1'
    ? true
    : rawRejectUnauthorized === 'false' || rawRejectUnauthorized === '0'
      ? false
      : !isSupabaseOrVercel;

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  schemaFilter: ["public"],
  dbCredentials: databaseUrl
    ? {
        url: databaseUrl,
      }
    : {
        host: sqlHost!,
        port: sqlPort,
        user,
        password,
        database: sqlDbName!,
        ssl: useSsl ? { rejectUnauthorized } : false,
      },
  verbose: true,
});
