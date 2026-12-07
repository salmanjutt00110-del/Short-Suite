import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { MsEdgeTTS, OUTPUT_FORMAT, ProsodyOptions } from "msedge-tts";
import { getVoiceWorkerConfig } from "@/lib/supabase/env";
import { inspectAudioBuffer, mergeAudioChunksWithFfmpeg } from "@/lib/voice/audio-inspect";

const execFileAsync = promisify(execFile);

export class EdgeTtsUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EdgeTtsUnavailableError";
  }
}

export interface EdgeWordBoundaryEvent {
  text: string;
  start: number;
  end: number;
}

export interface EdgeTtsChunkResult {
  chunkIndex: number;
  audioBuffer: Buffer;
  durationSeconds: number;
  wordEvents: EdgeWordBoundaryEvent[];
  sentenceEvents: number;
}

export interface EdgeTtsSynthesisResult {
  audioBuffer: Buffer;
  format: "mp3";
  mimeType: "audio/mpeg";
  durationSeconds: number;
  sampleRate: number;
  wordEvents: EdgeWordBoundaryEvent[];
  chunkCount: number;
  model: string;
}

export function formatEdgeSpeechRate(speechRate: number): string {
  const clamped = Math.max(0.5, Math.min(2.0, Number(speechRate) || 1.0));
  const pct = Math.round((clamped - 1.0) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

async function getPythonBinary(): Promise<string> {
  const configured = process.env.PYTHON_BINARY?.trim();
  if (configured && configured.length > 0) return configured;

  const candidates = process.platform === "win32" ? ["python", "python3"] : ["python3", "python"];
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ["--version"], { timeout: 3000 });
      return bin;
    } catch {
      // Try next python binary candidate
    }
  }
  throw new EdgeTtsUnavailableError(
    "Python runtime is unavailable for Edge TTS in this execution environment."
  );
}

async function synthesizeEdgeViaExternalWorker(options: {
  chunks: string[];
  voiceId: string;
  speechRate: number;
  timeoutMs: number;
}): Promise<EdgeTtsSynthesisResult | null> {
  const worker = getVoiceWorkerConfig();
  if (!worker) return null;

  const effectiveTimeout =
    process.env.VERCEL === "1" ? Math.min(options.timeoutMs, 42_000) : options.timeoutMs;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), effectiveTimeout);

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
        provider: "edge_tts",
        voice_id: options.voiceId,
        speed: options.speechRate,
        chunks: options.chunks,
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Voice worker Edge TTS failed (${res.status}): ${detail || "Synthesis error"}`);
    }

    const payload = (await res.json()) as {
      audioBase64?: string;
      wordEvents?: EdgeWordBoundaryEvent[];
      model?: string;
    };
    if (!payload.audioBase64) {
      throw new Error("Voice worker did not return Edge TTS audioBase64.");
    }

    const audioBuffer = Buffer.from(payload.audioBase64, "base64");
    const inspected = await inspectAudioBuffer(audioBuffer, "mp3");
    return {
      audioBuffer,
      format: "mp3",
      mimeType: "audio/mpeg",
      durationSeconds: inspected.durationSeconds,
      sampleRate: inspected.sampleRate,
      wordEvents: Array.isArray(payload.wordEvents) ? payload.wordEvents : [],
      chunkCount: options.chunks.length,
      model: payload.model || `edge-tts:${options.voiceId}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function synthesizeChunkViaNodeEdgeTts(options: {
  text: string;
  voiceId: string;
  rateStr: string;
  timeoutMs: number;
}): Promise<{ buffer: Buffer; wordEvents: EdgeWordBoundaryEvent[] }> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 10_000,
    synthesisTimeoutMs: Math.min(35_000, options.timeoutMs),
  });

  try {
    await tts.setMetadata(options.voiceId, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true,
      sentenceBoundaryEnabled: false,
    });

    const prosody = new ProsodyOptions();
    prosody.rate = options.rateStr;

    const { audioStream, metadataStream } = tts.toStream(options.text, prosody);
    const audioChunks: Buffer[] = [];
    const wordEvents: EdgeWordBoundaryEvent[] = [];

    if (metadataStream) {
      metadataStream.on("data", (chunk: Buffer | string) => {
        const raw = typeof chunk === "string" ? chunk : chunk.toString("utf8");
        try {
          const parsed = JSON.parse(raw) as {
            Metadata?: Array<{
              Type?: string;
              Data?: {
                Offset?: number;
                Duration?: number;
                text?: { Text?: string };
              };
            }>;
          };
          for (const item of parsed.Metadata ?? []) {
            if (item?.Type === "WordBoundary" && item.Data) {
              const offsetSec = Number(item.Data.Offset ?? 0) / 10_000_000;
              const durSec = Number(item.Data.Duration ?? 0) / 10_000_000;
              const wordText = item.Data.text?.Text?.trim() ?? "";
              if (wordText) {
                const start = Number(Math.max(0, offsetSec).toFixed(3));
                const end = Number(Math.max(start + 0.04, offsetSec + durSec).toFixed(3));
                wordEvents.push({ text: wordText, start, end });
              }
            }
          }
        } catch {
          // Ignore partial or non-JSON metadata frames
        }
      });
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error(`Node Edge TTS timed out after ${Math.round(options.timeoutMs / 1000)}s.`));
        }
      }, options.timeoutMs);

      audioStream.on("data", (d: Buffer | Uint8Array) => {
        audioChunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d));
      });
      audioStream.on("end", () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      });
      audioStream.on("error", (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });
    });

    const buffer = Buffer.concat(audioChunks);
    if (buffer.length < 128) {
      throw new Error(`Node Edge TTS returned empty audio (${buffer.length} bytes) for ${options.voiceId}.`);
    }

    return { buffer, wordEvents };
  } finally {
    try {
      tts.close();
    } catch {
      // Best-effort socket cleanup
    }
  }
}

