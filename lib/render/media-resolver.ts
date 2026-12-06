import fsp from "node:fs/promises";
import net from "node:net";
import path from "node:path";

const ALLOWED_MEDIA_HOSTS = [
  "cdn.pixabay.com",
  "pixabay.com",
  "images.unsplash.com",
  "images.pexels.com", // blocked below by provider rule; never fetched
];

const MAX_CLIP_BYTES = 160 * 1024 * 1024; // 160 MB safety ceiling per clip
const MAX_AUDIO_BYTES = 60 * 1024 * 1024; // 60 MB ceiling per audio file

export class RenderPipelineError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly httpStatus: number;

  constructor(
    code: string,
    message: string,
    options?: { retryable?: boolean; httpStatus?: number }
  ) {
    super(message);
    this.name = "RenderPipelineError";
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.httpStatus = options?.httpStatus ?? 400;
  }
}

function isPrivateOrBlockedIp(hostname: string): boolean {
  const cleaned = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    cleaned === "localhost" ||
    cleaned.endsWith(".local") ||
    cleaned.endsWith(".internal") ||
    cleaned === "::1" ||
    cleaned === "0.0.0.0" ||
    cleaned === "169.254.169.254"
  ) {
    return true;
  }
  const ipType = net.isIP(cleaned);
  if (ipType === 4) {
    const parts = cleaned.split(".").map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1]! >= 64 && parts[1]! <= 127) return true;
  } else if (ipType === 6) {
    if (cleaned.startsWith("fe80:") || cleaned.startsWith("fc") || cleaned.startsWith("fd")) {
      return true;
    }
  }
  return false;
}

export function assertSafeRemoteMediaUrl(rawUrl: string, allowSupabaseHost?: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new RenderPipelineError("INVALID_RENDER_MANIFEST", "Malformed media source URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new RenderPipelineError(
      "ASSET_DOWNLOAD_FAILED",
      `Rejected non-HTTPS media source URL (${parsed.protocol}).`
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrBlockedIp(host)) {
    throw new RenderPipelineError(
      "ASSET_DOWNLOAD_FAILED",
      "Blocked private or loopback media host (SSRF protection)."
    );
  }

  if (host.includes("pexels.com")) {
    throw new RenderPipelineError(
      "UNSUPPORTED_MEDIA",
      "Pexels assets are prohibited by ShortSuite policy."
    );
  }

  const isSupabaseHost =
    allowSupabaseHost && host === allowSupabaseHost.toLowerCase();
  const isAllowedCdn = ALLOWED_MEDIA_HOSTS.some(
    (allowed) => allowed !== "images.pexels.com" && (host === allowed || host.endsWith(`.${allowed}`))
  );

  if (!isSupabaseHost && !isAllowedCdn) {
    throw new RenderPipelineError(
      "UNSUPPORTED_MEDIA",
      `Untrusted external media host "${host}". Only approved Pixabay/Unsplash/Supabase storage origins are allowed.`
    );
  }

  return parsed;
}

export function safeResolveWorkspacePath(baseDir: string, relativeName: string): string {
  const cleaned = path.basename(relativeName).replace(/[^a-zA-Z0-9._-]/g, "_");
  const resolved = path.resolve(baseDir, cleaned);
  if (!resolved.startsWith(path.resolve(baseDir) + path.sep)) {
    throw new RenderPipelineError("INVALID_RENDER_MANIFEST", "Path traversal blocked.");
  }
  return resolved;
}

export async function downloadRemoteAssetWithRetries(options: {
  url: string;
  destPath: string;
  kind: "video" | "image" | "audio";
  supabaseHost?: string;
  maxAttempts?: number;
}): Promise<{ filePath: string; sizeBytes: number; contentType: string }> {
  const maxAttempts = options.maxAttempts ?? 3;
  const safeUrl = assertSafeRemoteMediaUrl(options.url, options.supabaseHost);
  const maxBytes = options.kind === "audio" ? MAX_AUDIO_BYTES : MAX_CLIP_BYTES;

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(safeUrl.toString(), {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(90_000),
      });

      if (!response.ok) {
        const retryable = response.status >= 500 || response.status === 429;
        throw new RenderPipelineError(
          "ASSET_DOWNLOAD_FAILED",
          `Asset download HTTP ${response.status} on attempt ${attempt}.`,
          { retryable }
        );
      }

      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      const contentLenHeader = Number(response.headers.get("content-length") || "0");
      if (contentLenHeader > maxBytes) {
        throw new RenderPipelineError(
          "ASSET_DOWNLOAD_FAILED",
          `Remote asset exceeds ${Math.round(maxBytes / 1024 / 1024)} MB safety limit.`
        );
      }

      const arrayBuf = await response.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
        throw new RenderPipelineError(
          "ASSET_DOWNLOAD_FAILED",
          `Invalid asset byte length (${buf.byteLength} bytes).`
        );
      }

      if (options.kind === "video" && contentType.includes("text/html")) {
        throw new RenderPipelineError("UNSUPPORTED_MEDIA", "Expected video stream, received HTML.");
      }

      await fsp.mkdir(path.dirname(options.destPath), { recursive: true });
      await fsp.writeFile(options.destPath, buf);

      return {
        filePath: options.destPath,
        sizeBytes: buf.byteLength,
        contentType,
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const isRetryable = err instanceof RenderPipelineError ? err.retryable : true;
      if (!isRetryable || attempt === maxAttempts) break;
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }

  if (lastError instanceof RenderPipelineError) {
    throw lastError;
  }
  throw new RenderPipelineError(
    "ASSET_DOWNLOAD_FAILED",
    lastError?.message || "Failed to download required render asset.",
    { retryable: true }
  );
}
