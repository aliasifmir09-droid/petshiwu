#!/usr/bin/env node
/**
 * Publish Asif LinkedIn daily: 3 text (word) posts by default.
 * Optional videos (music only, NEVER voiceover / TTS) if --videos > 0.
 */
import { spawnSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { basename, dirname, join } from "path";
import { fileURLToPath } from "url";
import {
  loadLinkedInEnv,
  publishTextPost,
  publishVideoPost,
  whoami,
} from "./linkedin_client.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const POSTED = join(ROOT, "content/linkedin/posted.json");
const OUT = join(ROOT, "out/linkedin");

function arg(name, fallback = null) {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  return process.argv[i + 1] ?? true;
}

function loadPosted() {
  if (!existsSync(POSTED)) return { topicIds: [], posts: [] };
  return JSON.parse(readFileSync(POSTED, "utf8"));
}

function savePosted(data) {
  mkdirSync(dirname(POSTED), { recursive: true });
  writeFileSync(POSTED, JSON.stringify(data, null, 2) + "\n");
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", cwd: ROOT, ...opts });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")}\n${r.stderr || r.stdout}`);
  }
  return r.stdout;
}

/**
 * Stagger via wait-wallclock.sh (real epoch deadline).
 * Node setTimeout freezes across cloud VM sleep and can strand mid-stagger.
 */
function waitWallClock(ms, label = "stagger") {
  const deadlineSec = Math.floor((Date.now() + ms) / 1000);
  console.log(
    JSON.stringify({
      phase: "wait",
      label,
      leftSec: Math.ceil(ms / 1000),
      until: new Date(deadlineSec * 1000).toISOString(),
      via: "wait-wallclock.sh",
    }),
  );
  const r = spawnSync(
    "bash",
    ["scripts/wait-wallclock.sh", String(deadlineSec), `li ${label}`, "60"],
    {
      cwd: ROOT,
      env: { ...process.env, LOG: join("/opt/cursor/artifacts", "linkedin-loop.log") },
      stdio: "inherit",
    },
  );
  if (r.status !== 0 && r.status !== null) {
    throw new Error(`wait-wallclock failed status=${r.status}`);
  }
}

async function main() {
  const videos = Math.max(0, Math.min(4, Number(arg("--videos", "0"))));
  const texts = Math.max(0, Number(arg("--texts", "3")));
  const python = arg("--python", "/tmp/ytvenv/bin/python");
  const staggerMin = Number(arg("--stagger-min", "120")); // default 2h between posts
  const dry = Boolean(arg("--dry-run", null));
  const envPath = arg("--env", join(ROOT, ".env.linkedin"));

  if (videos === 0 && texts === 0) {
    throw new Error("Nothing to publish: set --texts and/or --videos > 0");
  }

  mkdirSync(OUT, { recursive: true });

  console.log(JSON.stringify({ phase: "fetch", voiceover: false, musicOnly: true, videos, texts }));
  run(python, ["scripts/fetch_market_topics.py", "--limit", "14"]);
  run(python, [
    "scripts/generate_linkedin_posts.py",
    "--videos",
    String(videos),
    "--texts",
    String(texts),
  ]);

  const manifest = JSON.parse(
    readFileSync(join(ROOT, "content/linkedin/queue/manifest.json"), "utf8"),
  );
  if (manifest.voiceover !== false) {
    throw new Error("Refusing pack: voiceover must be false");
  }
  if (videos > 0 && manifest.musicOnly !== true) {
    throw new Error("Refusing pack: musicOnly must be true when publishing videos");
  }

  const { token, person } = loadLinkedInEnv(envPath);
  const me = await whoami(token);
  console.log(JSON.stringify({ who: me.name, sub: me.sub, person }));

  const posted = loadPosted();
  const results = [];

  for (const pack of manifest.packs) {
    if (pack.voiceover) throw new Error(`Pack ${pack.packId} has voiceover=true — blocked`);
    console.log(JSON.stringify({ phase: "publish", kind: pack.kind, title: pack.title.slice(0, 80) }));

    if (dry) {
      results.push({ dry: true, kind: pack.kind, title: pack.title });
      continue;
    }

    let res;
    if (pack.kind === "text") {
      res = await publishTextPost({ token, person, text: pack.caption });
    } else {
      const mp4 = join(OUT, `${pack.packId}.mp4`);
      // Render music-only reel (renderer never mixes TTS)
      run(python, [
        "scripts/render_linkedin_market.py",
        "--topic-json",
        pack.topicJson,
        "--out",
        mp4,
      ]);
      if (!existsSync(mp4)) throw new Error(`missing render ${mp4}`);
      res = await publishVideoPost({
        token,
        person,
        text: pack.caption,
        filePath: mp4,
        title: pack.title.slice(0, 120),
      });
      res.file = mp4;
    }

    posted.topicIds = posted.topicIds || [];
    if (!posted.topicIds.includes(pack.topicId)) posted.topicIds.push(pack.topicId);
    posted.posts = posted.posts || [];
    posted.posts.push({
      at: new Date().toISOString(),
      kind: pack.kind,
      topicId: pack.topicId,
      title: pack.title,
      ugcId: res.id,
      voiceover: false,
      musicOnly: pack.kind === "video",
    });
    savePosted(posted);
    results.push(res);
    console.log(JSON.stringify({ ok: true, ...res, title: pack.title.slice(0, 60) }));

    if (staggerMin > 0) {
      await waitWallClock(staggerMin * 60 * 1000, `linkedin stagger ${staggerMin}m`);
    }
  }

  const summary = {
    ok: true,
    voiceover: false,
    musicOnly: true,
    videos: results.filter((r) => r.type === "video" || r.kind === "video").length,
    texts: results.filter((r) => r.type === "text" || r.kind === "text").length,
    results,
  };
  writeFileSync(join(OUT, `daily-${Date.now()}.json`), JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
