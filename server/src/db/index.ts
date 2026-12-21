import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";
import * as schema from "./schema.js";

export type Db = ReturnType<typeof drizzle<typeof schema>>;

export function connect(url = config.DATABASE_URL): { db: Db; close: () => Promise<void> } {
  if (!url) throw new Error("DATABASE_URL is not set");
  // the pooled Neon endpoint runs pgbouncer in transaction mode: no prepared statements
  const sql = postgres(url, { max: 8, prepare: false, idle_timeout: 20, connect_timeout: 15 });
  return { db: drizzle(sql, { schema }), close: () => sql.end({ timeout: 5 }) };
}

export async function runMigrations(db: Db): Promise<void> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  await migrate(db, { migrationsFolder: path.resolve(here, "../../drizzle") });
}

export { schema };
