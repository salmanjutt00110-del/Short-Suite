"use client";

import { motion, useReducedMotion } from "framer-motion";
import { resolveCaptionStyleSpec } from "@/config/captions";
import type {
  CaptionAnimationPreset,
  CaptionEasingType,
  CaptionEntranceType,
  CaptionSegment,
  CaptionStyleId,
  CaptionStyleSpec,
} from "@/types/shortsuite";

interface CaptionPreviewRendererProps {
  styleId: CaptionStyleId;
  words?: readonly string[];
  compact?: boolean;
  animate?: boolean;
  segment?: CaptionSegment | null;
  activeWordIndex?: number;
  animationPreset?: CaptionAnimationPreset;
  animationSpeed?: "slow" | "normal" | "snappy";
  animationIntensity?: "subtle" | "balanced" | "punchy";
  fontSizePx?: number;
  uppercase?: boolean;
  direction?: "ltr" | "rtl";
  outlineStrength?: number;
  glowStrength?: number;
  shadowStrength?: number;
  highlightColorOverride?: string | null;
  liveStage?: boolean;
}

const SPEED_MULTIPLIER: Record<"slow" | "normal" | "snappy", number> = {
  slow: 1.35,
  normal: 1.0,
  snappy: 0.68,
};

const INTENSITY_BUMP: Record<"subtle" | "balanced" | "punchy", number> = {
  subtle: 0.6,
  balanced: 1.0,
  punchy: 1.35,
};

function resolveEasing(easing: CaptionEasingType): [number, number, number, number] {
  switch (easing) {
    case "ease_in":
      return [0.42, 0, 1, 1];
    case "ease_in_out":
      return [0.42, 0, 0.58, 1];
    case "overshoot":
      return [0.34, 1.56, 0.64, 1];
    case "cubic_bezier":
      return [0.22, 1, 0.36, 1];
    case "spring":
      return [0.16, 1, 0.3, 1];
    case "ease_out":
    default:
      return [0, 0, 0.2, 1];
  }
}

function buildTextEffectsShadow(
  spec: CaptionStyleSpec,
  strokeWidthPx: number,
  glowStrength: number,
  shadowStrength: number
): string {
  const shadows: string[] = [];

  // 1. Crisp 8-angle stroke halo (eliminates jagged corners at every font weight)
  const w = Math.max(0.4, Math.min(4.0, strokeWidthPx));
  const strokeC = spec.strokeColor;
  shadows.push(
    `-${w}px -${w}px 0 ${strokeC}`,
    `${w}px -${w}px 0 ${strokeC}`,
    `-${w}px ${w}px 0 ${strokeC}`,
    `${w}px ${w}px 0 ${strokeC}`,
    `0 -${w}px 0 ${strokeC}`,
    `0 ${w}px 0 ${strokeC}`,
    `-${w}px 0 0 ${strokeC}`,
    `${w}px 0 0 ${strokeC}`
  );

  // 2. Dimensional / Shadow treatment
  const ss = Math.max(0, Math.min(2, shadowStrength));
  if (spec.dimensionalMode === "extrude_3d") {
    for (let layer = 1; layer <= 6; layer++) {
      shadows.push(`${layer * 1.1}px ${layer * 1.3}px 0 #1E293B`);
    }
    shadows.push(`6px 9px 14px rgba(0,0,0,${Math.min(0.95, 0.72 * ss)})`);
  } else if (spec.shadowStyle === "deep_cinematic") {
    shadows.push(`0 ${Math.round(5 * ss)}px ${Math.round(16 * ss)}px ${spec.shadowColor}`);
  } else if (spec.shadowStyle === "directional") {
    shadows.push(`${Math.round(3 * ss)}px ${Math.round(4 * ss)}px ${Math.round(8 * ss)}px ${spec.shadowColor}`);
  } else if (spec.shadowStyle === "multi_layer") {
    shadows.push(
      `0 2px 4px ${spec.shadowColor}`,
      `0 ${Math.round(6 * ss)}px ${Math.round(18 * ss)}px rgba(0,0,0,0.85)`
    );
  } else {
    shadows.push(`0 2px ${Math.round(9 * ss)}px ${spec.shadowColor}`);
  }

  // 3. Controlled outer glow (only when preset defines glowColor and glowStrength > 0)
  if (spec.glowColor && spec.glowStyle !== "none" && glowStrength > 0.05) {
    const rad1 = spec.glowStyle === "neon" ? Math.round(12 * glowStrength) : Math.round(9 * glowStrength);
    const rad2 = spec.glowStyle === "neon" ? Math.round(24 * glowStrength) : Math.round(16 * glowStrength);
    shadows.push(`0 0 ${rad1}px ${spec.glowColor}`, `0 0 ${rad2}px ${spec.glowColor}`);
  }

  return shadows.join(", ");
}