async function synthesizeEdgeViaNodeJs(options: {
  chunks: string[];
  voiceId: string;
  rateStr: string;
  timeoutMs: number;
}): Promise<EdgeTtsSynthesisResult> {
  const chunkBuffers: Buffer[] = [];
  const combinedWordEvents: EdgeWordBoundaryEvent[] = [];
  let cumulativeOffsetSec = 0;

  for (const text of options.chunks) {
    let chunkResult: { buffer: Buffer; wordEvents: EdgeWordBoundaryEvent[] } | null = null;
    let lastErr: unknown;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        chunkResult = await synthesizeChunkViaNodeEdgeTts({
          text,
          voiceId: options.voiceId,
          rateStr: options.rateStr,
          timeoutMs: Math.min(35_000, options.timeoutMs),
        });
        break;
      } catch (err) {
        lastErr = err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }
    }

    if (!chunkResult) {
      throw lastErr instanceof Error
        ? lastErr
        : new Error(`Node Edge TTS synthesis failed for voice ${options.voiceId}.`);
    }

    const inspected = await inspectAudioBuffer(chunkResult.buffer, "mp3");
    chunkBuffers.push(chunkResult.buffer);

    for (const ev of chunkResult.wordEvents) {
      const start = Number((cumulativeOffsetSec + ev.start).toFixed(3));
      const end = Number((cumulativeOffsetSec + ev.end).toFixed(3));
      combinedWordEvents.push({
        text: ev.text,
        start,
        end: end > start ? end : Number((start + 0.04).toFixed(3)),
      });
    }

    cumulativeOffsetSec = Number((cumulativeOffsetSec + inspected.durationSeconds).toFixed(3));
  }

  const firstChunk = chunkBuffers[0];
  if (!firstChunk) {
    throw new Error("Node Edge TTS produced zero valid audio chunks.");
  }

  const mergedBuffer =
    chunkBuffers.length === 1
      ? firstChunk
      : await mergeAudioChunksWithFfmpeg(chunkBuffers, "mp3");
  const finalInspection = await inspectAudioBuffer(mergedBuffer, "mp3");

  return {
    audioBuffer: mergedBuffer,
    format: "mp3",
    mimeType: "audio/mpeg",
    durationSeconds: finalInspection.durationSeconds,
    sampleRate: finalInspection.sampleRate,
    wordEvents: combinedWordEvents,
    chunkCount: chunkBuffers.length,
    model: `edge-tts-node:${options.voiceId}`,
  };
}

