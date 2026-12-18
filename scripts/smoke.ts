/**
 * Signed-out smoke test: boots the PRODUCTION build (next start) with
 * no DATABASE_URL — i.e. exactly what an anonymous visitor gets (demo
 * archive) — and asserts every public route responds correctly, plus
 * the audit's regression invariants (no "You were there" claims to
 * visitors, SEO endpoints intact).
 *
 * Run AFTER `next build`:   npm run smoke
 */

import { spawn } from "node:child_process";

const PORT = Number(process.env.SMOKE_PORT || 4123);
const BASE = `http://127.0.0.1:${PORT}`;

interface Check {
  path: string;
  /** Expected status (default 200). */
  status?: number;
  /** Substrings that MUST appear in the body. */
  contains?: string[];
  /** Substrings that MUST NOT appear (regression invariants). */
  absent?: string[];
}

// Demo-seed ids ship in lib/data.ts, so these routes exist with no DB.
const CHECKS: Check[] = [
  { path: "/", contains: ["Every show", "Concert Collect"], absent: ["You were there"] },
  { path: "/posters", contains: ["Poster Database"] },
  { path: "/shows", contains: ["Show Database"] },
  { path: "/artists", contains: ["Performers"] },
  { path: "/venues", contains: ["Venues"] },
  { path: "/poster-artists", contains: ["Poster Artists"] },
  { path: "/explore" },
  { path: "/about" },
  { path: "/search", contains: ["Search the archive"] },
  { path: "/search?q=rilo+kiley" },
  { path: "/trading", contains: ["Trading Post"] },
  { path: "/login" },
  // Audit bug 6: a visitor must never be told they attended a show.
  {
    path: "/shows/rilo-kiley-capitol-2025",
    contains: ["Rilo Kiley"],
    absent: ["You were there", "I was there</"],
  },
  // Personal pages render sign-in prompts, not errors, when signed out.
  { path: "/rewind", contains: ["Sign in"] },
  { path: "/contribute" },
  { path: "/wantlist" },
  { path: "/activity" },
  // SEO endpoints.
  { path: "/robots.txt", contains: ["Disallow: /admin", "Sitemap:"] },
  { path: "/sitemap.xml", contains: ["<urlset", "concertcollect.com"] },
  // Unknown records 404 (no redirect row, no DB).
  { path: "/shows/does-not-exist-xyz", status: 404 },
  { path: "/c/does-not-exist-xyz", status: 404 },
];

async function waitForServer(timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(BASE, { redirect: "manual" });
      if (res.status < 600) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("server did not come up in time");
}

async function main(): Promise<void> {
  const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      // Demo mode: what an anonymous visitor with no session sees.
      DATABASE_URL: "",
      AUTH_SECRET: "",
      NODE_ENV: "production",
    },
  });
  let serverLog = "";
  server.stdout?.on("data", (d) => (serverLog += d));
  server.stderr?.on("data", (d) => (serverLog += d));

  const failures: string[] = [];
  try {
    await waitForServer();
    for (const check of CHECKS) {
      const expected = check.status ?? 200;
      try {
        const res = await fetch(`${BASE}${check.path}`, {
          redirect: "follow",
          headers: { "User-Agent": "cc-smoke" },
        });
        const body = await res.text();
        if (res.status !== expected) {
          failures.push(`${check.path}: status ${res.status}, expected ${expected}`);
          continue;
        }
        for (const needle of check.contains ?? []) {
          if (!body.includes(needle)) {
            failures.push(`${check.path}: missing "${needle}"`);
          }
        }
        for (const needle of check.absent ?? []) {
          if (body.includes(needle)) {
            failures.push(`${check.path}: REGRESSION — contains "${needle}"`);
          }
        }
        console.log(`ok  ${res.status}  ${check.path}`);
      } catch (error) {
        failures.push(`${check.path}: fetch failed — ${String(error)}`);
      }
    }
  } finally {
    server.kill("SIGTERM");
  }

  if (failures.length > 0) {
    console.error(`\nSMOKE FAILURES (${failures.length}):`);
    for (const failure of failures) console.error(`  - ${failure}`);
    console.error("\n--- server log tail ---\n" + serverLog.slice(-2000));
    process.exit(1);
  }
  console.log(`\nAll ${CHECKS.length} signed-out route checks passed.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
