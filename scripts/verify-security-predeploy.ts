import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const ROOT = process.cwd();

function parseDockerIgnore(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

function wildcardToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, ".*")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]");
  return new RegExp(`^${escaped}$`, "i");
}

function isIgnoredByDockerignore(relPosix: string, rules: string[]): boolean {
  const parts = relPosix.split("/");
  const baseName = parts[parts.length - 1] ?? relPosix;

  for (const rule of rules) {
    const anchored = rule.startsWith("/");
    const clean = rule.replace(/^\/+/, "");

    if (clean.endsWith("/")) {
      const dirName = clean.slice(0, -1);
      if (dirName.startsWith("**/")) {
        const target = dirName.slice(3);
        if (parts.includes(target)) return true;
        continue;
      }
      if (anchored) {
        if (relPosix === dirName || relPosix.startsWith(`${dirName}/`)) {
          return true;
        }
      } else if (relPosix === dirName || relPosix.startsWith(`${dirName}/`) || parts.includes(dirName)) {
        return true;
      }
      continue;
    }

    if (clean.includes("**/")) {
      const rx = wildcardToRegex(clean);
      if (rx.test(relPosix) || rx.test(baseName)) return true;
      continue;
    }

    const re = wildcardToRegex(clean);
    if (anchored) {
      if (re.test(relPosix) || (!clean.includes("*") && (relPosix === clean || relPosix.startsWith(`${clean}/`)))) {
        return true;
      }
    } else if (
      re.test(relPosix) ||
      (!clean.includes("/") && re.test(baseName)) ||
      (!clean.includes("*") && (relPosix === clean || relPosix.startsWith(`${clean}/`)))
    ) {
      return true;
    }
  }
  return false;
}

function collectContextFiles(dir: string, rules: string[], out: string[] = []): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full).replace(/\\/g, "/");
    if (isIgnoredByDockerignore(rel, rules)) {
      continue;
    }
    if (entry.isDirectory()) {
      collectContextFiles(full, rules, out);
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

async function auditDockerContextAndFiles() {
  console.log("=== 1. DOCKER BUILD CONTEXT & SECRET AUDIT ===");
  const dockerIgnoreRaw = fs.readFileSync(path.join(ROOT, ".dockerignore"), "utf8");
  const rules = parseDockerIgnore(dockerIgnoreRaw);
  const includedFiles = collectContextFiles(ROOT, rules);

  const dangerousPatterns = [
    /(^|\/)\.env/i,
    /\.pem$/i,
    /\.key$/i,
    /\.p12$/i,
    /\.pfx$/i,
    /\.log$/i,
    /\.mp4$/i,
    /\.mov$/i,
    /(^|\/)\.git(\/|$)/i,
    /(^|\/)\.vercel(\/|$)/i,
    /(^|\/)\.next(\/|$)/i,
    /(^|\/)node_modules(\/|$)/i,
    /service-account/i,
    /credentials/i,
  ];

  const violations = includedFiles.filter((f) => dangerousPatterns.some((rx) => rx.test(f)));
  assert.equal(
    violations.length,
    0,
    `Sensitive or excluded files leaked into Docker context: ${violations.join(", ")}`
  );

  const requiredFiles = [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "worker/Dockerfile",
    "worker/server.mjs",
    "config/voices.ts",
    "lib/supabase/admin.ts",
    "lib/supabase/env.ts",
    "lib/create-short/pipeline.ts",
    "lib/audio/mixer.ts",
    "lib/render/compositor.ts",
    "lib/render/orchestrator.ts",
    "lib/render/r2-storage.ts",
    "lib/voice/kokoro.ts",
    "lib/voice/edge-tts.ts",
    "assets/fonts/Montserrat-Black.ttf",
    "public/audio/music/epic-horizon-pulse.mp3",
    "public/audio/sfx/whoosh.wav",
  ];
  for (const req of requiredFiles) {
    assert.ok(includedFiles.includes(req), `Required worker file missing from Docker context: ${req}`);
  }

  // Ensure zero files under worker runtime directories were accidentally ignored
  const runtimeDirs = ["worker/", "lib/", "config/", "types/", "assets/fonts/", "public/audio/"];
  const walkAll = (dir: string, acc: string[] = []): string[] => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      const rel = path.relative(ROOT, full).replace(/\\/g, "/");
      if (e.isDirectory()) {
        if (["node_modules", ".git", ".next"].includes(e.name)) continue;
        walkAll(full, acc);
      } else if (runtimeDirs.some((prefix) => rel.startsWith(prefix))) {
        acc.push(rel);
      }
    }
    return acc;
  };
  const allRuntimeFiles = walkAll(ROOT);
  const droppedRuntime = allRuntimeFiles.filter((f) => !includedFiles.includes(f));
  assert.equal(
    droppedRuntime.length,
    0,
    `Worker runtime files accidentally excluded by .dockerignore: ${droppedRuntime.join(", ")}`
  );

  console.log(
    `PASS Docker context clean: ${includedFiles.length} safe files included (${allRuntimeFiles.length} worker runtime files 100% preserved); 0 .env/secrets/node_modules/.git/.next/.mp4 present.`
  );
}