const EDGE_PYTHON_RUNNER = `
import asyncio, json, os, sys
import edge_tts

async def main():
  payload_path = sys.argv[1]
  out_dir = sys.argv[2]
  with open(payload_path, "r", encoding="utf-8") as f:
    req = json.load(f)

  voice = req["voice"]
  rate = req["rate"]
  chunks = req["chunks"]
  timeout_sec = int(req.get("timeoutSeconds", 45))

  results = []
  for idx, text in enumerate(chunks):
    last_error = None
    chunk_result = None

    for boundary_mode in ("WordBoundary", "WordBoundary", "SentenceBoundary"):
      try:
        comm = edge_tts.Communicate(
          text,
          voice,
          rate=rate,
          boundary=boundary_mode,
          connect_timeout=10,
          receive_timeout=timeout_sec,
        )
        audio_bytes = bytearray()
        word_events = []
        sent_events = 0
        async for chunk in comm.stream():
          ctype = chunk.get("type")
          if ctype == "audio":
            audio_bytes.extend(chunk["data"])
          elif ctype == "WordBoundary":
            offset_sec = float(chunk.get("offset", 0)) / 10_000_000.0
            dur_sec = float(chunk.get("duration", 0)) / 10_000_000.0
            end_sec = offset_sec + max(dur_sec, 0.04)
            word_events.append({
              "text": chunk.get("text", ""),
              "start": round(offset_sec, 3),
              "end": round(end_sec, 3),
            })
          elif ctype == "SentenceBoundary":
            sent_events += 1

        if len(audio_bytes) < 128:
          raise RuntimeError(f"Edge TTS returned empty audio for chunk {idx} ({voice}).")

        chunk_file = os.path.join(out_dir, f"chunk-{idx}.mp3")
        with open(chunk_file, "wb") as out_f:
          out_f.write(audio_bytes)

        chunk_result = {
          "chunkIndex": idx,
          "file": chunk_file,
          "bytes": len(audio_bytes),
          "wordEvents": word_events,
          "sentenceEvents": sent_events,
        }
        break
      except Exception as exc:
        last_error = exc
        await asyncio.sleep(0.45)

    if chunk_result is None:
      raise RuntimeError(str(last_error or "Edge TTS synthesis failed"))
    results.append(chunk_result)

  print(json.dumps(results, ensure_ascii=False))

if __name__ == "__main__":
  try:
    asyncio.run(main())
  except Exception as exc:
    sys.stderr.write(str(exc))
    sys.exit(1)
`;

