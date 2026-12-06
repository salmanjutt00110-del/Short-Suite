import type { AudioMixValidationReport } from "@/lib/audio/mixer";
import type { MusicTimelinePlan } from "@/lib/audio/music-engine";
import type { GeneratedSfxCue } from "@/lib/audio/sfx-automation";
import { resolveCaptionStyleSpec } from "@/config/captions";
import type {
  CaptionSegment,
  Phase06CaptionSettings,
  Phase06DuckingSettings,
  Phase06SpeechInterval,
  VisualBrief,
} from "@/types/shortsuite";

export const SHORTSUITE_CANVAS_WIDTH = 1080;
export const SHORTSUITE_CANVAS_HEIGHT = 1920;

export const SAFE_ZONE_BOUNDS = {
  minTopPx: 150,
  minBottomPx: 260,
  minLeftPx: 70,
  minRightPx: 70,
} as const;

export function getSafeMarginsForZone(
  zone: Phase06CaptionSettings["positionZone"]
): Phase06CaptionSettings["safeMargins"] {
  switch (zone) {
    case "upper-mid":
      return { topPx: 320, bottomPx: 1180, leftPx: 76, rightPx: 76 };
    case "center":
      return { topPx: 780, bottomPx: 740, leftPx: 76, rightPx: 76 };
    case "lower-third":
    default:
      return { topPx: 1240, bottomPx: 320, leftPx: 76, rightPx: 76 };
  }
}

export function validateCaptionSafeMargins(
  margins: Phase06CaptionSettings["safeMargins"]
): { valid: boolean; reason?: string } {
  if (margins.topPx < SAFE_ZONE_BOUNDS.minTopPx) {
    return {
      valid: false,
      reason: `Top margin (${margins.topPx}px) enters top platform chrome (< ${SAFE_ZONE_BOUNDS.minTopPx}px).`,
    };
  }
  if (margins.bottomPx < SAFE_ZONE_BOUNDS.minBottomPx) {
    return {
      valid: false,
      reason: `Bottom margin (${margins.bottomPx}px) collides with Shorts UI (< ${SAFE_ZONE_BOUNDS.minBottomPx}px).`,
    };
  }
  if (margins.leftPx < SAFE_ZONE_BOUNDS.minLeftPx || margins.rightPx < SAFE_ZONE_BOUNDS.minRightPx) {
    return {
      valid: false,
      reason: `Side margins must be at least ${SAFE_ZONE_BOUNDS.minLeftPx}px on 1080x1920 canvas.`,
    };
  }
  if (margins.topPx + margins.bottomPx >= SHORTSUITE_CANVAS_HEIGHT - 120) {
    return { valid: false, reason: "Caption box vertical band is invalid." };
  }
  return { valid: true };
}

export interface Phase07RenderManifest {
  manifestVersion: "phase06.1.v2";
  videoId: string;
  packageVersion: number;
  approvedAt: string;
  category: string;
  detectedCategory: string | null;
  visualBrief: VisualBrief | null;
  language: string;
  direction: "ltr" | "rtl";
  canvas: {
    width: 1080;
    height: 1920;
    fpsTarget: 30;
    safeMargins: Phase06CaptionSettings["safeMargins"];
  };
  narration: {
    voiceGenerationId: string;
    provider: string;
    voiceId: string;
    voiceName: string;
    speechRate: number;
    durationSeconds: number;
    wordCount: number;
    storageBucket: string;
    audioStoragePath: string;
  };
  audioMix: {
    audioMixId: string;
    version: number;
    durationSeconds: number;
    storageBucket: string;
    outputStoragePath: string;
    musicAssetId: string | null;
    musicTimeline: MusicTimelinePlan | null;
    duckingSettings: Phase06DuckingSettings;
    speechIntervals: Phase06SpeechInterval[];
    validation: AudioMixValidationReport;
  };
  sfxCues: Array<{
    sfxKey: string;
    localAssetPath: string;
    startSeconds: number;
    endSeconds: number;
    volume: number;
    fadeInMs: number;
    fadeOutMs: number;
    cueType: string;
    targetEvent: string;
  }>;
  captions: {
    captionTrackId: string;
    version: number;
    settings: Phase06CaptionSettings;
    styleTokens: {
      groupId: string;
      fontFamily: string;
      fontWeight: number;
      baseColor: string;
      highlightColor: string;
      strokeColor: string;
      strokeWidthPx: number;
      glowColor: string | null;
      shadowStyle: string;
      shadowColor: string;
      entranceType: string;
      exitType: string;
      easingType: string;
      durationMs: number;
      dimensionalMode: string;
      transparentBackground: boolean;
    };
    segmentCount: number;
    segments: CaptionSegment[];
    srtStoragePath: string | null;
  };
  scenes: Array<{
    sceneNumber: number;
    startSeconds: number;
    endSeconds: number;
    durationSeconds: number;
    shotType: string | null;
    narration: string;
    visualDescription: string;
    selectedMediaAssetId: string | null;
    selectionReason: string | null;
    transitionSuggestion: string | null;
  }>;
}

