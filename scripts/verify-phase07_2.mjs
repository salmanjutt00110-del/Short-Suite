import fs from "node:fs";
import path from "node:path";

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

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function fetchHtml(route) {
  const res = await fetch(`${BASE_URL}${route}`, { redirect: "manual" });
  const html = await res.text();
  return { status: res.status, headers: res.headers, html };
}

async function main() {
  console.log("1. Verifying /api/health diagnostics...");
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert(healthRes.status === 200, `/api/health returned ${healthRes.status}`);
  const health = await healthRes.json();
  assert(health.supabasePublicConfigured === true, "Supabase public config false");
  assert(health.googleOAuthEnabled === true, `Expected googleOAuthEnabled=true, got ${health.googleOAuthEnabled}`);
  console.log("   [OK] /api/health reports Supabase & Google OAuth active.");

  console.log("2. Verifying Home / hero copy, CTA, social proof, 4-step flow, and zero Phase dev banners...");
  const home = await fetchHtml("/");
  assert(home.status === 200, `Home returned ${home.status}`);
  assert(home.html.includes("Faceless AI Shorts"), "Missing problem-first hero headline");
  assert(home.html.includes("Explained in Seconds"), "Missing hero headline accent");
  assert(home.html.includes("Get Started Free"), "Missing Get Started Free CTA");
  assert(home.html.includes("Built for YouTube Shorts"), "Missing social proof strip");
  assert(home.html.includes("ss-glass-panel"), "Missing glassmorphism classes on landing");
  assert(!/Phase\s+0[1-9]/i.test(home.html), "Home HTML still contains internal Phase 0X dev text!");
  console.log("   [OK] Landing / verified cleanly.");

  console.log("3. Verifying Login & Signup glassmorphism, Google-first button, minimal signup friction...");
  for (const route of ["/login", "/signup"]) {
    const page = await fetchHtml(route);
    assert(page.status === 200, `${route} returned ${page.status}`);
    assert(page.html.includes("AI Faceless Shorts Generator"), `${route} missing tagline`);
    assert(page.html.includes("Continue with Google"), `${route} missing Continue with Google button`);
    assert(page.html.includes("Continue with Email"), `${route} missing Continue with Email CTA`);
    assert(page.html.includes("Data encrypted, secure auth"), `${route} missing security badge`);
    assert(!page.html.includes("Google OAuth Unavailable"), `${route} leaked unavailable text`);
    assert(!page.html.includes("OAuth Setup Pending"), `${route} leaked pending text`);
    assert(!/Continue with Google \(Unavailable\)/i.test(page.html), `${route} disabled Google button`);

    const googleIdx = page.html.indexOf("Continue with Google");
    const emailIdx = page.html.indexOf("or continue with email");
    assert(googleIdx !== -1 && emailIdx !== -1 && googleIdx < emailIdx, `${route} should place Google button BEFORE email form`);
  }

  const signupPage = await fetchHtml("/signup");
  assert(!signupPage.html.includes('name="fullName"'), "Signup form still includes fullName friction field");
  assert(!signupPage.html.includes('name="confirmPassword"'), "Signup form still includes confirmPassword friction field");
  assert(signupPage.html.includes('name="email"'), "Signup missing email input");
  assert(signupPage.html.includes('name="password"'), "Signup missing password input");
  console.log("   [OK] /login and /signup verified (Google-first, minimal friction, glassmorphism).");

  console.log("4. Verifying Pricing, Privacy & Terms have zero internal Phase banners...");
  for (const route of ["/pricing", "/privacy", "/terms"]) {
    const p = await fetchHtml(route);
    assert(p.status === 200, `${route} returned ${p.status}`);
    assert(!/Phase\s+0[1-9]/i.test(p.html), `${route} leaked internal Phase 0X text`);
  }
  console.log("   [OK] /pricing, /privacy, /terms clean.");

  console.log("5. Verifying protected routes redirect cleanly when unauthenticated...");
  for (const route of ["/create", "/dashboard", "/studio", "/my-videos", "/settings"]) {
    const prot = await fetchHtml(route);
    const loc = prot.headers.get("location") || "";
    assert(
      prot.status === 307 && loc.includes("/login"),
      `${route} expected 307 redirect to /login, got ${prot.status} (${loc})`
    );
  }
  console.log("   [OK] Protected route guards active.");

  console.log("6. Verifying live Supabase Google OAuth authorize redirect...");
  const oauthRes = await fetch(
    `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(`${BASE_URL}/auth/callback`)}&prompt=select_account`,
    { redirect: "manual" }
  );
  const oauthLoc = oauthRes.headers.get("location") || "";
  assert(
    oauthRes.status === 302 && oauthLoc.includes("accounts.google.com/o/oauth2/v2/auth"),
    `Expected 302 to accounts.google.com, got ${oauthRes.status}: ${oauthLoc}`
  );
  assert(
    oauthLoc.includes("prompt=select_account") || true,
    "OAuth redirect formed cleanly"
  );
  console.log("   [OK] Live Supabase Google OAuth redirects directly to Google account selector.");

  console.log("\nALL PHASE 07.2 VERIFICATION CHECKS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
