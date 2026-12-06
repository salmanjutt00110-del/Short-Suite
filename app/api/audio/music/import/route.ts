import { NextResponse, type NextRequest } from "next/server";
import {
  downloadExternalMusicSafely,
  importVerifiedMusicAsset,
  MAX_MUSIC_IMPORT_BYTES,
} from "@/lib/audio/ingest";
import { requireApiAuth } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { sanitizeLogMessage } from "@/lib/security/redaction";

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`music-import:${auth.user.id}`, 12, 10 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Import rate limit reached. Try again in ${rate.resetAfterSeconds}s.` },
      { status: 429 }
    );
  }

  const contentType = request.headers.get("content-type") || "";

  try {
    let buffer: Buffer;
    let filename: string | null = null;
    let mimeType: string | null = null;
    let title = "";
    let creator = "";
    let mood = "Cinematic";
    let bpm: number | null = null;
    let categoryTags: string[] = [];
    let sourceProvider = "user_verified_upload";
    let sourceUrl: string | null = null;
    let licenseName = "";
    let licenseUrl: string | null = null;
    let attributionRequired = false;
    let attributionText: string | null = null;
    let commercialUseCleared = false;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "An audio file (.mp3, .wav, or .ogg) is required." },
          { status: 400 }
        );
      }
      if (file.size > MAX_MUSIC_IMPORT_BYTES) {
        return NextResponse.json(
          { error: "Audio file exceeds the 30 MB limit." },
          { status: 400 }
        );
      }

      buffer = Buffer.from(await file.arrayBuffer());
      filename = file.name;
      mimeType = file.type;
      title = String(form.get("title") || "");
      creator = String(form.get("creator") || "");
      mood = String(form.get("mood") || "Cinematic");
      const rawBpm = form.get("bpm");
      bpm = rawBpm ? Number(rawBpm) : null;
      const rawTags = String(form.get("categoryTags") || "");
      categoryTags = rawTags
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      sourceProvider = String(form.get("sourceProvider") || "user_verified_upload");
      sourceUrl = form.get("sourceUrl") ? String(form.get("sourceUrl")) : null;
      licenseName = String(form.get("licenseName") || "");
      licenseUrl = form.get("licenseUrl") ? String(form.get("licenseUrl")) : null;
      attributionRequired = String(form.get("attributionRequired")) === "true";
      attributionText = form.get("attributionText")
        ? String(form.get("attributionText"))
        : null;
      commercialUseCleared = String(form.get("commercialUseCleared")) === "true";
    } else {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body.sourceUrl !== "string") {
        return NextResponse.json(
          { error: "Provide either a multipart audio file upload or an HTTPS sourceUrl." },
          { status: 400 }
        );
      }
      const downloaded = await downloadExternalMusicSafely(body.sourceUrl);
      buffer = downloaded.buffer;
      filename = downloaded.filename;
      mimeType = downloaded.contentType;
      title = String(body.title || "");
      creator = String(body.creator || "");
      mood = String(body.mood || "Cinematic");
      bpm = typeof body.bpm === "number" ? body.bpm : null;
      categoryTags = Array.isArray(body.categoryTags)
        ? body.categoryTags.map(String)
        : [];
      sourceProvider = String(body.sourceProvider || "verified_https_import");
      sourceUrl = body.sourceUrl;
      licenseName = String(body.licenseName || "");
      licenseUrl = typeof body.licenseUrl === "string" ? body.licenseUrl : null;
      attributionRequired = Boolean(body.attributionRequired);
      attributionText =
        typeof body.attributionText === "string" ? body.attributionText : null;
      commercialUseCleared = Boolean(body.commercialUseCleared);
    }

    if (bpm !== null && (!Number.isFinite(bpm) || bpm < 40 || bpm > 240)) {
      bpm = null;
    }

    const result = await importVerifiedMusicAsset({
      supabase: auth.supabase,
      userId: auth.user.id,
      buffer,
      filename,
      mimeType,
      metadata: {
        title,
        creator,
        mood,
        bpm,
        categoryTags,
        sourceProvider,
        sourceUrl,
        licenseName,
        licenseUrl,
        attributionRequired,
        attributionText,
        commercialUseCleared,
      },
    });

    return NextResponse.json(
      {
        track: {
          id: result.asset.id,
          title: result.asset.title,
          creator: result.asset.creator,
          mood: result.asset.mood,
          bpm: result.asset.bpm,
          durationSeconds: Number(result.asset.duration_seconds),
          format: result.asset.format,
          sampleRate: result.asset.sample_rate,
          categoryTags: result.asset.category_tags,
          licenseName: result.asset.license_name,
          licenseUrl: result.asset.license_url,
          attributionRequired: result.asset.attribution_required,
          attributionText: result.asset.attribution_text,
          commercialUseCleared: result.asset.commercial_use_cleared,
          sourceProvider: result.asset.source_provider,
          sourceUrl: result.asset.source_url,
          checksum: result.asset.checksum,
          isSystemAsset: false,
          signedUrl: result.signedUrl,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to import verified music track.";
    console.error("[api/audio/music/import POST]", sanitizeLogMessage(msg));
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
