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

export async function writeAuditLog(db: DbInstance, entry: AuditEntry): Promise<void> {
  try {
    const metaJson = entry.metadata ? JSON.stringify(redactObject(entry.metadata)) : '{}';
    await db.collection('audit_logs').insertOne({
      id: newId('aud'),
      organization_id: entry.organizationId ?? null,
      actor_id: entry.actorId ?? null,
      action: entry.action,
      resource_type: entry.resourceType,
      resource_id: entry.resourceId ?? null,
      ip_address: entry.ipAddress ?? null,
      metadata_json: metaJson,
      created_at: nowIso(),
    });
  } catch {
    // Audit write failures should never expose internal errors to client
  }
}
