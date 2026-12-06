import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const BITS_PER_SAMPLE = 16;
const OUT_DIR = path.resolve(process.cwd(), "public", "audio", "sfx");

function clampSample(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-0.98, Math.min(0.98, v));
}

function encodeWavStereo16(left, right) {
  const numSamples = left.length;
  const dataBytes = numSamples * CHANNELS * (BITS_PER_SAMPLE / 8);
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
  buf.writeUInt16LE(BITS_PER_SAMPLE, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    buf.writeInt16LE(Math.round(left[i] * 32767), offset);
    buf.writeInt16LE(Math.round(right[i] * 32767), offset + 2);
    offset += 4;
  }
  return buf;
}

function createStereoBuffer(durationSeconds, renderer) {
  const numSamples = Math.max(1, Math.round(durationSeconds * SAMPLE_RATE));
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);
  renderer(left, right, numSamples, durationSeconds);

  let peak = 0;
  for (let i = 0; i < numSamples; i++) {
    const absL = Math.abs(left[i]);
    const absR = Math.abs(right[i]);
    if (absL > peak) peak = absL;
    if (absR > peak) peak = absR;
  }
  const scale = peak > 0 ? Math.min(0.72 / peak, 1.8) : 1;

  const edgeSamples = Math.min(Math.floor(SAMPLE_RATE * 0.004), Math.floor(numSamples / 8));
  for (let i = 0; i < numSamples; i++) {
    let env = 1;
    if (i < edgeSamples) env = i / edgeSamples;
    else if (i > numSamples - edgeSamples) env = (numSamples - i) / edgeSamples;
    left[i] = clampSample(left[i] * scale * env);
    right[i] = clampSample(right[i] * scale * env);
  }

  return encodeWavStereo16(left, right);
}

function deterministicRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296 - 0.5;
  };
}