export function buildPhase07RenderManifest(options: {
  videoId: string;
  packageVersion: number;
  approvedAt: string;
  category: string;
  detectedCategory?: string | null;
  visualBrief?: VisualBrief | null;
  language: string;
  direction: "ltr" | "rtl";
  narration: Phase07RenderManifest["narration"];
  audioMix: Phase07RenderManifest["audioMix"];
  sfxCues: readonly GeneratedSfxCue[];
  sfxPathResolver: (sfxKey: string) => string;
  captions: Omit<Phase07RenderManifest["captions"], "styleTokens">;
  scenes: Array<{
    sceneNumber: number;
    durationSeconds: number;
    shotType?: string | null;
    narration: string;
    visualDescription: string;
    selectedMediaAssetId: string | null;
    selectionReason?: string | null;
    transitionSuggestion: string | null;
  }>;
}): Phase07RenderManifest {
  const safeCheck = validateCaptionSafeMargins(options.captions.settings.safeMargins);
  if (!safeCheck.valid) {
    throw new Error(safeCheck.reason || "Invalid Phase 07 caption safe-zone geometry.");
  }
  if (!options.audioMix.outputStoragePath) {
    throw new Error("Audio mix output storage path is missing; render an audio mix before finalizing.");
  }
  if (options.captions.segments.length === 0) {
    throw new Error("Caption track has zero segments; generate synchronized captions before finalizing.");
  }

  const styleSpec = resolveCaptionStyleSpec(options.captions.settings.styleId);
  const totalMixDuration = Math.max(1, options.audioMix.durationSeconds || options.narration.durationSeconds);
  const totalDeclaredSceneDur = options.scenes.reduce(
    (sum, sc) => sum + Math.max(0.5, sc.durationSeconds),
    0
  );

  let cursor = 0;
  const timedScenes = options.scenes.map((sc, idx) => {
    const share =
      totalDeclaredSceneDur > 0
        ? (Math.max(0.5, sc.durationSeconds) / totalDeclaredSceneDur) * totalMixDuration
        : totalMixDuration / Math.max(1, options.scenes.length);
    const startSeconds = Number(cursor.toFixed(3));
    const endSeconds =
      idx === options.scenes.length - 1
        ? Number(totalMixDuration.toFixed(3))
        : Number(Math.min(totalMixDuration, cursor + share).toFixed(3));
    cursor = endSeconds;
    return {
      sceneNumber: sc.sceneNumber,
      startSeconds,
      endSeconds,
      durationSeconds: Number((endSeconds - startSeconds).toFixed(3)),
      shotType: sc.shotType ?? null,
      narration: sc.narration,
      visualDescription: sc.visualDescription,
      selectedMediaAssetId: sc.selectedMediaAssetId,
      selectionReason: sc.selectionReason ?? null,
      transitionSuggestion: sc.transitionSuggestion,
    };
  });

  return {
    manifestVersion: "phase06.1.v2",
    videoId: options.videoId,
    packageVersion: options.packageVersion,
    approvedAt: options.approvedAt,
    category: options.category,
    detectedCategory: options.detectedCategory ?? null,
    visualBrief: options.visualBrief ?? null,
    language: options.language,
    direction: options.direction,
    canvas: {
      width: SHORTSUITE_CANVAS_WIDTH,
      height: SHORTSUITE_CANVAS_HEIGHT,
      fpsTarget: 30,
      safeMargins: options.captions.settings.safeMargins,
    },
    narration: options.narration,
    audioMix: options.audioMix,
    sfxCues: options.sfxCues
      .filter((c) => c.approvalStatus !== "removed")
      .map((c) => ({
        sfxKey: c.sfxKey,
        localAssetPath: options.sfxPathResolver(c.sfxKey),
        startSeconds: c.startSeconds,
        endSeconds: c.endSeconds,
        volume: c.volume,
        fadeInMs: c.fadeInMs,
        fadeOutMs: c.fadeOutMs,
        cueType: String(c.cueType),
        targetEvent: c.targetEvent,
      })),
    captions: {
      ...options.captions,
      styleTokens: {
        groupId: styleSpec.groupId,
        fontFamily: styleSpec.fontFamily,
        fontWeight: styleSpec.fontWeight,
        baseColor: styleSpec.baseColor,
        highlightColor:
          options.captions.settings.highlightColorOverride || styleSpec.highlightColor,
        strokeColor: styleSpec.strokeColor,
        strokeWidthPx: Number(
          (styleSpec.strokeWidthPx * (options.captions.settings.outlineStrength ?? 1)).toFixed(2)
        ),
        glowColor: styleSpec.glowColor,
        shadowStyle: styleSpec.shadowStyle,
        shadowColor: styleSpec.shadowColor,
        entranceType: styleSpec.entranceType,
        exitType: styleSpec.exitType,
        easingType: styleSpec.easingType,
        durationMs: styleSpec.durationMs,
        dimensionalMode: styleSpec.dimensionalMode,
        transparentBackground: true,
      },
    },
    scenes: timedScenes,
  };
}
