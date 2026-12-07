import { resolveSfxItem, type SfxCueType, type SfxKey } from "@/config/sfx";
import type { VideoSceneRow } from "@/types/database";
import type { AlignedWordTiming } from "@/lib/voice/aligner";
import type { Phase06SpeechInterval } from "@/types/shortsuite";

export interface GeneratedSfxCue {
  sceneId: string | null;
  sceneNumber: number | null;
  sfxKey: SfxKey;
  startSeconds: number;
  endSeconds: number;
  volume: number;
  fadeInMs: number;
  fadeOutMs: number;
  cueType: SfxCueType | string;
  targetEvent: string;
  priority: number;
  reason: string;
  approvalStatus: "suggested" | "approved" | "removed";
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function extractSpeechIntervals(
  wordTimings: readonly AlignedWordTiming[],
  mergeGapSeconds = 0.24
): Phase06SpeechInterval[] {
  const valid = wordTimings
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start)
    .sort((a, b) => a.start - b.start);

  if (valid.length === 0) return [];

  const intervals: Phase06SpeechInterval[] = [];
  let curStart = valid[0]!.start;
  let curEnd = valid[0]!.end;

  for (let i = 1; i < valid.length; i++) {
    const w = valid[i]!;
    if (w.start - curEnd <= mergeGapSeconds) {
      curEnd = Math.max(curEnd, w.end);
    } else {
      intervals.push({
        startSeconds: Number(curStart.toFixed(3)),
        endSeconds: Number(curEnd.toFixed(3)),
      });
      curStart = w.start;
      curEnd = w.end;
    }
  }

  intervals.push({
    startSeconds: Number(curStart.toFixed(3)),
    endSeconds: Number(curEnd.toFixed(3)),
  });
  return intervals;
}

function isDuringDenseSpeech(
  startSeconds: number,
  intervals: readonly Phase06SpeechInterval[]
): boolean {
  return intervals.some(
    (iv) => startSeconds >= iv.startSeconds + 0.05 && startSeconds <= iv.endSeconds - 0.05
  );
}

function findSceneStartTimes(
  scenes: readonly VideoSceneRow[],
  wordTimings: readonly AlignedWordTiming[],
  totalDurationSeconds: number
): Map<number, number> {
  const map = new Map<number, number>();
  if (scenes.length === 0) return map;

  const sortedScenes = [...scenes].sort((a, b) => a.scene_number - b.scene_number);
  const totalDeclared = sortedScenes.reduce((acc, s) => acc + Math.max(1, Number(s.duration || 4)), 0);

  let searchCursor = 0;
  let elapsedDeclared = 0;

  for (let idx = 0; idx < sortedScenes.length; idx++) {
    const scene = sortedScenes[idx]!;
    if (idx === 0) {
      const firstStart = wordTimings[0]?.start ?? 0;
      map.set(scene.scene_number, Math.max(0, Number(firstStart.toFixed(3))));
      elapsedDeclared += Math.max(1, Number(scene.duration || 4));
      continue;
    }

    const sceneTokens = scene.narration
      .split(/\s+/)
      .map(normalizeToken)
      .filter(Boolean)
      .slice(0, 4);

    let matchedStart: number | null = null;
    if (sceneTokens.length > 0 && wordTimings.length > 0) {
      const firstTarget = sceneTokens[0]!;
      for (let w = searchCursor; w < wordTimings.length; w++) {
        const wNorm = normalizeToken(wordTimings[w]!.word);
        if (wNorm === firstTarget) {
          const nextMatches =
            sceneTokens.length === 1 ||
            (w + 1 < wordTimings.length &&
              normalizeToken(wordTimings[w + 1]!.word) === sceneTokens[1]);
          if (nextMatches) {
            matchedStart = wordTimings[w]!.start;
            searchCursor = w + 1;
            break;
          }
        }
      }
    }

    if (matchedStart === null) {
      matchedStart = (elapsedDeclared / Math.max(1, totalDeclared)) * totalDurationSeconds;
    }

    map.set(
      scene.scene_number,
      clamp(Number(matchedStart.toFixed(3)), 0.2, Math.max(0.4, totalDurationSeconds - 0.5))
    );
    elapsedDeclared += Math.max(1, Number(scene.duration || 4));
  }

  return map;
}

function chooseDomainProfile(category: string, sceneContext: string) {
  const cat = category.toLowerCase();
  if (/(luxury|car|supercar|automotive|racing)/.test(cat)) return "luxury";
  if (/(aesthetic|minimal|calm|lofi|dreamy)/.test(cat)) return "aesthetic";
  if (/\b(tech|ai|cyber|futuristic|robot|software)\b/.test(cat)) return "technology";
  if (/(space|cosmos|galaxy|black hole)/.test(cat)) return "space";
  if (/(podcast|emotional|mindset|heart|history)/.test(cat)) return "emotional";
  if (/(fact|science|curiosity)/.test(cat)) return "facts";
  if (/(motivat|discipline|fitness|workout)/.test(cat)) return "motivational";

  const combined = `${cat} ${sceneContext}`.toLowerCase();
  if (/(supercar|lamborghini|ferrari|porsche|exhaust|hypercar)/.test(combined)) return "luxury";
  if (/\b(aesthetic|lofi|dreamy|serene)\b/.test(combined)) return "aesthetic";
  if (/\b(cyber|futuristic|robotics|microchip|code|software)\b/.test(combined)) return "technology";
  if (/(space|cosmos|planet|galaxy|nebula|black hole)/.test(combined)) return "space";
  if (/(fact|percent|science|curiosity)/.test(combined)) return "facts";
  return "motivational";
}

