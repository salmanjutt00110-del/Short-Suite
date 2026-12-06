import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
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

export interface R2EnvConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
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

export function getR2Config(): R2EnvConfig | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = process.env.R2_BUCKET_NAME?.trim();
  const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim() || process.env.R2_PUBLIC_URL?.trim() || null;

  if (
    isPlaceholderValue(accountId) ||
    isPlaceholderValue(accessKeyId) ||
    isPlaceholderValue(secretAccessKey) ||
    isPlaceholderValue(bucketName)
  ) {
    return null;
  }

  return {
    accountId: accountId!,
    accessKeyId: accessKeyId!,
    secretAccessKey: secretAccessKey!,
    bucketName: bucketName!,
    publicBaseUrl: publicBaseUrl && !isPlaceholderValue(publicBaseUrl) ? publicBaseUrl : null,
  };
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

function createR2Client(cfg: R2EnvConfig): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    maxAttempts: 3,
  });
}

export function buildUserExportObjectKey(options: {
  userId: string;
  videoId: string;
  renderJobId: string;
  ext: "mp4" | "jpg";
}): string {
  const u = options.userId.replace(/[^a-zA-Z0-9-]/g, "");
  const v = options.videoId.replace(/[^a-zA-Z0-9-]/g, "");
  const r = options.renderJobId.replace(/[^a-zA-Z0-9-]/g, "");
  return `users/${u}/exports/${v}/${r}.${options.ext}`;
}

export function getLocalQaStagingRoot(): string {
  if (process.env.VERCEL === "1") {
    return path.join(os.tmpdir(), "shortsuite-local-exports");
  }
  return path.resolve(process.cwd(), ".shortsuite-local-exports");
}

export async function uploadRenderExportArtifacts(options: {
  userId: string;
  videoId: string;
  renderJobId: string;
  mp4FilePath: string;
  thumbnailFilePath: string;
  allowLocalStagingFallback?: boolean;
}): Promise<{
  storageBackend: "r2" | "local_qa_staging";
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
      })
    );

    if (fs.existsSync(options.thumbnailFilePath)) {
      const thumbBuf = await fsp.readFile(options.thumbnailFilePath);
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucketName,
          Key: thumbnailObjectKey,
          Body: thumbBuf,
          ContentType: "image/jpeg",
          ContentLength: thumbBuf.byteLength,
        })
      );
    }

    // Verify physical R2 object presence & size match before declaring success
    const head = await client.send(
      new HeadObjectCommand({ Bucket: cfg.bucketName, Key: mp4ObjectKey })
    );
    if (!head.ContentLength || head.ContentLength !== stat.size) {
      throw new RenderPipelineError(
        "STORAGE_INTEGRITY_FAILED",
        `R2 uploaded byte count (${head.ContentLength ?? 0}) does not match verified MP4 (${stat.size}).`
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
  storageBackend: "r2" | "local_qa_staging";
  objectKey: string;
  filename: string;
  disposition: "attachment" | "inline";
  expiresInSeconds?: number;
}): Promise<string | null> {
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
  storageBackend: "r2" | "local_qa_staging";
  objectKey: string | null;
  thumbnailObjectKey?: string | null;
}): Promise<{ deleted: boolean; reason?: string }> {
  if (!options.objectKey) {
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
