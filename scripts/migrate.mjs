#!/usr/bin/env node
/**
 * Deploy-time database migrator (node-postgres, `pg`).
 *
 * Hosted builds deliberately skip this step unless RUN_DB_MIGRATIONS=1, and the
 * Vercel build command (`npm run build:vercel`) never calls it. A deploy must
 * not fail because a database happened to be unreachable from the build worker.
 * Run it explicitly with `npm run db:migrate:deployment`.
 *
 * Several Postgres URLs may be configured. They are not equivalent from every
 * network: a Supabase *direct* host (db.<ref>.supabase.co) resolves to IPv6
 * only, while Vercel build workers are IPv4 only and fail with ENETUNREACH.
 * The migrator therefore tries each configured URL in order and moves on when
 * one is unreachable for network reasons — the transaction pooler host is the
 * reachable one in that case. Authentication and SQL errors still fail loudly
 * instead of silently falling through to another database.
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
]
  .map((value) => value?.trim())
  .filter((value) => value && /^postgres(?:ql)?:/i.test(value))
  .filter((value, index, all) => all.indexOf(value) === index);

if (databaseCandidates.length === 0) {
  console.log("[migrate] No hosted Postgres URL set — skipping; production storage will be reported as unconfigured.");
  process.exit(0);
}

/** Network-level failures worth retrying against the next configured URL. */
const UNREACHABLE_CODES = new Set([
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EPROTO",
]);

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

/** Host only, never the credentials, so this is safe to log. */
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return "unparseable-url";
  }
}

/**
 * Connect to the first configured URL that the current network can reach.
 * Returns the live pool/client pair plus the host that answered.
 */
async function connectFirstReachable(urls) {
  const unreachable = [];
  for (const url of urls) {
    const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 10000 });
    try {
      const client = await pool.connect();
      return { pool, client, host: hostOf(url) };
    } catch (err) {
      await pool.end().catch(() => {});
      if (!UNREACHABLE_CODES.has(err?.code)) throw err;
      unreachable.push(`${hostOf(url)} (${err.code})`);
      console.warn(`[migrate] ${hostOf(url)} unreachable from this network (${err.code}); trying the next configured URL.`);
    }
  }
  const error = new Error(`no reachable Postgres URL — tried ${unreachable.join(", ")}`);
  error.code = "ENETUNREACH";
  throw error;
}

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

  const { pool, client, host } = await connectFirstReachable(databaseCandidates);
  console.log(`[migrate] connected to ${host}`);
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
