export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type DbVideoStatus =
  | "draft"
  | "pending"
  | "queued"
  | "processing"
  | "completed"
  | "failed";

export type DbGenerationJobStatus =
  | "pending"
  | "queued"
  | "preparing"
  | "downloading_assets"
  | "validating_manifest"
  | "composing_video"
  | "rendering_audio"
  | "encoding"
  | "verifying"
  | "uploading"
  | "processing"
  | "aligning"
  | "analyzing"
  | "selecting_music"
  | "preparing_sfx"
  | "mixing_audio"
  | "generating_captions"
  | "validating"
  | "completed"
  | "failed"
  | "cancelled"
  | "expired";

export type DbGenerationJobType =
  | "script_generation"
  | "scene_breakdown"
  | "media_matching"
  | "voice_generation"
  | "voice_preview"
  | "audio_mix"
  | "caption_generation"
  | "phase06_package"
  | "video_render"
  | "create_short_pipeline";

export type DbVoiceProvider = "kokoro" | "edge_tts" | "google_tts";
export type DbAlignmentStatus =
  | "pending"
  | "aligning"
  | "completed"
  | "failed"
  | "review_required";
export type DbAudioJobProvider = "ffmpeg_audio";
export type DbRenderJobProvider = "ffmpeg_render" | "cloud_run";
export type DbJobProvider =
  | DbByokProvider
  | DbVoiceProvider
  | DbAudioJobProvider
  | DbRenderJobProvider;

export type DbRenderStatus =
  | "pending"
  | "queued"
  | "preparing"
  | "downloading_assets"
  | "validating_manifest"
  | "composing_video"
  | "rendering_audio"
  | "encoding"
  | "verifying"
  | "uploading"
  | "completed"
  | "failed"
  | "cancelled"
  | "expired";

export type DbAssetType =
  | "image"
  | "video_clip"
  | "audio_voiceover"
  | "music_track"
  | "sfx"
  | "thumbnail"
  | "final_export";

export type DbMediaSource =
  | "unsplash"
  | "pixabay"
  | "kokoro"
  | "edge_tts"
  | "google_tts"
  | "ffmpeg_render"
  | "r2_storage"
  | "supabase_storage";

export type DbSubscriptionPlan = "free" | "starter" | "pro" | "business";
export type DbSubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "inactive";

export type DbLogLevel = "debug" | "info" | "warn" | "error";
export type DbByokProvider = "gemini" | "groq";

export type ProfileRow = {
  id: string;
  full_name: string;
  avatar_url: string | null;
  email: string;
  role: "user" | "admin";
  created_at: string;
  updated_at: string;
};

export type UserSettingsRow = {
  id: string;
  user_id: string;
  preferred_language: string;
  default_voice: string;
  default_music_mood: string;
  default_caption_style: string;
  default_duration: string;
  created_at: string;
  updated_at: string;
};

export type VideoRow = {
  id: string;
  user_id: string;
  title: string;
  topic: string;
  category: string;
  detected_category: string | null;
  visual_brief: Json | null;
  language: string;
  voice_preference: string;
  caption_preference: string;
  music_mood: string;
  status: DbVideoStatus;
  duration: number | null;
  hook: string | null;
  complete_script: string | null;
  estimated_word_count: number | null;
  ending_cta: string | null;
  suggested_titles: string[];
  suggested_description: string | null;
  suggested_hashtags: string[];
  approved_at: string | null;
  selected_voice_generation_id: string | null;
  voice_approved_at: string | null;
  selected_audio_mix_id: string | null;
  selected_caption_track_id: string | null;
  selected_phase06_package_id: string | null;
  phase06_approved_at: string | null;
  workflow_step: number;
  highlight_color: string | null;
  wizard_options: Json;
  hook_validation: Json | null;
  script_validation: Json | null;
  production_stage: string | null;
  production_started_at: string | null;
  estimated_completion_at: string | null;
  latest_render_id: string | null;
  export_expires_at: string | null;
  r2_object_key: string | null;
  r2_thumbnail_key: string | null;
  output_url: string | null;
  thumbnail_url: string | null;
  created_at: string;
  updated_at: string;
};

export type GenerationJobRow = {
  id: string;
  user_id: string;
  video_id: string;
  status: DbGenerationJobStatus;
  progress: number;
  current_step: string;
  provider: DbJobProvider | null;
  model: string | null;
  job_type: DbGenerationJobType;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  estimated_completion_at: string | null;
  stage_telemetry: Json;
  created_at: string;
};

