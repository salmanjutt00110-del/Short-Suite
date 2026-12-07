import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutBucketLifecycleConfigurationCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { computeFileSha256 } from "@/lib/render/ffprobe";
import { RenderPipelineError } from "@/lib/render/media-resolver";
import type { Database } from "@/types/database";

export const SUPABASE_VIDEO_EXPORTS_BUCKET = "video-exports";

export interface R2EnvConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string | null;
}

export interface R2ValidationResult {
  configured: boolean;
  missingVariables: string[];
  bucketName: string | null;
  accountIdConfigured: boolean;
  endpoint: string | null;
  publicBaseUrl: string | null;
}

function isPlaceholderValue(val: string | undefined): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  return (
    !trimmed ||
    trimmed.includes("your-cloudflare") ||
    trimmed.includes("your-r2-") ||
    trimmed.includes("replace-with-")
  );
}

export function validateR2Configuration(): R2ValidationResult {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = process.env.R2_BUCKET_NAME?.trim();
  const publicBaseUrl =
    process.env.R2_PUBLIC_BASE_URL?.trim() || process.env.R2_PUBLIC_URL?.trim() || null;

  const missingVariables: string[] = [];
  if (isPlaceholderValue(accountId)) missingVariables.push("R2_ACCOUNT_ID");
  if (isPlaceholderValue(accessKeyId)) missingVariables.push("R2_ACCESS_KEY_ID");
  if (isPlaceholderValue(secretAccessKey)) missingVariables.push("R2_SECRET_ACCESS_KEY");
  if (isPlaceholderValue(bucketName)) missingVariables.push("R2_BUCKET_NAME");

  const configured = missingVariables.length === 0;
  return {
    configured,
    missingVariables,
    bucketName: !isPlaceholderValue(bucketName) ? bucketName! : null,
    accountIdConfigured: !isPlaceholderValue(accountId),
    endpoint: !isPlaceholderValue(accountId)
      ? `https://${accountId!}.r2.cloudflarestorage.com`
      : null,
    publicBaseUrl: publicBaseUrl && !isPlaceholderValue(publicBaseUrl) ? publicBaseUrl : null,
  };
}

export function getR2Config(): R2EnvConfig | null {
  const val = validateR2Configuration();
  if (!val.configured) {
    return null;
  }

  return {
    accountId: process.env.R2_ACCOUNT_ID!.trim(),
    accessKeyId: process.env.R2_ACCESS_KEY_ID!.trim(),
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!.trim(),
    bucketName: val.bucketName!,
    publicBaseUrl: val.publicBaseUrl,
  };
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

function createR2Client(cfg: R2EnvConfig): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    maxAttempts: 3,
  });
}

export type R2VideoAssetFolder =
  | "voiceover"
  | "stock"
  | "music"
  | "sfx"
  | "captions"
  | "renders";

export function buildVideoFolderObjectKey(options: {
  userId: string;
  videoId: string;
  folder?: R2VideoAssetFolder;
  filename: string;
}): string {
  const u = options.userId.replace(/[^a-zA-Z0-9-]/g, "");
  const v = options.videoId.replace(/[^a-zA-Z0-9-]/g, "");
  const cleanFile = options.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  return options.folder
    ? `users/${u}/videos/${v}/${options.folder}/${cleanFile}`
    : `users/${u}/videos/${v}/${cleanFile}`;
}

export function buildUserExportObjectKey(options: {
  userId: string;
  videoId: string;
  renderJobId: string;
  ext: "mp4" | "jpg";
}): string {
  const r = options.renderJobId.replace(/[^a-zA-Z0-9-]/g, "");
  return buildVideoFolderObjectKey({
    userId: options.userId,
    videoId: options.videoId,
    folder: "renders",
    filename: `${r}.${options.ext}`,
  });
}

export function getLocalQaStagingRoot(): string {
  if (process.env.VERCEL === "1") {
    return path.join(os.tmpdir(), "shortsuite-local-exports");
  }
  return path.resolve(process.cwd(), ".shortsuite-local-exports");
}

