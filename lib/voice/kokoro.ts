import { createRequire } from "node:module";
import path from "node:path";
import { getVoiceWorkerConfig } from "@/lib/supabase/env";
import { inspectAudioBuffer, mergeWavBuffers } from "@/lib/voice/audio-inspect";

export interface KokoroSynthesisResult {
  audioBuffer: Buffer;
  format: "wav";
  mimeType: "audio/wav";
  durationSeconds: number;
  sampleRate: number;
  chunkCount: number;
  model: string;
  workerMode: "external_worker" | "in_process_singleton";
}

interface KokoroRawAudio {
  audio: Float32Array;
  sampling_rate: number;
}

interface KokoroTtsInstance {
  voices?: Record<string, unknown>;
  generate(
    text: string,
    options?: { voice?: string; speed?: number }
  ): Promise<KokoroRawAudio>;
}

const KOKORO_MODEL_ID = "onnx-community/Kokoro-82M-ONNX";

const globalForKokoro = globalThis as typeof globalThis & {
  __shortSuiteKokoroInstance?: KokoroTtsInstance;
  __shortSuiteKokoroInitPromise?: Promise<KokoroTtsInstance>;
};

export function clampSpeechSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1.0;
  return Number(Math.max(0.7, Math.min(1.4, speed)).toFixed(2));
}

function encodeFloat32ToPcm16Wav(samples: Float32Array, sampleRate: number): Buffer {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM signed 16-bit
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const sample = samples[i] ?? 0;
    const s = Math.max(-1, Math.min(1, sample));
    buffer.writeInt16LE(s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), offset);
    offset += 2;
  }

  return buffer;
}

/**
 * Loads or returns the cached CPU Kokoro-82M ONNX singleton instance.
 * Shared across concurrent route requests so the ~88 MB q8 model is loaded once per server worker.
 */
export async function getKokoroSingleton(): Promise<KokoroTtsInstance> {
  if (globalForKokoro.__shortSuiteKokoroInstance) {
    return globalForKokoro.__shortSuiteKokoroInstance;
  }

  if (!globalForKokoro.__shortSuiteKokoroInitPromise) {
    globalForKokoro.__shortSuiteKokoroInitPromise = (async () => {
      const requireFromRoot = createRequire(path.join(process.cwd(), "package.json"));
      const { KokoroTTS } = requireFromRoot("kokoro-js") as {
        KokoroTTS: {
          from_pretrained(
            modelId: string,
            options: { dtype: string; device: string }
          ): Promise<KokoroTtsInstance>;
        };
      };

      const instance = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: "q8",
        device: "cpu",
      });
      globalForKokoro.__shortSuiteKokoroInstance = instance;
      return instance;
    })().catch((error) => {
      globalForKokoro.__shortSuiteKokoroInitPromise = undefined;
      throw error;
    });
  }

  return globalForKokoro.__shortSuiteKokoroInitPromise;
}

async function synthesizeViaExternalWorker(options: {
  chunks: string[];
  voiceId: string;
  speed: number;
  timeoutMs: number;
}): Promise<KokoroSynthesisResult | null> {
  const worker = getVoiceWorkerConfig();
  if (!worker) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (worker.token) {
      headers.Authorization = `Bearer ${worker.token}`;
    }

    const res = await fetch(`${worker.url}/synthesize`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        provider: "kokoro",
        voice_id: options.voiceId,
        speed: options.speed,
        chunks: options.chunks,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Voice worker error (${res.status}): ${text || "Synthesis failed"}`);
    }

    const payload = (await res.json()) as {
      audioBase64?: string;
      sampleRate?: number;
      model?: string;
    };
    if (!payload.audioBase64) {
      throw new Error("Voice worker did not return audioBase64.");
    }

    const audioBuffer = Buffer.from(payload.audioBase64, "base64");
    const inspected = await inspectAudioBuffer(audioBuffer, "wav");

    return {
      audioBuffer,
      format: "wav",
      mimeType: "audio/wav",
      durationSeconds: inspected.durationSeconds,
      sampleRate: inspected.sampleRate,
      chunkCount: options.chunks.length,
      model: payload.model || KOKORO_MODEL_ID,
      workerMode: "external_worker",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function synthesizeWithKokoro(options: {
  chunks: string[];
  voiceId: string;
  speechRate: number;
  timeoutMs?: number;
}): Promise<KokoroSynthesisResult> {
  if (!options.chunks.length) {
    throw new Error("Cannot synthesize empty chunks with Kokoro-82M.");
  }

  const speed = clampSpeechSpeed(options.speechRate);
  const timeoutMs = options.timeoutMs ?? 120000;

  // Prefer dedicated external Python/ONNX worker when configured
  const workerResult = await synthesizeViaExternalWorker({
    chunks: options.chunks,
    voiceId: options.voiceId,
    speed,
    timeoutMs,
  });
  if (workerResult) {
    return workerResult;
  }

  const runPromise = (async () => {
    const tts = await getKokoroSingleton();
    const availableVoices = tts.voices ? Object.keys(tts.voices) : [];
    if (availableVoices.length > 0 && !availableVoices.includes(options.voiceId)) {
      throw new Error(`Unsupported Kokoro-82M voice "${options.voiceId}".`);
    }

    const wavChunks: Buffer[] = [];
    for (const chunkText of options.chunks) {
      const rawAudio = await tts.generate(chunkText, {
        voice: options.voiceId,
        speed,
      });

      if (!rawAudio?.audio || rawAudio.audio.length === 0) {
        throw new Error(`Kokoro-82M produced empty PCM output for voice ${options.voiceId}.`);
      }

      const pcmWav = encodeFloat32ToPcm16Wav(
        rawAudio.audio,
        rawAudio.sampling_rate || 24000
      );
      wavChunks.push(pcmWav);
    }

    const mergedBuffer = await mergeWavBuffers(wavChunks);
    const inspected = await inspectAudioBuffer(mergedBuffer, "wav");

    return {
      audioBuffer: mergedBuffer,
      format: "wav" as const,
      mimeType: "audio/wav" as const,
      durationSeconds: inspected.durationSeconds,
      sampleRate: inspected.sampleRate,
      chunkCount: wavChunks.length,
      model: `${KOKORO_MODEL_ID}:q8`,
      workerMode: "in_process_singleton" as const,
    };
  })();

  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Kokoro-82M synthesis timed out after ${Math.round(timeoutMs / 1000)}s.`)),
      timeoutMs
    );
  });

  try {
    return await Promise.race([runPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
