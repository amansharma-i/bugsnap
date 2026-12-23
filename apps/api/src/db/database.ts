import { Collection, Db, Document, MongoClient } from 'mongodb';
import { config } from '../config.js';
import { logger } from '../logger.js';

export type DbDoc = Record<string, unknown>;

export interface FindCursorLike<T> {
  sort(spec: Record<string, 1 | -1>): FindCursorLike<T>;
  skip(n: number): FindCursorLike<T>;
  limit(n: number): FindCursorLike<T>;
  toArray(): Promise<T[]>;
}

export interface CollectionLike<T extends Document = DbDoc> {
  findOne(filter: Record<string, unknown>): Promise<T | null>;
  find(filter?: Record<string, unknown>): FindCursorLike<T>;
  insertOne(doc: T): Promise<{ acknowledged: boolean }>;
  insertMany(docs: T[], options?: { ordered?: boolean }): Promise<{ insertedCount: number }>;
  updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: { upsert?: boolean }
  ): Promise<{ matchedCount: number; modifiedCount: number }>;
  updateMany(
    filter: Record<string, unknown>,
    update: Record<string, unknown>
  ): Promise<{ matchedCount: number; modifiedCount: number }>;
  deleteOne(filter: Record<string, unknown>): Promise<{ deletedCount: number }>;
  deleteMany(filter: Record<string, unknown>): Promise<{ deletedCount: number }>;
  countDocuments(filter?: Record<string, unknown>): Promise<number>;
  createIndex(spec: Record<string, 1 | -1>, options?: Record<string, unknown>): Promise<string>;
}

export interface DbInstance {
  collection<T extends Document = DbDoc>(name: string): CollectionLike<T>;
}

export function nowIso(): string {
  return new Date().toISOString();
}

// ---------------------------------------------------------------------------
// In-memory Mongo-compatible implementation for offline unit/API tests & dev
// when MONGODB_URI is not configured.
// ---------------------------------------------------------------------------
function matchCondition(val: unknown, cond: unknown): boolean {
  if (cond === null || typeof cond !== 'object' || Array.isArray(cond) || cond instanceof RegExp) {
    if (cond instanceof RegExp) return typeof val === 'string' && cond.test(val);
    return val === cond;
  }
  const ops = cond as Record<string, unknown>;
  for (const [op, target] of Object.entries(ops)) {
    if (op === '$eq' && val !== target) return false;
    else if (op === '$ne' && val === target) return false;
    else if (op === '$in' && (!Array.isArray(target) || !target.includes(val))) return false;
    else if (op === '$nin' && Array.isArray(target) && target.includes(val)) return false;
    else if (op === '$gt' && !(typeof val === typeof target && (val as number | string) > (target as number | string))) return false;
    else if (op === '$gte' && !(typeof val === typeof target && (val as number | string) >= (target as number | string))) return false;
    else if (op === '$lt' && !(typeof val === typeof target && (val as number | string) < (target as number | string))) return false;
    else if (op === '$lte' && !(typeof val === typeof target && (val as number | string) <= (target as number | string))) return false;
    else if (op === '$regex') {
      const re = target instanceof RegExp ? target : new RegExp(String(target), String(ops.$options ?? ''));
      if (typeof val !== 'string' || !re.test(val)) return false;
    } else if (op === '$type') {
      if (target === 'string' && typeof val !== 'string') return false;
    } else if (op === '$exists') {
      const exists = val !== undefined;
      if (Boolean(target) !== exists) return false;
    }
  }
  return true;
}

function matchesFilter(doc: DbDoc, filter: Record<string, unknown>): boolean {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesFilter(doc, sub as Record<string, unknown>))) return false;
    } else if (key === '$and' && Array.isArray(cond)) {
      if (!cond.every((sub) => matchesFilter(doc, sub as Record<string, unknown>))) return false;
    } else {
      if (!matchCondition(doc[key], cond)) return false;
    }
  }
  return true;
}