export async function uploadRenderExportArtifacts(options: {
  supabase?: SupabaseClient<Database>;
  userId: string;
  videoId: string;
  renderJobId: string;
  mp4FilePath: string;
  thumbnailFilePath: string;
  allowLocalStagingFallback?: boolean;
}): Promise<{
  storageBackend: "r2" | "supabase_storage" | "local_qa_staging";
  bucket: string;
  mp4ObjectKey: string;
  thumbnailObjectKey: string;
  sha256: string;
  fileSizeBytes: number;
  uploadDurationMs: number;
}> {
  const start = Date.now();
  const stat = await fsp.stat(options.mp4FilePath);
  const sha256 = await computeFileSha256(options.mp4FilePath);
  const mp4ObjectKey = buildUserExportObjectKey({
    userId: options.userId,
    videoId: options.videoId,
    renderJobId: options.renderJobId,
    ext: "mp4",
  });
  const thumbnailObjectKey = buildUserExportObjectKey({
    userId: options.userId,
    videoId: options.videoId,
    renderJobId: options.renderJobId,
    ext: "jpg",
  });

  const cfg = getR2Config();
  if (!cfg) {
    if (options.supabase) {
      // RLS scopes access by foldername(name)[1] == auth.uid()
      const sbMp4Key = `${options.userId}/${options.videoId}/renders/${options.renderJobId}.mp4`;
      const sbThumbKey = `${options.userId}/${options.videoId}/renders/${options.renderJobId}.jpg`;
      const mp4Buf = await fsp.readFile(options.mp4FilePath);

      const mp4Up = await options.supabase.storage
        .from(SUPABASE_VIDEO_EXPORTS_BUCKET)
        .upload(sbMp4Key, mp4Buf, {
          contentType: "video/mp4",
          upsert: true,
        });

      if (mp4Up.error) {
        throw new RenderPipelineError(
          "R2_UPLOAD_FAILED",
          `Failed uploading verified MP4 to Supabase Storage: ${mp4Up.error.message}`,
          { retryable: true, httpStatus: 502 }
        );
      }

      if (fs.existsSync(options.thumbnailFilePath)) {
        const thumbBuf = await fsp.readFile(options.thumbnailFilePath);
        await options.supabase.storage
          .from(SUPABASE_VIDEO_EXPORTS_BUCKET)
          .upload(sbThumbKey, thumbBuf, {
            contentType: "image/jpeg",
            upsert: true,
          })
          .catch(() => {});
      }

      const verifySigned = await options.supabase.storage
        .from(SUPABASE_VIDEO_EXPORTS_BUCKET)
        .createSignedUrl(sbMp4Key, 60);
      if (verifySigned.error || !verifySigned.data?.signedUrl) {
        throw new RenderPipelineError(
          "STORAGE_INTEGRITY_FAILED",
          `Supabase Storage export verification failed: ${verifySigned.error?.message ?? "missing object"}`
        );
      }

      return {
        storageBackend: "supabase_storage",
        bucket: SUPABASE_VIDEO_EXPORTS_BUCKET,
        mp4ObjectKey: sbMp4Key,
        thumbnailObjectKey: sbThumbKey,
        sha256,
        fileSizeBytes: stat.size,
        uploadDurationMs: Date.now() - start,
      };
    }

    if (!options.allowLocalStagingFallback) {
      throw new RenderPipelineError(
        "R2_UPLOAD_FAILED",
        "Cloudflare R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME) are not configured.",
        { retryable: false, httpStatus: 503 }
      );
    }

    const root = getLocalQaStagingRoot();
    const mp4Dest = path.resolve(root, mp4ObjectKey);
    const thumbDest = path.resolve(root, thumbnailObjectKey);
    await fsp.mkdir(path.dirname(mp4Dest), { recursive: true });
    await fsp.copyFile(options.mp4FilePath, mp4Dest);
    if (fs.existsSync(options.thumbnailFilePath)) {
      await fsp.copyFile(options.thumbnailFilePath, thumbDest);
    }

    return {
      storageBackend: "local_qa_staging",
      bucket: "local-qa-staging",
      mp4ObjectKey,
      thumbnailObjectKey,
      sha256,
      fileSizeBytes: stat.size,
      uploadDurationMs: Date.now() - start,
    };
  }

  const client = createR2Client(cfg);
  try {
    // Retry-safe deduplication: skip redundant upload if identical size + SHA-256 already exists in R2
    let alreadyUploaded = false;
    try {
      const existing = await client.send(
        new HeadObjectCommand({ Bucket: cfg.bucketName, Key: mp4ObjectKey }),
        { abortSignal: AbortSignal.timeout(12_000) }
      );
      if (
        existing.ContentLength === stat.size &&
        existing.Metadata?.["shortsuite-sha256"] === sha256
      ) {
        alreadyUploaded = true;
      }
    } catch {
      // Object not yet uploaded; proceed cleanly
    }

    if (!alreadyUploaded) {
      const mp4Stream = fs.createReadStream(options.mp4FilePath);
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucketName,
          Key: mp4ObjectKey,
          Body: mp4Stream,
          ContentType: "video/mp4",
          ContentLength: stat.size,
          Metadata: {
            "shortsuite-user-id": options.userId,
            "shortsuite-video-id": options.videoId,
            "shortsuite-render-id": options.renderJobId,
            "shortsuite-sha256": sha256,
          },
        }),
        { abortSignal: AbortSignal.timeout(90_000) }
      );
    }

    if (fs.existsSync(options.thumbnailFilePath)) {
      const thumbBuf = await fsp.readFile(options.thumbnailFilePath);
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucketName,
          Key: thumbnailObjectKey,
          Body: thumbBuf,
          ContentType: "image/jpeg",
          ContentLength: thumbBuf.byteLength,
        }),
        { abortSignal: AbortSignal.timeout(30_000) }
      );
    }

    // Verify physical R2 object presence & size match before declaring success
    const head = await client.send(
      new HeadObjectCommand({ Bucket: cfg.bucketName, Key: mp4ObjectKey }),
      { abortSignal: AbortSignal.timeout(12_000) }
    );
    if (!head.ContentLength || head.ContentLength !== stat.size || head.ContentType !== "video/mp4") {
      throw new RenderPipelineError(
        "STORAGE_INTEGRITY_FAILED",
        `R2 uploaded metadata (${head.ContentLength ?? 0} bytes, ${head.ContentType ?? "unknown"}) does not match verified MP4 (${stat.size} bytes).`
      );
    }

    return {
      storageBackend: "r2",
      bucket: cfg.bucketName,
      mp4ObjectKey,
      thumbnailObjectKey,
      sha256,
      fileSizeBytes: stat.size,
      uploadDurationMs: Date.now() - start,
    };
  } catch (err) {
    if (err instanceof RenderPipelineError) throw err;
    throw new RenderPipelineError(
      "R2_UPLOAD_FAILED",
      err instanceof Error ? err.message : "Failed uploading verified MP4 to Cloudflare R2.",
      { retryable: true, httpStatus: 502 }
    );
  }
}

