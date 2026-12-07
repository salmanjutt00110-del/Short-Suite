export type CategoryPhase = "mvp" | "phase-2";

export type CaptionPresetGroupId =
  | "cinematic-motivational"
  | "neon-glow"
  | "viral-punchy"
  | "documentary-editorial"
  | "advanced-motion";

export type CaptionStyleIdV2 =
  | "kinetic-pro"
  | "neon-outline"
  | "pop-burst"
  | "cinematic-wordflow"
  | "luxe-motion";

export type CaptionStyleId =
  // Group A — Cinematic & Motivational
  | "kinetic-pro"
  | "shani-red-glow"
  | "cinematic-bold"
  | "power-punch"
  | "impact-words"
  | "dark-shadow-pro"
  // Group B — Neon & Glow
  | "neon-purple"
  | "electric-blue"
  | "cyber-glow"
  | "aurora-gradient"
  | "neon-outline"
  | "laser-highlight"
  // Group C — Viral & Punchy
  | "yellow-punch"
  | "pop-burst"
  | "bounce-focus"
  | "word-slam"
  | "dynamic-scale"
  | "highlight-sweep"
  // Group D — Documentary & Editorial
  | "minimal-white"
  | "cinematic-wordflow"
  | "luxe-motion"
  | "editorial-serif"
  | "clean-shadow"
  | "glass-light"
  // Group E — Advanced Motion Graphics
  | "3d-extrude"
  | "chrome-metal"
  | "liquid-reveal"
  | "typewriter-cinematic"
  | "mask-reveal-pro"
  | "split-motion";

export type CaptionDisplayMode =
  | "word_by_word"
  | "phrase_by_phrase"
  | "sentence_by_sentence";

export type CaptionEntranceType =
  | "fade"
  | "scale_pop"
  | "overshoot_pop"
  | "slide_up"
  | "slide_down"
  | "elastic"
  | "mask_reveal"
  | "char_stagger"
  | "word_reveal"
  | "typewriter"
  | "split_entrance"
  | "perspective_3d";

export type CaptionExitType =
  | "fade_out"
  | "scale_down"
  | "slide_away"
  | "blur_out"
  | "mask_exit"
  | "split_exit";

export type CaptionEasingType =
  | "ease_in"
  | "ease_out"
  | "ease_in_out"
  | "cubic_bezier"
  | "spring"
  | "overshoot";

export type ShotType =
  | "wide_establishing"
  | "medium_action"
  | "closeup_detail"
  | "slow_motion"
  | "tracking_shot"
  | "environment"
  | "cutaway";

export interface VisualBrief {
  detected_category: string;
  detected_category_label: string;
  mapped_preset_id: string;
  primary_subject: string;
  secondary_subjects: string[];
  narrative_theme: string;
  emotional_tone: string;
  visual_mood: string;
  lighting_direction: string;
  color_palette: string[];
  environment: string;
  camera_style: string;
  action_type: string;
  visual_pacing: string;
  footage_preferences: string[];
  caption_recommendation: CaptionStyleId;
  inference_source: "gemini" | "groq" | "heuristic_fallback";
}

export interface SceneVisualIntent {
  main_subject: string;
  specific_action: string;
  environment: string;
  camera_framing: string;
  lighting: string;
  mood: string;
  cinematic_style: string;
  shot_type: ShotType;
}

export type MusicMood =
  | "Epic"
  | "Calm"
  | "Hype"
  | "Dark"
  | "Luxury"
  | "Documentary"
  | "Cinematic"
  | "Emotional"
  | "Inspirational";

export type CaptionAnimationPreset =
  | "pop-in"
  | "soft-scale"
  | "fade-in"
  | "slide-up"
  | "keyword-highlight"
  | "underline-reveal"
  | "subtle-glow"
  | "sentence-transition";

export type CaptionPositionZone = "upper-mid" | "center" | "lower-third";

export type VoiceEngine = "Kokoro-82M" | "Edge TTS" | "Google Cloud TTS";

export type DurationTarget = "35-50s" | "30-60s";

export type VideoStatus =
  | "draft"
  | "pending"
  | "queued"
  | "completed"
  | "processing"
  | "failed";

export interface CategoryPreset {
  id: string;
  name: string;
  phase: CategoryPhase;
  shortDescription: string;
  defaultVoiceId: string;
  defaultVoiceLabel: string;
  defaultCaptionStyleId: CaptionStyleId;
  musicMood: MusicMood;
  hookRule: string;
  visualDirection: string;
  sfxProfile: string;
  whySelected?: string;
}

export interface CaptionStyleSpec {
  id: CaptionStyleId;
  name: string;
  groupId: CaptionPresetGroupId;
  groupLabel: string;
  badge?: string;
  lookSummary: string;
  bestFor: string;
  sampleWords: readonly [string, string, string, string];
  highlightIndex: number;
  fontFamily: string;
  fontCategory: "bold" | "extra_bold" | "condensed" | "editorial" | "serif" | "modern_sans";
  fontWeight: number;
  fontSizePx: number;
  letterSpacingEm: number;
  lineHeight: number;
  baseColor: string;
  highlightColor: string;
  gradientHighlightCss?: string;
  strokeStyle: "thin" | "medium" | "strong" | "adaptive";
  strokeColor: string;
  strokeWidthPx: number;
  glowStyle: "none" | "soft" | "neon" | "cinematic" | "accent" | "controlled";
  glowColor: string | null;
  shadowStyle: "soft" | "deep_cinematic" | "directional" | "multi_layer" | "depth_3d";
  shadowColor: string;
  highlightMode: "accent" | "gradient" | "underline" | "sweep" | "scale";
  dimensionalMode: "flat" | "perspective_3d" | "extrude_3d" | "chrome_metal";
  entranceType: CaptionEntranceType;
  exitType: CaptionExitType;
  easingType: CaptionEasingType;
  durationMs: number;
  activeScale: number;
  positionZone: CaptionPositionZone;
  backgroundBoxColor: string | null;
  transparentBackground: boolean;
  defaultAnimation: CaptionAnimationPreset;
  uppercaseDefault: boolean;
}