function getSegmentEntranceState(entrance: CaptionEntranceType) {
  switch (entrance) {
    case "slide_up":
      return { opacity: 0.25, y: 10 };
    case "slide_down":
      return { opacity: 0.25, y: -10 };
    case "scale_pop":
      return { opacity: 0.35, scale: 0.88 };
    case "overshoot_pop":
      return { opacity: 0.3, scale: 0.82 };
    case "elastic":
      return { opacity: 0.3, scale: 0.84, skewX: -4 };
    case "mask_reveal":
      return { opacity: 0.5, clipPath: "inset(0 100% 0 0)" };
    case "split_entrance":
      return { opacity: 0.35, letterSpacing: "0.14em" };
    case "perspective_3d":
      return { opacity: 0.25, rotateX: 32, y: 8 };
    case "word_reveal":
    case "char_stagger":
    case "typewriter":
    case "fade":
    default:
      return { opacity: 0.2, y: 4 };
  }
}

export function CaptionPreviewRenderer({
  styleId,
  words: customWords,
  compact = false,
  animate = true,
  segment = null,
  activeWordIndex = -1,
  animationPreset,
  animationSpeed = "normal",
  animationIntensity = "balanced",
  fontSizePx,
  uppercase,
  direction,
  outlineStrength = 1,
  glowStrength = 1,
  shadowStrength = 1,
  highlightColorOverride = null,
  liveStage = false,
}: CaptionPreviewRendererProps) {
  const prefersReduced = useReducedMotion();
  const baseStyle = resolveCaptionStyleSpec(styleId);
  const effectiveHighlight = highlightColorOverride?.trim() || baseStyle.highlightColor;
  const style: CaptionStyleSpec = highlightColorOverride
    ? {
        ...baseStyle,
        highlightColor: effectiveHighlight,
        gradientHighlightCss:
          baseStyle.dimensionalMode === "chrome_metal"
            ? `linear-gradient(180deg, #FFFFFF 0%, #E0F2FE 42%, ${effectiveHighlight} 100%)`
            : baseStyle.gradientHighlightCss
              ? `linear-gradient(90deg, ${effectiveHighlight} 0%, #FDE68A 100%)`
              : undefined,
        glowColor: baseStyle.glowStyle !== "none" ? effectiveHighlight : null,
      }
    : baseStyle;
  const resolvedDirection = direction ?? segment?.direction ?? "ltr";
  const resolvedPreset = animationPreset ?? style.defaultAnimation;
  const isRtl = resolvedDirection === "rtl";
  const applyUppercase = !isRtl && (uppercase ?? style.uppercaseDefault);

  const words = segment
    ? segment.words.map((w, i) => ({
        text: applyUppercase ? w.word.toUpperCase() : w.word,
        isKeyword: Boolean(w.isHighlight || segment.highlightIndices.includes(i)),
        isActive: i === activeWordIndex,
        isPast: activeWordIndex >= 0 && i < activeWordIndex,
      }))
    : (customWords && customWords.length > 0 ? customWords : style.sampleWords).map(
        (word, idx) => {
          const targetIdx =
            customWords && customWords.length > 0
              ? Math.min(customWords.length - 1, style.highlightIndex)
              : style.highlightIndex;
          return {
            text: applyUppercase ? word.toUpperCase() : word,
            isKeyword: idx === targetIdx,
            isActive: idx === targetIdx,
            isPast: idx < targetIdx,
          };
        }
      );

  const durationSec = Number(
    ((style.durationMs / 1000) * SPEED_MULTIPLIER[animationSpeed]).toFixed(3)
  );
  const bumpScale =
    1 + (style.activeScale - 1) * INTENSITY_BUMP[animationIntensity];
  const effectiveStrokeWidth = style.strokeWidthPx * outlineStrength;

  const containerStyle: React.CSSProperties = {
    fontFamily: isRtl
      ? "'Noto Naskh Arabic', 'Segoe UI', Tahoma, sans-serif"
      : style.fontFamily,
    fontWeight: isRtl ? 700 : style.fontWeight,
    letterSpacing: isRtl ? "0em" : `${style.letterSpacingEm}em`,
    backgroundColor: "transparent",
    fontSize: liveStage
      ? `${Math.max(15, Math.min(28, Math.round((fontSizePx ?? style.fontSizePx) * 0.36)))}px`
      : compact
      ? "13px"
      : "15px",
    lineHeight: isRtl ? 1.5 : style.lineHeight,
    transform:
      style.dimensionalMode === "extrude_3d"
        ? "perspective(480px) rotateX(8deg)"
        : style.dimensionalMode === "perspective_3d"
        ? "perspective(520px) rotateX(4deg)"
        : undefined,
  };

  const getSegmentTarget = () => {
    if (!animate || prefersReduced) return undefined;
    if (style.entranceType === "mask_reveal") {
      return { opacity: 1, clipPath: "inset(0 0% 0 0)" };
    }
    if (style.entranceType === "split_entrance") {
      return {
        opacity: 1,
        letterSpacing: isRtl ? "0em" : `${style.letterSpacingEm}em`,
      };
    }
    if (style.entranceType === "perspective_3d") {
      return { opacity: 1, rotateX: 0, y: 0 };
    }
    return { opacity: 1, y: 0, scale: 1, skewX: 0 };
  };

  return (
    <motion.div
      key={`${segment?.id ?? "sample"}-${style.id}-${resolvedPreset}`}
      dir={resolvedDirection}
      initial={!animate || prefersReduced ? false : getSegmentEntranceState(style.entranceType)}
      animate={getSegmentTarget()}
      transition={{
        duration: durationSec,
        ease: resolveEasing(style.easingType),
      }}
      style={containerStyle}
      className={`inline-flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center ${
        liveStage ? "max-h-[4.8em] overflow-hidden px-2 py-1" : "px-1.5 py-0.5"
      }`}
    >
      {words.map((wordItem, idx) => {
        const isAccented = wordItem.isActive || wordItem.isKeyword;
        const showUnderline =
          isAccented &&
          (style.highlightMode === "underline" ||
            style.highlightMode === "sweep" ||
            resolvedPreset === "underline-reveal");

        const useGradientFill =
          (style.dimensionalMode === "chrome_metal" ||
            (style.highlightMode === "gradient" && isAccented)) &&
          Boolean(style.gradientHighlightCss);

        const wordShadow = buildTextEffectsShadow(
          style,
          effectiveStrokeWidth,
          isAccented ? glowStrength : glowStrength * 0.45,
          shadowStrength
        );

        const staggerDelay =
          animate && !prefersReduced && (style.entranceType === "word_reveal" || style.entranceType === "typewriter" || style.entranceType === "char_stagger")
            ? Math.min(0.28, idx * 0.045)
            : 0;

        const splitOffsetX =
          animate && !prefersReduced && style.entranceType === "split_entrance"
            ? idx < words.length / 2
              ? -12
              : 12
            : 0;

        return (
          <motion.span
            key={`${segment?.id ?? style.id}-${idx}`}
            initial={
              !animate || prefersReduced
                ? false
                : style.entranceType === "typewriter" || style.entranceType === "char_stagger"
                ? { opacity: 0.08, y: 3 }
                : splitOffsetX !== 0
                ? { opacity: 0.4, x: splitOffsetX }
                : undefined
            }
            animate={
              !animate || prefersReduced
                ? undefined
                : {
                    opacity: wordItem.isPast ? 0.9 : 1,
                    x: 0,
                    y: wordItem.isActive ? -2 : 0,
                    scale: wordItem.isActive ? bumpScale : 1,
                    rotate:
                      wordItem.isActive && style.id === "word-slam"
                        ? -1.8
                        : wordItem.isActive && style.id === "yellow-punch"
                        ? -1.0
                        : 0,
                  }
            }
            transition={{
              delay: staggerDelay,
              duration: Math.max(0.08, durationSec * 0.78),
              ease: resolveEasing(style.easingType),
            }}
            style={{
              color: useGradientFill
                ? "transparent"
                : wordItem.isActive || (wordItem.isKeyword && style.highlightMode !== "scale")
                ? style.highlightColor
                : style.baseColor,
              backgroundImage: useGradientFill ? style.gradientHighlightCss : undefined,
              WebkitBackgroundClip: useGradientFill ? "text" : undefined,
              backgroundClip: useGradientFill ? "text" : undefined,
              WebkitTextStroke:
                !useGradientFill && effectiveStrokeWidth >= 1.4
                  ? `${Math.min(1.25, effectiveStrokeWidth * 0.34)}px ${style.strokeColor}`
                  : undefined,
              textShadow: useGradientFill
                ? `0 2px 10px ${style.shadowColor}`
                : wordShadow,
              paintOrder: "stroke fill",
            }}
            className="relative inline-block pb-0.5"
          >
            {wordItem.text}
            {showUnderline ? (
              <motion.span
                initial={prefersReduced ? false : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                style={{
                  background: style.gradientHighlightCss || style.highlightColor,
                  boxShadow: style.glowColor ? `0 0 8px ${style.glowColor}` : undefined,
                }}
                className="absolute right-0 bottom-0 left-0 h-[2.5px] origin-left rounded-full"
              />
            ) : null}
          </motion.span>
        );
      })}
    </motion.div>
  );
}
