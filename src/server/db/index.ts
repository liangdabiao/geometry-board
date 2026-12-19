import { drizzle } from "drizzle-orm/d1";
import { drizzle as drizzleLibsql } from "drizzle-orm/libsql";
import { createClient } from "@libsql/client";
import type { D1Database } from "@cloudflare/workers-types/2023-07-01";
import * as schema from "./schema";

/**
 * 双平台数据库抽象:
 *  - DB_DRIVER=d1(默认,Cloudflare Workers 部署)→ D1 绑定
 *  - DB_DRIVER=libsql(EdgeOne Pages 部署)→ Turso/libSQL HTTP 客户端
 *    (TURSO_DATABASE_URL + TURSO_DATABASE_AUTH_TOKEN 环境变量)
 * schema 与迁移 SQL 在两种驱动下 100% 复用(SQLite 方言)。
 */

type DrizzleDb = ReturnType<typeof drizzleFromD1>;

function drizzleFromD1(db: D1Database) {
	return drizzle(db, { schema, logger: true });
}

function createDb(): DrizzleDb {
	const driver = (process.env.DB_DRIVER ?? "d1").toLowerCase();

	if (driver === "libsql") {
		const url = process.env.TURSO_DATABASE_URL;
		const authToken = process.env.TURSO_DATABASE_AUTH_TOKEN;
		if (!url || !authToken) {
			throw new Error("libsql 模式需要 TURSO_DATABASE_URL 与 TURSO_DATABASE_AUTH_TOKEN");
		}
		const client = createClient({ url, authToken });
		return drizzleLibsql(client, { schema, logger: true }) as unknown as DrizzleDb;
	}

	// Cloudflare D1 — binding injected by the platform (OpenNext maps it onto
	// process.env; getCloudflareContext works in the dev proxy)
	const env = (globalThis as unknown as { DB?: D1Database }).DB ??
		(process.env as unknown as { DATABASE?: D1Database }).DATABASE;
	if (!env) {
		throw new Error("DATABASE 绑定不可用(检查 wrangler.jsonc 与部署环境)");
	}
	return drizzleFromD1(env);
}

// lazily-created singleton; both drizzle dialects expose the same query API,
// so the rest of the app is platform-agnostic
const dbHolder: { db?: DrizzleDb } = {};

export function getDb(): DrizzleDb {
	if (!dbHolder.db) dbHolder.db = createDb();
	return dbHolder.db;
}
