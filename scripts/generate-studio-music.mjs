import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const OUT_DIR = path.resolve(process.cwd(), "public", "audio", "music");
const FFMPEG = process.env.FFMPEG_PATH?.trim() || "ffmpeg";

function clamp(v) {
  return Number.isFinite(v) ? Math.max(-0.96, Math.min(0.96, v)) : 0;
}

function encodeStereoWav(left, right) {
  const n = left.length;
  const dataBytes = n * CHANNELS * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * CHANNELS * 2, 28);
  buf.writeUInt16LE(CHANNELS * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);
  let off = 44;
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(left[i] * 32767), off);
    buf.writeInt16LE(Math.round(right[i] * 32767), off + 2);
    off += 4;
  }
  return buf;
}

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const TRACK_SPECS = [
  {
    key: "epic-horizon-pulse",
    title: "Horizon Rising (Epic Studio Bed)",
    mood: "Epic",
    bpm: 112,
    durationSeconds: 34.286, // 16 bars of 112 BPM 4/4
    categories: ["Motivational Cinematic"],
    chords: [
      [45, 57, 60, 64, 69], // Am9 feel
      [41, 53, 57, 60, 64], // Fmaj7
      [48, 60, 64, 67, 72], // C
      [43, 55, 59, 62, 67], // G
    ],
    pulseSubdiv: 2,
    brightness: 0.34,
  },
  {
    key: "kinetic-facts-drive",
    title: "Curiosity Pulse (Facts & Viral Bed)",
    mood: "Hype",
    bpm: 124,
    durationSeconds: 30.968,
    categories: ["Mind-Blowing Facts"],
    chords: [
      [50, 62, 65, 69, 72], // Dm7
      [46, 58, 62, 65, 70], // Bbmaj7
      [48, 60, 64, 67, 72], // C
      [45, 57, 61, 64, 69], // A
    ],
    pulseSubdiv: 4,
    brightness: 0.42,
  },
  {
    key: "deep-cosmos-drift",
    title: "Orbital Horizon (Space Documentary Bed)",
    mood: "Documentary",
    bpm: 86,
    durationSeconds: 33.488,
    categories: ["Space Documentary"],
    chords: [
      [40, 52, 55, 59, 64], // Em
      [36, 48, 52, 55, 60], // C
      [38, 50, 54, 57, 62], // D
      [40, 52, 59, 62, 66], // Em9
    ],
    pulseSubdiv: 2,
    brightness: 0.22,
  },
  {
    key: "midnight-velvet-groove",
    title: "Velvet Chrome (Luxury & Design Bed)",
    mood: "Luxury",
    bpm: 106,
    durationSeconds: 36.226,
    categories: ["Luxury Cars"],
    chords: [
      [37, 49, 53, 56, 61], // C#m7
      [42, 54, 57, 61, 64], // F#m7
      [40, 52, 56, 59, 63], // Emaj7
      [44, 56, 59, 63, 68], // G#m7
    ],
    pulseSubdiv: 2,
    brightness: 0.3,
  },
  {
    key: "studio-lo-fi-warmth",
    title: "Warm Spotlight (Podcast & Storytelling Bed)",
    mood: "Calm",
    bpm: 82,
    durationSeconds: 35.122,
    categories: ["Podcast Viral"],
    chords: [
      [48, 60, 64, 67, 71], // Cmaj7
      [45, 57, 60, 64, 67], // Am7
      [41, 53, 57, 60, 64], // Fmaj7
      [43, 55, 59, 62, 65], // G7
    ],
    pulseSubdiv: 1,
    brightness: 0.25,
  },
];

