import { sanitizeLogMessage } from "@/lib/security/redaction";
import type { ResolvedAiKeys } from "@/lib/ai/byok-resolver";
import type {
  CaptionStyleIdV2,
  SceneVisualIntent,
  ShotType,
  VisualBrief,
} from "@/types/shortsuite";

export interface ClipCountPlan {
  minClips: number;
  maxClips: number;
  targetClips: number;
  avgClipSeconds: number;
}

export function planDurationAwareClipTargets(durationSeconds: number): ClipCountPlan {
  if (durationSeconds <= 33) {
    return { minClips: 7, maxClips: 9, targetClips: 8, avgClipSeconds: 3.75 };
  }
  if (durationSeconds <= 42) {
    return { minClips: 8, maxClips: 10, targetClips: 9, avgClipSeconds: 4.1 };
  }
  if (durationSeconds <= 52) {
    return { minClips: 10, maxClips: 12, targetClips: 11, avgClipSeconds: 4.35 };
  }
  return { minClips: 12, maxClips: 15, targetClips: 13, avgClipSeconds: 4.45 };
}

export function inferCategoryAndBriefHeuristic(options: {
  topic: string;
  customPrompt?: string;
  scriptText?: string;
  categoryOverride?: string | null;
}): VisualBrief {
  const combined = `${options.topic} ${options.customPrompt ?? ""} ${options.scriptText ?? ""}`.toLowerCase();
  const explicitOverride =
    options.categoryOverride && options.categoryOverride !== "auto"
      ? options.categoryOverride
      : null;

  const matchesSpace =
    /(space|planet|black hole|galaxy|cosmos|nebula|universe|astronaut|mars|star|moon|telescope|nasa|orbit)/.test(
      combined
    );
  const matchesLuxuryCars =
    /(car|supercar|hypercar|lamborghini|ferrari|porsche|bugatti|engine|exhaust|horsepower|track|luxury watch|yacht)/.test(
      combined
    );
  const matchesFacts =
    /(fact|percent|%|brain|science|ocean|animal|human body|scientist|experiment|discovered|strange|bizarre|reason|weird)/.test(
      combined
    );
  const matchesPodcast =
    /(podcast|interview|founder|mindset shift|habit|creator|unpopular opinion|conversation|advice|microphone)/.test(
      combined
    );
  const matchesAesthetic =
    /(aesthetic|minimal|calm|rain|night drive|sunset|lofi|serene|peaceful|solitude|vibes)/.test(
      combined
    );
  const matchesTech =
    /(ai|artificial intelligence|software|robot|quantum|future|cyber|chip|algorithm|smartphone|code)/.test(
      combined
    );
  const matchesFitness =
    /(gym|barbell|workout|5 am|5am|discipline|athlete|running|train|sweat|weightlift|fitness|muscles|morning)/.test(
      combined
    );

  if (!explicitOverride && matchesAesthetic && !matchesSpace && !matchesLuxuryCars) {
    return {
      detected_category: "aesthetic_cinematic",
      detected_category_label: "Aesthetic Visual Mood",
      mapped_preset_id: "podcast-viral",
      primary_subject: "Atmospheric late-night & rain-soaked minimalist visuals",
      secondary_subjects: ["rain window", "city neon puddle", "sunset ocean", "minimal interior"],
      narrative_theme: "Calm visual stillness, reflection, and quiet luxury aesthetics",
      emotional_tone: "Hypnotic, serene & atmospheric",
      visual_mood: "dreamy_minimal_aesthetic",
      lighting_direction: "Soft diffused twilight glow and glossy rain reflections",
      color_palette: ["midnight_blue", "warm_amber", "soft_ivory", "charcoal"],
      environment: "Rainy city night, quiet minimalist apartment, misty coastline",
      camera_style: "Silky slow tracking shots and shallow depth-of-field bokeh",
      action_type: "drifting rain, glowing reflections, calm solitude",
      visual_pacing: "Atmospheric smooth cuts (3.8–4.8s)",
      footage_preferences: [
        "rainy city lights bokeh night",
        "ocean waves sunset golden hour",
        "aesthetic minimalist window morning light",
        "night drive city lights slow motion",
        "coffee steam rainy window aesthetic",
      ],
      caption_recommendation: "cinematic-wordflow",
      inference_source: "heuristic_fallback",
    };
  }

  if (
    explicitOverride === "space-documentary" ||
    (!explicitOverride && matchesSpace)
  ) {
    return {
      detected_category: "space_documentary",
      detected_category_label: "Space & Cosmic Documentary",
      mapped_preset_id: "space-documentary",
      primary_subject: "Deep space astronomy & cosmic phenomena",
      secondary_subjects: ["planets", "nebulae", "observatories", "earth from orbit"],
      narrative_theme: "Cosmic scale wonder and scientific discovery",
      emotional_tone: "Awe-inspiring & mysterious",
      visual_mood: "dark_cosmic_cinematic",
      lighting_direction: "Deep abyssal shadows with luminous starlight glow",
      color_palette: ["obsidian_black", "deep_indigo", "cosmic_blue", "amber_starlight"],
      environment: "Outer space, observatories, night sky deserts",
      camera_style: "Slow orbital push-ins and wide cosmic vistas",
      action_type: "celestial rotation & slow astronomical drift",
      visual_pacing: "Measured atmospheric cuts (3.8–4.8s)",
      footage_preferences: [
        "nebula galaxy deep space",
        "planet earth orbit",
        "night sky stars milky way",
        "astronaut space walk",
        "astronomical telescope dome",
      ],
      caption_recommendation: "cinematic-wordflow",
      inference_source: "heuristic_fallback",
    };
  }

  if (
    explicitOverride === "luxury-cars" ||
    (!explicitOverride && matchesLuxuryCars)
  ) {
    return {
      detected_category: "luxury_automotive",
      detected_category_label: "Luxury & High-Performance Automotive",
      mapped_preset_id: "luxury-cars",
      primary_subject: "Supercar design & precision engineering",
      secondary_subjects: ["headlights", "cockpit interior", "night city road", "racing track"],
      narrative_theme: "Craftsmanship, engineering obsession, and presence",
      emotional_tone: "Sleek, confident & aspirational",
      visual_mood: "glossy_night_editorial",
      lighting_direction: "Low-key specular reflections & urban neon rim light",
      color_palette: ["carbon_black", "brushed_silver", "champagne_gold", "asphalt_slate"],
      environment: "Night city highways, racetracks, luxury garages",
      camera_style: "Low rolling tracking shots & crisp macro details",
      action_type: "high-speed rolling motion & detail reveals",
      visual_pacing: "Rhythmic sleek cuts (3.5–4.4s)",
      footage_preferences: [
        "sports car night city driving",
        "luxury car interior dashboard",
        "supercar wheel brake closeup",
        "racing car asphalt track",
        "car headlights rain reflection",
      ],
      caption_recommendation: "luxe-motion",
      inference_source: "heuristic_fallback",
    };
  }

  if (
    explicitOverride === "mind-blowing-facts" ||
    (!explicitOverride && (matchesFacts || matchesTech))
  ) {
    return {
      detected_category: matchesTech ? "technology_curiosity" : "science_and_facts",
      detected_category_label: matchesTech
        ? "Future Tech & Curiosity"
        : "Science & Mind-Blowing Facts",
      mapped_preset_id: "mind-blowing-facts",
      primary_subject: matchesTech
        ? "Modern technology & futuristic mechanisms"
        : "Surprising scientific & natural discoveries",
      secondary_subjects: ["laboratory macro", "nature phenomena", "human physiology"],
      narrative_theme: "Counterintuitive facts backed by striking visuals",
      emotional_tone: "Curious, brisk & high-retention",
      visual_mood: matchesTech ? "crisp_futuristic_contrast" : "high_clarity_discovery",
      lighting_direction: "Crisp studio or high-contrast macro illumination",
      color_palette: ["midnight_navy", "electric_cyan", "amber_gold", "crisp_white"],
      environment: matchesTech
        ? "Server rooms, robotics labs, modern cityscapes"
        : "Research labs, oceans, forests, micro-photography",
      camera_style: "Dynamic macro closeups & brisk cutaways",
      action_type: "rapid visual demonstration & curiosity reveal",
      visual_pacing: "Snappy engagement cuts (3.2–4.2s)",
      footage_preferences: matchesTech
        ? ["microchip circuit technology", "futuristic city lights night", "robotics laboratory engineering", "coding screen developer dark"]
        : ["science laboratory microscope", "deep ocean bioluminescence", "lightning storm sky nature", "human eye pupil macro"],
      caption_recommendation: matchesTech ? "neon-outline" : "pop-burst",
      inference_source: "heuristic_fallback",
    };
  }

  if (
    explicitOverride === "podcast-viral" ||
    (!explicitOverride && matchesPodcast && !matchesFitness)
  ) {
    return {
      detected_category: "podcast_mindset",
      detected_category_label: "Creator Commentary & Mindset",
      mapped_preset_id: "podcast-viral",
      primary_subject: "Candid creator discussion & focus routines",
      secondary_subjects: ["studio mic", "writing desk", "city reflection", "focus"],
      narrative_theme: "Sharp contrarian perspective on work and psychology",
      emotional_tone: "Direct, thoughtful & grounded",
      visual_mood: "warm_studio_authentic",
      lighting_direction: "Warm key light against clean dark depth-of-field",
      color_palette: ["espresso_dark", "warm_amber", "soft_cream", "slate_blue"],
      environment: "Studio desk, minimalist office, evening city street",
      camera_style: "Shallow depth-of-field medium & subtle closeups",
      action_type: "speaking, writing, contemplating, walking alone",
      visual_pacing: "Conversational crisp cuts (3.8–4.6s)",
      footage_preferences: [
        "podcast microphone recording studio",
        "person writing journal desk night",
        "coffee steam morning workspace",
        "walking alone city street evening",
      ],
      caption_recommendation: "pop-burst",
      inference_source: "heuristic_fallback",
    };
  }

  // Motivational / Fitness / Personal Discipline default when cues match or topic is inspiring
  return {
    detected_category: matchesFitness ? "motivational_fitness" : "motivational_discipline",
    detected_category_label: matchesFitness
      ? "Motivational / Fitness Discipline"
      : "Motivational & Personal Mastery",
    mapped_preset_id: "motivational-cinematic",
    primary_subject: matchesFitness
      ? "Pre-dawn athletic discipline & heavy strength training"
      : "Relentless daily discipline & solitary focus",
    secondary_subjects: [
      "gym training",
      "early morning running",
      "chalk hands barbell",
      "sunrise peak",
    ],
    narrative_theme: "Quiet daily consistency overpowering fleeting motivation",
    emotional_tone: "Gritty, focused & cinematic",
    visual_mood: "dark_cinematic",
    lighting_direction: "Dramatic low-key contrast with crisp rim highlights",
    color_palette: ["deep_black", "charcoal", "cool_blue", "warm_dawn_amber"],
    environment: matchesFitness
      ? "Empty dark gym before dawn, city asphalt track"
      : "Pre-dawn streets, gym floor, moody studio, mountain summit",
    camera_style: "Intimate handheld closeups mixed with slow cinematic wides",
    action_type: "heavy lifting, sprinting before sunrise, locked-in preparation",
    visual_pacing: "Driven escalating cuts (3.6–4.5s)",
    footage_preferences: matchesFitness
      ? [
          "athlete lifting barbell dark gym",
          "chalk hands gym weights closeup",
          "man running morning dawn street",
          "exhausted athlete gym resting",
          "sunrise mountain top runner",
        ]
      : [
          "runner early morning sunrise",
          "dark gym workout athlete",
          "person working late desk lamp",
          "city night rain solitude",
          "sunrise over mountain horizon",
        ],
    caption_recommendation: "kinetic-pro",
    inference_source: "heuristic_fallback",
  };
}

