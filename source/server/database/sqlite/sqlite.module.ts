import { Global, Module, OnApplicationShutdown, Inject, Injectable } from '@nestjs/common';
import Database from 'better-sqlite3';
import { sqliteProviders } from './sqlite.provider';
import { LOCAL_AUDIT_SQLITE_CLIENT, LOCAL_SQLITE_CLIENT } from './tokens';
import { initializePersistenceSchema } from './sqlite.schema';
import { runSqliteMigrations } from './sqlite.migrations';
import { LocalPersistenceService } from './persistence.service';

@Injectable()
class SQLiteLifecycle implements OnApplicationShutdown {
  constructor(
    @Inject(LOCAL_SQLITE_CLIENT) private readonly business: Database.Database,
    @Inject(LOCAL_AUDIT_SQLITE_CLIENT) private readonly audit: Database.Database,
  ) {
    initializePersistenceSchema(this.business, this.audit);
    runSqliteMigrations(this.business);
  }

  onApplicationShutdown() {
    // Checkpoint before close; never manually delete -wal/-shm files.
    try { this.business.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* close still attempted */ }
    try { this.audit.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* close still attempted */ }
    this.business.close();
    this.audit.close();
  }
}

@Global()
@Module({ providers: [...sqliteProviders, SQLiteLifecycle, LocalPersistenceService], exports: [...sqliteProviders, LocalPersistenceService] })
export class LocalSQLiteModule {}
