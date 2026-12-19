import { drizzle } from "drizzle-orm/d1";
import type { D1Database } from "@cloudflare/workers-types/2023-07-01";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as schema from "./schema";

// Resolve the D1 binding lazily (inside request handling):
// - deployed worker: bindings live on process.env (OpenNext injects them)
// - `next dev`: bindings come from the OpenNext dev proxy
export function getDb() {
  // cast: OpenNext's context typing and the generated CloudflareEnv don't
  // merge cleanly, but DATABASE is always present at runtime
  const env = getCloudflareContext().env as unknown as { DATABASE: D1Database };
  return drizzle(env.DATABASE, { schema, logger: true });
}