const SFX_DEFINITIONS = [
  // GROUP A — CINEMATIC (5)
  {
    key: "cinematic-impact",
    name: "Cinematic Impact",
    category: "cinematic",
    cueType: "climax",
    description: "Wide cinematic slam with crisp transient crack and sub boom.",
    duration: 0.72,
    tags: ["Motivational", "Documentary", "Luxury"],
    render: (L, R, n) => {
      const rand = deterministicRng(11);
      let phase = 0;
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * (44 + 135 * Math.exp(-t * 24))) / SAMPLE_RATE;
        lp += 0.24 * (rand() - lp);
        const crack = lp * Math.exp(-t * 36) * 0.85;
        const sub = Math.sin(phase) * Math.exp(-t * 5.6);
        L[i] = sub * 0.78 + crack;
        R[i] = sub * 0.78 + crack * 0.92;
      }
    },
  },
  {
    key: "deep-impact",
    name: "Deep Impact",
    category: "cinematic",
    cueType: "climax",
    description: "Low-frequency chest thump tailored for heavy motivational reveals.",
    duration: 0.92,
    tags: ["Motivational", "Fitness", "Luxury"],
    render: (L, R, n) => {
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * (34 + 78 * Math.exp(-t * 18))) / SAMPLE_RATE;
        const s = Math.tanh(Math.sin(phase) * 1.4) * Math.exp(-t * 3.8) * Math.min(1, t / 0.005);
        L[i] = s;
        R[i] = s * 0.98;
      }
    },
  },
  {
    key: "trailer-hit",
    name: "Trailer Hit",
    category: "cinematic",
    cueType: "climax",
    description: "Full-scale dark trailer boom with brass harmonic sustain.",
    duration: 1.28,
    tags: ["Space", "Motivational", "Documentary"],
    render: (L, R, n) => {
      const rand = deterministicRng(13);
      let phase = 0;
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * (38 + 110 * Math.exp(-t * 16))) / SAMPLE_RATE;
        const boom = Math.sin(phase) * Math.exp(-t * 3.0);
        const brass = (Math.sin(2 * Math.PI * 110 * t) * 0.35 + Math.sin(2 * Math.PI * 165 * t) * 0.22) * Math.exp(-t * 2.8);
        lp += 0.16 * (rand() - lp);
        const tail = lp * Math.exp(-t * 6.0) * 0.55;
        L[i] = (boom * 0.72 + brass + tail) * Math.min(1, t / 0.005);
        R[i] = (boom * 0.72 + brass * 0.85 + tail * 0.9) * Math.min(1, t / 0.005);
      }
    },
  },
  {
    key: "sub-drop",
    name: "Sub Drop",
    category: "cinematic",
    cueType: "hook",
    description: "Deep descending 808-style bass drop for hook drops and bold pivots.",
    duration: 0.98,
    tags: ["Luxury", "Motivational", "Viral"],
    render: (L, R, n) => {
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * (30 + 96 * Math.exp(-t * 4.2))) / SAMPLE_RATE;
        const s = Math.tanh(Math.sin(phase) * 1.45) * Math.exp(-t * 2.7) * Math.min(1, t / 0.006);
        L[i] = s;
        R[i] = s;
      }
    },
  },
  {
    key: "dramatic-boom",
    name: "Dramatic Boom",
    category: "cinematic",
    cueType: "emphasis",
    description: "Warm concert taiko boom with spacious stereo decay.",
    duration: 1.12,
    tags: ["Documentary", "Space", "Motivational"],
    render: (L, R, n) => {
      const rand = deterministicRng(15);
      let phase = 0;
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * (52 + 65 * Math.exp(-t * 11))) / SAMPLE_RATE;
        lp += 0.09 * (rand() - lp);
        const skin = (Math.sin(phase) + 0.3 * Math.sin(phase * 1.5)) * Math.exp(-t * 3.5);
        L[i] = (skin + lp * Math.exp(-t * 4.5) * 0.4) * Math.min(1, t / 0.008);
        R[i] = (skin * 0.96 + lp * Math.exp(-t * 4.4) * 0.42) * Math.min(1, t / 0.008);
      }
    },
  },

  // GROUP B — TRANSITIONS (5)
  {
    key: "whoosh",
    name: "Whoosh",
    category: "transitions",
    cueType: "transition",
    description: "Clean directional air sweep for fast scene cuts.",
    duration: 0.48,
    tags: ["Motivational", "Facts", "Luxury"],
    render: (L, R, n) => {
      const rand = deterministicRng(21);
      let lp = 0;
      let bp = 0;
      for (let i = 0; i < n; i++) {
        const p = i / n;
        const env = Math.sin(Math.PI * p) ** 1.4;
        lp += (0.04 + 0.28 * Math.sin(Math.PI * p)) * (rand() * 2 - lp);
        bp = lp - bp * 0.55;
        L[i] = bp * env * (1.1 - p * 0.35);
        R[i] = bp * env * (0.75 + p * 0.35);
      }
    },
  },
  {
    key: "reverse-whoosh",
    name: "Reverse Whoosh",
    category: "transitions",
    cueType: "buildup",
    description: "Reverse suction air sweep cutting sharply right on the beat.",
    duration: 0.56,
    tags: ["Facts", "Tech", "Viral"],
    render: (L, R, n) => {
      const rand = deterministicRng(22);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const p = i / n;
        const env = Math.pow(p, 2.2) * (p > 0.94 ? (1 - p) / 0.06 : 1);
        lp += (0.04 + 0.32 * p) * (rand() * 2 - lp);
        L[i] = lp * env;
        R[i] = lp * env * 0.94;
      }
    },
  },
  {
    key: "fast-sweep",
    name: "Fast Sweep",
    category: "transitions",
    cueType: "transition",
    description: "Snappy tight whip sweep built for rapid 2–4 second factual cuts.",
    duration: 0.28,
    tags: ["Facts", "Viral", "Fitness"],
    render: (L, R, n) => {
      const rand = deterministicRng(23);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const p = i / n;
        const env = Math.sin(Math.PI * p) ** 1.1;
        lp += (0.12 + 0.38 * Math.sin(Math.PI * p)) * (rand() * 2 - lp);
        L[i] = lp * env * (1.05 - 0.3 * p);
        R[i] = lp * env * (0.75 + 0.3 * p);
      }
    },
  },
  {
    key: "soft-transition",
    name: "Soft Transition",
    category: "transitions",
    cueType: "transition",
    description: "Subtle low-friction pass suited for podcast and editorial cuts.",
    duration: 0.52,
    tags: ["Podcast", "Documentary", "Emotional"],
    render: (L, R, n) => {
      const rand = deterministicRng(24);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const p = i / n;
        const env = Math.sin(Math.PI * p) ** 1.8;
        lp += 0.06 * (rand() - lp);
        L[i] = lp * env;
        R[i] = lp * env;
      }
    },
  },
  {
    key: "air-movement",
    name: "Air Movement",
    category: "transitions",
    cueType: "transition",
    description: "Soft airy wind pass for caption entrances and calm visual wipes.",
    duration: 0.64,
    tags: ["Documentary", "Space", "Editorial"],
    render: (L, R, n) => {
      const rand = deterministicRng(25);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const p = i / n;
        const env = Math.sin(Math.PI * p) ** 1.5;
        lp += (0.04 + 0.05 * Math.sin(t * 7)) * (rand() - lp);
        L[i] = lp * env * 0.95;
        R[i] = lp * env * 1.0;
      }
    },
  },

  // GROUP C — CAPTION ANIMATION (5)
  {
    key: "soft-pop",
    name: "Soft Pop",
    category: "caption_animation",
    cueType: "hook",
    description: "Warm rounded bubble pop for kinetic caption word reveals.",
    duration: 0.14,
    tags: ["Caption", "Viral", "Facts"],
    render: (L, R, n) => {
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * (320 + 780 * Math.exp(-t * 34))) / SAMPLE_RATE;
        const env = Math.exp(-t * 30) * Math.min(1, t / 0.004);
        L[i] = Math.sin(phase) * env;
        R[i] = Math.sin(phase) * env * 0.95;
      }
    },
  },
  {
    key: "click",
    name: "Click",
    category: "caption_animation",
    cueType: "cta",
    description: "Ultra-tight tactile mechanical click for rapid emphasis.",
    duration: 0.09,
    tags: ["Caption", "Tech", "Podcast"],
    render: (L, R, n) => {
      const rand = deterministicRng(32);
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * (900 + 1800 * Math.exp(-t * 95))) / SAMPLE_RATE;
        const s = (Math.sin(phase) * Math.exp(-t * 70) + rand() * Math.exp(-t * 140) * 0.4) * Math.min(1, t / 0.001);
        L[i] = s;
        R[i] = s;
      }
    },
  },
  {
    key: "tick",
    name: "Tick",
    category: "caption_animation",
    cueType: "caption",
    description: "Minimal crisp timepiece tick tuned for word-by-word pacing.",
    duration: 0.08,
    tags: ["Caption", "Editorial", "Facts"],
    render: (L, R, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const s = Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t * 88) * Math.min(1, t / 0.001);
        L[i] = s;
        R[i] = s * 0.94;
      }
    },
  },
  {
    key: "ding",
    name: "Ding",
    category: "caption_animation",
    cueType: "fact",
    description: "Pure harmonic chime for highlighted numbers, facts, and lists.",
    duration: 0.68,
    tags: ["Facts", "Caption", "Motivational"],
    render: (L, R, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const s =
          (Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-t * 5.2) +
            Math.sin(2 * Math.PI * 2093 * t) * Math.exp(-t * 8.5) * 0.35) *
          Math.min(1, t / 0.004);
        L[i] = s * 0.96;
        R[i] = s;
      }
    },
  },
  {
    key: "short-impact",
    name: "Short Impact",
    category: "caption_animation",
    cueType: "emphasis",
    description: "Compact mid-low punch for bold emphasized words mid-sentence.",
    duration: 0.24,
    tags: ["Caption", "Motivational", "Viral"],
    render: (L, R, n) => {
      const rand = deterministicRng(35);
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        phase += (2 * Math.PI * (78 + 160 * Math.exp(-t * 38))) / SAMPLE_RATE;
        const s = Math.sin(phase) * Math.exp(-t * 16) + rand() * Math.exp(-t * 55) * 0.35;
        L[i] = s * Math.min(1, t / 0.002);
        R[i] = s * Math.min(1, t / 0.002);
      }
    },
  },

  // GROUP D — TECHNOLOGY (5)
  {
    key: "digital-glitch",
    name: "Digital Glitch",
    category: "technology",
    cueType: "emphasis",
    description: "Stepped FM frequency glitch micro-burst for cyber & AI cuts.",
    duration: 0.26,
    tags: ["Tech", "Neon", "Facts"],
    render: (L, R, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const step = Math.floor(t * 28);
        const f = 320 + ((step * 277) % 1400);
        const raw = Math.sin(2 * Math.PI * f * t + 1.8 * Math.sin(2 * Math.PI * 190 * t));
        const quant = Math.round(raw * 5) / 5;
        const env = (1 - t / 0.26) * Math.min(1, t / 0.004);
        L[i] = quant * env;
        R[i] = quant * env * (step % 2 === 0 ? 1 : 0.72);
      }
    },
  },
  {
    key: "ui-confirmation",
    name: "UI Confirmation",
    category: "technology",
    cueType: "cta",
    description: "Crisp clean dual-tone UI chime signaling digital confirmation.",
    duration: 0.28,
    tags: ["Tech", "CTA", "Facts"],
    render: (L, R, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const f = t < 0.1 ? 880 : 1318.5;
        const localT = t < 0.1 ? t : t - 0.1;
        const env = Math.exp(-localT * 14) * Math.min(1, localT / 0.004);
        const s = Math.sin(2 * Math.PI * f * t) * env;
        L[i] = s;
        R[i] = s * 0.96;
      }
    },
  },
  {
    key: "electronic-pulse",
    name: "Electronic Pulse",
    category: "technology",
    cueType: "fact",
    description: "Clean modern synth plucks ideal for AI and futuristic visuals.",
    duration: 0.36,
    tags: ["Tech", "Space", "Neon"],
    render: (L, R, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const mod = Math.sin(2 * Math.PI * 440 * t) * Math.exp(-t * 14);
        const carrier = Math.sin(2 * Math.PI * 660 * t + mod * 2.2) * Math.exp(-t * 9.5);
        L[i] = carrier * Math.min(1, t / 0.003);
        R[i] = carrier * 0.92 * Math.min(1, t / 0.003);
      }
    },
  },
  {
    key: "futuristic-sweep",
    name: "Futuristic Sweep",
    category: "technology",
    cueType: "transition",
    description: "Resonant stereo synth air sweep for sci-fi and neon cuts.",
    duration: 0.58,
    tags: ["Tech", "Space", "Neon"],
    render: (L, R, n) => {
      const rand = deterministicRng(44);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const p = i / n;
        const env = Math.sin(Math.PI * p) ** 1.3;
        lp += (0.06 + 0.25 * p) * (rand() - lp);
        const tone = Math.sin(2 * Math.PI * (340 + 620 * p) * t) * 0.35;
        L[i] = (lp * 0.7 + tone) * env;
        R[i] = (lp * 0.7 + tone * 0.88) * env;
      }
    },
  },
  {
    key: "data-transition",
    name: "Data Transition",
    category: "technology",
    cueType: "transition",
    description: "Fast crystalline arpeggiated transition burst.",
    duration: 0.32,
    tags: ["Tech", "Facts", "Podcast"],
    render: (L, R, n) => {
      const freqs = [659.25, 880, 1174.66, 1567.98];
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const idx = Math.min(3, Math.floor((t / 0.32) * 4));
        const noteT = t - idx * 0.08;
        const s = Math.sin(2 * Math.PI * freqs[idx] * t) * Math.exp(-noteT * 22) * Math.min(1, noteT / 0.003);
        L[i] = s * (idx % 2 === 0 ? 1 : 0.8);
        R[i] = s * (idx % 2 === 1 ? 1 : 0.8);
      }
    },
  },

  // GROUP E — EMOTIONAL (5)
  {
    key: "heartbeat",
    name: "Heartbeat",
    category: "emotional",
    cueType: "hook",
    description: "Organic double lub-dub warm pulse for emotional and mindset hooks.",
    duration: 0.76,
    tags: ["Emotional", "Motivational", "Podcast"],
    render: (L, R, n) => {
      const pulse = (t, center, freq) => {
        const dt = t - center;
        if (dt < 0) return 0;
        return Math.sin(2 * Math.PI * freq * dt) * Math.exp(-dt * 24) * Math.min(1, dt / 0.01);
      };
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const s = pulse(t, 0.04, 54) + 0.72 * pulse(t, 0.25, 48);
        L[i] = s;
        R[i] = s;
      }
    },
  },
  {
    key: "soft-piano-accent",
    name: "Soft Piano Accent",
    category: "emotional",
    cueType: "reveal",
    description: "Warm intimate felt-piano fifth interval for thoughtful takeaways.",
    duration: 0.94,
    tags: ["Emotional", "Podcast", "Documentary"],
    render: (L, R, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const f1 = Math.sin(2 * Math.PI * 293.66 * t) + 0.32 * Math.sin(2 * Math.PI * 587.33 * t);
        const f2 = Math.sin(2 * Math.PI * 440.0 * t) * 0.7;
        const s = (f1 + f2) * Math.exp(-t * 3.4) * Math.min(1, t / 0.015);
        L[i] = s;
        R[i] = s * 0.96;
      }
    },
  },
  {
    key: "emotional-swell",
    name: "Emotional Swell",
    category: "emotional",
    cueType: "buildup",
    description: "Lush soft minor chord pad swell rising under narrative turns.",
    duration: 1.12,
    tags: ["Emotional", "Documentary", "Motivational"],
    render: (L, R, n, dur) => {
      const freqs = [220, 261.63, 329.63, 440];
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const p = t / dur;
        const env = Math.sin(Math.PI * p) ** 1.6;
        let l = 0;
        let r = 0;
        for (let k = 0; k < freqs.length; k++) {
          l += Math.sin(2 * Math.PI * freqs[k] * t) / (k + 1.2);
          r += Math.sin(2 * Math.PI * (freqs[k] + 0.9) * t + k * 0.3) / (k + 1.2);
        }
        L[i] = l * env;
        R[i] = r * env;
      }
    },
  },
  {
    key: "ambient-hit",
    name: "Ambient Hit",
    category: "emotional",
    cueType: "emphasis",
    description: "Soft warm low resonance bloom with atmospheric tail.",
    duration: 0.88,
    tags: ["Documentary", "Space", "Emotional"],
    render: (L, R, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const s =
          (Math.sin(2 * Math.PI * 82.4 * t) * 0.75 + Math.sin(2 * Math.PI * 164.8 * t) * 0.25) *
          Math.exp(-t * 3.6) *
          Math.min(1, t / 0.025);
        L[i] = s;
        R[i] = s * 0.97;
      }
    },
  },
  {
    key: "suspense-riser",
    name: "Suspense Riser",
    category: "emotional",
    cueType: "buildup",
    description: "Gradual ascending harmonic tension riser before dramatic twists.",
    duration: 1.15,
    tags: ["Space", "Motivational", "Documentary"],
    render: (L, R, n, dur) => {
      const rand = deterministicRng(55);
      let ph1 = 0;
      let ph2 = 0;
      let air = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const p = t / dur;
        const f = 92 * Math.pow(6.0, p * p);
        ph1 += (2 * Math.PI * f) / SAMPLE_RATE;
        ph2 += (2 * Math.PI * f * 1.498) / SAMPLE_RATE;
        air += (0.03 + 0.24 * p) * (rand() - air);
        const env = Math.pow(p, 1.8) * (p > 0.94 ? (1 - p) / 0.06 : 1);
        const s = (Math.sin(ph1) * 0.52 + Math.sin(ph2) * 0.25 + air * 0.42) * env;
        L[i] = s * (0.95 - 0.12 * Math.sin(t * 8));
        R[i] = s * (0.95 + 0.12 * Math.sin(t * 8));
      }
    },
  },

  // GROUP F — LUXURY (5)
  {
    key: "elegant-sparkle",
    name: "Elegant Sparkle",
    category: "luxury",
    cueType: "reveal",
    description: "Luminous high crystalline shimmer accent for luxury details.",
    duration: 0.74,
    tags: ["Luxury", "Editorial", "Reveal"],
    render: (L, R, n) => {
      const notes = [1318.5, 1661.2, 1975.5, 2637.0];
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        let l = 0;
        let r = 0;
        for (let k = 0; k < notes.length; k++) {
          const dt = Math.max(0, t - k * 0.055);
          if (dt > 0) {
            const v = Math.sin(2 * Math.PI * notes[k] * dt) * Math.exp(-dt * 6.5) * Math.min(1, dt / 0.005);
            l += v * (k % 2 === 0 ? 1 : 0.75);
            r += v * (k % 2 === 1 ? 1 : 0.75);
          }
        }
        L[i] = l;
        R[i] = r;
      }
    },
  },
  {
    key: "premium-transition",
    name: "Premium Transition",
    category: "luxury",
    cueType: "transition",
    description: "Silky stereo air-and-chime sweep crafted for luxury shots.",
    duration: 0.56,
    tags: ["Luxury", "Automotive", "Editorial"],
    render: (L, R, n) => {
      const rand = deterministicRng(62);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const p = i / n;
        const env = Math.sin(Math.PI * p) ** 1.3;
        lp += (0.05 + 0.2 * p) * (rand() - lp);
        const chime = Math.sin(2 * Math.PI * (520 + 220 * p) * t) * 0.22;
        L[i] = (lp * 0.75 + chime) * env * (1.05 - p * 0.3);
        R[i] = (lp * 0.75 + chime) * env * (0.72 + p * 0.3);
      }
    },
  },
  {
    key: "subtle-metallic-hit",
    name: "Subtle Metallic Hit",
    category: "luxury",
    cueType: "emphasis",
    description: "Precision brushed-steel harmonic ring for interior and watch reveals.",
    duration: 0.62,
    tags: ["Luxury", "Automotive", "Tech"],
    render: (L, R, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const s =
          (Math.sin(2 * Math.PI * 520 * t) * 0.45 +
            Math.sin(2 * Math.PI * 1245 * t) * 0.32 +
            Math.sin(2 * Math.PI * 2180 * t) * 0.18) *
          Math.exp(-t * 7.2) *
          Math.min(1, t / 0.002);
        L[i] = s;
        R[i] = s * 0.94;
      }
    },
  },
  {
    key: "engine-accent",
    name: "Engine Accent",
    category: "luxury",
    cueType: "hook",
    description: "Deep sculpted low harmonic rev surge for supercar visuals.",
    duration: 0.82,
    tags: ["Luxury", "Automotive"],
    render: (L, R, n, dur) => {
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const p = t / dur;
        const rpmFreq = 58 + 75 * Math.sin(Math.PI * Math.pow(p, 0.75));
        ph += (2 * Math.PI * rpmFreq) / SAMPLE_RATE;
        const growl =
          Math.tanh((Math.sin(ph) + 0.55 * Math.sin(ph * 2) + 0.3 * Math.sin(ph * 3)) * 1.2) *
          Math.sin(Math.PI * p) ** 1.1;
        L[i] = growl;
        R[i] = growl * 0.96;
      }
    },
  },
  {
    key: "cinematic-reveal",
    name: "Cinematic Reveal",
    category: "luxury",
    cueType: "reveal",
    description: "Warm lush major-9 swell celebrating conclusions and brand unveils.",
    duration: 0.9,
    tags: ["Luxury", "Motivational", "Documentary"],
    render: (L, R, n) => {
      const freqs = [523.25, 659.25, 783.99, 1174.66];
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const env = Math.sin(Math.min(1, t / 0.09) * (Math.PI / 2)) * Math.exp(-t * 3.6);
        let l = 0;
        let r = 0;
        for (let k = 0; k < freqs.length; k++) {
          l += Math.sin(2 * Math.PI * freqs[k] * t) / (k + 1.2);
          r += Math.sin(2 * Math.PI * (freqs[k] + 1.1) * t + k * 0.2) / (k + 1.2);
        }
        L[i] = l * env;
        R[i] = r * env;
      }
    },
  },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

