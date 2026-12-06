import type { ScriptGenerationRequest } from "@/lib/ai/schemas";
import {
  inferCategoryAndBriefHeuristic,
  planDurationAwareClipTargets,
} from "@/lib/ai/visual-intelligence";

interface CategoryDirective {
  name: string;
  scriptStyle: string;
  hookFormula: string;
  visualStrategy: string;
  defaultPreferredMediaBalance: string;
}

const CATEGORY_DIRECTIVES: Record<string, CategoryDirective> = {
  "motivational-cinematic": {
    name: "Motivational / Discipline",
    scriptStyle:
      "Discipline-driven, emotionally intense second-person storytelling with crisp pauses and short impactful sentences.",
    hookFormula:
      "Open in the first 3 seconds with a confrontational truth about discipline, wasted potential, or quiet sacrifice.",
    visualStrategy:
      "Target specific athletic, training, or solitary focus imagery: athletes training in dark gym, chalk-covered hands, barbell lifting, pre-dawn running, sunrise peaks.",
    defaultPreferredMediaBalance: "Strongly prefer real Pixabay motion video clips across varied shot angles.",
  },
  "mind-blowing-facts": {
    name: "Facts & Curiosity",
    scriptStyle:
      "Fast-paced curiosity narrative delivering crisp verified micro-reveals cleanly without speculative fluff.",
    hookFormula:
      "Open in the first 3 seconds with a surprising scale comparison or counterintuitive question.",
    visualStrategy:
      "Switch concrete visual subjects frequently every 3.5-4.5s: laboratory closeups, ocean phenomena, human eye macro, physics reactions, futuristic hardware.",
    defaultPreferredMediaBalance: "Strongly prefer dynamic Pixabay video clips with high visual contrast.",
  },
  "space-documentary": {
    name: "Space & Cosmic Documentary",
    scriptStyle:
      "Awe-inspiring cosmic documentary tone blending scientific precision with clear everyday analogies.",
    hookFormula:
      "Open in the first 3 seconds with a scale-and-wonder question about deep space, stars, or black holes.",
    visualStrategy:
      "Use clean concrete astronomy visuals: black hole accretion, deep space nebula, spiral galaxy, astronaut orbit, observatory telescope, starry desert sky.",
    defaultPreferredMediaBalance: "Prioritize orbital/cosmic Pixabay motion footage with select static telescope stills.",
  },
  "luxury-cars": {
    name: "Luxury & Automotive",
    scriptStyle:
      "Sleek, rhythmic, aspirational storytelling celebrating engineering details, speed, craftsmanship, and presence.",
    hookFormula:
      "Open in the first 3 seconds with a sharp statement about precision engineering, sound, or rarity.",
    visualStrategy:
      "Target rolling shots on night highways, brake caliper/wheel closeups, carbon cockpit gauges, engine bays, wet asphalt reflections.",
    defaultPreferredMediaBalance: "Prioritize sleek Pixabay rolling automotive footage.",
  },
  "podcast-viral": {
    name: "Podcast & Commentary",
    scriptStyle:
      "Sharp conversational monologue sharing one memorable contrarian insight on mindset, focus, or creator strategy.",
    hookFormula:
      "Open in the first 3 seconds with a bold contrarian takeaway people immediately relate to.",
    visualStrategy:
      "Target studio condenser mic closeups, moody evening workspace desks, contemplative solitary city walks, journal writing.",
    defaultPreferredMediaBalance: "Prioritize authentic studio/city motion B-roll clips.",
  },
};

function getTargetWordRange(durationSeconds: number): {
  min: number;
  max: number;
  sceneCount: string;
  avgClipSeconds: number;
} {
  const plan = planDurationAwareClipTargets(durationSeconds);
  switch (durationSeconds) {
    case 30:
      return {
        min: 70,
        max: 92,
        sceneCount: `${plan.minClips} to ${plan.maxClips}`,
        avgClipSeconds: plan.avgClipSeconds,
      };
    case 40:
      return {
        min: 92,
        max: 118,
        sceneCount: `${plan.minClips} to ${plan.maxClips}`,
        avgClipSeconds: plan.avgClipSeconds,
      };
    case 50:
      return {
        min: 115,
        max: 138,
        sceneCount: `${plan.minClips} to ${plan.maxClips}`,
        avgClipSeconds: plan.avgClipSeconds,
      };
    case 60:
    default:
      return {
        min: 135,
        max: 162,
        sceneCount: `${plan.minClips} to ${plan.maxClips}`,
        avgClipSeconds: plan.avgClipSeconds,
      };
  }
}

