import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Env } from '../config/env';
import { AppError } from './errors';

/**
 * Cloudflare R2 storage (SPEC §5.1.1). The bucket is shared by the three portfolio projects, so
 * every key lives under `{R2_PREFIX}/{dev|prod}/` and is built only through `buildKey()`.
 */

/** Signed URLs last between 5 and 10 minutes (RNF-05). */
export const UPLOAD_URL_TTL_SECONDS = 5 * 60;
export const DOWNLOAD_URL_TTL_SECONDS = 10 * 60;

export type StorageEnv = 'dev' | 'prod';

/** Root of this project inside the shared bucket, e.g. `soporte/dev`. */
export function keyRoot(prefix: string, nodeEnv: Env['NODE_ENV']): string {
  const stage: StorageEnv = nodeEnv === 'production' ? 'prod' : 'dev';
  return `${prefix}/${stage}`;
}

/** Most keys that one DeleteObjects request takes. */
const DELETE_BATCH = 1000;

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Joins key segments under the project root. Each segment must be a single safe path part. */
export function buildKey(root: string, ...segments: string[]): string {
  if (segments.length === 0) throw new Error('buildKey needs at least one segment');
  for (const segment of segments) {
    if (!SAFE_SEGMENT.test(segment) || segment.includes('..')) {
      throw new Error(`Invalid storage key segment: "${segment}"`);
    }
  }
  return [root, ...segments].join('/');
}

/** Rejects any key outside this project's root before signing it. */
export function assertOwnKey(root: string, key: string): void {
  if (!key.startsWith(`${root}/`) || key.includes('..') || key.includes('//')) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'La clave del archivo no es válida');
  }
}

/** Keeps the original name readable but safe for a storage key and a download header. */
export function sanitizeFileName(name: string, maxLength = 120): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  const rawStem = dot > 0 ? base.slice(0, dot) : base;
  const rawExt = dot > 0 ? base.slice(dot + 1) : '';
  const clean = (value: string) =>
    value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '');
  const ext = clean(rawExt).toLowerCase().slice(0, 10);
  const stem = clean(rawStem).slice(0, maxLength - (ext ? ext.length + 1 : 0)) || 'archivo';
  return ext ? `${stem}.${ext}` : stem;
}

export interface UploadRequest {
  key: string;
  contentType: string;
  contentLength: number;
}

export interface StoredObject {
  size: number;
  contentType: string | undefined;
}

export interface ListedObject {
  key: string;
  modifiedAt: Date;
}

/** What the services use; tests swap in an in-memory fake. */
export interface ObjectStorage {
  readonly root: string;
  key(...segments: string[]): string;
  presignUpload(request: UploadRequest): Promise<{ url: string; headers: Record<string, string> }>;
  presignDownload(key: string, fileName?: string, options?: { inline?: boolean }): Promise<string>;
  head(key: string): Promise<StoredObject | null>;
  /** Stores bytes the API already has (files of inbound emails, stage 7). */
  upload(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every object of this project, and only of this project. */
  list(): Promise<ListedObject[]>;
  /** Nothing is deleted if any key is outside this project's root. */
  deleteMany(keys: readonly string[]): Promise<void>;
}

export class Storage implements ObjectStorage {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    readonly root: string,
  ) {}

  /** Key under this project's root: `storage.key('attachments', ticketId, fileName)`. */
  key(...segments: string[]): string {
    return buildKey(this.root, ...segments);
  }

  async presignUpload({ key, contentType, contentLength }: UploadRequest) {
    assertOwnKey(this.root, key);
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: contentLength,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: UPLOAD_URL_TTL_SECONDS });
    return { url, headers: { 'Content-Type': contentType } };
  }

  /** `inline` lets images preview in the page; anything else downloads. */
  async presignDownload(
    key: string,
    fileName?: string,
    options: { inline?: boolean } = {},
  ): Promise<string> {
    assertOwnKey(this.root, key);
    const disposition = options.inline ? 'inline' : 'attachment';
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ...(fileName && {
        ResponseContentDisposition: `${disposition}; filename="${sanitizeFileName(fileName)}"`,
      }),
    });
    return getSignedUrl(this.client, command, { expiresIn: DOWNLOAD_URL_TTL_SECONDS });
  }

  /** Size and type of an uploaded object, or null when it does not exist. */
  async head(key: string): Promise<StoredObject | null> {
    assertOwnKey(this.root, key);
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: res.ContentLength ?? 0, contentType: res.ContentType };
    } catch (error) {
      if ((error as { name?: string }).name === 'NotFound') return null;
      throw error;
    }
  }

  async upload(key: string, body: Uint8Array, contentType: string): Promise<void> {
    assertOwnKey(this.root, key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async delete(key: string): Promise<void> {
    assertOwnKey(this.root, key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async list(): Promise<ListedObject[]> {
    const objects: ListedObject[] = [];
    let token: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: `${this.root}/`,
          ContinuationToken: token,
        }),
      );
      for (const { Key, LastModified } of page.Contents ?? []) {
        if (Key) objects.push({ key: Key, modifiedAt: LastModified ?? new Date(0) });
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return objects;
  }

  async deleteMany(keys: readonly string[]): Promise<void> {
    for (const key of keys) assertOwnKey(this.root, key);
    for (let i = 0; i < keys.length; i += DELETE_BATCH) {
      const { Errors } = await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: {
            Objects: keys.slice(i, i + DELETE_BATCH).map((key) => ({ Key: key })),
            Quiet: true,
          },
        }),
      );
      if (Errors?.length) throw new Error(`R2 kept ${Errors.length} objects: ${Errors[0]!.Code}`);
    }
  }
}

/** Storage client, or null when R2 is not configured (development and CI without credentials). */
export function createStorage(env: Env): Storage | null {
  const { R2_ACCOUNT_ID, R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env;
  const endpoint =
    R2_ENDPOINT ?? (R2_ACCOUNT_ID && `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`);
  if (!endpoint || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return null;
  const client = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  });
  return new Storage(client, R2_BUCKET, keyRoot(env.R2_PREFIX, env.NODE_ENV));
}