function auditDockerfileAndCloudRun() {
  console.log("\n=== 2. DOCKERFILE, CLOUDRUN.YAML & LOCKFILE SECURITY AUDIT ===");
  const dockerfile = fs.readFileSync(path.join(ROOT, "worker", "Dockerfile"), "utf8");
  const cloudrun = fs.readFileSync(path.join(ROOT, "worker", "cloudrun.yaml"), "utf8");
  const serverMjs = fs.readFileSync(path.join(ROOT, "worker", "server.mjs"), "utf8");
  const lockRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8")) as {
    packages?: Record<string, { version?: string }>;
  };

  assert.match(dockerfile, /ONNXRUNTIME_NODE_INSTALL_CUDA=skip\s+npm ci --omit=dev/);
  assert.match(dockerfile, /HF_HOME=\/tmp\/hf-cache/);
  assert.match(dockerfile, /chown -R node:node \/app \/tmp\/hf-cache/);
  assert.match(dockerfile, /python3-venv/);
  assert.match(dockerfile, /edge-tts/);
  assert.match(dockerfile, /ffmpeg/);
  assert.match(dockerfile, /USER node/);
  assert.match(dockerfile, /COPY public\/audio \.\/public\/audio/);
  assert.match(dockerfile, /COPY assets\/fonts \.\/assets\/fonts/);
  assert.match(dockerfile, /MAX_CONCURRENT_RENDERS=2/);
  assert.match(dockerfile, /MAX_LOCAL_RENDER_CONCURRENCY=2/);

  assert.match(cloudrun, /run\.googleapis\.com\/ingress:\s*all/);
  assert.match(cloudrun, /run\.googleapis\.com\/cpu-throttling:\s*"false"/);
  assert.match(cloudrun, /name:\s*MAX_LOCAL_RENDER_CONCURRENCY/);

  const requiredSecretRefs = [
    ["SUPABASE_SERVICE_ROLE_KEY", "shortsuite-supabase-service-role-key"],
    ["CLOUD_RUN_API_SECRET", "shortsuite-cloud-run-api-secret"],
    ["R2_ACCOUNT_ID", "shortsuite-r2-account-id"],
    ["R2_ACCESS_KEY_ID", "shortsuite-r2-access-key-id"],
    ["R2_SECRET_ACCESS_KEY", "shortsuite-r2-secret-access-key"],
    ["GEMINI_API_KEY", "shortsuite-gemini-api-key"],
    ["GROQ_API_KEY", "shortsuite-groq-api-key"],
    ["PIXABAY_API_KEY", "shortsuite-pixabay-api-key"],
    ["UNSPLASH_ACCESS_KEY", "shortsuite-unsplash-access-key"],
  ] as const;

  for (const [envName, secretName] of requiredSecretRefs) {
    assert.ok(
      cloudrun.includes(`name: ${envName}`) && cloudrun.includes(`name: ${secretName}`),
      `Secret ${envName} must reference Google Secret Manager secret ${secretName}`
    );
  }
  assert.ok(cloudrun.includes("NEXT_PUBLIC_SUPABASE_ANON_KEY"), "Missing NEXT_PUBLIC_SUPABASE_ANON_KEY");
  assert.ok(cloudrun.includes("NEXT_PUBLIC_SUPABASE_URL"), "Missing NEXT_PUBLIC_SUPABASE_URL");
  assert.ok(
    !/AIza|gsk_|eyJhbGciOiJIUzI1NiIs/.test(dockerfile + cloudrun),
    "Hardcoded credential detected in worker deployment config!"
  );

  // Verify worker /produce and /render both verify Supabase row ownership
  assert.match(serverMjs, /produce_ownership_mismatch/);
  assert.match(serverMjs, /render_ownership_mismatch/);

  // Verify patched tar version in lockfile (>=8.0.2) and zero vulnerable nested sharp@0.34.x
  const tarPkg = lockRaw.packages?.["node_modules/tar"]?.version || "0.0.0";
  const [maj, min, pat] = tarPkg.split(".").map(Number);
  assert.ok(
    (maj ?? 0) > 8 || ((maj ?? 0) === 8 && ((min ?? 0) > 0 || (pat ?? 0) >= 2)),
    `Expected patched tar >=8.0.2 in package-lock.json, found ${tarPkg}`
  );
  const nestedSharp = lockRaw.packages?.["node_modules/@huggingface/transformers/node_modules/sharp"];
  assert.equal(nestedSharp, undefined, "Expected deduplicated sharp@0.35.6 rather than nested sharp@0.34.x");
  const rootSharp = lockRaw.packages?.["node_modules/sharp"]?.version || "0.0.0";
  assert.ok(rootSharp.startsWith("0.35.6"), `Expected patched root sharp@0.35.6, found ${rootSharp}`);

  console.log(
    `PASS worker/Dockerfile, worker/cloudrun.yaml, ownership guards & lockfile passed (tar=${tarPkg}, sharp=${rootSharp}, cpu-throttling=false, Secret Manager=9/9).`
  );
}