export async function synthesizeWithEdgeTts(options: {
  chunks: string[];
  voiceId: string;
  speechRate: number;
  timeoutMs?: number;
}): Promise<EdgeTtsSynthesisResult> {
  if (!options.chunks.length) {
    throw new Error("Cannot synthesize empty script chunks with Edge TTS.");
  }

  const rateStr = formatEdgeSpeechRate(options.speechRate);
  const timeoutMs = options.timeoutMs ?? 45000;

  const externalResult = await synthesizeEdgeViaExternalWorker({
    chunks: options.chunks,
    voiceId: options.voiceId,
    speechRate: options.speechRate,
    timeoutMs,
  });
  if (externalResult) {
    return externalResult;
  }

  // Primary serverless & cross-platform path: pure-Node.js Microsoft Edge Neural WebSocket TTS
  try {
    return await synthesizeEdgeViaNodeJs({
      chunks: options.chunks,
      voiceId: options.voiceId,
      rateStr,
      timeoutMs,
    });
  } catch (nodeErr) {
    if (process.env.VERCEL === "1") {
      throw new EdgeTtsUnavailableError(
        `Edge Neural TTS synthesis failed on serverless (${options.voiceId}): ${
          nodeErr instanceof Error ? nodeErr.message : "WebSocket synthesis error"
        }`
      );
    }
  }

  // Non-serverless fallback: local Python edge-tts CLI when Node WebSocket failed
  const pythonBin = await getPythonBinary();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "shortsuite-edge-"));

  try {
    const payloadPath = path.join(tmpDir, "payload.json");
    const runnerPath = path.join(tmpDir, "edge_synth.py");
    await fs.writeFile(
      payloadPath,
      JSON.stringify({
        voice: options.voiceId,
        rate: rateStr,
        chunks: options.chunks,
        timeoutSeconds: Math.max(10, Math.floor(timeoutMs / 1000)),
      }),
      "utf8"
    );
    await fs.writeFile(runnerPath, EDGE_PYTHON_RUNNER, "utf8");

    let stdout = "";
    try {
      const execRes = await execFileAsync(
        pythonBin,
        [runnerPath, payloadPath, tmpDir],
        {
          timeout: timeoutMs,
          maxBuffer: 8 * 1024 * 1024,
          env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
        }
      );
      stdout = execRes.stdout;
    } catch (error) {
      const err = error as { code?: string; killed?: boolean; signal?: string; stderr?: string; message?: string };
      if (err.killed || err.signal === "SIGTERM") {
        throw new Error(`Edge TTS timed out after ${Math.round(timeoutMs / 1000)}s.`);
      }
      const detail = (err.stderr || err.message || "Edge TTS execution failed").trim();
      if (err.code === "ENOENT" || /No module named ['"]edge_tts['"]/i.test(detail)) {
        throw new EdgeTtsUnavailableError(
          "Python edge-tts module is not installed in this runtime environment."
        );
      }
      throw new Error(`Edge TTS synthesis error (${options.voiceId}): ${detail}`);
    }

    const parsedChunks = JSON.parse(stdout) as Array<{
      chunkIndex: number;
      file: string;
      bytes: number;
      wordEvents: EdgeWordBoundaryEvent[];
      sentenceEvents: number;
    }>;

    const chunkBuffers: Buffer[] = [];
    const combinedWordEvents: EdgeWordBoundaryEvent[] = [];
    let cumulativeOffsetSec = 0;

    for (const chunkInfo of parsedChunks) {
      const buf = await fs.readFile(chunkInfo.file);
      const inspected = await inspectAudioBuffer(buf, "mp3");
      chunkBuffers.push(buf);

      for (const ev of chunkInfo.wordEvents) {
        const start = Number((cumulativeOffsetSec + ev.start).toFixed(3));
        const end = Number((cumulativeOffsetSec + ev.end).toFixed(3));
        combinedWordEvents.push({
          text: ev.text,
          start,
          end: end > start ? end : Number((start + 0.04).toFixed(3)),
        });
      }

      cumulativeOffsetSec = Number((cumulativeOffsetSec + inspected.durationSeconds).toFixed(3));
    }

    const firstChunk = chunkBuffers[0];
    if (!firstChunk) {
      throw new Error("Edge TTS produced zero valid audio chunks.");
    }
    const mergedBuffer =
      chunkBuffers.length === 1
        ? firstChunk
        : await mergeAudioChunksWithFfmpeg(chunkBuffers, "mp3");
    const finalInspection = await inspectAudioBuffer(mergedBuffer, "mp3");

    return {
      audioBuffer: mergedBuffer,
      format: "mp3",
      mimeType: "audio/mpeg",
      durationSeconds: finalInspection.durationSeconds,
      sampleRate: finalInspection.sampleRate,
      wordEvents: combinedWordEvents,
      chunkCount: chunkBuffers.length,
      model: `edge-tts:${options.voiceId}`,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