export async function inferVisualBriefWithAi(options: {
  topic: string;
  customPrompt?: string;
  completeScript?: string;
  categoryOverride?: string | null;
  keys?: ResolvedAiKeys;
}): Promise<VisualBrief> {
  const baseline = inferCategoryAndBriefHeuristic({
    topic: options.topic,
    customPrompt: options.customPrompt,
    scriptText: options.completeScript,
    categoryOverride: options.categoryOverride,
  });

  const groqKey = options.keys?.groqKey;
  if (!groqKey) return baseline;

  try {
    const prompt = [
      "Analyze this short-form video topic/script and return a compact JSON visual_brief object.",
      "Do NOT put every topic into motivation unless the script is truly about mindset/fitness.",
      `Topic: ${options.topic}`,
      options.customPrompt ? `Extra instruction: ${options.customPrompt}` : "",
      options.completeScript ? `Script: ${options.completeScript.slice(0, 700)}` : "",
      options.categoryOverride && options.categoryOverride !== "auto"
        ? `User preference override: ${options.categoryOverride}`
        : "Auto-detect exact category.",
    ]
      .filter(Boolean)
      .join("\n");

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${groqKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        temperature: 0.25,
        max_tokens: 750,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "shortsuite_visual_brief",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              required: [
                "detected_category",
                "detected_category_label",
                "mapped_preset_id",
                "primary_subject",
                "secondary_subjects",
                "narrative_theme",
                "emotional_tone",
                "visual_mood",
                "lighting_direction",
                "color_palette",
                "environment",
                "camera_style",
                "action_type",
                "visual_pacing",
                "footage_preferences",
                "caption_recommendation",
              ],
              properties: {
                detected_category: { type: "string" },
                detected_category_label: { type: "string" },
                mapped_preset_id: {
                  type: "string",
                  enum: [
                    "motivational-cinematic",
                    "mind-blowing-facts",
                    "space-documentary",
                    "luxury-cars",
                    "podcast-viral",
                  ],
                },
                primary_subject: { type: "string" },
                secondary_subjects: { type: "array", items: { type: "string" } },
                narrative_theme: { type: "string" },
                emotional_tone: { type: "string" },
                visual_mood: { type: "string" },
                lighting_direction: { type: "string" },
                color_palette: { type: "array", items: { type: "string" } },
                environment: { type: "string" },
                camera_style: { type: "string" },
                action_type: { type: "string" },
                visual_pacing: { type: "string" },
                footage_preferences: { type: "array", items: { type: "string" } },
                caption_recommendation: {
                  type: "string",
                  enum: [
                    "kinetic-pro",
                    "neon-outline",
                    "pop-burst",
                    "cinematic-wordflow",
                    "luxe-motion",
                  ],
                },
              },
            },
          },
        },
        messages: [
          {
            role: "system",
            content:
              "You are an elite short-form film director & stock footage researcher. Output only structured JSON.",
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(9000),
    });

    if (!response.ok) return baseline;
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = json.choices?.[0]?.message?.content;
    if (!raw) return baseline;
    const parsed = JSON.parse(raw) as Partial<VisualBrief>;
    if (!parsed.detected_category || !parsed.primary_subject) return baseline;

    return {
      ...baseline,
      ...parsed,
      caption_recommendation: (parsed.caption_recommendation ||
        baseline.caption_recommendation) as CaptionStyleIdV2,
      inference_source: "groq",
    };
  } catch (err) {
    console.warn("[visual-intelligence fallback]", sanitizeLogMessage(String(err)));
    return baseline;
  }
}

