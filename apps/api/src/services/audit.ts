import { redactObject } from '@bugsnap/shared';
import { DbInstance, nowIso } from '../db/database.js';
import { newId } from './crypto.js';

export interface AuditEntry {
  organizationId?: string | null;
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

export function writeAuditLog(db: DbInstance, entry: AuditEntry): void {
  try {
    const metaJson = entry.metadata ? JSON.stringify(redactObject(entry.metadata)) : '{}';
    db.prepare(
      `INSERT INTO audit_logs
        (id, organization_id, actor_id, action, resource_type, resource_id, ip_address, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId('aud'),
      entry.organizationId ?? null,
      entry.actorId ?? null,
      entry.action,
      entry.resourceType,
      entry.resourceId ?? null,
      entry.ipAddress ?? null,
      metaJson,
      nowIso()
    );
  } catch {
    // Audit write failures should never expose internal errors to client
  }
}
