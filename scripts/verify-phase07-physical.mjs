import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";

const execFileAsync = promisify(execFile);

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (!(k in process.env)) process.env[k] = v;
  }
}

loadEnvLocal();

const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || "ffmpeg";
const FFPROBE_BIN =
  process.env.FFPROBE_PATH?.trim() ||
  (fs.existsSync("C:\\Users\\salma\\.local\\bin\\ffprobe.exe")
    ? "C:\\Users\\salma\\.local\\bin\\ffprobe.exe"
    : "ffprobe");

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  const startAll = Date.now();
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "shortsuite-p7-physical-"));

  try {
    // 1. Verify all 10 bundled fonts register in @napi-rs/canvas
    const fontsDir = path.resolve(process.cwd(), "assets", "fonts");
    const fontFiles = [
      ["Montserrat-Black.ttf", "ShortSuiteMontserrat"],
      ["Inter-Variable.ttf", "ShortSuiteInter"],
      ["Anton-Regular.ttf", "ShortSuiteAnton"],
      ["BebasNeue-Regular.ttf", "ShortSuiteBebas"],
      ["Oswald-Variable.ttf", "ShortSuiteOswald"],
      ["PlayfairDisplay-Variable.ttf", "ShortSuitePlayfair"],
      ["Manrope-Variable.ttf", "ShortSuiteManrope"],
      ["PlusJakartaSans-Variable.ttf", "ShortSuiteJakarta"],
      ["NotoSansDevanagari-Variable.ttf", "ShortSuiteDevanagari"],
      ["NotoNaskhArabic-Variable.ttf", "ShortSuiteArabic"],
    ];
    for (const [f, fam] of fontFiles) {
      const p = path.join(fontsDir, f);
      assert(fs.existsSync(p), `Missing font file ${p}`);
      GlobalFonts.registerFromPath(p, fam);
    }

    // 2. Fetch 1 REAL Pixabay stock video clip (plus 2 synthetic clips for 32s total multi-clip timeline)
    const pixabayKey = process.env.PIXABAY_API_KEY;
    let realPixabayClipPath = null;
    if (pixabayKey) {
      const pbRes = await fetch(
        `https://pixabay.com/api/videos/?key=${encodeURIComponent(pixabayKey)}&q=mountain+sunrise&per_page=3`
      );
      if (pbRes.ok) {
        const pbJson = await pbRes.json();
        const url =
          pbJson.hits?.[0]?.videos?.medium?.url || pbJson.hits?.[0]?.videos?.small?.url;
        if (url) {
          const dl = await fetch(url);
          if (dl.ok) {
            realPixabayClipPath = path.join(workDir, "pixabay-real.mp4");
            await fsp.writeFile(realPixabayClipPath, Buffer.from(await dl.arrayBuffer()));
          }
        }
      }
    }
    assert(realPixabayClipPath && fs.existsSync(realPixabayClipPath), "Failed to download real Pixabay video clip");

    const clip1Landscape = path.join(workDir, "synth-landscape.mp4");
    const clip2Portrait = path.join(workDir, "synth-portrait.mp4");
    const voiceMixWav = path.join(workDir, "master-audio-32s.wav");

    await Promise.all([
      execFileAsync(FFMPEG_BIN, [
        "-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=11",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", clip1Landscape,
      ], { windowsHide: true }),
      execFileAsync(FFMPEG_BIN, [
        "-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "smptebars=size=720x1280:rate=30:duration=11",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", clip2Portrait,
      ], { windowsHide: true }),
      execFileAsync(FFMPEG_BIN, [
        "-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=32",
        "-ac", "2", "-af", "volume=-16dB", voiceMixWav,
      ], { windowsHide: true }),
    ]);

    // 3. Prepare 3 clips (Pixabay real clip + Landscape smart-crop + Portrait preserve) to 1080x1920 30fps
    const prep1 = path.join(workDir, "prep1.mp4");
    const prep2 = path.join(workDir, "prep2.mp4");
    const prep3 = path.join(workDir, "prep3.mp4");

    await Promise.all([
      execFileAsync(FFMPEG_BIN, [
        "-y", "-hide_banner", "-loglevel", "error", "-stream_loop", "-1", "-i", realPixabayClipPath,
        "-t", "10.3", "-an",
        "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,eq=contrast=1.05:saturation=1.04,setsar=1,format=yuv420p",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", prep1,
      ], { windowsHide: true }),
      execFileAsync(FFMPEG_BIN, [
        "-y", "-hide_banner", "-loglevel", "error", "-i", clip1Landscape,
        "-t", "11.3", "-an",
        "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,eq=contrast=1.05:saturation=1.04,setsar=1,format=yuv420p",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", prep2,
      ], { windowsHide: true }),
      execFileAsync(FFMPEG_BIN, [
        "-y", "-hide_banner", "-loglevel", "error", "-i", clip2Portrait,
        "-t", "11.0", "-an",
        "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,eq=contrast=1.05:saturation=1.04,setsar=1,format=yuv420p",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", prep3,
      ], { windowsHide: true }),
    ]);

    // 4. Generate true transparent RGBA Chrome Metal + Glow + Urdu RTL alpha overlay track (1080x480 @ 30fps)
    const overlayMov = path.join(workDir, "captions-alpha.mov");
    const W = 1080;
    const H = 480;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext("2d");

    await new Promise((resolve, reject) => {
      const proc = spawn(
        FFMPEG_BIN,
        [
          "-y", "-hide_banner", "-loglevel", "error",
          "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", "30",
          "-i", "pipe:0", "-c:v", "qtrle", "-pix_fmt", "argb", overlayMov,
        ],
        { stdio: ["pipe", "ignore", "pipe"], windowsHide: true }
      );
      let err = "";
      proc.stderr.on("data", (d) => { err += d.toString(); });
      proc.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err))));

      const empty = Buffer.alloc(W * H * 4, 0);
      const cache = new Map();
      (async () => {
        for (let f = 0; f < 32 * 30; f++) {
          const t = f / 30;
          let key = "empty";
          if (t >= 0.5 && t <= 15) key = t < 8 ? "seg1" : "seg2";
          else if (t > 15 && t <= 31) key = "seg3_rtl";

          let buf = cache.get(key);
          if (!buf) {
            if (key === "empty") {
              buf = empty;
            } else {
              ctx.clearRect(0, 0, W, H);
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              if (key === "seg3_rtl") {
                ctx.font = "700 58px ShortSuiteArabic, Arial, sans-serif";
                ctx.strokeStyle = "#090D16";
                ctx.lineWidth = 6;
                ctx.strokeText("یہ ایک حیرت انگیز سچائی ہے", W / 2, H / 2);
                ctx.fillStyle = "#38BDF8";
                ctx.fillText("یہ ایک حیرت انگیز سچائی ہے", W / 2, H / 2);
              } else {
                const text = key === "seg1" ? "DISCIPLINE COMPOUNDS DAILY" : "BUILD UNSTOPPABLE MOMENTUM";
                ctx.font = "900 58px ShortSuiteMontserrat, Arial, sans-serif";
                ctx.shadowColor = "rgba(56,189,248,0.6)";
                ctx.shadowBlur = 16;
                ctx.lineWidth = 6;
                ctx.strokeStyle = "#090D16";
                ctx.strokeText(text, W / 2, H / 2);
                const grad = ctx.createLinearGradient(0, H / 2 - 40, 0, H / 2 + 30);
                grad.addColorStop(0, "#FFFFFF");
                grad.addColorStop(0.5, "#E0F2FE");
                grad.addColorStop(1, "#38BDF8");
                ctx.fillStyle = grad;
                ctx.fillText(text, W / 2, H / 2);
              }
              const d = ctx.getImageData(0, 0, W, H).data;
              buf = Buffer.from(d.buffer, d.byteOffset, d.byteLength);
            }
            cache.set(key, buf);
          }
          if (!proc.stdin.write(buf)) {
            await new Promise((r) => proc.stdin.once("drain", r));
          }
        }
        proc.stdin.end();
      })();
    });

    // 5. Stitch 3 clips (with xfade transitions), composite alpha captions overlay, mix audio -> final MP4
    const finalMp4 = path.join(workDir, "shortsuite-final-verified.mp4");
    const posterJpg = path.join(workDir, "poster.jpg");
    const encodeStart = Date.now();

    await execFileAsync(
      FFMPEG_BIN,
      [
        "-y", "-hide_banner", "-loglevel", "error",
        "-i", prep1,
        "-i", prep2,
        "-i", prep3,
        "-i", overlayMov,
        "-i", voiceMixWav,
        "-filter_complex",
        "[0:v][1:v]xfade=transition=fade:duration=0.3:offset=10.0[vx1];[vx1][2:v]xfade=transition=smoothleft:duration=0.3:offset=21.0[v_base];[v_base][3:v]overlay=x=0:y=1180:shortest=1[v_final]",
        "-map", "[v_final]",
        "-map", "4:a",
        "-t", "32.000",
        "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-profile:v", "high", "-level:v", "4.1",
        "-pix_fmt", "yuv420p", "-r", "30", "-g", "60",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        "-movflags", "+faststart",
        finalMp4,
      ],
      { timeout: 120_000, windowsHide: true }
    );
    const encodeMs = Date.now() - encodeStart;

    await execFileAsync(
      FFMPEG_BIN,
      ["-y", "-hide_banner", "-loglevel", "error", "-ss", "2.0", "-i", finalMp4, "-frames:v", "1", "-q:v", "3", posterJpg],
      { windowsHide: true }
    );

    // 6. Independent FFprobe + blackdetect + volumedetect verification
    const { stdout: probeRaw } = await execFileAsync(FFPROBE_BIN, [
      "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", finalMp4,
    ], { windowsHide: true });
    const probed = JSON.parse(probeRaw);
    const vs = probed.streams.find((s) => s.codec_type === "video");
    const as = probed.streams.find((s) => s.codec_type === "audio");
    const stat = await fsp.stat(finalMp4);
    const posterStat = await fsp.stat(posterJpg);
    const sha256 = crypto.createHash("sha256").update(await fsp.readFile(finalMp4)).digest("hex");

    const { stderr: diagOut } = await execFileAsync(
      FFMPEG_BIN,
      ["-hide_banner", "-i", finalMp4, "-vf", "blackdetect=d=0.6:pix_th=0.10", "-af", "volumedetect", "-f", "null", "-"],
      { windowsHide: true }
    );
    const blackMatches = diagOut.match(/black_start:/g) ?? [];
    const meanMatch = diagOut.match(/mean_volume:\s*(-?[\d.]+)\s*dB/i);
    const maxMatch = diagOut.match(/max_volume:\s*(-?[\d.]+)\s*dB/i);

    assert(probed.format.format_name.includes("mp4"), "Invalid MP4 container");
    assert(vs.codec_name === "h264", `Expected h264, got ${vs.codec_name}`);
    assert(vs.width === 1080 && vs.height === 1920, `Expected 1080x1920, got ${vs.width}x${vs.height}`);
    assert(vs.avg_frame_rate === "30/1", `Expected 30/1 fps, got ${vs.avg_frame_rate}`);
    assert(vs.pix_fmt === "yuv420p", `Expected yuv420p, got ${vs.pix_fmt}`);
    assert(as.codec_name === "aac", `Expected aac, got ${as.codec_name}`);
    assert(Number(probed.format.duration) >= 31.5, `Duration too short: ${probed.format.duration}`);
    assert(blackMatches.length === 0, "Black frames detected!");
    assert(stat.size > 100_000, "Output MP4 too small");
    assert(posterStat.size > 5_000, "Poster thumbnail too small");

    console.log(JSON.stringify({
      passed: true,
      realPixabayClipUsed: path.basename(realPixabayClipPath),
      totalPipelineMs: Date.now() - startAll,
      finalEncodeMs: encodeMs,
      encodingSpeedFactor: Number((32000 / Math.max(1, encodeMs)).toFixed(2)),
      peakMemoryRssMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
      container: probed.format.format_name,
      durationSeconds: Number(Number(probed.format.duration).toFixed(3)),
      fileSizeBytes: stat.size,
      posterSizeBytes: posterStat.size,
      sha256,
      video: {
        codec: vs.codec_name,
        profile: vs.profile,
        width: vs.width,
        height: vs.height,
        fps: vs.avg_frame_rate,
        pixelFormat: vs.pix_fmt,
      },
      audio: {
        codec: as.codec_name,
        sampleRate: Number(as.sample_rate),
        channels: as.channels,
        meanVolumeDb: meanMatch ? Number(meanMatch[1]) : null,
        maxVolumeDb: maxMatch ? Number(maxMatch[1]) : null,
      },
      blackFrameSegments: blackMatches.length,
    }, null, 2));
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
