import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';

const MIGRATION_FILE = /^\d{4}_[a-z0-9_]+\.sql$/;

/** Apply immutable, ordered SQL migrations exactly once. */
function resolveMigrationDirectory(): string {
  const configured = process.env.INVENTORY_SQLITE_MIGRATIONS_DIR;
  const candidates = configured
    ? [configured]
    : [
        join(process.cwd(), 'server', 'database', 'sqlite', 'migrations'),
        join(process.cwd(), 'dist', 'server', 'database', 'sqlite', 'migrations'),
        join(process.cwd(), 'database', 'sqlite', 'migrations'),
      ];
  const directory = candidates.find((candidate) => existsSync(candidate));
  if (!directory) throw new Error(`SQLite migrations directory not found. Checked: ${candidates.join(', ')}`);
  return directory;
}

export function runSqliteMigrations(database: Database.Database, directory = resolveMigrationDirectory()): string[] {
  const files = readdirSync(directory).filter((file) => MIGRATION_FILE.test(file)).sort();
  const appliedRows = database.prepare('SELECT migration_id, sha256 FROM app_schema_migrations ORDER BY migration_id').all() as Array<{ migration_id: string; sha256: string }>;
  const applied = new Map(appliedRows.map((row) => [row.migration_id, row.sha256]));
  const available = new Set(files);
  const missing = [...applied.keys()].filter((id) => !available.has(id));
  if (missing.length) throw new Error(`SQLite migration files are missing for applied versions: ${missing.join(', ')}`);

  const newlyApplied: string[] = [];
  for (const file of files) {
    const source = readFileSync(join(directory, file), 'utf8');
    const digest = createHash('sha256').update(source, 'utf8').digest('hex');
    const oldDigest = applied.get(file);
    if (oldDigest) {
      if (oldDigest !== digest) throw new Error(`Applied SQLite migration was modified: ${file}`);
      continue;
    }

    database.transaction(() => {
      database.exec(source);
      database.prepare('INSERT INTO app_schema_migrations(migration_id, sha256) VALUES (?, ?)').run(file, digest);
    }).immediate();
    newlyApplied.push(file);
  }
  return newlyApplied;
}
