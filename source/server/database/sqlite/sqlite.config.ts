import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

/**
 * Keep writable data outside the EXE/install directory. Each workstation gets
 * its own database. Set INVENTORY_DATA_DIR to override this in managed installs.
 */
export function getLocalDataDirectory(): string {
  const configured = process.env.INVENTORY_DATA_DIR?.trim();
  const base = configured
    ? resolve(configured)
    : process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, 'InventoryDemo')
      : join(homedir(), '.inventory-demo');
  mkdirSync(base, { recursive: true });
  return base;
}

export function getBusinessDatabasePath(): string {
  return join(getLocalDataDirectory(), 'business.sqlite');
}

export function getAuditDatabasePath(): string {
  return join(getLocalDataDirectory(), 'audit.sqlite');
}
