import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { MemoryOrderStore, type MemoryDatabase } from "../src/store/memory";

const migrationSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../migrations/0001_stripe_orders.sql"),
  "utf8",
);

export function createMemoryStore(): { store: MemoryOrderStore; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  db.exec(migrationSql);
  const adapter: MemoryDatabase = {
    exec(sql) {
      db.exec(sql);
    },
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        bind(...values) {
          return {
            first<T>() {
              return (statement.get(...values) as T | undefined) ?? null;
            },
            run() {
              const result = statement.run(...values);
              return { changes: Number(result.changes ?? 0) };
            },
          };
        },
        first<T>(...values: Array<string | number | null>) {
          return (statement.get(...values) as T | undefined) ?? null;
        },
        run(...values: Array<string | number | null>) {
          const result = statement.run(...values);
          return { changes: Number(result.changes ?? 0) };
        },
      };
    },
  };
  return { store: new MemoryOrderStore(adapter), db };
}
