#!/usr/bin/env node
/**
 * Deploy-time database migrator (node-postgres, `pg`).
 *
 * Hosted builds deliberately skip this step unless RUN_DB_MIGRATIONS=1. Vercel
 * build workers may not have IPv6/network access to a direct Supabase host;
 * runtime storage and the explicit migration command remain available.
 */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";
import { pendingMigrations } from "./migration-plan.mjs";

if (process.env.VERCEL === "1" && process.env.RUN_DB_MIGRATIONS !== "1") {
  console.log("[migrate] Vercel build detected; skipping hosted migration. Set RUN_DB_MIGRATIONS=1 for an explicit migration deployment.");
  process.exit(0);
}

const databaseCandidates = [
  process.env.SUPABASE_MIGRATION_URL,
  process.env.APP_POSTGRES_URL,
  process.env.SUPABASE_DATABASE_URL,
  process.env.POSTGRES_URL,
  process.env.DATABASE_URL,
].map((value) => value?.trim()).filter((value) => value && /^postgres(?:ql)?:/i.test(value));
const databaseUrl = databaseCandidates[0];
if (!databaseUrl) {
  console.log("[migrate] No hosted Postgres URL set — skipping; production storage will be reported as unconfigured.");
  process.exit(0);
}

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

async function main() {
  let entries;
  try {
    entries = await readdir(migrationsDir);
  } catch {
    console.log("[migrate] no migrations/ directory — nothing to do.");
    return;
  }
  if (pendingMigrations(entries, []).length === 0) {
    console.log("[migrate] no migrations — nothing to do.");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 10000 });
  const client = await pool.connect();
  try {
    await client.query("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const applied = (await client.query("SELECT name FROM _migrations")).rows.map((r) => r.name);
    let count = 0;
    for (const { name } of pendingMigrations(entries, applied)) {
      const text = await readFile(join(migrationsDir, name), "utf8");
      try {
        await client.query("BEGIN");
        await client.query(text);
        await client.query("INSERT INTO _migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
      } catch (err) {
        console.error(`[migrate] error applying ${name}`);
        try { await client.query("ROLLBACK"); } catch { /* connection may have died */ }
        throw err;
      }
      console.log(`[migrate] applied ${name}`);
      count += 1;
    }
    console.log(count ? `[migrate] done — ${count} migration(s) applied.` : "[migrate] up to date.");
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[migrate] failed:", err?.message || err);
  for (const key of ["code", "detail", "hint", "position", "where"]) {
    if (err?.[key] != null) console.error(`[migrate]   ${key}: ${err[key]}`);
  }
  process.exit(1);
});