export async function createSignedExportDownloadUrl(options: {
  supabase?: SupabaseClient<Database>;
  storageBackend: "r2" | "supabase_storage" | "local_qa_staging";
  bucket?: string | null;
  objectKey: string;
  filename: string;
  disposition: "attachment" | "inline";
  expiresInSeconds?: number;
}): Promise<string | null> {
  if (options.storageBackend === "supabase_storage") {
    if (!options.supabase) return null;
    const bucket = options.bucket || SUPABASE_VIDEO_EXPORTS_BUCKET;
    const safeName = options.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
    const { data, error } = await options.supabase.storage
      .from(bucket)
      .createSignedUrl(
        options.objectKey,
        options.expiresInSeconds ?? 900,
        options.disposition === "attachment" ? { download: safeName } : undefined
      );
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  if (options.storageBackend !== "r2") {
    return null;
  }
  const cfg = getR2Config();
  if (!cfg) return null;

  const client = createR2Client(cfg);
  try {
    await client.send(new HeadObjectCommand({ Bucket: cfg.bucketName, Key: options.objectKey }));
    const command = new GetObjectCommand({
      Bucket: cfg.bucketName,
      Key: options.objectKey,
      ResponseContentDisposition: `${options.disposition}; filename="${options.filename.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
      ResponseContentType: options.objectKey.endsWith(".jpg") ? "image/jpeg" : "video/mp4",
    });
    return await getSignedUrl(client, command, {
      expiresIn: options.expiresInSeconds ?? 900,
    });
  } catch {
    return null;
  }
}

export async function deleteExportArtifactAndVerify(options: {
  supabase?: SupabaseClient<Database>;
  storageBackend: "r2" | "supabase_storage" | "local_qa_staging";
  bucket?: string | null;
  objectKey: string | null;
  thumbnailObjectKey?: string | null;
}): Promise<{ deleted: boolean; reason?: string }> {
  if (!options.objectKey) {
    return { deleted: true };
  }

  if (options.storageBackend === "supabase_storage") {
    if (!options.supabase) {
      return { deleted: false, reason: "Supabase client missing for export deletion." };
    }
    const keys = [options.objectKey, options.thumbnailObjectKey].filter(Boolean) as string[];
    const bucket = options.bucket || SUPABASE_VIDEO_EXPORTS_BUCKET;
    const { error } = await options.supabase.storage.from(bucket).remove(keys);
    if (error) {
      return { deleted: false, reason: error.message };
    }
    return { deleted: true };
  }

  if (options.storageBackend === "local_qa_staging") {
    const root = getLocalQaStagingRoot();
    for (const key of [options.objectKey, options.thumbnailObjectKey].filter(Boolean) as string[]) {
      const target = path.resolve(root, key);
      if (target.startsWith(root + path.sep) && fs.existsSync(/*turbopackIgnore: true*/ target)) {
        await fsp.rm(target, { force: true });
      }
      if (fs.existsSync(/*turbopackIgnore: true*/ target)) {
        return { deleted: false, reason: "Local staged export file still exists after delete." };
      }
    }
    return { deleted: true };
  }

  const cfg = getR2Config();
  if (!cfg) {
    return { deleted: false, reason: "R2 credentials missing; cannot verify remote deletion." };
  }

  const client = createR2Client(cfg);
  for (const key of [options.objectKey, options.thumbnailObjectKey].filter(Boolean) as string[]) {
    await client.send(new DeleteObjectCommand({ Bucket: cfg.bucketName, Key: key }));
    try {
      await client.send(new HeadObjectCommand({ Bucket: cfg.bucketName, Key: key }));
      return { deleted: false, reason: `R2 object "${key}" still responds to HEAD after delete.` };
    } catch {
      // Expected 404/NotFound confirms deletion
    }
  }
  return { deleted: true };
}

export async function headR2ObjectMetadata(objectKey: string): Promise<{
  exists: boolean;
  contentLength: number | null;
  contentType: string | null;
  etag: string | null;
  lastModified: string | null;
  sha256: string | null;
}> {
  const cfg = getR2Config();
  if (!cfg) {
    return {
      exists: false,
      contentLength: null,
      contentType: null,
      etag: null,
      lastModified: null,
      sha256: null,
    };
  }
  const client = createR2Client(cfg);
  try {
    const res = await client.send(
      new HeadObjectCommand({ Bucket: cfg.bucketName, Key: objectKey }),
      { abortSignal: AbortSignal.timeout(10_000) }
    );
    return {
      exists: true,
      contentLength: res.ContentLength ?? null,
      contentType: res.ContentType ?? null,
      etag: res.ETag ?? null,
      lastModified: res.LastModified ? res.LastModified.toISOString() : null,
      sha256: res.Metadata?.["shortsuite-sha256"] ?? null,
    };
  } catch {
    return {
      exists: false,
      contentLength: null,
      contentType: null,
      etag: null,
      lastModified: null,
      sha256: null,
    };
  }
}

export async function testR2BucketConnectivity(): Promise<{
  ok: boolean;
  configured: boolean;
  missingVariables: string[];
  bucketName: string | null;
  latencyMs: number;
  message: string;
}> {
  const validation = validateR2Configuration();
  if (!validation.configured) {
    return {
      ok: false,
      configured: false,
      missingVariables: validation.missingVariables,
      bucketName: validation.bucketName,
      latencyMs: 0,
      message: `Cloudflare R2 not configured (${validation.missingVariables.join(", ")} missing). Final MP4 cloud storage & signed R2 exports are blocked.`,
    };
  }

  const cfg = getR2Config()!;
  const client = createR2Client(cfg);
  const probeKey = `users/_diagnostics/r2-health-${Date.now()}.txt`;
  const probeBody = Buffer.from(`shortsuite-r2-probe:${new Date().toISOString()}`, "utf8");
  const start = Date.now();

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: probeKey,
        Body: probeBody,
        ContentType: "text/plain",
        ContentLength: probeBody.byteLength,
      }),
      { abortSignal: AbortSignal.timeout(12_000) }
    );

    const head = await client.send(
      new HeadObjectCommand({ Bucket: cfg.bucketName, Key: probeKey }),
      { abortSignal: AbortSignal.timeout(10_000) }
    );
    if (head.ContentLength !== probeBody.byteLength) {
      throw new Error(`R2 probe byte mismatch (${head.ContentLength ?? 0} vs ${probeBody.byteLength}).`);
    }

    const signedUrl = await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: cfg.bucketName, Key: probeKey }),
      { expiresIn: 60 }
    );
    const dlRes = await fetch(signedUrl, { signal: AbortSignal.timeout(10_000) });
    if (!dlRes.ok) {
      throw new Error(`Signed R2 URL returned HTTP ${dlRes.status}.`);
    }

    await client.send(
      new DeleteObjectCommand({ Bucket: cfg.bucketName, Key: probeKey }),
      { abortSignal: AbortSignal.timeout(10_000) }
    );

    return {
      ok: true,
      configured: true,
      missingVariables: [],
      bucketName: cfg.bucketName,
      latencyMs: Date.now() - start,
      message: `Verified PutObject, HeadObject, Presigned GET, and DeleteObject on R2 bucket "${cfg.bucketName}".`,
    };
  } catch (err) {
    await client
      .send(new DeleteObjectCommand({ Bucket: cfg.bucketName, Key: probeKey }))
      .catch(() => {});
    return {
      ok: false,
      configured: true,
      missingVariables: [],
      bucketName: cfg.bucketName,
      latencyMs: Date.now() - start,
      message:
        err instanceof Error
          ? err.message
          : "Cloudflare R2 bucket probe failed.",
    };
  }
}

export async function ensureSevenDayLifecycleRule(): Promise<{ configured: boolean; message: string }> {
  const cfg = getR2Config();
  if (!cfg) {
    return {
      configured: false,
      message: "R2 credentials not set; skipping R2 lifecycle rule application.",
    };
  }
  const client = createR2Client(cfg);
  await client.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: cfg.bucketName,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: "shortsuite-7-day-export-expiration",
            Status: "Enabled",
            Filter: { Prefix: "users/" },
            Expiration: { Days: 7 },
          },
        ],
      },
    })
  );
  return {
    configured: true,
    message: `Applied 7-day R2 lifecycle rule on bucket "${cfg.bucketName}" for prefix "users/".`,
  };
}
