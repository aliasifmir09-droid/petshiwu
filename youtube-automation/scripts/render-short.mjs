#!/usr/bin/env node
/**
 * Render a clean <=15s Petshiwu Short.
 *
 * Usage:
 *   node scripts/render-short.mjs --topic blueberries
 *
 * Requires assets/channel-bed.wav|mp3 (same music for every Short).
 * Drop the real channel music file at assets/channel-bed.mp3 to match existing Shorts.
 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAllAudioUrls } from 'google-tts-api';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'out');
const assets = resolve(root, 'assets');
mkdirSync(outDir, { recursive: true });
mkdirSync(assets, { recursive: true });

const TOPICS = {
  blueberries: {
    title: 'Can dogs eat blueberries? A few are fine',
    badge: 'SAFE?',
    hook: 'Can dogs eat blueberries?',
    answer: 'YES',
    support: 'A few are fine',
    tip: 'Treat only — not a meal',
    voice:
      'Can dogs eat blueberries? Yes. A few are fine, packed with antioxidants. Skip if they have kidney issues. Keep it as a treat, not a meal.',
    description:
      'Blueberries can be a healthy treat for dogs in small amounts. Keep it as a treat, not a meal. Not veterinary advice — ask your vet if unsure.\n\nPetshiwu — petshiwu.com\n#shorts #dogs #petcare #petshiwu',
    tags: 'dogs,blueberries,petcare,petshiwu,shorts',
    dogImage: resolve(assets, 'dog.jpg'),
    foodImage: resolve(assets, 'berries.jpg'),
  },
};

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}

const topicKey = arg('topic', 'blueberries');
const topic = TOPICS[topicKey];
if (!topic) {
  console.error('Unknown topic. Available:', Object.keys(TOPICS).join(', '));
  process.exit(1);
}

const bed =
  [resolve(assets, 'channel-bed.mp3'), resolve(assets, 'channel-bed.wav')].find((p) =>
    existsSync(p)
  ) || null;
if (!bed) {
  console.error('Missing assets/channel-bed.mp3 (or .wav). Place the channel music there.');
  process.exit(1);
}
if (!existsSync(topic.dogImage) || !existsSync(topic.foodImage)) {
  console.error('Missing topic images in assets/');
  process.exit(1);
}

const font = '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf';
const voPath = resolve(outDir, `${topicKey}-vo.mp3`);
const mixPath = resolve(outDir, `${topicKey}-mix.wav`);
const mp4Path = resolve(outDir, `${topicKey}-short.mp4`);

const urls = getAllAudioUrls(topic.voice, { lang: 'en', slow: false });
const parts = [];
urls.forEach((u, i) => {
  const p = resolve(outDir, `${topicKey}-vo-${i}.mp3`);
  execSync(`curl -sL -A 'Mozilla/5.0' -o '${p}' '${u.url.replace(/'/g, `'\\''`)}'`);
  parts.push(p);
});
writeFileSync(resolve(outDir, `${topicKey}-vo.txt`), parts.map((p) => `file '${p}'`).join('\n'));
execSync(
  `ffmpeg -y -f concat -safe 0 -i '${resolve(outDir, `${topicKey}-vo.txt`)}' -c copy '${voPath}'`,
  { stdio: 'inherit' }
);

execSync(
  `ffmpeg -y -i '${voPath}' -i '${bed}' -filter_complex "[0:a]aformat=sample_rates=44100:channel_layouts=mono,apad=whole_dur=15,volume=1.3[vo];[1:a]aformat=sample_rates=44100:channel_layouts=mono,atrim=0:15,volume=0.25[bed];[vo][bed]amix=inputs=2:duration=longest:dropout_transition=0,atrim=0:15,afade=t=out:st=14:d=0.9[a]" -map "[a]" '${mixPath}'`,
  { stdio: 'inherit' }
);

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
const filter = `
[0:v]scale=1400:2488:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,zoompan=z='1.08+0.0008*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=450:s=1080x1920:fps=30[v0];
[1:v]scale=1400:2488:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,zoompan=z='1.05+0.0007*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=450:s=1080x1920:fps=30[v1];
[v0][v1]xfade=transition=fade:duration=0.7:offset=7.5,trim=duration=15,setpts=PTS-STARTPTS,setsar=1,eq=saturation=1.18:contrast=1.06:brightness=0.02,drawbox=x=60:y=70:w=960:h=210:color=black@0.45:t=fill,drawbox=x=60:y=1550:w=960:h=280:color=black@0.45:t=fill,drawtext=fontfile=${font}:text='${esc(topic.badge)}':fontsize=70:fontcolor=0x7CFF6B:borderw=4:bordercolor=black:x=(w-text_w)/2:y=90:enable='lt(t,5)',drawtext=fontfile=${font}:text='${esc(topic.hook)}':fontsize=48:fontcolor=white:borderw=4:bordercolor=black:x=(w-text_w)/2:y=175:enable='lt(t,5)',drawtext=fontfile=${font}:text='${esc(topic.answer)}':fontsize=140:fontcolor=0x7CFF6B:borderw=6:bordercolor=black:x=(w-text_w)/2:y=820:enable='between(t,5,10)',drawtext=fontfile=${font}:text='${esc(topic.support)}':fontsize=60:fontcolor=white:borderw=4:bordercolor=black:x=(w-text_w)/2:y=980:enable='between(t,5,10)',drawtext=fontfile=${font}:text='${esc(topic.tip)}':fontsize=46:fontcolor=white:borderw=4:bordercolor=black:x=(w-text_w)/2:y=1600:enable='gte(t,10)',drawtext=fontfile=${font}:text='petshiwu.com':fontsize=44:fontcolor=0xFFD36A:borderw=3:bordercolor=black:x=(w-text_w)/2:y=1705:enable='gte(t,10)'[v]
`.replace(/\n/g, '');

execSync(
  `ffmpeg -y -loop 1 -t 15 -i '${topic.dogImage}' -loop 1 -t 15 -i '${topic.foodImage}' -i '${mixPath}' -filter_complex "${filter}" -map "[v]" -map 2:a -t 15 -r 30 -c:v libx264 -pix_fmt yuv420p -preset fast -crf 18 -c:a aac -b:a 192k '${mp4Path}'`,
  { stdio: 'inherit' }
);

writeFileSync(
  resolve(outDir, `${topicKey}-meta.json`),
  JSON.stringify(
    { title: topic.title, description: topic.description, tags: topic.tags, file: mp4Path },
    null,
    2
  )
);
console.log(JSON.stringify({ ok: true, file: mp4Path, title: topic.title }, null, 2));
