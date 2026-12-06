import { getGoogleTtsApiKey } from "@/lib/supabase/env";

export interface GoogleTtsRequest {
  text: string;
  voiceId: string;
  languageCode: string;
  speakingRate: number;
  timeoutMs?: number;
}

export interface GoogleTtsResult {
  audioBuffer: Buffer;
  format: "mp3";
  mimeType: "audio/mpeg";
  sampleRate: number;
  model: string;
}

export function isGoogleCloudTtsConfigured(): boolean {
  return getGoogleTtsApiKey() !== null;
}

/**
 * Optional Google Cloud Text-to-Speech backup adapter.
 * Remains explicitly disabled unless GOOGLE_TTS_API_KEY is configured server-side.
 */
export async function synthesizeWithGoogleCloudTts(
  input: GoogleTtsRequest
): Promise<GoogleTtsResult> {
  const apiKey = getGoogleTtsApiKey();
  if (!apiKey) {
    throw new Error(
      "Google Cloud TTS is inactive because GOOGLE_TTS_API_KEY is not configured."
    );
  }

  const rate = Math.max(0.25, Math.min(2.0, Number(input.speakingRate) || 1.0));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs ?? 25000);

  try {
    const response = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          input: { text: input.text },
          voice: {
            languageCode: input.languageCode,
            name: input.voiceId,
          },
          audioConfig: {
            audioEncoding: "MP3",
            speakingRate: rate,
            sampleRateHertz: 24000,
          },
        }),
      }
    );

    const payload = (await response.json().catch(() => null)) as
      | { audioContent?: string; error?: { message?: string } }
      | null;

    if (!response.ok || !payload?.audioContent) {
      throw new Error(
        payload?.error?.message || `Google Cloud TTS failed with HTTP ${response.status}.`
      );
    }

    const audioBuffer = Buffer.from(payload.audioContent, "base64");
    if (audioBuffer.length < 128) {
      throw new Error("Google Cloud TTS returned empty audio payload.");
    }

    return {
      audioBuffer,
      format: "mp3",
      mimeType: "audio/mpeg",
      sampleRate: 24000,
      model: "google-cloud-tts-v1",
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Google Cloud TTS request timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