export interface MultiPassQueryPlan {
  pass1Main: string[];
  pass2Alternative: string[];
  pass3SubjectAction: string[];
  pass4ShotType: string[];
  pass5SemanticFallback: string[];
  allQueriesOrdered: string[];
}

function simplifyToPixabayQuery(phrase: string): string {
  const stopWords = new Set([
    "a",
    "an",
    "the",
    "in",
    "on",
    "at",
    "of",
    "with",
    "during",
    "under",
    "before",
    "cinematic",
    "dramatic",
    "aesthetic",
    "film",
    "shot",
  ]);
  const words = phrase
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
  return words.slice(0, 4).join(" ");
}

export function buildMultiPassSceneQueries(options: {
  primaryKeywords: readonly string[];
  alternativeKeywords: readonly string[];
  visualDescription?: string;
  visualIntent?: Partial<SceneVisualIntent> | null;
  shotType?: ShotType | string | null;
  visualBrief?: Partial<VisualBrief> | null;
}): MultiPassQueryPlan {
  const pass1Main = Array.from(
    new Set(
      [
        ...options.primaryKeywords.map((q) => q.trim()),
        ...options.primaryKeywords.map(simplifyToPixabayQuery),
      ].filter((q) => q.length >= 2)
    )
  ).slice(0, 4);

  const pass2Alternative = Array.from(
    new Set(
      [
        ...options.alternativeKeywords.map((q) => q.trim()),
        ...options.alternativeKeywords.map(simplifyToPixabayQuery),
      ].filter((q) => q.length >= 2 && !pass1Main.includes(q))
    )
  ).slice(0, 4);

  const subjectAction = options.visualIntent?.main_subject
    ? `${options.visualIntent.main_subject} ${options.visualIntent.specific_action ?? ""}`.trim()
    : simplifyToPixabayQuery(options.visualDescription || "");
  const pass3SubjectAction = Array.from(
    new Set([subjectAction, simplifyToPixabayQuery(subjectAction)].filter((q) => q.length >= 2))
  );

  const shotLabel = String(options.shotType || options.visualIntent?.shot_type || "closeup").replace(
    /_/g,
    " "
  );
  const envPlusShot = [
    options.visualIntent?.environment
      ? simplifyToPixabayQuery(`${options.visualIntent.environment} ${options.visualIntent.main_subject ?? ""}`)
      : "",
    options.visualIntent?.main_subject
      ? simplifyToPixabayQuery(`${options.visualIntent.main_subject} ${shotLabel}`)
      : "",
  ].filter((q) => q.length >= 2);
  const pass4ShotType = Array.from(new Set(envPlusShot));

  const pass5SemanticFallback = Array.from(
    new Set((options.visualBrief?.footage_preferences ?? []).map(simplifyToPixabayQuery))
  ).filter((q) => q.length >= 2);

  const allQueriesOrdered = Array.from(
    new Set([
      ...pass1Main,
      ...pass2Alternative,
      ...pass3SubjectAction,
      ...pass4ShotType,
      ...pass5SemanticFallback,
    ])
  );

  return {
    pass1Main,
    pass2Alternative,
    pass3SubjectAction,
    pass4ShotType,
    pass5SemanticFallback,
    allQueriesOrdered,
  };
}