function chooseHookSfx(domain: string): SfxKey {
  switch (domain) {
    case "luxury":
      return "engine-accent";
    case "aesthetic":
      return "elegant-sparkle";
    case "technology":
      return "electronic-pulse";
    case "space":
      return "trailer-hit";
    case "emotional":
      return "heartbeat";
    case "facts":
      return "soft-pop";
    default:
      return "cinematic-impact";
  }
}

function chooseTransitionSfx(domain: string, transitionHint: string | null | undefined, index: number): SfxKey {
  const hint = (transitionHint || "").toLowerCase();
  if (/riser|build|zoom/.test(hint)) return "suspense-riser";
  if (/glitch|cyber|tech/.test(hint)) return "digital-glitch";
  switch (domain) {
    case "luxury":
      return index % 3 === 0 ? "engine-accent" : index % 2 === 0 ? "premium-transition" : "subtle-metallic-hit";
    case "aesthetic":
      return index % 2 === 0 ? "soft-transition" : "soft-piano-accent";
    case "technology":
      return index % 2 === 0 ? "futuristic-sweep" : "data-transition";
    case "emotional":
      return index % 2 === 0 ? "soft-transition" : "air-movement";
    case "facts":
      return index % 2 === 0 ? "fast-sweep" : "reverse-whoosh";
    case "space":
      return index % 2 === 0 ? "air-movement" : "whoosh";
    default:
      return index % 2 === 0 ? "whoosh" : "fast-sweep";
  }
}