export interface VoiceOption {
  id: string;
  label: string;
  language: string;
  engine: VoiceEngine;
  tone: string;
  recommendedFor: string;
  isPrimaryLanguage: boolean;
}

export interface PricingTier {
  id: "free" | "starter" | "pro" | "business";
  name: string;
  priceMonthly: number;
  videosLabel: string;
  videosPerMonth: number | null;
  watermark: string;
  summary: string;
  features: readonly string[];
  highlighted?: boolean;
  statusLabel: string;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface NavItem {
  label: string;
  href: string;
}

export interface CreatorPreferences {
  defaultLanguage: string;
  defaultVoiceId: string;
  defaultCaptionStyleId: CaptionStyleId;
  defaultMusicMood: MusicMood;
  defaultDurationTarget: DurationTarget;
}

export interface VideoLibraryItem {
  id: string;
  title: string;
  categoryName: string;
  createdAt: string;
  status: VideoStatus;
  durationSeconds?: number;
  thumbnailUrl?: string;
  exportUrl?: string;
  daysLeft?: number;
  renderId?: string;
  renderStatus?: string;
  fileSizeBytes?: number;
  resolution?: string;
  fps?: number;
  expiresAt?: string;
  storageBackend?: "r2" | "supabase_storage" | "local_qa_staging";
  suggestedDescription?: string;
  canRegenerate?: boolean;
  productionStage?: string;
  workflowStep?: number;
  pipelineJobStatus?: string;
  pipelineProgress?: number;
  pipelineStepLabel?: string;
  pipelineError?: string | null;
  estimatedCompletionAt?: string | null;
}

export type RenderErrorCode =
  | "INVALID_RENDER_MANIFEST"
  | "UNAPPROVED_PROJECT"
  | "ASSET_MISSING"
  | "ASSET_DOWNLOAD_FAILED"
  | "UNSUPPORTED_MEDIA"
  | "AUDIO_COMPOSITION_FAILED"
  | "CAPTION_RENDER_FAILED"
  | "FFMPEG_FAILED"
  | "FFMPEG_TIMEOUT"
  | "OUTPUT_VALIDATION_FAILED"
  | "R2_UPLOAD_FAILED"
  | "STORAGE_INTEGRITY_FAILED"
  | "JOB_CANCELLED"
  | "RENDER_RESOURCE_LIMIT";

export interface Phase06SpeechInterval {
  startSeconds: number;
  endSeconds: number;
}

export interface Phase06DuckingSettings {
  enabled: boolean;
  intensity: "subtle" | "balanced" | "strong";
  musicVolume: number;
  voiceVolume: number;
  sfxVolume: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  musicTrimStartSeconds: number;
  musicTrimEndSeconds: number | null;
  targetLufs: number;
  truePeakLimitDb: number;
}

export interface Phase06CaptionSettings {
  styleId: CaptionStyleId;
  displayMode?: CaptionDisplayMode;
  animationPreset: CaptionAnimationPreset;
  animationSpeed: "slow" | "normal" | "snappy";
  animationIntensity: "subtle" | "balanced" | "punchy";
  fontSizePx: number;
  positionZone: CaptionPositionZone;
  maxWordsPerLine: 3 | 4 | 5;
  uppercase: boolean;
  highlightColorOverride?: string | null;
  highlightIntensity?: "low" | "balanced" | "high";
  outlineStrength?: number;
  glowStrength?: number;
  shadowStrength?: number;
  safeMargins: {
    topPx: number;
    bottomPx: number;
    leftPx: number;
    rightPx: number;
  };
}

export type WizardReframeMode =
  | "auto"
  | "smart_tracking"
  | "center_crop"
  | "preserve_framing";

export interface CreateShortWizardOptions {
  customPrompt?: string;
  reframeMode: WizardReframeMode;
  spokenLanguage: "Auto-detect" | "English" | "Spanish" | "Arabic" | "French" | "German" | "Hindi" | "Urdu";
  autoApproveScript: boolean;
  autoMusic: boolean;
  autoSfx: boolean;
  autoTransitions: boolean;
  autoVisualStyle: boolean;
  captionSizePx: number;
  captionPosition: CaptionPositionZone;
  glowStrength: number;
  shadowStrength: number;
  outlineStrength: number;
  animationSpeed: "slow" | "normal" | "snappy";
  displayMode: CaptionDisplayMode;
}

export interface CaptionWordEntry {
  word: string;
  startSeconds: number;
  endSeconds: number;
  isHighlight?: boolean;
}

export interface CaptionSegment {
  id: string;
  index: number;
  startSeconds: number;
  endSeconds: number;
  text: string;
  direction: "ltr" | "rtl";
  words: CaptionWordEntry[];
  highlightIndices: number[];
}