async function auditWorkerAuthAndHealthBoundaries() {
  console.log("\n=== 3. WORKER AUTHENTICATION & /health PRIVACY AUDIT ===");
  const port = "18092";
  const secret = "security-audit-secret-value-9876543210";
  const wrongSameLen = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
  assert.equal(wrongSameLen.length, secret.length);

  const proc = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["--yes", "tsx", "worker/server.mjs"],
    {
      env: { ...process.env, PORT: port, CLOUD_RUN_API_SECRET: secret },
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    }
  );

  try {
    let booted = false;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.status === 200 || res.status === 503) {
          const body = (await res.json()) as Record<string, unknown>;
          // Unauthenticated /health MUST NOT expose sensitive details
          assert.deepEqual(
            Object.keys(body),
            ["status"],
            `Unauthenticated /health leaked extra keys: ${Object.keys(body).join(", ")}`
          );
          booted = true;
          break;
        }
      } catch {
        // Wait for startup
      }
    }
    assert.ok(booted, "Worker failed booting for security test");

    // Authenticated /health returns capability checks safely
    const authHealth = await fetch(`http://127.0.0.1:${port}/health`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const authBody = (await authHealth.json()) as Record<string, unknown>;
    assert.equal(typeof authBody.ffmpegAvailable, "boolean");
    assert.equal(typeof authBody.supabaseAdminConfigured, "boolean");
    assert.equal(typeof authBody.r2Configured, "boolean");

    // Protected endpoints MUST fail 401 when missing or mismatched (timing-safe)
    for (const endpoint of ["/synthesize", "/produce", "/render"]) {
      const noAuth = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const badShort = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer bad" },
        body: "{}",
      });
      const badSameLen = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${wrongSameLen}` },
        body: "{}",
      });
      assert.equal(noAuth.status, 401, `${endpoint} accepted unauthenticated call`);
      assert.equal(badShort.status, 401, `${endpoint} accepted short bad Bearer`);
      assert.equal(badSameLen.status, 401, `${endpoint} accepted wrong same-length Bearer`);
    }

    // Invalid UUID rejection when authenticated
    const badProd = await fetch(`http://127.0.0.1:${port}/produce`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ jobId: "not-a-uuid", userId: "x", videoId: "y" }),
    });
    const badRend = await fetch(`http://127.0.0.1:${port}/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ renderId: "bad", renderJobId: "bad", userId: "bad", videoId: "bad", packageId: "bad" }),
    });
    assert.equal(badProd.status, 400);
    assert.equal(badRend.status, 400);

    console.log("PASS Worker constant-time auth (401 fail-closed), UUID checks (400), & minimal public /health.");
  } finally {
    if (process.platform === "win32" && proc.pid) {
      spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      proc.kill("SIGTERM");
    }
  }
}

async function main() {
  await auditDockerContextAndFiles();
  auditDockerfileAndCloudRun();
  await auditWorkerAuthAndHealthBoundaries();
  console.log("\nALL SECURITY PRE-DEPLOYMENT CHECKS PASSED.");
  process.exit(0);
}

main().catch((err) => {
  console.error("SECURITY PREDEPLOY FAILED:", err);
  process.exit(1);
});
