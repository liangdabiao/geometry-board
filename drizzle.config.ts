import { defineConfig } from "drizzle-kit";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function getLocalD1DB() {
  try {
    // Only look at real D1 databases — a naive recursive scan of `.wrangler`
    // also matches miniflare metadata/cache sqlite files (and on Windows the
    // cache dir sorts first, silently migrating the wrong file).
    const d1Dir = path.resolve(".wrangler", "state", "v3", "d1");
    const dbFile = fs
      .readdirSync(d1Dir, { encoding: "utf-8", recursive: true })
      .find((f) => f.endsWith(".sqlite") && !f.endsWith("metadata.sqlite"));

    if (!dbFile) {
      throw new Error(
        `no D1 .sqlite file found in ${d1Dir} — run \`bun run dev\` once first`
      );
    }

    const url = path.resolve(d1Dir, dbFile);
    // libsql requires a proper file URL — a bare Windows path like `D:\...`
    // fails with URL_SCHEME_NOT_SUPPORTED.
    return pathToFileURL(url).href;
  } catch (err) {
    console.log(`Error  ${err}`);
  }
}

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  ...(process.env.NODE_ENV === "production"
    ? {
        driver: "d1-http",
        dbCredentials: {
          accountId: process.env.CLOUDFLARE_D1_ACCOUNT_ID,
          databaseId: process.env.DATABASE,
          token: process.env.CLOUDFLARE_D1_API_TOKEN,
        },
      }
    : {
        dbCredentials: {
          url: getLocalD1DB(),
        },
      }),
});