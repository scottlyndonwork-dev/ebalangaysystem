import { MAX_IMAGE_BYTES, type UploadedPhoto } from '@ebalangay/shared';
import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from './errors.js';
import { renderEvidencePhoto } from './image.js';
import { type BucketKind, objectKey, type Storage } from './storage.js';

/** Reads the single uploaded file; 413 (via the error plugin) when it is over `maxBytes`. */
export async function readFile(req: FastifyRequest, maxBytes: number): Promise<Buffer> {
  const file = await req.file({ limits: { fileSize: maxBytes, files: 1 } });
  if (!file) throw new AppError('VALIDATION_FAILED', 'Attach a file', { field: 'file' });
  return file.toBuffer();
}

/** The parser for one-photo uploads; call inside the scope of the upload route only. */
export async function registerPhotoUpload(app: FastifyInstance): Promise<void> {
  await app.register(multipart, {
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 1 },
  });
}

/** Stores a user's photo re-encoded and without metadata (a phone photo carries GPS). */
export async function storeUserPhoto(
  storage: Storage,
  bucket: BucketKind,
  prefix: string,
  req: FastifyRequest,
): Promise<UploadedPhoto> {
  if (!req.isMultipart()) {
    throw new AppError('VALIDATION_FAILED', 'Send the photo as multipart/form-data');
  }
  const body = await renderEvidencePhoto(await readFile(req, MAX_IMAGE_BYTES), 'file');
  const fileKey = objectKey(prefix, 'webp');
  await storage.put(bucket, fileKey, body, 'image/webp');
  const url =
    bucket === 'public' ? storage.publicUrl(fileKey) : (await storage.presignDownload(fileKey)).url;
  return { fileKey, url };
}

/** Only files the caller uploaded through `prefix`, and only ones that arrived. */
export async function assertOwnUploads(
  storage: Storage,
  bucket: BucketKind,
  prefix: string,
  keys: readonly string[],
): Promise<void> {
  for (const key of keys) {
    const own = key.startsWith(`${prefix}/`) && !key.includes('..');
    if (!own || !(await storage.head(bucket, key))) {
      throw new AppError('VALIDATION_FAILED', 'Upload the photo first', { fileKey: key });
    }
  }
}
