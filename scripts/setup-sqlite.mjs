import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const defaultDatabasePath = process.env.LOCALAPPDATA
  ? resolve(process.env.LOCALAPPDATA, "CoDH", "codh.sqlite")
  : resolve(root, "data", "codh.sqlite");
const databasePath = resolve(
  process.argv[2] || process.env.LOCAL_DEMO_DATABASE_PATH || defaultDatabasePath,
);
const schemaPath = resolve(root, "db", "sqlite-schema.sql");

mkdirSync(dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);
try {
  database.exec(readFileSync(schemaPath, "utf8"));
} finally {
  database.close();
}

console.log(`SQLite database initialized at ${databasePath}`);
