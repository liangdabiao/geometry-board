import { drizzle } from "drizzle-orm/d1";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as schema from "./schema";

// lazily-created singleton; keeps query API fully typed
const dbHolder: { db?: ReturnType<typeof createDb> } = {};

function createDb() {
	// OpenNext injects the D1 binding; getCloudflareContext works in both
	// dev proxy and production. Cast bypasses the generated CloudflareEnv
	// typing conflict (DATABASE always exists at runtime).
	/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
	const ctx = getCloudflareContext() as any;
	return drizzle(ctx.env.DATABASE, { schema, logger: true });
}

export function getDb() {
	if (!dbHolder.db) dbHolder.db = createDb();
	return dbHolder.db;
}