function applyUpdate(doc: DbDoc, update: Record<string, unknown>): void {
  if (update.$set && typeof update.$set === 'object') {
    for (const [k, v] of Object.entries(update.$set as Record<string, unknown>)) {
      doc[k] = v;
    }
  }
  if (update.$inc && typeof update.$inc === 'object') {
    for (const [k, v] of Object.entries(update.$inc as Record<string, unknown>)) {
      doc[k] = (Number(doc[k]) || 0) + Number(v);
    }
  }
  if (update.$max && typeof update.$max === 'object') {
    for (const [k, v] of Object.entries(update.$max as Record<string, unknown>)) {
      const cur = doc[k];
      if (cur === undefined || cur === null || (v as number | string) > (cur as number | string)) {
        doc[k] = v;
      }
    }
  }
  if (update.$setOnInsert && typeof update.$setOnInsert === 'object') {
    for (const [k, v] of Object.entries(update.$setOnInsert as Record<string, unknown>)) {
      if (doc[k] === undefined) doc[k] = v;
    }
  }
}

interface UniqueIndexDef {
  fields: string[];
  partialFilterExpression?: Record<string, unknown>;
}

class InMemoryCollection<T extends Document = DbDoc> implements CollectionLike<T> {
  private docs: DbDoc[] = [];
  private uniqueIndexes: UniqueIndexDef[] = [];

  private checkUnique(candidate: DbDoc, skipDoc?: DbDoc): void {
    for (const idx of this.uniqueIndexes) {
      if (idx.partialFilterExpression && !matchesFilter(candidate, idx.partialFilterExpression)) {
        continue;
      }
      for (const existing of this.docs) {
        if (existing === skipDoc) continue;
        if (idx.partialFilterExpression && !matchesFilter(existing, idx.partialFilterExpression)) {
          continue;
        }
        const same = idx.fields.every((f) => existing[f] === candidate[f]);
        if (same) {
          const err = new Error(`E11000 duplicate key error on ${idx.fields.join(',')}`) as Error & { code: number };
          err.code = 11000;
          throw err;
        }
      }
    }
  }

  async findOne(filter: Record<string, unknown>): Promise<T | null> {
    const found = this.docs.find((d) => matchesFilter(d, filter));
    return found ? (structuredClone(found) as T) : null;
  }

  find(filter: Record<string, unknown> = {}): FindCursorLike<T> {
    let sortSpec: Record<string, 1 | -1> | null = null;
    let skipCount = 0;
    let limitCount: number | null = null;
    const docsRef = this.docs;

    const cursor: FindCursorLike<T> = {
      sort(spec) {
        sortSpec = spec;
        return cursor;
      },
      skip(n) {
        skipCount = Math.max(0, n);
        return cursor;
      },
      limit(n) {
        limitCount = Math.max(0, n);
        return cursor;
      },
      async toArray() {
        let out = docsRef.filter((d) => matchesFilter(d, filter)).map((d) => structuredClone(d));
        if (sortSpec) {
          const entries = Object.entries(sortSpec);
          out.sort((a, b) => {
            for (const [field, dir] of entries) {
              const av = a[field] as string | number | null | undefined;
              const bv = b[field] as string | number | null | undefined;
              if (av === bv) continue;
              if (av === undefined || av === null) return -1 * dir;
              if (bv === undefined || bv === null) return 1 * dir;
              return av < bv ? -1 * dir : 1 * dir;
            }
            return 0;
          });
        }
        if (skipCount > 0) out = out.slice(skipCount);
        if (limitCount !== null) out = out.slice(0, limitCount);
        return out as T[];
      },
    };
    return cursor;
  }

  async insertOne(doc: T): Promise<{ acknowledged: boolean }> {
    const copy = structuredClone(doc) as DbDoc;
    this.checkUnique(copy);
    this.docs.push(copy);
    return { acknowledged: true };
  }

  async insertMany(docs: T[], options?: { ordered?: boolean }): Promise<{ insertedCount: number }> {
    let insertedCount = 0;
    for (const d of docs) {
      try {
        await this.insertOne(d);
        insertedCount++;
      } catch (err) {
        if (options?.ordered === false && (err as { code?: number })?.code === 11000) {
          continue;
        }
        throw err;
      }
    }
    return { insertedCount };
  }

