import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import type { SKRSContext2D } from "@napi-rs/canvas";
import { resolveCaptionStyleSpec } from "@/config/captions";
import { SHORTSUITE_CANVAS_WIDTH } from "@/lib/captions/manifest";
import { resolveFfmpegBinary } from "@/lib/render/profiles";
import type {
  CaptionEasingType,
  CaptionSegment,
  CaptionStyleSpec,
  Phase06CaptionSettings,
} from "@/types/shortsuite";

const BAND_WIDTH = SHORTSUITE_CANVAS_WIDTH; // 1080
const BAND_HEIGHT = 480;

let fontsRegistered = false;
type CanvasModule = typeof import("@napi-rs/canvas");
let cachedCanvasModule: CanvasModule | null = null;

function loadCanvasModule(): CanvasModule {
  if (!cachedCanvasModule) {
    const requireFromRoot = createRequire(
      /*turbopackIgnore: true*/ path.join(process.cwd(), "package.json")
    );
    cachedCanvasModule = requireFromRoot("@napi-rs/canvas") as CanvasModule;
  }
  return cachedCanvasModule;
}

export interface RegisteredFontSummary {
  loadedFamilies: string[];
  missingFiles: string[];
}

let resolvedFontsDir: string | null = null;

function resolveFontsDirectory(): string {
  if (resolvedFontsDir && fs.existsSync(/*turbopackIgnore: true*/ resolvedFontsDir)) {
    return resolvedFontsDir;
  }
  const candidates = [
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), "assets", "fonts"),
    "/var/task/assets/fonts",
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), "..", "assets", "fonts"),
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), "..", "..", "assets", "fonts"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ path.join(dir, "Montserrat-Black.ttf"))) {
      resolvedFontsDir = dir;
      return dir;
    }
  }
  return candidates[0]!;
}

export function ensureRenderFontsRegistered(): RegisteredFontSummary {
  const fontsDir = resolveFontsDirectory();
  const canvasMod = loadCanvasModule();
  const expected: Array<{ file: string; family: string }> = [
    { file: "Montserrat-Black.ttf", family: "ShortSuiteMontserrat" },
    { file: "Inter-Variable.ttf", family: "ShortSuiteInter" },
    { file: "Anton-Regular.ttf", family: "ShortSuiteAnton" },
    { file: "BebasNeue-Regular.ttf", family: "ShortSuiteBebas" },
    { file: "Oswald-Variable.ttf", family: "ShortSuiteOswald" },
    { file: "PlayfairDisplay-Variable.ttf", family: "ShortSuitePlayfair" },
    { file: "Manrope-Variable.ttf", family: "ShortSuiteManrope" },
    { file: "PlusJakartaSans-Variable.ttf", family: "ShortSuiteJakarta" },
    { file: "NotoSansDevanagari-Variable.ttf", family: "ShortSuiteDevanagari" },
    { file: "NotoNaskhArabic-Variable.ttf", family: "ShortSuiteArabic" },
  ];

  const loadedFamilies: string[] = [];
  const missingFiles: string[] = [];

  for (const item of expected) {
    const full = path.join(/*turbopackIgnore: true*/ fontsDir, item.file);
    if (!fs.existsSync(/*turbopackIgnore: true*/ full)) {
      missingFiles.push(`${item.file} (checked ${fontsDir})`);
      continue;
    }
    if (!fontsRegistered || !canvasMod.GlobalFonts.has(item.family)) {
      canvasMod.GlobalFonts.registerFromPath(full, item.family);
    }
    if (canvasMod.GlobalFonts.has(item.family)) {
      loadedFamilies.push(item.family);
    } else {
      missingFiles.push(`${item.file} (registerFromPath false)`);
    }
  }

  fontsRegistered = loadedFamilies.length > 0;
  return { loadedFamilies, missingFiles };
}

