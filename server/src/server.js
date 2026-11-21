/**
 * server.js — starts the analytics server.
 *
 * Settings come from environment variables, or from a file called `.env` in the
 * server folder (copy `.env.example` to `.env` and fill it in):
 *
 *   PORT             port to listen on (default 3000; hosting services set this themselves)
 *   ALLOWED_ORIGIN   the game's web address, e.g. https://yourname.github.io
 *                    (several can be given, separated by commas). Localhost is always allowed.
 *   ADMIN_TOKEN      a long random secret that unlocks the CSV export
 *   DB_PATH          where the SQLite file is kept (default data/saerg.db)
 */
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createApp } from "./app.js";
import { openDatabase } from "./database.js";

const serverFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Read .env if there is one (built into Node.js; no extra package needed).
try {
  process.loadEnvFile(resolve(serverFolder, ".env"));
} catch {
  // No .env file: the environment variables are set by the hosting service instead.
}

const port = Number(process.env.PORT ?? 3000);
const dbPath = resolve(serverFolder, process.env.DB_PATH ?? "data/saerg.db");
const allowedOrigins = (process.env.ALLOWED_ORIGIN ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const adminToken = process.env.ADMIN_TOKEN ?? "";

mkdirSync(dirname(dbPath), { recursive: true });
const db = openDatabase(dbPath);
const app = createApp({ db, allowedOrigins, adminToken });

const server = app.listen(port, () => {
  console.log(`SAERG analytics server on port ${port}`);
  console.log(`  database:        ${dbPath} (${db.count()} events)`);
  console.log(`  allowed origins: ${allowedOrigins.join(", ") || "(none)"} + localhost`);
  console.log(`  CSV export:      ${adminToken ? "on" : "OFF (set ADMIN_TOKEN)"}`);
});

// Close the database cleanly when the hosting service stops the server.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