export type VideoSceneRow = {
  id: string;
  video_id: string;
  scene_number: number;
  narration: string;
  visual_description: string;
  visual_search_terms: string[];
  alternative_search_terms: string[];
  preferred_media_type: "video" | "image";
  caption_highlight_words: string[];
  transition_suggestion: string | null;
  selected_media_asset_id: string | null;
  shot_type: string | null;
  visual_intent: Json | null;
  search_queries: Json;
  candidate_media: Json;
  selection_reason: string | null;
  quality_score: number | null;
  scene_approved: boolean;
  duration: number;
  created_at: string;
};

export type MediaAssetRow = {
  id: string;
  user_id: string;
  video_id: string | null;
  asset_type: DbAssetType;
  source: DbMediaSource;
  provider_asset_id: string | null;
  source_url: string | null;
  preview_url: string | null;
  page_url: string | null;
  storage_bucket: string | null;
  storage_path: string | null;
  scene_number: number | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  file_size_bytes: number | null;
  sample_rate: number | null;
  attribution_text: string | null;
  motion_effect: string | null;
  quality_score: number | null;
  selection_reason: string | null;
  crop_suitability: string | null;
  license_metadata: Json;
  created_at: string;
};

export type VoiceGenerationRow = {
  id: string;
  user_id: string;
  video_id: string;
  job_id: string | null;
  provider: DbVoiceProvider;
  voice_id: string;
  voice_name: string;
  language: string;
  locale: string;
  speech_rate: number;
  original_script: string;
  normalized_script: string;
  chunk_count: number;
  storage_bucket: string;
  audio_storage_path: string | null;
  alignment_storage_path: string | null;
  audio_format: "wav" | "mp3";
  mime_type: string;
  duration_seconds: number | null;
  sample_rate: number | null;
  file_size_bytes: number | null;
  alignment_status: DbAlignmentStatus;
  alignment_provider: string | null;
  word_count: number;
  word_timings: Json | null;
  validation_warnings: string[];
  error_message: string | null;
  is_approved: boolean;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AudioAssetRow = {
  id: string;
  user_id: string | null;
  asset_key: string | null;
  asset_type: "music" | "sfx";
  title: string;
  creator: string;
  storage_bucket: string | null;
  storage_path: string | null;
  local_asset_path: string | null;
  duration_seconds: number;
  format: "wav" | "mp3" | "ogg";
  sample_rate: number;
  bpm: number | null;
  mood: string | null;
  category_tags: string[];
  source_provider: string;
  source_url: string | null;
  license_name: string;
  license_url: string | null;
  attribution_required: boolean;
  attribution_text: string | null;
  commercial_use_cleared: boolean;
  license_verified_at: string | null;
  checksum: string;
  status: "verified" | "pending" | "rejected" | "archived";
  created_at: string;
  updated_at: string;
};

export type VideoAudioMixRow = {
  id: string;
  user_id: string;
  video_id: string;
  voice_generation_id: string;
  music_asset_id: string | null;
  version: number;
  mix_settings: Json;
  music_timeline: Json | null;
  speech_intervals: Json;
  duration_seconds: number | null;
  storage_bucket: string;
  output_storage_path: string | null;
  validation_metadata: Json;
  approval_status: "draft" | "approved" | "superseded" | "failed";
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type VideoSfxCueRow = {
  id: string;
  user_id: string;
  video_id: string;
  scene_id: string | null;
  scene_number: number | null;
  asset_id: string | null;
  sfx_key: string;
  start_seconds: number;
  end_seconds: number;
  volume: number;
  fade_in_ms: number;
  fade_out_ms: number;
  cue_type: string;
  target_event: string;
  priority: number;
  reason: string;
  approval_status: "suggested" | "approved" | "removed";
  created_at: string;
};

export type VideoCaptionTrackRow = {
  id: string;
  user_id: string;
  video_id: string;
  voice_generation_id: string;
  version: number;
  style_id: string;
  language: string;
  direction: "ltr" | "rtl";
  word_timings: Json;
  segments: Json;
  caption_settings: Json;
  subtitle_manifest_path: string | null;
  approval_status: "draft" | "approved" | "superseded";
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Phase06RenderPackageRow = {
  id: string;
  user_id: string;
  video_id: string;
  version: number;
  voice_generation_id: string;
  audio_mix_id: string;
  caption_track_id: string;
  manifest: Json;
  manifest_storage_path: string | null;
  manifest_checksum?: string | null;
  status: "approved" | "superseded";
  approved_at: string;
  created_at: string;
};

export type VideoRenderRow = {
  id: string;
  user_id: string;
  video_id: string;
  package_id: string;
  render_job_id: string;
  manifest_version: number;
  manifest_checksum: string;
  idempotency_key: string;
  status: DbRenderStatus;
  stage_step: number;
  progress: number;
  render_profile: string;
  encoder_used: string | null;
  hardware_accelerated: boolean;
  output_width: number;
  output_height: number;
  fps: number;
  video_codec: string;
  audio_codec: string;
  duration_seconds: number | null;
  file_size_bytes: number | null;
  storage_backend: "r2" | "supabase_storage" | "local_qa_staging";
  r2_bucket: string | null;
  r2_object_key: string | null;
  checksum: string | null;
  thumbnail_object_key: string | null;
  ffprobe_report: Json;
  telemetry: Json;
  quota_reserved: boolean;
  quota_refunded: boolean;
  verification_status: "pending" | "passed" | "failed";
  error_code: string | null;
  safe_error_message: string | null;
  retry_count: number;
  max_retries: number;
  locked_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  expires_at: string | null;
  expired_cleaned_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UsageCreditsRow = {
  id: string;
  user_id: string;
  available_credits: number;
  used_credits: number;
  daily_limit: number;
  daily_used: number;
  daily_reset_date: string;
  admin_note: string | null;
  updated_at: string;
};

export type SubscriptionRow = {
  id: string;
  user_id: string;
  plan: DbSubscriptionPlan;
  status: DbSubscriptionStatus;
  monthly_video_limit: number;
  billing_period_start: string;
  billing_period_end: string;
  created_at: string;
};

export type GenerationLogRow = {
  id: string;
  user_id: string;
  job_id: string;
  log_level: DbLogLevel;
  message: string;
  created_at: string;
};

export type UserApiKeyRow = {
  id: string;
  user_id: string;
  provider: DbByokProvider;
  encrypted_key: string;
  iv: string;
  auth_tag: string;
  key_version: number;
  key_hint: string;
  created_at: string;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: {
          id: string;
          full_name?: string;
          avatar_url?: string | null;
          email: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          avatar_url?: string | null;
        };
        Relationships: [];
      };
      user_settings: {
        Row: UserSettingsRow;
        Insert: {
          id?: string;
          user_id: string;
          preferred_language?: string;
          default_voice?: string;
          default_music_mood?: string;
          default_caption_style?: string;
          default_duration?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          preferred_language?: string;
          default_voice?: string;
          default_music_mood?: string;
          default_caption_style?: string;
          default_duration?: string;
        };
        Relationships: [];
      };
      videos: {
        Row: VideoRow;
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          topic: string;
          category: string;
          detected_category?: string | null;
          visual_brief?: Json | null;
          language?: string;
          voice_preference?: string;
          caption_preference?: string;
          music_mood?: string;
          status?: DbVideoStatus;
          duration?: number | null;
          hook?: string | null;
          complete_script?: string | null;
          estimated_word_count?: number | null;
          ending_cta?: string | null;
          suggested_titles?: string[];
          suggested_description?: string | null;
          suggested_hashtags?: string[];
          approved_at?: string | null;
          selected_voice_generation_id?: string | null;
          voice_approved_at?: string | null;
          selected_audio_mix_id?: string | null;
          selected_caption_track_id?: string | null;
          selected_phase06_package_id?: string | null;
          phase06_approved_at?: string | null;
          workflow_step?: number;
          highlight_color?: string | null;
          wizard_options?: Json;
          hook_validation?: Json | null;
          script_validation?: Json | null;
          production_stage?: string | null;
          production_started_at?: string | null;
          estimated_completion_at?: string | null;
          latest_render_id?: string | null;
          export_expires_at?: string | null;
          r2_object_key?: string | null;
          r2_thumbnail_key?: string | null;
          output_url?: string | null;
          thumbnail_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          topic?: string;
          category?: string;
          detected_category?: string | null;
          visual_brief?: Json | null;
          language?: string;
          voice_preference?: string;
          caption_preference?: string;
          music_mood?: string;
          status?: DbVideoStatus;
          duration?: number | null;
          hook?: string | null;
          complete_script?: string | null;
          estimated_word_count?: number | null;
          ending_cta?: string | null;
          suggested_titles?: string[];
          suggested_description?: string | null;
          suggested_hashtags?: string[];
          approved_at?: string | null;
          selected_voice_generation_id?: string | null;
          voice_approved_at?: string | null;
          selected_audio_mix_id?: string | null;
          selected_caption_track_id?: string | null;
          selected_phase06_package_id?: string | null;
          phase06_approved_at?: string | null;
          workflow_step?: number;
          highlight_color?: string | null;
          wizard_options?: Json;
          hook_validation?: Json | null;
          script_validation?: Json | null;
          production_stage?: string | null;
          production_started_at?: string | null;
          estimated_completion_at?: string | null;
          latest_render_id?: string | null;
          export_expires_at?: string | null;
          r2_object_key?: string | null;
          r2_thumbnail_key?: string | null;
          output_url?: string | null;
          thumbnail_url?: string | null;
        };
        Relationships: [];
      };
      generation_jobs: {
        Row: GenerationJobRow;
        Insert: {
          id?: string;
          user_id: string;
          video_id: string;
          status?: DbGenerationJobStatus;
          progress?: number;
          current_step?: string;
          provider?: DbJobProvider | null;
          model?: string | null;
          job_type?: DbGenerationJobType;
          error_message?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          estimated_completion_at?: string | null;
          stage_telemetry?: Json;
          created_at?: string;
        };
        Update: {
          status?: DbGenerationJobStatus;
          progress?: number;
          current_step?: string;
          provider?: DbJobProvider | null;
          model?: string | null;
          job_type?: DbGenerationJobType;
          error_message?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          estimated_completion_at?: string | null;
          stage_telemetry?: Json;
        };
        Relationships: [];
      };
      video_scenes: {
        Row: VideoSceneRow;
        Insert: {
          id?: string;
          video_id: string;
          scene_number: number;
          narration: string;
          visual_description?: string;
          visual_search_terms?: string[];
          alternative_search_terms?: string[];
          preferred_media_type?: "video" | "image";
          caption_highlight_words?: string[];
          transition_suggestion?: string | null;
          selected_media_asset_id?: string | null;
          shot_type?: string | null;
          visual_intent?: Json | null;
          search_queries?: Json;
          candidate_media?: Json;
          selection_reason?: string | null;
          quality_score?: number | null;
          scene_approved?: boolean;
          duration: number;
          created_at?: string;
        };
        Update: {
          scene_number?: number;
          narration?: string;
          visual_description?: string;
          visual_search_terms?: string[];
          alternative_search_terms?: string[];
          preferred_media_type?: "video" | "image";
          caption_highlight_words?: string[];
          transition_suggestion?: string | null;
          selected_media_asset_id?: string | null;
          shot_type?: string | null;
          visual_intent?: Json | null;
          search_queries?: Json;
          candidate_media?: Json;
          selection_reason?: string | null;
          quality_score?: number | null;
          scene_approved?: boolean;
          duration?: number;
        };
        Relationships: [];
      };
      media_assets: {
        Row: MediaAssetRow;
        Insert: {
          id?: string;
          user_id: string;
          video_id?: string | null;
          asset_type: DbAssetType;
          source: DbMediaSource;
          provider_asset_id?: string | null;
          source_url?: string | null;
          preview_url?: string | null;
          page_url?: string | null;
          storage_bucket?: string | null;
          storage_path?: string | null;
          scene_number?: number | null;
          width?: number | null;
          height?: number | null;
          duration_seconds?: number | null;
          file_size_bytes?: number | null;
          sample_rate?: number | null;
          attribution_text?: string | null;
          motion_effect?: string | null;
          quality_score?: number | null;
          selection_reason?: string | null;
          crop_suitability?: string | null;
          license_metadata?: Json;
          created_at?: string;
        };
        Update: {
          asset_type?: DbAssetType;
          source?: DbMediaSource;
          provider_asset_id?: string | null;
          source_url?: string | null;
          preview_url?: string | null;
          page_url?: string | null;
          storage_bucket?: string | null;
          storage_path?: string | null;
          scene_number?: number | null;
          width?: number | null;
          height?: number | null;
          duration_seconds?: number | null;
          file_size_bytes?: number | null;
          sample_rate?: number | null;
          attribution_text?: string | null;
          motion_effect?: string | null;
          quality_score?: number | null;
          selection_reason?: string | null;
          crop_suitability?: string | null;
          license_metadata?: Json;
        };
        Relationships: [];
      };
      voice_generations: {
        Row: VoiceGenerationRow;
        Insert: {
          id?: string;
          user_id: string;
          video_id: string;
          job_id?: string | null;
          provider: DbVoiceProvider;
          voice_id: string;
          voice_name: string;
          language: string;
          locale: string;
          speech_rate?: number;
          original_script: string;
          normalized_script: string;
          chunk_count?: number;
          storage_bucket?: string;
          audio_storage_path?: string | null;
          alignment_storage_path?: string | null;
          audio_format: "wav" | "mp3";
          mime_type: string;
          duration_seconds?: number | null;
          sample_rate?: number | null;
          file_size_bytes?: number | null;
          alignment_status?: DbAlignmentStatus;
          alignment_provider?: string | null;
          word_count?: number;
          word_timings?: Json | null;
          validation_warnings?: string[];
          error_message?: string | null;
          is_approved?: boolean;
          approved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          job_id?: string | null;
          provider?: DbVoiceProvider;
          voice_id?: string;
          voice_name?: string;
          language?: string;
          locale?: string;
          speech_rate?: number;
          original_script?: string;
          normalized_script?: string;
          chunk_count?: number;
          storage_bucket?: string;
          audio_storage_path?: string | null;
          alignment_storage_path?: string | null;
          audio_format?: "wav" | "mp3";
          mime_type?: string;
          duration_seconds?: number | null;
          sample_rate?: number | null;
          file_size_bytes?: number | null;
          alignment_status?: DbAlignmentStatus;
          alignment_provider?: string | null;
          word_count?: number;
          word_timings?: Json | null;
          validation_warnings?: string[];
          error_message?: string | null;
          is_approved?: boolean;
          approved_at?: string | null;
        };
        Relationships: [];
      };
      usage_credits: {
        Row: UsageCreditsRow;
        Insert: {
          id?: string;
          user_id: string;
          available_credits?: number;
          used_credits?: number;
          daily_limit?: number;
          daily_used?: number;
          daily_reset_date?: string;
          admin_note?: string | null;
          updated_at?: string;
        };
        Update: {
          available_credits?: number;
          used_credits?: number;
          daily_limit?: number;
          daily_used?: number;
          daily_reset_date?: string;
          admin_note?: string | null;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: SubscriptionRow;
        Insert: {
          id?: string;
          user_id: string;
          plan?: DbSubscriptionPlan;
          status?: DbSubscriptionStatus;
          monthly_video_limit?: number;
          billing_period_start?: string;
          billing_period_end?: string;
          created_at?: string;
        };
        Update: {
          plan?: DbSubscriptionPlan;
          status?: DbSubscriptionStatus;
          monthly_video_limit?: number;
          billing_period_start?: string;
          billing_period_end?: string;
        };
        Relationships: [];
      };
      generation_logs: {
        Row: GenerationLogRow;
        Insert: {
          id?: string;
          user_id: string;
          job_id: string;
          log_level?: DbLogLevel;
          message: string;
          created_at?: string;
        };
        Update: {
          log_level?: DbLogLevel;
          message?: string;
        };
        Relationships: [];
      };
      user_api_keys: {
        Row: UserApiKeyRow;
        Insert: {
          id?: string;
          user_id: string;
          provider: DbByokProvider;
          encrypted_key: string;
          iv: string;
          auth_tag: string;
          key_version?: number;
          key_hint: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          encrypted_key?: string;
          iv?: string;
          auth_tag?: string;
          key_version?: number;
          key_hint?: string;
        };
        Relationships: [];
      };
      audio_assets: {
        Row: AudioAssetRow;
        Insert: {
          id?: string;
          user_id?: string | null;
          asset_key?: string | null;
          asset_type: "music" | "sfx";
          title: string;
          creator: string;
          storage_bucket?: string | null;
          storage_path?: string | null;
          local_asset_path?: string | null;
          duration_seconds: number;
          format: "wav" | "mp3" | "ogg";
          sample_rate: number;
          bpm?: number | null;
          mood?: string | null;
          category_tags?: string[];
          source_provider: string;
          source_url?: string | null;
          license_name: string;
          license_url?: string | null;
          attribution_required?: boolean;
          attribution_text?: string | null;
          commercial_use_cleared?: boolean;
          license_verified_at?: string | null;
          checksum: string;
          status?: "verified" | "pending" | "rejected" | "archived";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          creator?: string;
          bpm?: number | null;
          mood?: string | null;
          category_tags?: string[];
          status?: "verified" | "pending" | "rejected" | "archived";
        };
        Relationships: [];
      };
      video_audio_mix: {
        Row: VideoAudioMixRow;
        Insert: {
          id?: string;
          user_id: string;
          video_id: string;
          voice_generation_id: string;
          music_asset_id?: string | null;
          version?: number;
          mix_settings?: Json;
          music_timeline?: Json | null;
          speech_intervals?: Json;
          duration_seconds?: number | null;
          storage_bucket?: string;
          output_storage_path?: string | null;
          validation_metadata?: Json;
          approval_status?: "draft" | "approved" | "superseded" | "failed";
          approved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          music_asset_id?: string | null;
          mix_settings?: Json;
          music_timeline?: Json | null;
          speech_intervals?: Json;
          duration_seconds?: number | null;
          output_storage_path?: string | null;
          validation_metadata?: Json;
          approval_status?: "draft" | "approved" | "superseded" | "failed";
          approved_at?: string | null;
        };
        Relationships: [];
      };
      video_sfx_cues: {
        Row: VideoSfxCueRow;
        Insert: {
          id?: string;
          user_id: string;
          video_id: string;
          scene_id?: string | null;
          scene_number?: number | null;
          asset_id?: string | null;
          sfx_key: string;
          start_seconds: number;
          end_seconds: number;
          volume?: number;
          fade_in_ms?: number;
          fade_out_ms?: number;
          cue_type: string;
          target_event: string;
          priority?: number;
          reason?: string;
          approval_status?: "suggested" | "approved" | "removed";
          created_at?: string;
        };
        Update: {
          sfx_key?: string;
          asset_id?: string | null;
          start_seconds?: number;
          end_seconds?: number;
          volume?: number;
          fade_in_ms?: number;
          fade_out_ms?: number;
          reason?: string;
          approval_status?: "suggested" | "approved" | "removed";
        };
        Relationships: [];
      };
      video_caption_tracks: {
        Row: VideoCaptionTrackRow;
        Insert: {
          id?: string;
          user_id: string;
          video_id: string;
          voice_generation_id: string;
          version?: number;
          style_id: string;
          language: string;
          direction?: "ltr" | "rtl";
          word_timings: Json;
          segments: Json;
          caption_settings?: Json;
          subtitle_manifest_path?: string | null;
          approval_status?: "draft" | "approved" | "superseded";
          approved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          style_id?: string;
          direction?: "ltr" | "rtl";
          segments?: Json;
          caption_settings?: Json;
          subtitle_manifest_path?: string | null;
          approval_status?: "draft" | "approved" | "superseded";
          approved_at?: string | null;
        };
        Relationships: [];
      };
      phase06_render_packages: {
        Row: Phase06RenderPackageRow;
        Insert: {
          id?: string;
          user_id: string;
          video_id: string;
          version: number;
          voice_generation_id: string;
          audio_mix_id: string;
          caption_track_id: string;
          manifest: Json;
          manifest_storage_path?: string | null;
          manifest_checksum?: string | null;
          status?: "approved" | "superseded";
          approved_at?: string;
          created_at?: string;
        };
        Update: {
          status?: "approved" | "superseded";
          manifest_storage_path?: string | null;
          manifest_checksum?: string | null;
        };
        Relationships: [];
      };
      video_renders: {
        Row: VideoRenderRow;
        Insert: {
          id?: string;
          user_id: string;
          video_id: string;
          package_id: string;
          render_job_id: string;
          manifest_version: number;
          manifest_checksum: string;
          idempotency_key: string;
          status?: DbRenderStatus;
          stage_step?: number;
          progress?: number;
          render_profile?: string;
          encoder_used?: string | null;
          hardware_accelerated?: boolean;
          output_width?: number;
          output_height?: number;
          fps?: number;
          video_codec?: string;
          audio_codec?: string;
          duration_seconds?: number | null;
          file_size_bytes?: number | null;
          storage_backend?: "r2" | "supabase_storage" | "local_qa_staging";
          r2_bucket?: string | null;
          r2_object_key?: string | null;
          checksum?: string | null;
          thumbnail_object_key?: string | null;
          ffprobe_report?: Json;
          telemetry?: Json;
          quota_reserved?: boolean;
          quota_refunded?: boolean;
          verification_status?: "pending" | "passed" | "failed";
          error_code?: string | null;
          safe_error_message?: string | null;
          retry_count?: number;
          max_retries?: number;
          locked_at?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          expires_at?: string | null;
          expired_cleaned_at?: string | null;
        };
        Update: {
          status?: DbRenderStatus;
          stage_step?: number;
          progress?: number;
          encoder_used?: string | null;
          hardware_accelerated?: boolean;
          duration_seconds?: number | null;
          file_size_bytes?: number | null;
          storage_backend?: "r2" | "supabase_storage" | "local_qa_staging";
          r2_bucket?: string | null;
          r2_object_key?: string | null;
          checksum?: string | null;
          thumbnail_object_key?: string | null;
          ffprobe_report?: Json;
          telemetry?: Json;
          quota_reserved?: boolean;
          quota_refunded?: boolean;
          verification_status?: "pending" | "passed" | "failed";
          error_code?: string | null;
          safe_error_message?: string | null;
          retry_count?: number;
          locked_at?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          expires_at?: string | null;
          expired_cleaned_at?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      reserve_render_credit: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      refund_render_credit: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      get_my_daily_quota: {
        Args: Record<string, never>;
        Returns: Json;
      };
      reserve_daily_video_quota: {
        Args: Record<string, never>;
        Returns: Json;
      };
      refund_daily_video_quota: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      admin_list_creator_quotas: {
        Args: { p_search?: string };
        Returns: {
          user_id: string;
          email: string;
          full_name: string;
          role: string;
          daily_limit: number;
          daily_used: number;
          remaining_today: number;
          daily_reset_date: string;
          total_videos: number;
          completed_videos: number;
          admin_note: string | null;
          created_at: string;
        }[];
      };
      admin_set_user_daily_limit: {
        Args: {
          p_target_user_id: string;
          p_daily_limit: number;
          p_reset_today?: boolean;
          p_admin_note?: string | null;
        };
        Returns: Json;
      };
      render_job_create_secure: {
        Args: {
          p_video_id: string;
          p_package_id: string;
          p_render_job_id: string;
          p_manifest_version: number;
          p_manifest_checksum: string;
          p_idempotency_key: string;
          p_render_profile?: string;
          p_width?: number;
          p_height?: number;
          p_fps?: number;
          p_quota_reserved?: boolean;
        };
        Returns: VideoRenderRow;
      };
      render_job_progress_secure: {
        Args: {
          p_render_id: string;
          p_job_id: string;
          p_status: string;
          p_stage_step: number;
          p_progress: number;
          p_message: string;
          p_encoder_used?: string | null;
          p_hardware_accelerated?: boolean | null;
          p_telemetry?: Json | null;
        };
        Returns: boolean;
      };
      render_job_complete_secure: {
        Args: {
          p_render_id: string;
          p_job_id: string;
          p_video_id: string;
          p_encoder_used: string;
          p_hardware_accelerated: boolean;
          p_duration_seconds: number;
          p_file_size_bytes: number;
          p_storage_backend: string;
          p_r2_bucket: string;
          p_r2_object_key: string;
          p_checksum: string;
          p_thumbnail_object_key: string;
          p_ffprobe_report: Json;
          p_telemetry: Json;
          p_expires_at: string;
        };
        Returns: undefined;
      };
      render_job_fail_secure: {
        Args: {
          p_render_id: string;
          p_job_id: string;
          p_video_id: string;
          p_status: string;
          p_error_code: string;
          p_safe_error_message: string;
        };
        Returns: undefined;
      };
      render_job_expire_secure: {
        Args: { p_render_id: string };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export interface ByokProviderStatus {
  provider: DbByokProvider;
  configured: boolean;
  keyHint: string | null;
  updatedAt: string | null;
}