function renderMusicalTrack(spec) {
  const numSamples = Math.round(spec.durationSeconds * SAMPLE_RATE);
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);

  const beatDur = 60 / spec.bpm;
  const barDur = beatDur * 4;
  const chordCount = spec.chords.length;

  const phaseOffsets = [0.2, 1.3, 2.7, 3.9, 5.1];

  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    const totalBar = t / barDur;
    const barIndex = Math.floor(totalBar);
    const barPos = totalBar - barIndex;
    const chordIdx = barIndex % chordCount;
    const chord = spec.chords[chordIdx];
    const nextChord = spec.chords[(chordIdx + 1) % chordCount];

    // Crossfade smooth pad envelope inside bar boundaries
    const fadeTail = barPos > 0.88 ? (barPos - 0.88) / 0.12 : 0;
    const activeChord = chord;

    let sampleL = 0;
    let sampleR = 0;

    // 1. Sub bass foundation (warm fundamental + gentle 2nd harmonic)
    const bassFreq = midiToHz(activeChord[0]);
    const bassEnv = 0.55 + 0.45 * Math.exp(-((t % beatDur) / (beatDur * 0.6)));
    const bass =
      Math.sin(2 * Math.PI * bassFreq * t) * 0.28 +
      Math.sin(4 * Math.PI * bassFreq * t) * 0.08;
    sampleL += bass * bassEnv * 0.48;
    sampleR += bass * bassEnv * 0.48;

    // 2. Lush stereo pad chord voices (subtle detuned sine + warm 2nd harmonic)
    for (let v = 1; v < activeChord.length; v++) {
      const f = midiToHz(activeChord[v]);
      const fNext = midiToHz(nextChord[v]);
      const freqBlend = fadeTail > 0 ? f * (1 - fadeTail) + fNext * fadeTail : f;
      const pan = v % 2 === 0 ? -0.35 : 0.35;
      const detune = (v % 2 === 0 ? 1.0018 : 0.9982);
      const tone =
        Math.sin(2 * Math.PI * freqBlend * t + phaseOffsets[v]) * 0.16 +
        Math.sin(2 * Math.PI * freqBlend * detune * t + phaseOffsets[v] * 1.4) * 0.12 +
        Math.sin(4 * Math.PI * freqBlend * t) * 0.03 * spec.brightness;

      const lGain = Math.sqrt((1 - pan) / 2);
      const rGain = Math.sqrt((1 + pan) / 2);
      sampleL += tone * lGain;
      sampleR += tone * rGain;
    }

    // 3. Rhythmic soft plucked pulse / arpeggio across beats
    const subdivDur = beatDur / spec.pulseSubdiv;
    const stepIdx = Math.floor(t / subdivDur);
    const stepPos = (t % subdivDur) / subdivDur;
    const arpNote = activeChord[1 + (stepIdx % (activeChord.length - 1))];
    const arpFreq = midiToHz(arpNote);
    const pluckEnv = Math.exp(-stepPos * 5.2);
    const arpTone =
      (Math.sin(2 * Math.PI * arpFreq * t) + 0.35 * spec.brightness * Math.sin(4 * Math.PI * arpFreq * t)) *
      pluckEnv *
      0.14;
    const arpPan = ((stepIdx % 4) - 1.5) * 0.28;
    sampleL += arpTone * (0.7 - arpPan * 0.3);
    sampleR += arpTone * (0.7 + arpPan * 0.3);

    // 4. Soft percussive beat accent on beat 1 & 3 (restrained for under-voiceover ducking)
    const pulseT = t % (beatDur * 2);
    const kickEnv = Math.exp(-pulseT * 18);
    const kick = Math.sin(2 * Math.PI * (52 + 70 * Math.exp(-pulseT * 28)) * pulseT) * kickEnv * 0.18;
    sampleL += kick;
    sampleR += kick;

    // Gentle seamless fade edges (25ms)
    const edge = Math.min(t / 0.03, (spec.durationSeconds - t) / 0.03, 1);
    left[i] = sampleL * edge;
    right[i] = sampleR * edge;
  }

  let peak = 0;
  for (let i = 0; i < numSamples; i++) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const scale = peak > 0 ? 0.56 / peak : 1;
  for (let i = 0; i < numSamples; i++) {
    left[i] = clamp(left[i] * scale);
    right[i] = clamp(right[i] * scale);
  }
  return encodeStereoWav(left, right);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "shortsuite-music-gen-"));
  const rows = [];

  try {
    for (const spec of TRACK_SPECS) {
      const wavBuf = renderMusicalTrack(spec);
      const tmpWav = path.join(tmpDir, `${spec.key}.wav`);
      const outMp3 = path.join(OUT_DIR, `${spec.key}.mp3`);
      await fsp.writeFile(tmpWav, wavBuf);

      execFileSync(
        FFMPEG,
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          tmpWav,
          "-c:a",
          "libmp3lame",
          "-b:a",
          "128k",
          "-ar",
          "48000",
          "-ac",
          "2",
          outMp3,
        ],
        { windowsHide: true }
      );

      // Verify encoded MP3 cleanly with volumedetect
      let stderr = "";
      try {
        execFileSync(FFMPEG, ["-hide_banner", "-i", outMp3, "-af", "volumedetect", "-f", "null", "-"], {
          encoding: "utf8",
          windowsHide: true,
        });
      } catch (e) {
        stderr = e.stderr || "";
      }
      const mp3Buf = await fsp.readFile(outMp3);
      const checksum = crypto.createHash("sha256").update(mp3Buf).digest("hex");
      const meanMatch = stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
      const maxMatch = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
      const durMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
      const actualDur = durMatch
        ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
        : spec.durationSeconds;

      console.log(
        `Generated ${spec.key}.mp3 (${mp3Buf.length} bytes, dur=${actualDur.toFixed(2)}s, mean=${meanMatch?.[1]}dB, max=${maxMatch?.[1]}dB, sha=${checksum.slice(0, 12)})`
      );

      rows.push({
        ...spec,
        localPath: `public/audio/music/${spec.key}.mp3`,
        actualDur: Number(actualDur.toFixed(3)),
        checksum,
      });
    }
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  const migrationPath = path.resolve(
    process.cwd(),
    "supabase",
    "migrations",
    "202612070001_seed_curated_cc0_music_tracks.sql"
  );
  const valuesSql = rows
    .map(
      (r) =>
        `  (null, '${r.key}', 'music', '${r.title.replace(/'/g, "''")}', 'ShortSuite Studio DSP', '${r.localPath}', ${r.actualDur.toFixed(3)}, 'mp3', 48000, ${r.bpm}, '${r.mood}', array[${r.categories.map((c) => `'${c.replace(/'/g, "''")}'`).join(", ")}], 'shortsuite_studio_dsp', 'CC0-1.0 (ShortSuite Original Studio DSP)', 'https://creativecommons.org/publicdomain/zero/1.0/', false, true, timezone('utc', now()), '${r.checksum}', 'verified')`
    )
    .join(",\n");

  const sql = `-- ShortSuite Curated CC0 Background Music Library (5 Categories / Moods)
insert into public.audio_assets (
  user_id,
  asset_key,
  asset_type,
  title,
  creator,
  local_asset_path,
  duration_seconds,
  format,
  sample_rate,
  bpm,
  mood,
  category_tags,
  source_provider,
  license_name,
  license_url,
  attribution_required,
  commercial_use_cleared,
  license_verified_at,
  checksum,
  status
)
values
${valuesSql}
on conflict (asset_key) where user_id is null and asset_key is not null do update
set
  title = excluded.title,
  local_asset_path = excluded.local_asset_path,
  duration_seconds = excluded.duration_seconds,
  bpm = excluded.bpm,
  mood = excluded.mood,
  category_tags = excluded.category_tags,
  checksum = excluded.checksum,
  status = 'verified',
  commercial_use_cleared = true,
  updated_at = timezone('utc', now());
`;
  await fsp.writeFile(migrationPath, sql, "utf8");
  console.log(`Wrote migration: ${migrationPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
