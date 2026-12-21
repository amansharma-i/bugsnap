import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { sha256Hex } from './crypto.js';

export interface StoredObjectMeta {
  objectKey: string;
  sha256Digest: string;
  byteSize: number;
}

export interface ObjectStorage {
  putObject(key: string, data: Buffer): Promise<StoredObjectMeta>;
  getObject(key: string): Promise<Buffer | null>;
  deleteObject(key: string): Promise<void>;
  healthCheck(): Promise<boolean>;
}

function sanitizeKey(key: string): string {
  // Strictly forbid path traversal, backslashes, or null bytes
  if (!key || key.includes('..') || key.includes('\\') || key.includes('\0') || key.startsWith('/')) {
    throw new Error('Invalid object storage key');
  }
  if (!/^[A-Za-z0-9/_.-]+$/.test(key)) {
    throw new Error('Object storage key contains disallowed characters');
  }
  return key;
}

export class LocalObjectStorage implements ObjectStorage {
  private readonly baseDir: string;

  constructor(baseDir: string = config.objectStorePath) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(key: string): string {
    const clean = sanitizeKey(key);
    const full = path.resolve(this.baseDir, clean);
    if (!full.startsWith(this.baseDir + path.sep)) {
      throw new Error('Resolved path escapes object store root');
    }
    return full;
  }

  async putObject(key: string, data: Buffer): Promise<StoredObjectMeta> {
    const fullPath = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    // Write atomically via temp file + rename
    const tmpPath = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, data);
    await fs.rename(tmpPath, fullPath);
    return {
      objectKey: key,
      sha256Digest: sha256Hex(data),
      byteSize: data.byteLength,
    };
  }

  async getObject(key: string): Promise<Buffer | null> {
    try {
      const fullPath = this.resolveSafePath(key);
      return await fs.readFile(fullPath);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
      throw err;
    }
  }

  async deleteObject(key: string): Promise<void> {
    try {
      const fullPath = this.resolveSafePath(key);
      await fs.unlink(fullPath);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await fs.mkdir(this.baseDir, { recursive: true });
      await fs.access(this.baseDir);
      return true;
    } catch {
      return false;
    }
  }
}

export const objectStorage: ObjectStorage = new LocalObjectStorage();
