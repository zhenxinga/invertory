import { Logger, type Provider } from '@nestjs/common';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { getAuditDatabasePath, getBusinessDatabasePath } from './sqlite.config';
import { LOCAL_AUDIT_SQLITE_CLIENT, LOCAL_DRIZZLE_DATABASE, LOCAL_SQLITE_CLIENT } from './tokens';

const logger = new Logger('LocalSQLite');

function openDatabase(path: string): Database.Database {
  const db = new Database(path);
  // WAL improves reader/writer concurrency; FULL asks SQLite to sync commits.
  // The final durability still depends on OS/filesystem/storage hardware.
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('temp_store = MEMORY');
  db.pragma('wal_autocheckpoint = 1000');
  db.pragma('journal_size_limit = 67108864');
  return db;
}

export const sqliteProviders: Provider[] = [
  {
    provide: LOCAL_SQLITE_CLIENT,
    useFactory: () => {
      const db = openDatabase(getBusinessDatabasePath());
      logger.log(`Business database opened: ${getBusinessDatabasePath()}`);
      return db;
    },
  },
  {
    provide: LOCAL_AUDIT_SQLITE_CLIENT,
    useFactory: () => {
      const db = openDatabase(getAuditDatabasePath());
      logger.log(`Audit database opened: ${getAuditDatabasePath()}`);
      return db;
    },
  },
  {
    provide: LOCAL_DRIZZLE_DATABASE,
    inject: [LOCAL_SQLITE_CLIENT],
    useFactory: (client: Database.Database): BetterSQLite3Database => drizzle(client),
  },
];