export function buildScriptGenerationPrompts(req: ScriptGenerationRequest): {
  systemPrompt: string;
  userPrompt: string;
} {
  const heuristicBrief = inferCategoryAndBriefHeuristic({
    topic: req.topic,
    customPrompt: req.customPrompt,
    categoryOverride: req.category,
  });
  const directive =
    CATEGORY_DIRECTIVES[heuristicBrief.mapped_preset_id] ??
    CATEGORY_DIRECTIVES["motivational-cinematic"]!;
  const target = getTargetWordRange(req.durationSeconds);

  const systemPrompt = [
    "You are ShortSuite's senior short-form scriptwriter, director of photography, and stock-footage researcher for 9:16 vertical Shorts/Reels.",
    "Always respond with a single valid JSON object matching the exact requested schema — zero markdown, zero prose outside JSON.",
    "Narrative rules:",
    "1. Structure every script across 5 beats: (a) Powerful 0-3s hook, (b) Curiosity or problem, (c) Core story/information, (d) Twist, lesson, or reveal, (e) Sharp ending & CTA.",
    "2. First sentence MUST land within 3 seconds (8-14 words) and grab attention immediately.",
    "3. Keep spoken sentences concise and natural for voiceover narration.",
    "4. Avoid repetitive intros ('In this video...'), filler phrases, fabricated statistics, or generic endings.",
    `5. Total complete_script length MUST target ${target.min}-${target.max} words for a ${req.durationSeconds}-second Short.`,
    "Visual & Stock-Search Pacing Rules:",
    `- Break the Short into ${target.sceneCount} visually distinct scenes (~${target.avgClipSeconds}s per scene on average) so visual cuts maintain viewer retention.`,
    "- Vary shots consecutively (wide_establishing -> medium_action -> closeup_detail -> slow_motion -> tracking_shot -> environment -> cutaway).",
    "- NEVER repeat vague single-word search queries like 'motivation' or 'success' across multiple scenes.",
    "- Every scene MUST specify concrete visual subjects, actions, environment, lighting & framing in English stock queries (Pixabay-friendly 2-4 word concrete terms plus natural alternative phrases), even if voiceover language is non-English.",
    "- Prefer preferred_media_type: 'video' for kinetic motion scenes.",
  ].join("\n");

  const userPrompt = [
    `Create a ${req.durationSeconds}-second vertical Short script in ${req.language}.`,
    `Topic: "${req.topic}"`,
    req.customPrompt ? `Additional Creative Instructions: "${req.customPrompt}"` : "",
    req.category && req.category !== "auto"
      ? `Creator Category Direction: ${req.category}`
      : `Inferred Topic Context: ${heuristicBrief.detected_category_label} (${heuristicBrief.visual_mood}, ${heuristicBrief.lighting_direction})`,
    `Voice/Writing Style: ${directive.scriptStyle}`,
    `Mandatory Hook Rule: ${directive.hookFormula}`,
    `Visual Search Strategy: ${directive.visualStrategy} (${directive.defaultPreferredMediaBalance})`,
    `Scene Count & Timing: Produce ${target.sceneCount} unique visual scenes (averaging ${target.avgClipSeconds}s each) whose estimated_duration values sum cleanly to ~${req.durationSeconds} seconds.`,
    "",
    "Return JSON with EXACT keys:",
    JSON.stringify({
      video_title: "string (punchy title)",
      topic: req.topic,
      category: heuristicBrief.detected_category,
      language: req.language,
      duration_seconds: req.durationSeconds,
      hook: "string (first 0-3s spoken hook line)",
      complete_script: `string (${target.min}-${target.max} words full voiceover script in ${req.language})`,
      estimated_word_count: target.min,
      ending_cta: "string (final call-to-action line)",
      suggested_titles: ["string (5 viral title ideas)"],
      suggested_description: "string (short upload caption)",
      suggested_hashtags: ["#shorts", "#tag2", "#tag3"],
      scenes: [
        {
          scene_number: 1,
          narration_text: "string (spoken phrase for this 3.5-4.5s visual beat)",
          estimated_duration: 4.1,
          visual_description: "string (Subject, specific action, environment, camera framing, lighting)",
          primary_search_keywords: ["athlete dark gym", "barbell lifting training"],
          alternative_search_keywords: ["man lifting weights gym", "gym workout shadows"],
          preferred_media_type: "video",
          caption_highlight_words: ["KEY", "WORD"],
          transition_suggestion: "quick cut",
        },
      ],
    }),
  ]
    .filter(Boolean)
    .join("\n");

  return { systemPrompt, userPrompt };
}

export function buildSceneBreakdownPrompts(params: {
  completeScript: string;
  category: string;
  language: string;
  durationSeconds: number;
  topic?: string;
}): { systemPrompt: string; userPrompt: string } {
  const heuristicBrief = inferCategoryAndBriefHeuristic({
    topic: params.topic ?? "",
    scriptText: params.completeScript,
    categoryOverride: params.category,
  });
  const directive =
    CATEGORY_DIRECTIVES[heuristicBrief.mapped_preset_id] ??
    CATEGORY_DIRECTIVES["motivational-cinematic"]!;
  const target = getTargetWordRange(params.durationSeconds);

  const systemPrompt = [
    "You are ShortSuite's visual scene director converting an approved spoken Short script into rich, diverse, scene-by-scene stock footage search plans.",
    "Return ONLY valid JSON: { \"scenes\": [ ... ] }.",
    `Target ${target.sceneCount} visually distinct scenes (~${target.avgClipSeconds}s each) with varied shot framing (wide, medium, closeup, slow-motion, tracking).`,
    "Use concrete English stock queries describing subject + action + environment + lighting (avoid generic single words like 'motivation' or 'abstract').",
  ].join("\n");

  const userPrompt = [
    `Split this ${params.durationSeconds}-second (${params.language}) script into ${target.sceneCount} distinct visual scenes (~${target.avgClipSeconds}s avg).`,
    params.topic ? `Topic context: ${params.topic}` : "",
    `Detected Visual Direction (${heuristicBrief.detected_category_label}): ${directive.visualStrategy}`,
    `Approved script:\n"""\n${params.completeScript}\n"""`,
    'Return JSON matching: { "scenes": [{ "scene_number": 1, "narration_text": "string", "estimated_duration": 4.2, "visual_description": "string", "primary_search_keywords": ["concrete subject action", "environment lighting"], "alternative_search_keywords": ["natural alt phrase", "shot framing term"], "preferred_media_type": "video", "caption_highlight_words": ["KEY"], "transition_suggestion": "quick cut" }] }. NOTE: preferred_media_type MUST strictly be "video" or "image".',
  ]
    .filter(Boolean)
    .join("\n");

  return { systemPrompt, userPrompt };
}