  async updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: { upsert?: boolean }
  ): Promise<{ matchedCount: number; modifiedCount: number }> {
    const target = this.docs.find((d) => matchesFilter(d, filter));
    if (!target) {
      if (options?.upsert) {
        const fresh: DbDoc = { ...filter };
        applyUpdate(fresh, update);
        this.checkUnique(fresh);
        this.docs.push(fresh);
        return { matchedCount: 0, modifiedCount: 1 };
      }
      return { matchedCount: 0, modifiedCount: 0 };
    }
    const preview = structuredClone(target);
    applyUpdate(preview, update);
    this.checkUnique(preview, target);
    applyUpdate(target, update);
    return { matchedCount: 1, modifiedCount: 1 };
  }

  async updateMany(
    filter: Record<string, unknown>,
    update: Record<string, unknown>
  ): Promise<{ matchedCount: number; modifiedCount: number }> {
    let matchedCount = 0;
    for (const d of this.docs) {
      if (matchesFilter(d, filter)) {
        matchedCount++;
        applyUpdate(d, update);
      }
    }
    return { matchedCount, modifiedCount: matchedCount };
  }

  async deleteOne(filter: Record<string, unknown>): Promise<{ deletedCount: number }> {
    const idx = this.docs.findIndex((d) => matchesFilter(d, filter));
    if (idx === -1) return { deletedCount: 0 };
    this.docs.splice(idx, 1);
    return { deletedCount: 1 };
  }

  async deleteMany(filter: Record<string, unknown>): Promise<{ deletedCount: number }> {
    const before = this.docs.length;
    this.docs = this.docs.filter((d) => !matchesFilter(d, filter));
    return { deletedCount: before - this.docs.length };
  }

  async countDocuments(filter: Record<string, unknown> = {}): Promise<number> {
    return this.docs.filter((d) => matchesFilter(d, filter)).length;
  }

  async createIndex(spec: Record<string, 1 | -1>, options?: Record<string, unknown>): Promise<string> {
    if (options?.unique) {
      this.uniqueIndexes.push({
        fields: Object.keys(spec),
        partialFilterExpression: options.partialFilterExpression as Record<string, unknown> | undefined,
      });
    }
    return Object.keys(spec).join('_');
  }
}

class InMemoryMongoDb implements DbInstance {
  private cols = new Map<string, InMemoryCollection>();

  collection<T extends Document = DbDoc>(name: string): CollectionLike<T> {
    let col = this.cols.get(name);
    if (!col) {
      col = new InMemoryCollection();
      this.cols.set(name, col);
    }
    return col as unknown as CollectionLike<T>;
  }
}

class RealMongoDb implements DbInstance {
  constructor(private readonly db: Db) {}
  collection<T extends Document = DbDoc>(name: string): CollectionLike<T> {
    return this.db.collection<T>(name) as unknown as CollectionLike<T>;
  }
}