export function probeCaptionCanvasRuntime(): {
  ready: boolean;
  cwd: string;
  fontsDir: string;
  loadedFamilies: string[];
  missingFiles: string[];
  nonZeroAlphaPixels: number;
  error: string | null;
} {
  const fontsDir = resolveFontsDirectory();
  try {
    const fonts = ensureRenderFontsRegistered();
    const { createCanvas } = loadCanvasModule();
    const testCanvas = createCanvas(320, 96);
    const ctx = testCanvas.getContext("2d");
    const primary = fonts.loadedFamilies[0] || "sans-serif";
    ctx.font = `900 44px ${primary}`;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText("TEST", 20, 62);
    const px = ctx.getImageData(0, 0, 320, 96).data;
    let nz = 0;
    for (let i = 3; i < px.length; i += 4) {
      if (px[i]! > 0) nz++;
    }
    return {
      ready: fonts.loadedFamilies.length > 0 && nz > 20,
      cwd: process.cwd(),
      fontsDir,
      loadedFamilies: fonts.loadedFamilies,
      missingFiles: fonts.missingFiles,
      nonZeroAlphaPixels: nz,
      error: null,
    };
  } catch (err) {
    return {
      ready: false,
      cwd: process.cwd(),
      fontsDir,
      loadedFamilies: [],
      missingFiles: [],
      nonZeroAlphaPixels: 0,
      error: err instanceof Error ? err.message : "Canvas probe failed",
    };
  }
}

function resolveCanvasFontFamily(
  spec: CaptionStyleSpec,
  language: string,
  direction: "ltr" | "rtl"
): string {
  const lang = language.toLowerCase();
  if (direction === "rtl" || lang.includes("urdu") || lang.includes("arabic")) {
    return "ShortSuiteArabic, Arial, sans-serif";
  }
  if (lang.includes("hindi")) {
    return "ShortSuiteDevanagari, Arial, sans-serif";
  }
  const ff = spec.fontFamily.toLowerCase();
  if (ff.includes("anton")) return "ShortSuiteAnton, ShortSuiteMontserrat, Arial, sans-serif";
  if (ff.includes("bebas")) return "ShortSuiteBebas, ShortSuiteMontserrat, Arial, sans-serif";
  if (ff.includes("oswald")) return "ShortSuiteOswald, ShortSuiteMontserrat, Arial, sans-serif";
  if (ff.includes("playfair")) return "ShortSuitePlayfair, Georgia, serif";
  if (ff.includes("manrope")) return "ShortSuiteManrope, ShortSuiteInter, Arial, sans-serif";
  if (ff.includes("jakarta")) return "ShortSuiteJakarta, ShortSuiteInter, Arial, sans-serif";
  if (ff.includes("inter")) return "ShortSuiteInter, Arial, sans-serif";
  return "ShortSuiteMontserrat, ShortSuiteInter, Arial, sans-serif";
}

function applyEasing(t: number, easing: CaptionEasingType): number {
  const u = Math.max(0, Math.min(1, t));
  switch (easing) {
    case "ease_in":
      return u * u;
    case "ease_in_out":
      return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    case "overshoot":
    case "spring": {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
    }
    case "cubic_bezier":
    case "ease_out":
    default:
      return 1 - Math.pow(1 - u, 3);
  }
}

export function resolveSafeBandTopPx(zone: Phase06CaptionSettings["positionZone"]): number {
  switch (zone) {
    case "upper-mid":
      return 260;
    case "center":
      return 720;
    case "lower-third":
    default:
      return 1180;
  }
}

function parseHexOrCssColor(color: string): string {
  return color || "#FFFFFF";
}