const results = [];
for (const def of SFX_DEFINITIONS) {
  const wav = createStereoBuffer(def.duration, def.render);
  const filePath = path.join(OUT_DIR, `${def.key}.wav`);
  fs.writeFileSync(filePath, wav);
  const sha256 = crypto.createHash("sha256").update(wav).digest("hex");

  const probe = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-i", filePath, "-af", "volumedetect", "-f", "null", "-"],
    { encoding: "utf8" }
  );
  const stderr = probe.stderr || "";
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
  const maxVolMatch = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  const measuredDuration = durMatch
    ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    : def.duration;
  const maxVolumeDb = maxVolMatch ? Number(maxVolMatch[1]) : null;

  if (probe.status !== 0 || maxVolumeDb === null || maxVolumeDb >= 0) {
    throw new Error(`FFmpeg validation failed for ${def.key}.wav: maxVolume=${maxVolumeDb}, err=${stderr}`);
  }

  results.push({
    key: def.key,
    name: def.name,
    category: def.category,
    cueType: def.cueType,
    description: def.description,
    tags: def.tags,
    publicUrl: `/audio/sfx/${def.key}.wav`,
    localAssetPath: `public/audio/sfx/${def.key}.wav`,
    durationSeconds: Number(measuredDuration.toFixed(3)),
    sampleRate: SAMPLE_RATE,
    format: "wav",
    fileSizeBytes: wav.length,
    maxVolumeDb,
    checksum: sha256,
  });
}

console.log(JSON.stringify(results, null, 2));