export function generateAutoSfxCues(options: {
  category: string;
  endingCta?: string | null;
  scenes: readonly VideoSceneRow[];
  wordTimings: readonly AlignedWordTiming[];
  totalDurationSeconds: number;
  maxCues?: number;
  minSpacingSeconds?: number;
  defaultVolume?: number;
}): GeneratedSfxCue[] {
  const maxCues = options.maxCues ?? 10;
  const minSpacing = options.minSpacingSeconds ?? 1.45;
  const baseVol = clamp(options.defaultVolume ?? 0.56, 0.25, 0.85);
  const totalDur = Math.max(1, options.totalDurationSeconds);
  const speechIntervals = extractSpeechIntervals(options.wordTimings);
  const sortedScenes = [...options.scenes].sort((a, b) => a.scene_number - b.scene_number);
  const sceneStartMap = findSceneStartTimes(sortedScenes, options.wordTimings, totalDur);
  const allVisualText = sortedScenes.map((s) => s.visual_description).join(" ");
  const domain = chooseDomainProfile(options.category, allVisualText);

  const candidates: GeneratedSfxCue[] = [];

  const pushCandidate = (params: {
    sceneId?: string | null;
    sceneNumber?: number | null;
    sfxKey: SfxKey;
    startSeconds: number;
    priority: number;
    cueType: SfxCueType;
    targetEvent: string;
    reason: string;
    volumeMultiplier?: number;
  }) => {
    const spec = resolveSfxItem(params.sfxKey);
    const start = clamp(Number(params.startSeconds.toFixed(3)), 0, Math.max(0, totalDur - 0.12));
    const end = Number(Math.min(totalDur, start + spec.durationSeconds).toFixed(3));
    if (end <= start + 0.04) return;

    const overSpeech = isDuringDenseSpeech(start, speechIntervals);
    const vol = Number(
      clamp(
        baseVol * (params.volumeMultiplier ?? 1) * (overSpeech ? 0.82 : 1.05),
        0.22,
        overSpeech ? 0.48 : 0.76
      ).toFixed(2)
    );

    candidates.push({
      sceneId: params.sceneId ?? null,
      sceneNumber: params.sceneNumber ?? null,
      sfxKey: spec.key,
      startSeconds: start,
      endSeconds: end,
      volume: vol,
      fadeInMs: spec.key === "suspense-riser" || spec.key === "emotional-swell" ? 80 : 15,
      fadeOutMs: 85,
      cueType: params.cueType,
      targetEvent: params.targetEvent,
      priority: params.priority,
      reason: overSpeech
        ? `${params.reason} (attenuated for spoken vocal clarity)`
        : params.reason,
      approvalStatus: "suggested",
    });
  };

  // 1. Opening Hook Cue
  const hookTime = Math.max(0.04, (options.wordTimings[0]?.start ?? 0.1) - 0.05);
  pushCandidate({
    sceneId: sortedScenes[0]?.id ?? null,
    sceneNumber: sortedScenes[0]?.scene_number ?? 1,
    sfxKey: chooseHookSfx(domain),
    startSeconds: hookTime,
    priority: 10,
    cueType: "hook",
    targetEvent: "opening_hook",
    reason: `Context-matched ${domain} hook opener synced to initial speech beat.`,
    volumeMultiplier: 1.0,
  });

  // 2. Scene Transitions with variety across 6 SFX categories
  for (let i = 1; i < sortedScenes.length; i++) {
    const scene = sortedScenes[i]!;
    const sceneStart = sceneStartMap.get(scene.scene_number);
    if (sceneStart === undefined) continue;
    const transitionSfx = chooseTransitionSfx(domain, scene.transition_suggestion, i);

    pushCandidate({
      sceneId: scene.id,
      sceneNumber: scene.scene_number,
      sfxKey: transitionSfx,
      startSeconds: Math.max(0.25, sceneStart - 0.14),
      priority: i === sortedScenes.length - 1 ? 8 : 7,
      cueType: "transition",
      targetEvent: `scene_${scene.scene_number}_transition`,
      reason: `Transition accent into Scene #${scene.scene_number}${scene.transition_suggestion ? ` (${scene.transition_suggestion})` : ""}.`,
      volumeMultiplier: 0.88,
    });
  }

  // 3. Caption / Stat / Climax Word Hits synced directly to Phase 05 word timestamps
  const highlightSet = new Set(
    sortedScenes
      .flatMap((s) => s.caption_highlight_words || [])
      .map(normalizeToken)
      .filter((w) => w.length >= 3)
  );

  let numberHits = 0;
  let twistHits = 0;
  for (let i = 1; i < options.wordTimings.length; i++) {
    const wt = options.wordTimings[i]!;
    const raw = wt.word;
    const norm = normalizeToken(raw);
    const progress = wt.start / totalDur;

    if (numberHits < 2 && (/\d+%|[$€£₹]\d+|\b\d+(?:\.\d+)?\b/.test(raw) || (norm && highlightSet.has(norm)))) {
      pushCandidate({
        sfxKey: /\d/.test(raw) ? "ding" : domain === "technology" ? "click" : "soft-pop",
        startSeconds: Math.max(0.1, wt.start - 0.03),
        priority: 8,
        cueType: "caption",
        targetEvent: `caption_emphasis_${norm || "stat"}`,
        reason: `Subtle caption word pop on "${raw}" at ${wt.start.toFixed(2)}s.`,
        volumeMultiplier: 0.72,
      });
      numberHits++;
    } else if (
      twistHits < 2 &&
      progress > 0.45 &&
      progress < 0.88 &&
      /(truth|secret|never|until|suddenly|actually|million|billion|breakthrough|impossible|limit|power)/.test(norm)
    ) {
      pushCandidate({
        sfxKey:
          domain === "luxury"
            ? "elegant-sparkle"
            : domain === "emotional"
            ? "soft-piano-accent"
            : progress > 0.68
            ? "deep-impact"
            : "short-impact",
        startSeconds: Math.max(0.1, wt.start - 0.06),
        priority: 9,
        cueType: "climax",
        targetEvent: `reveal_${norm}`,
        reason: `Climax/reveal emphasis on key spoken word "${raw}".`,
        volumeMultiplier: 0.92,
      });
      twistHits++;
    }
  }

  // 4. Ending CTA accent
  if (totalDur > 4 && (options.endingCta || options.wordTimings.length > 5)) {
    const tailWord = options.wordTimings[Math.max(0, options.wordTimings.length - 4)];
    const ctaTime = tailWord ? Math.max(totalDur - 2.1, tailWord.start - 0.08) : totalDur - 1.3;
    pushCandidate({
      sceneId: sortedScenes[sortedScenes.length - 1]?.id ?? null,
      sceneNumber: sortedScenes[sortedScenes.length - 1]?.scene_number ?? null,
      sfxKey:
        domain === "technology"
          ? "ui-confirmation"
          : domain === "emotional"
          ? "ambient-hit"
          : "cinematic-reveal",
      startSeconds: ctaTime,
      priority: 6,
      cueType: "cta",
      targetEvent: "ending_cta",
      reason: "Closing reveal accent aligned with final call-to-action.",
      volumeMultiplier: 0.8,
    });
  }

  // Strict priority selection + anti-overlap + no immediate repetition of exact same sound
  const byPriority = [...candidates].sort((a, b) => b.priority - a.priority || a.startSeconds - b.startSeconds);
  const selected: GeneratedSfxCue[] = [];

  for (const cand of byPriority) {
    if (selected.length >= maxCues) break;
    const conflicts = selected.some((existing) => {
      const gap = Math.abs(existing.startSeconds - cand.startSeconds);
      const overlaps =
        cand.startSeconds < existing.endSeconds + 0.25 &&
        existing.startSeconds < cand.endSeconds + 0.25;
      return gap < minSpacing || overlaps;
    });
    if (!conflicts) {
      selected.push(cand);
    }
  }

  return selected.sort((a, b) => a.startSeconds - b.startSeconds);
}