function drawCaptionFrameToRgba(options: {
  ctx: SKRSContext2D;
  segment: CaptionSegment | null;
  frameTimeSec: number;
  spec: CaptionStyleSpec;
  settings: Phase06CaptionSettings;
  fontFamily: string;
  direction: "ltr" | "rtl";
}): void {
  const { ctx, segment, frameTimeSec, spec, settings, fontFamily, direction } = options;
  ctx.clearRect(0, 0, BAND_WIDTH, BAND_HEIGHT);

  if (!segment || segment.words.length === 0) return;

  const outlineMult = settings.outlineStrength ?? 1.0;
  const glowMult = settings.glowStrength ?? 1.0;
  const shadowMult = settings.shadowStrength ?? 1.0;
  const speedMult =
    settings.animationSpeed === "snappy" ? 0.68 : settings.animationSpeed === "slow" ? 1.35 : 1.0;
  const enterDur = Math.max(0.12, (spec.durationMs / 1000) * speedMult);
  const exitDur = Math.min(0.16, Math.max(0.08, (segment.endSeconds - segment.startSeconds) * 0.16));

  const elapsed = Math.max(0, frameTimeSec - segment.startSeconds);
  const remaining = Math.max(0, segment.endSeconds - frameTimeSec);
  const enterProgress = Math.min(1, elapsed / enterDur);
  const easedEnter = applyEasing(enterProgress, spec.easingType);
  const exitProgress = remaining < exitDur ? 1 - remaining / exitDur : 0;

  const globalAlpha = Math.min(1, enterProgress * 1.6) * (1 - exitProgress);
  if (globalAlpha <= 0.01) return;

  const baseFontPx = Math.round(
    Math.max(46, Math.min(88, (settings.fontSizePx || spec.fontSizePx) * 1.12))
  );
  const uppercase = direction === "rtl" ? false : settings.uppercase;

  // Prepare words with per-word spring pop progress for smooth bounce animation
  const displayTokens = segment.words.map((w, idx) => {
    const raw = uppercase ? w.word.toUpperCase() : w.word;
    const isActive =
      frameTimeSec >= w.startSeconds - 0.03 && frameTimeSec <= w.endSeconds + 0.08;
    const isSpoken = frameTimeSec >= w.startSeconds;
    const isHighlight = segment.highlightIndices.includes(idx) || Boolean(w.isHighlight);
    const wordElapsed = Math.max(0, frameTimeSec - (w.startSeconds - 0.025));
    const popPhase = Math.min(1, wordElapsed / 0.13);
    const wordPopFactor = isActive
      ? 1 + (spec.activeScale - 1) * (popPhase < 0.45 ? 1.32 * (popPhase / 0.45) : 1.32 - 0.32 * ((popPhase - 0.45) / 0.55))
      : 1.0;
    return {
      text: raw,
      isActive,
      isSpoken,
      isHighlight,
      wordPopFactor,
      start: w.startSeconds,
      end: w.endSeconds,
      idx,
    };
  });

  // Typewriter reveals characters progressively across segment
  const segDur = Math.max(0.25, segment.endSeconds - segment.startSeconds);
  const charTotal = displayTokens.reduce((sum, t) => sum + t.text.length, 0);
  const revealedChars =
    spec.entranceType === "typewriter"
      ? Math.max(1, Math.ceil((elapsed / Math.max(0.2, segDur * 0.72)) * charTotal))
      : charTotal;

  // Wrap tokens into 1-2 centered lines within 880px safe width
  const maxLineWidth = 880;
  ctx.font = `${spec.fontWeight} ${baseFontPx}px ${fontFamily}`;
  const spaceW = ctx.measureText(" ").width * 1.32;

  const lines: Array<typeof displayTokens> = [];
  let currentLine: typeof displayTokens = [];
  let currentW = 0;

  for (const tok of displayTokens) {
    const scaleFactor = tok.isActive ? tok.wordPopFactor : 1.0;
    const w = ctx.measureText(tok.text).width * scaleFactor;
    const nextW = currentLine.length === 0 ? w : currentW + spaceW + w;
    if (currentLine.length > 0 && nextW > maxLineWidth) {
      lines.push(currentLine);
      currentLine = [tok];
      currentW = w;
    } else {
      currentLine.push(tok);
      currentW = nextW;
    }
  }
  if (currentLine.length > 0) lines.push(currentLine);

  // Reverse visual word placement per line only if RTL (so Arabic/Urdu reads naturally right-to-left cleanly across tokens)
  const orderedLines =
    direction === "rtl" ? lines.map((line) => [...line].reverse()) : lines;

  const lineHeightPx = Math.round(baseFontPx * (spec.lineHeight || 1.22));
  const totalTextHeight = orderedLines.length * lineHeightPx;
  const startY = Math.round((BAND_HEIGHT - totalTextHeight) / 2 + baseFontPx * 0.82);

  // Compute global container transform from entrance/exit
  let offsetY = 0;
  let globalScale = 1;
  let skewX = 0;

  if (spec.entranceType === "slide_up") {
    offsetY = (1 - easedEnter) * 32;
  } else if (spec.entranceType === "slide_down") {
    offsetY = (1 - easedEnter) * -32;
  } else if (spec.entranceType === "scale_pop" || spec.entranceType === "overshoot_pop" || spec.entranceType === "elastic") {
    globalScale = 0.78 + 0.22 * easedEnter;
  } else if (spec.entranceType === "perspective_3d" || spec.dimensionalMode === "perspective_3d") {
    globalScale = 0.88 + 0.12 * easedEnter;
    skewX = -0.06 * (1 - exitProgress);
  }

  if (exitProgress > 0) {
    if (spec.exitType === "scale_down") {
      globalScale *= 1 - exitProgress * 0.15;
    } else if (spec.exitType === "slide_away") {
      offsetY -= exitProgress * 22;
    }
  }

  ctx.save();
  ctx.globalAlpha = globalAlpha;
  ctx.translate(BAND_WIDTH / 2, BAND_HEIGHT / 2 + offsetY);
  if (skewX !== 0) ctx.transform(1, 0, skewX, 1, 0, 0);
  ctx.scale(globalScale, globalScale);
  ctx.translate(-BAND_WIDTH / 2, -BAND_HEIGHT / 2);

  // Mask reveal wipe clipping
  if (spec.entranceType === "mask_reveal") {
    const revealW = Math.round(BAND_WIDTH * Math.min(1, easedEnter));
    ctx.beginPath();
    ctx.rect(0, 0, revealW, BAND_HEIGHT);
    ctx.clip();
  }

  let consumedChars = 0;

  orderedLines.forEach((line, lineIdx) => {
    const lineY = startY + lineIdx * lineHeightPx;
    ctx.font = `${spec.fontWeight} ${baseFontPx}px ${fontFamily}`;

    const tokenWidths = line.map((tok) => {
      const s = tok.isActive ? tok.wordPopFactor : 1.0;
      return ctx.measureText(tok.text).width * s;
    });
    const totalLineW =
      tokenWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, line.length - 1) * spaceW;

    let cursorX = Math.round((BAND_WIDTH - totalLineW) / 2);

    line.forEach((tok, tokIdx) => {
      const wordW = tokenWidths[tokIdx]!;
      const wordCenterX = cursorX + wordW / 2;

      // Apply typewriter character clip if active
      let visibleText = tok.text;
      if (spec.entranceType === "typewriter") {
        const allowCount = Math.max(0, revealedChars - consumedChars);
        visibleText = tok.text.slice(0, allowCount);
        consumedChars += tok.text.length;
        if (!visibleText) {
          cursorX += wordW + spaceW;
          return;
        }
      } else {
        consumedChars += tok.text.length;
      }

      // Word stagger & split converge offsets
      let wordAlpha = tok.isSpoken || tok.isActive ? 1 : 0.84;
      let wordOffsetX = 0;
      let wordOffsetY = 0;
      if (spec.entranceType === "char_stagger" || spec.entranceType === "word_reveal") {
        const delay = tok.idx * 0.045;
        const localP = Math.max(0, Math.min(1, (elapsed - delay) / Math.max(0.1, enterDur * 0.7)));
        wordAlpha = localP * (tok.isSpoken || tok.isActive ? 1 : 0.84);
        wordOffsetY = (1 - applyEasing(localP, "ease_out")) * 16;
      } else if (spec.entranceType === "split_entrance") {
        const side = tokIdx % 2 === 0 ? -1 : 1;
        wordOffsetX = side * (1 - easedEnter) * 42;
      }

      const wordScale = tok.isActive ? tok.wordPopFactor : 1.0;
      const fontSizeHere = Math.round(baseFontPx * wordScale);
      const isEmphasized = tok.isActive || tok.isHighlight;

      ctx.save();
      ctx.globalAlpha = globalAlpha * wordAlpha;
      ctx.translate(wordCenterX + wordOffsetX, lineY + wordOffsetY);

      ctx.font = `${spec.fontWeight} ${fontSizeHere}px ${fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";

      const activeAccentColor = settings.highlightColorOverride || spec.highlightColor;

      // Signature frosted or high-contrast glass pill around active words on punchy/glow/glass styles
      const usesActivePill =
        tok.isActive &&
        (spec.id === "glass-light" ||
          spec.groupId === "viral-punchy" ||
          spec.groupId === "neon-glow" ||
          spec.id === "shani-red-glow" ||
          spec.id === "power-punch");

      if (usesActivePill) {
        const pillPadX = spec.id === "glass-light" ? 30 : 32;
        const pillW = Math.round(wordW + pillPadX);
        const pillH = Math.round(fontSizeHere * 1.28);
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle =
          spec.id === "glass-light"
            ? "rgba(255, 255, 255, 0.22)"
            : "rgba(9, 13, 24, 0.78)";
        ctx.strokeStyle =
          spec.id === "glass-light"
            ? "rgba(255, 255, 255, 0.58)"
            : activeAccentColor;
        ctx.lineWidth = spec.id === "glass-light" ? 1.8 : 2.4;
        ctx.beginPath();
        ctx.roundRect(-pillW / 2, -fontSizeHere * 0.96, pillW, pillH, 16);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 3D Extruded shadow back stack for 3d-extrude preset
      if (spec.dimensionalMode === "extrude_3d") {
        const depthSteps = Math.max(3, Math.round(6 * shadowMult));
        ctx.fillStyle = "#1E293B";
        for (let step = depthSteps; step >= 1; step--) {
          ctx.fillText(visibleText, step * 1.6, step * 1.8);
        }
      }

      // Outer shadow + glow setup
      const glowRadius =
        spec.glowStyle === "neon"
          ? 20 * glowMult
          : spec.glowStyle === "cinematic"
            ? 15 * glowMult
            : spec.glowStyle === "soft" || spec.glowStyle === "accent"
              ? 12 * glowMult
              : spec.glowStyle === "controlled"
                ? 9 * glowMult
                : 0;

      // Primary drop shadow pass
      ctx.save();
      ctx.shadowColor = spec.shadowColor || "rgba(0,0,0,0.92)";
      ctx.shadowBlur = Math.round(18 * shadowMult);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.round(6 * shadowMult);
      ctx.fillStyle = "rgba(0,0,0,0.72)";
      ctx.fillText(visibleText, 0, 0);
      ctx.restore();

      // Stroke pass (renders sharp dark rim cleanly behind glyphs)
      const strokeW = Math.max(1.2, spec.strokeWidthPx * 2.5 * outlineMult);
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.lineWidth = strokeW;
      ctx.strokeStyle = parseHexOrCssColor(spec.strokeColor);
      ctx.strokeText(visibleText, 0, 0);
      ctx.restore();

      // Glow aura pass (if glow enabled)
      if ((spec.glowColor || settings.highlightColorOverride) && glowRadius > 0.5 && isEmphasized) {
        ctx.save();
        ctx.shadowColor = spec.glowColor || activeAccentColor;
        ctx.shadowBlur = Math.round(glowRadius);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = activeAccentColor;
        ctx.fillText(visibleText, 0, 0);
        ctx.restore();
      }

      // Primary Glyph Fill (Gradient Chrome / Aurora / Solid Accent / Clean White)
      if (spec.dimensionalMode === "chrome_metal") {
        const grad = ctx.createLinearGradient(0, -fontSizeHere * 0.85, 0, 6);
        grad.addColorStop(0, "#FFFFFF");
        grad.addColorStop(0.38, isEmphasized ? "#E0F2FE" : "#CBD5E1");
        grad.addColorStop(0.62, "#64748B");
        grad.addColorStop(1, isEmphasized ? activeAccentColor : "#F8FAFC");
        ctx.fillStyle = grad;
      } else if (spec.gradientHighlightCss && isEmphasized) {
        const grad = ctx.createLinearGradient(-wordW / 2, 0, wordW / 2, 0);
        if (spec.id === "aurora-gradient" && !settings.highlightColorOverride) {
          grad.addColorStop(0, "#38BDF8");
          grad.addColorStop(0.5, "#818CF8");
          grad.addColorStop(1, "#F472B6");
        } else {
          grad.addColorStop(0, activeAccentColor);
          grad.addColorStop(1, "#FDE68A");
        }
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = isEmphasized ? activeAccentColor : spec.baseColor;
      }

      ctx.fillText(visibleText, 0, 0);

      // Animated Underline Sweep on active/accented word
      if ((spec.highlightMode === "underline" || spec.highlightMode === "sweep") && tok.isActive) {
        const progressW = Math.min(1, Math.max(0.15, (frameTimeSec - tok.start) / Math.max(0.12, tok.end - tok.start)));
        const barW = Math.round(wordW * (spec.highlightMode === "sweep" ? progressW : 1));
        ctx.fillStyle = activeAccentColor;
        ctx.fillRect(-barW / 2, 9, barW, 5);
      }

      ctx.restore();
      cursorX += wordW + spaceW;
    });
  });

  ctx.restore();
}

/**
 * Generates an alpha-channel lossless QuickTime Animation overlay (.mov, pix_fmt argb)
 * sized to the exact 1080x480 caption safe-zone band. Reuses identical hold frames
 * for fast CPU throughput while preserving 100% of the 30 preset visual effects.
 */
export async function renderCaptionAlphaOverlayMov(options: {
  outputMovPath: string;
  totalDurationSeconds: number;
  fps: number;
  segments: readonly CaptionSegment[];
  settings: Phase06CaptionSettings;
  language: string;
  direction: "ltr" | "rtl";
}): Promise<{ movPath: string; bandTopPx: number; frameCount: number; nonEmptyCaptionFrames: number; fonts: RegisteredFontSummary }> {
  const fonts = ensureRenderFontsRegistered();
  if (fonts.loadedFamilies.length === 0) {
    throw new Error(
      `Caption font files missing (${fonts.missingFiles.join(", ")}). Cannot render empty caption overlay.`
    );
  }
  const spec = resolveCaptionStyleSpec(options.settings.styleId);
  let fontFamily = resolveCanvasFontFamily(spec, options.language, options.direction);
  // Ensure the primary resolved font family actually exists in loadedFamilies; fallback if needed
  const primaryAlias = fontFamily.split(",")[0]?.trim() || "";
  if (primaryAlias && !fonts.loadedFamilies.includes(primaryAlias)) {
    fontFamily = `${fonts.loadedFamilies[0]}, ShortSuiteMontserrat, ShortSuiteInter, Arial, sans-serif`;
  }
  const bandTopPx = resolveSafeBandTopPx(options.settings.positionZone);
  const totalFrames = Math.max(1, Math.ceil(options.totalDurationSeconds * options.fps));

  const { createCanvas } = loadCanvasModule();
  const canvas = createCanvas(BAND_WIDTH, BAND_HEIGHT);
  const ctx = canvas.getContext("2d");

  const emptyBuffer = Buffer.alloc(BAND_WIDTH * BAND_HEIGHT * 4, 0);
  let lastKey = "__EMPTY__";
  let lastRawBuffer: Buffer = emptyBuffer;
  let nonEmptyCaptionFrames = 0;
  let verifiedVisiblePixels = false;

  const ffmpegBin = resolveFfmpegBinary();
  await fsp.mkdir(path.dirname(options.outputMovPath), { recursive: true });

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(
      ffmpegBin,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        `${BAND_WIDTH}x${BAND_HEIGHT}`,
        "-r",
        String(options.fps),
        "-i",
        "pipe:0",
        "-c:v",
        "qtrle",
        "-pix_fmt",
        "argb",
        options.outputMovPath,
      ],
      { stdio: ["pipe", "ignore", "pipe"], windowsHide: true }
    );

    let stderr = "";
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Caption overlay encoder failed (code ${code}): ${stderr.slice(0, 500)}`));
    });

    const writeFrames = async () => {
      try {
        for (let frame = 0; frame < totalFrames; frame++) {
          const t = frame / options.fps;
          const seg =
            options.segments.find((s) => t >= s.startSeconds && t <= s.endSeconds) ?? null;

          let frameKey = "__EMPTY__";
          if (seg) {
            const elapsed = t - seg.startSeconds;
            const remaining = seg.endSeconds - t;
            const activeWord = seg.words.find(
              (w) => t >= w.startSeconds - 0.03 && t <= w.endSeconds + 0.08
            );
            const activeWordIdx = activeWord ? seg.words.indexOf(activeWord) : -1;
            const isEntering = elapsed <= (spec.durationMs / 1000) * 1.4;
            const isExiting = remaining <= 0.18;
            const isWordPopping =
              activeWord !== undefined && t - (activeWord.startSeconds - 0.025) <= 0.135;
            const needsFineTick =
              isEntering ||
              isExiting ||
              isWordPopping ||
              spec.entranceType === "typewriter" ||
              spec.highlightMode === "sweep";
            frameKey = needsFineTick
              ? `${seg.id}:${frame}`
              : `${seg.id}:w${activeWordIdx}`;
          }

          let rawBuf: Buffer;
          if (frameKey === lastKey) {
            rawBuf = lastRawBuffer;
          } else if (frameKey === "__EMPTY__") {
            rawBuf = emptyBuffer;
          } else {
            drawCaptionFrameToRgba({
              ctx,
              segment: seg,
              frameTimeSec: t,
              spec,
              settings: options.settings,
              fontFamily,
              direction: options.direction,
            });
            let data = ctx.getImageData(0, 0, BAND_WIDTH, BAND_HEIGHT).data;
            if (!verifiedVisiblePixels && seg && seg.words.length > 0 && t - seg.startSeconds >= 0.08) {
              let hasAlpha = false;
              for (let i = 3; i < data.length; i += 16) {
                if (data[i]! > 0) {
                  hasAlpha = true;
                  break;
                }
              }
              if (!hasAlpha) {
                // Retry once with guaranteed loaded fallback font family + regular 700 weight spec
                const fallbackFamily = fonts.loadedFamilies[0] || "ShortSuiteInter";
                drawCaptionFrameToRgba({
                  ctx,
                  segment: seg,
                  frameTimeSec: t,
                  spec: { ...spec, fontWeight: 700 },
                  settings: options.settings,
                  fontFamily: fallbackFamily,
                  direction: options.direction,
                });
                data = ctx.getImageData(0, 0, BAND_WIDTH, BAND_HEIGHT).data;
                for (let i = 3; i < data.length; i += 16) {
                  if (data[i]! > 0) {
                    hasAlpha = true;
                    break;
                  }
                }
                if (!hasAlpha) {
                  throw new Error(
                    `Caption rasterizer produced zero visible pixels (font=${fontFamily}, loaded=${fonts.loadedFamilies.join(",")}).`
                  );
                }
                fontFamily = fallbackFamily;
              }
              verifiedVisiblePixels = true;
            }
            if (seg) nonEmptyCaptionFrames++;
            rawBuf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
          }

          lastKey = frameKey;
          lastRawBuffer = rawBuf;

          if (!proc.stdin.write(rawBuf)) {
            await new Promise<void>((r) => proc.stdin.once("drain", r));
          }
        }
        proc.stdin.end();
      } catch (err) {
        proc.kill("SIGKILL");
        reject(err);
      }
    };

    void writeFrames();
  });

  return {
    movPath: options.outputMovPath,
    bandTopPx,
    frameCount: totalFrames,
    nonEmptyCaptionFrames,
    fonts,
  };
}