async function ensureIndexes(db: DbInstance): Promise<void> {
  await Promise.all([
    db.collection('users').createIndex({ id: 1 }, { unique: true }),
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('users').createIndex(
      { google_sub: 1 },
      { unique: true, partialFilterExpression: { google_sub: { $type: 'string' } } }
    ),
    db.collection('newsletter_subscribers').createIndex({ email: 1 }, { unique: true }),
    db.collection('newsletter_subscribers').createIndex({ unsubscribe_token: 1 }, { unique: true }),
    db.collection('auth_sessions').createIndex({ id: 1 }, { unique: true }),
    db.collection('auth_sessions').createIndex({ refresh_token_hash: 1 }, { unique: true }),
    db.collection('auth_sessions').createIndex({ user_id: 1 }),
    db.collection('password_resets').createIndex({ token_hash: 1 }, { unique: true }),
    db.collection('email_verifications').createIndex({ user_id: 1 }),
    db.collection('oauth_exchanges').createIndex({ code_hash: 1 }, { unique: true }),
    db.collection('organizations').createIndex({ id: 1 }, { unique: true }),
    db.collection('organizations').createIndex({ slug: 1 }, { unique: true }),
    db.collection('memberships').createIndex({ id: 1 }, { unique: true }),
    db.collection('memberships').createIndex({ organization_id: 1, user_id: 1 }, { unique: true }),
    db.collection('memberships').createIndex({ user_id: 1 }),
    db.collection('invitations').createIndex({ id: 1 }, { unique: true }),
    db.collection('invitations').createIndex({ token_hash: 1 }, { unique: true }),
    db.collection('projects').createIndex({ id: 1 }, { unique: true }),
    db.collection('projects').createIndex({ organization_id: 1, slug: 1 }, { unique: true }),
    db.collection('websites').createIndex({ id: 1 }, { unique: true }),
    db.collection('websites').createIndex({ project_id: 1, origin: 1 }, { unique: true }),
    db.collection('api_keys').createIndex({ id: 1 }, { unique: true }),
    db.collection('api_keys').createIndex({ key_hash: 1 }, { unique: true }),
    db.collection('recordings').createIndex({ id: 1 }, { unique: true }),
    db.collection('recordings').createIndex({ project_id: 1, session_id: 1 }, { unique: true }),
    db.collection('recordings').createIndex({ organization_id: 1, created_at: -1 }),
    db.collection('recording_batches').createIndex({ id: 1 }, { unique: true }),
    db.collection('recording_batches').createIndex({ recording_id: 1, idempotency_key: 1 }, { unique: true }),
    db.collection('recording_events').createIndex({ recording_id: 1, event_id: 1 }, { unique: true }),
    db.collection('recording_events').createIndex({ recording_id: 1, timestamp_ms: 1 }),
    db.collection('error_events').createIndex({ organization_id: 1, created_at: -1 }),
    db.collection('error_events').createIndex({ recording_id: 1, timestamp_ms: 1 }),
    db.collection('bug_reports').createIndex({ id: 1 }, { unique: true }),
    db.collection('bug_reports').createIndex({ organization_id: 1, created_at: -1 }),
    db.collection('attachments').createIndex({ id: 1 }, { unique: true }),
    db.collection('comments').createIndex({ bug_report_id: 1, created_at: 1 }),
    db.collection('audit_logs').createIndex({ organization_id: 1, created_at: -1 }),
    db.collection('ingestion_jobs').createIndex({ id: 1 }, { unique: true }),
    db.collection('ingestion_jobs').createIndex({ batch_id: 1 }, { unique: true }),
    db.collection('ingestion_jobs').createIndex({ status: 1, next_run_at: 1 }),
  ]);
}

let singletonClient: MongoClient | null = null;
let singletonDb: DbInstance | null = null;

export async function connectDatabase(uriOverride?: string): Promise<DbInstance> {
  const uri = uriOverride ?? config.mongodbUri;
  if (!uri || uri === ':memory:') {
    if (config.isProd && !uri) {
      throw new Error('MONGODB_URI is required in production');
    }
    const mem = new InMemoryMongoDb();
    await ensureIndexes(mem);
    singletonDb = mem;
    logger.info('Database initialized', { engine: 'mongodb-memory' });
    return mem;
  }

  const client = new MongoClient(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10_000,
  });
  await client.connect();
  const db = new RealMongoDb(client.db(config.mongodbDbName));
  await ensureIndexes(db);
  singletonClient = client;
  singletonDb = db;
  logger.info('Database initialized', { engine: 'mongodb', db: config.mongodbDbName });
  return db;
}

export function getDb(): DbInstance {
  if (!singletonDb) {
    throw new Error('Database not initialized. Call connectDatabase() first.');
  }
  return singletonDb;
}

export function setDbForTest(db: DbInstance): void {
  singletonDb = db;
}

export async function closeDb(): Promise<void> {
  if (singletonClient) {
    await singletonClient.close();
    singletonClient = null;
  }
  singletonDb = null;
}

// Re-export Collection type for convenience if needed
export type { Collection };
