#!/usr/bin/env node
// Deterministic exporter for pieces/<name>/index.html
//   frames:   Playwright calls window.renderFrame(i/fps) and saves the canvas as PNG
//   audio:    window.renderAudioWav() renders the score in an OfflineAudioContext
//   stems:    window.renderAudioStems() (optional) -> { music: b64wav, sfx: b64wav, ... }
//   mux:      ffmpeg -> renders/final.mp4
//   captions: TIMELINE.narration (optional) -> renders/narration.srt + renders/final-captions.mp4
//             (a preview for reading the script against the picture; the real voice-over is added outside)
//
// Frame size comes from TIMELINE.width / TIMELINE.height (defaults to 1080x1080).
//
// formats:  --format 1:1 renders one other format (the page reads ?format=); --formats 9:16,1:1,16:9 renders each
//            (frames-<w>x<h>/ and renders/final-<w>x<h>.mp4 for every format but the piece's main one)
// blur:     --blur 4 averages 4 sub-frames per frame (a 180-degree shutter) — styles on 1s only (STYLE.ones)
// music:    piece.json "music": { "file": "audio/track.wav", "mode": "replace|hybrid|sfx-only", "start": 0, "gain": 0, "scoreGain": 0, "sfxGain": 0, "duck": false, "fadeIn": 0, "fade": 0.5, "loop": false, "silenceDip": false }
//           - replace (default when file is set): user's track replaces synthesized music; score's sfx bus is mixed on top
//           - hybrid: user's track (BGM) + synthesized music stem (stem-score) + sfx stem, with separate gains & optional sidechain ducking
//           - sfx-only: no music/BGM; keeps only the score's sfx stem (ideal for minimal narrated explainers)
// voice:    piece.json "voice": { "file": "voice/voice.wav", "music": -14, "gain": 0 } — the voice-over (tools/voice.mjs)
//           over the score: the score at "music" dB, ducked a little more while the voice speaks, then -14 LUFS
//
// usage: node tools/export.mjs pieces/<name> [--from N] [--to N] [--workers 4] [--no-audio] [--no-mux] [--no-captions] [--only-audio] [--share] [--gpu] [--format F | --formats A,B] [--blur N]
import { createRequire } from 'node:module';
import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GPU_ARGS, gpuReport } from './gpu.mjs';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require('playwright'); } catch {
    const root = execSync('npm root -g').toString().trim();
    return require(path.join(root, 'playwright'));
  }
}
const { chromium } = loadPlaywright();

const USAGE = 'usage: node tools/export.mjs pieces/<name> [--from N] [--to N] [--workers 4] [--no-audio] [--no-mux] [--no-captions] [--only-audio] [--share] [--gpu] [--format F | --formats A,B] [--blur N]';
const argv = process.argv.slice(2);
if (!argv[0] || argv[0].startsWith('--')) { console.error(USAGE); process.exit(2); }
const ROOT = path.resolve(argv[0]);
const FRAMES = path.join(ROOT, 'frames');
const RENDERS = path.join(ROOT, 'renders');
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt; };
const flag = (name) => argv.includes('--' + name);

// --formats a,b,c: run this exporter once per format, then stop
if (opt('formats')) {
  const list = opt('formats').split(','), rest = argv.slice(1).filter((a, i, A) => a !== '--formats' && A[i - 1] !== '--formats');
  for (const f of list) {
    console.log(`\n=== format ${f}`);
    const r = spawnSync(process.execPath, [process.argv[1], argv[0], ...rest, '--format', f], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status || 1);
  }
  process.exit(0);
}
const workers = parseInt(opt('workers', '4'), 10);
const onlyAudio = flag('only-audio');
const FORMAT = opt('format', null), BLUR = Math.max(1, parseInt(opt('blur', '1'), 10));
const url = pathToFileURL(path.join(ROOT, 'index.html')).href + '?export=1' + (FORMAT ? `&format=${encodeURIComponent(FORMAT)}` : '');
const PIECE_JSON = fs.existsSync(path.join(ROOT, 'piece.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'piece.json'), 'utf8')) : {};

fs.mkdirSync(RENDERS, { recursive: true });
const BASE_ARGS = ['--autoplay-policy=no-user-gesture-required'];
// WebGL pieces (TIMELINE.gpu or --gpu) render on the real GPU (tools/gpu.mjs: ANGLE/D3D11 on Windows); without one Chromium falls back to software
let browser = await chromium.launch({ args: BASE_ARGS });

// read the frame size before sizing the real viewport
const probe = await browser.newPage();
await probe.goto(url);
await probe.waitForFunction(() => window.TIMELINE);
const meta = await probe.evaluate(() => {
  const T = window.TIMELINE;
  return { frames: T.frames, fps: T.fps, width: T.width || 1080, height: T.height || 1080, narration: T.narration || null, acts: T.acts || null, gpu: !!T.gpu, aspect: T.aspect || null };
});
await probe.close();
if (meta.gpu || flag('gpu')) {
  await browser.close();
  browser = await chromium.launch({ args: [...BASE_ARGS, ...GPU_ARGS] });
  const gp = await browser.newPage(); await gpuReport(gp); await gp.close();
}

const context = await browser.newContext({ viewport: { width: meta.width, height: meta.height }, deviceScaleFactor: 1 });
async function openPage() {
  const page = await context.newPage();
  page.on('pageerror', (e) => { console.error('PAGE ERROR:', e.message); process.exitCode = 1; });
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => typeof window.renderFrame === 'function' && window.TIMELINE);
  return page;
}

const first = await openPage();
const from = parseInt(opt('from', '0'), 10);
const to = Math.min(parseInt(opt('to', String(meta.frames - 1)), 10), meta.frames - 1);
console.log(`index.html: ${meta.width}x${meta.height}, ${meta.frames} frames @ ${meta.fps}fps (${(meta.frames / meta.fps).toFixed(4)}s)`);
// another format than the main one: its own frames folder and renders/<name>-<w>x<h>.mp4
const isMainFormat = !FORMAT || ((PIECE_JSON.formats || []).length
  ? FORMAT === PIECE_JSON.formats[0]
  : PIECE_JSON.format?.width === meta.width && PIECE_JSON.format?.height === meta.height);
const SUFFIX = isMainFormat ? '' : `-${meta.width}x${meta.height}`;   // the main format keeps final.mp4
const FR = SUFFIX ? FRAMES + SUFFIX : FRAMES;
fs.mkdirSync(FR, { recursive: true });
// a piece that got shorter leaves its old tail frames behind, and ffmpeg's image sequence would join them on: remove them
for (const n of fs.readdirSync(FR)) { const m = /^f(\d+)\.png$/.exec(n); if (m && Number(m[1]) >= meta.frames) fs.unlinkSync(path.join(FR, n)); }
if (BLUR > 1 && !(await first.evaluate(() => typeof STYLE === 'object' && STYLE.ones))) console.warn(`warning: --blur ${BLUR} does nothing for a style on 2s (STYLE.ones is false): every sub-frame is the same drawing`);
if (BLUR > 1 && (meta.gpu || flag('gpu'))) console.warn(`warning: --blur ${BLUR} is skipped for WebGL canvases (no 2D getImageData access)`);

if (!onlyAudio) {
  const pages = [first];
  for (let i = 1; i < workers; i++) pages.push(await openPage());
  const queue = []; for (let i = from; i <= to; i++) queue.push(i);
  const t0 = Date.now(); let done = 0;
  await Promise.all(pages.map(async (page) => {
    while (queue.length) {
      const i = queue.shift();
      const b64 = await page.evaluate(([fi, n]) => {
        const cv = document.getElementById('c'), fps = window.TIMELINE.fps;
        const g = n > 1 ? cv.getContext('2d') : null;
        if (!g) { window.renderFrame(fi / fps); return cv.toDataURL('image/png').split(',')[1]; }
        // motion blur: n sub-frames across half the frame interval (a 180-degree shutter), averaged
        const acc = new Float32Array(cv.width * cv.height * 4);
        for (let j = 0; j < n; j++) { window.renderFrame((fi + (j / n) * 0.5) / fps, cv, true); const d = g.getImageData(0, 0, cv.width, cv.height).data; for (let k = 0; k < d.length; k++) acc[k] += d[k]; }
        const out = g.createImageData(cv.width, cv.height); for (let k = 0; k < acc.length; k++) out.data[k] = Math.round(acc[k] / n);
        g.putImageData(out, 0, 0); return cv.toDataURL('image/png').split(',')[1];
      }, [i, BLUR]);
      fs.writeFileSync(path.join(FR, `f${String(i).padStart(4, '0')}.png`), Buffer.from(b64, 'base64'));
      if (++done % 24 === 0) console.log(`  ${done}/${to - from + 1} frames  ${((Date.now() - t0) / done).toFixed(0)}ms/frame`);
    }
  }));
  console.log(`frames ${from}..${to} written in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

const wavPath = path.join(RENDERS, 'audio.wav');
if (!flag('no-audio')) {
  let t0 = Date.now();
  const b64 = await first.evaluate(async () => await window.renderAudioWav());
  fs.writeFileSync(wavPath, Buffer.from(b64, 'base64'));
  console.log(`audio.wav written (${(fs.statSync(wavPath).size / 1e6).toFixed(2)} MB) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  t0 = Date.now();
  const stems = await first.evaluate(async () => (typeof window.renderAudioStems === 'function' ? await window.renderAudioStems() : null));
  if (stems) {
    for (const [name, data] of Object.entries(stems)) fs.writeFileSync(path.join(RENDERS, `stem-${name}.wav`), Buffer.from(data, 'base64'));
    console.log(`stems written: ${Object.keys(stems).map((n) => `stem-${n}.wav`).join(', ')} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  // music modes: 'score' (default, no music obj), 'replace' (BGM replaces stem-music), 'hybrid' (BGM + stem-music + stem-sfx), 'sfx-only' (stem-sfx only)
  const M = PIECE_JSON.music;
  if (M && typeof M === 'object') {
    const mode = M.mode || (M.file ? 'replace' : 'score');
    const dur = meta.frames / meta.fps;
    const sfx = path.join(RENDERS, 'stem-sfx.wav'), scoreMusic = path.join(RENDERS, 'stem-score.wav'), stemMusic = path.join(RENDERS, 'stem-music.wav');
    if (fs.existsSync(stemMusic)) fs.copyFileSync(stemMusic, scoreMusic);
    if (mode === 'sfx-only') {
      if (!fs.existsSync(sfx)) { console.error('sfx-only mode requires stem-sfx.wav'); process.exit(1); }
      const sfxGain = M.sfxGain ?? M.gain ?? 0;
      const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', sfx,
        '-af', `aresample=48000,aformat=channel_layouts=stereo,volume=${sfxGain}dB,loudnorm=I=-14:TP=-1.5:LRA=11`, '-ar', '48000', '-t', String(dur), wavPath], { stdio: 'inherit' });
      if (r.status !== 0) { console.error('sfx-only mix failed'); process.exit(1); }
      // write silent stem-music.wav so review.mjs sees zero music bus
      spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${dur}`, stemMusic], { stdio: 'inherit' });
      console.log(`music: sfx-only (${dur.toFixed(2)}s, loudness -14 LUFS) -> audio.wav`);
    } else if (M.file && (mode === 'replace' || mode === 'hybrid')) {
      const track = path.resolve(ROOT, M.file), fadeIn = M.fadeIn ?? 0, fade = M.fade ?? 0.5, start = M.start ?? 0;
      if (!fs.existsSync(track)) { console.error('music file not found:', track); process.exit(1); }
      const bgmGain = M.gain ?? (mode === 'hybrid' ? -6 : 0), scoreGain = M.scoreGain ?? 0, sfxGain = M.sfxGain ?? 0;
      // prepare BGM stem (handles optional looping for short tracks, start offset, fades, and optional silence-act dips)
      const stemBgm = path.join(RENDERS, 'stem-bgm.wav');
      const trackProbe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', track], { encoding: 'utf8' });
      const trackDur = Number((trackProbe.stdout || '').trim()) || 0;
      const needLoop = !!M.loop && trackDur > 0 && (trackDur - start) < dur - 0.05;
      const bgmInputs = needLoop && start <= 0 ? ['-stream_loop', '-1', '-i', track] : ['-ss', String(start), '-i', track];
      const filters = ['aresample=48000', 'aformat=channel_layouts=stereo'];
      if (needLoop && start > 0) {
        const segSamples = Math.max(4800, Math.round((trackDur - start) * 48000));
        filters.push(`aloop=loop=-1:size=${segSamples}`);
      }
      filters.push(`atrim=0:${dur}`, 'asetpts=PTS-STARTPTS', `volume=${bgmGain}dB`);
      if (fadeIn > 0) filters.push(`afade=t=in:st=0:d=${fadeIn}`);
      if (fade > 0) filters.push(`afade=t=out:st=${Math.max(0, dur - fade)}:d=${fade}`);
      if (M.silenceDip != null && M.silenceDip !== false && Array.isArray(meta.acts)) {
        const dipDb = typeof M.silenceDip === 'number' ? M.silenceDip : -36;
        const dipAmp = (10 ** (dipDb / 20)).toFixed(6), ramp = 0.12;
        const silenceActs = meta.acts.filter((a) => a.role === 'silence' && a.t1 > a.t0);
        if (silenceActs.length) {
          let expr = '1';
          for (const a of silenceActs) {
            const t0 = a.t0.toFixed(3), t1 = a.t1.toFixed(3), t0r = Math.min(a.t1, a.t0 + ramp).toFixed(3), t1r = Math.max(a.t0, a.t1 - ramp).toFixed(3);
            expr = `if(between(t,${t0},${t1}),if(lt(t,${t0r}),1-(1-${dipAmp})*(t-${t0})/${ramp},if(gt(t,${t1r}),${dipAmp}+(1-${dipAmp})*(t-${t1r})/${ramp},${dipAmp})),${expr})`;
          }
          filters.push(`volume=eval=frame:volume='${expr}'`);
        }
      }
      let r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...bgmInputs, '-af', filters.join(','), '-ar', '48000', '-t', String(dur), stemBgm], { stdio: 'inherit' });
      if (r.status !== 0) { console.error('bgm prepare failed'); process.exit(1); }

      const hasScore = mode === 'hybrid' && fs.existsSync(scoreMusic);
      const hasSfx = fs.existsSync(sfx);
      // build stem-music.wav (BGM alone in replace; BGM + procedural score in hybrid, with optional sidechain duck)
      if (hasScore) {
        const dk = typeof M.duck === 'object' && M.duck ? M.duck : {};
        const useDuck = !!M.duck;
        const gMusic = useDuck
          ? `[0:a]aresample=48000,aformat=channel_layouts=stereo,apad=pad_dur=0.5[bgm];[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${scoreGain}dB,apad=pad_dur=0.5,asplit=2[sc][sck];` +
            `[bgm][sck]sidechaincompress=threshold=${dk.threshold ?? 0.025}:ratio=${dk.ratio ?? 3.5}:attack=${dk.attack ?? 20}:release=${dk.release ?? 300}[bgmd];` +
            `[bgmd][sc]amix=inputs=2:normalize=0:duration=first,atrim=0:${dur},asetpts=PTS-STARTPTS[m]`
          : `[0:a]aresample=48000,aformat=channel_layouts=stereo,apad=pad_dur=0.5[bgm];[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${scoreGain}dB,apad=pad_dur=0.5[sc];` +
            `[bgm][sc]amix=inputs=2:normalize=0:duration=first,atrim=0:${dur},asetpts=PTS-STARTPTS[m]`;
        r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', stemBgm, '-i', scoreMusic, '-filter_complex', gMusic, '-map', '[m]', '-ar', '48000', '-t', String(dur), stemMusic], { stdio: 'inherit' });
        if (r.status !== 0) { console.error('hybrid music bus failed'); process.exit(1); }
      } else {
        fs.copyFileSync(stemBgm, stemMusic);
      }
      const mixArgs = ['-i', stemMusic, ...(hasSfx ? ['-i', sfx] : [])];
      const mixGraph = hasSfx
        ? `[0:a]aresample=48000,aformat=channel_layouts=stereo,apad=pad_dur=0.5[m];[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${sfxGain}dB,apad=pad_dur=0.5[s];[m][s]amix=inputs=2:normalize=0:duration=first,atrim=0:${dur},asetpts=PTS-STARTPTS,loudnorm=I=-14:TP=-1.5:LRA=11[o]`
        : `[0:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11[o]`;
      r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...mixArgs, '-filter_complex', mixGraph, '-map', '[o]', '-ar', '48000', '-t', String(dur), wavPath], { stdio: 'inherit' });
      if (r.status !== 0) { console.error('music mix failed'); process.exit(1); }
      console.log(`music (${mode}): ${path.basename(track)} from ${start}s${needLoop ? ' (looped)' : ''}, ${dur.toFixed(2)}s${hasScore ? ' + stem-score' : ''}${hasSfx ? ' + stem-sfx' : ''}, loudness -14 LUFS -> audio.wav`);
    }
  }
  // the voice-over on top of whatever the score (or the track) became
  const V = PIECE_JSON.voice;
  if (V && V.file) {
    const vo = path.resolve(ROOT, V.file), dur = meta.frames / meta.fps, mixIn = path.join(RENDERS, 'audio-score.wav');
    if (!fs.existsSync(vo)) { console.error('voice file not found:', vo, '(run tools/voice.mjs)'); process.exit(1); }
    fs.copyFileSync(wavPath, mixIn);
    const graph = `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${V.gain ?? 0}dB,apad=pad_dur=0.5,asplit=2[v][k];` +
      `[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=${V.music ?? -14}dB,apad=pad_dur=0.5[s];` +
      `[s][k]sidechaincompress=threshold=0.02:ratio=4:attack=30:release=400[d];` +
      `[d][v]amix=inputs=2:normalize=0:duration=first,atrim=0:${dur},asetpts=PTS-STARTPTS,loudnorm=I=-14:TP=-1.5:LRA=11[o]`;
    let r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', mixIn, '-i', vo, '-filter_complex', graph, '-map', '[o]', '-ar', '48000', '-t', String(dur), wavPath], { stdio: 'inherit' });
    if (r.status !== 0) { console.error('voice mix failed'); process.exit(1); }
    r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', vo, '-af', 'apad', '-ar', '48000', '-ac', '2', '-t', String(dur), path.join(RENDERS, 'stem-voice.wav')], { stdio: 'inherit' });
    console.log(`voice: ${path.basename(vo)} over the score at ${V.music ?? -14} dB (ducked under the voice), loudness -14 LUFS -> audio.wav (the score alone: audio-score.wav)`);
  }
}
await browser.close();

function burnCaptions(videoFile) {
  if (!meta.narration || !meta.narration.length || flag('no-captions')) return;
  const ts = (s) => { const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  const srt = meta.narration.map((n, i) => `${i + 1}\n${ts(n.t0)} --> ${ts(n.t1)}\n${n.text}\n`).join('\n');
  fs.writeFileSync(path.join(RENDERS, 'narration.srt'), srt);
  const hasSubtitles = /\bsubtitles\b/.test(spawnSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout || '');
  if (!hasSubtitles) { console.warn('warning: ffmpeg lacks the "subtitles" (libass) filter — wrote narration.srt, skipping caption burn-in'); return; }
  // libass scales subtitle units to PlayResY=288, so margins/sizes are in 288ths of the frame height
  const unit = meta.height / 288, vertical = meta.height > meta.width;
  const marginV = Math.round((vertical ? 470 : 70) / unit), fontSize = Math.round((vertical ? 64 : 46) / unit);
  const style = `Fontname=${process.platform === 'win32' ? 'Consolas' : process.platform === 'darwin' ? 'Menlo' : 'DejaVu Sans Mono'},Fontsize=${fontSize},PrimaryColour=&H00FFFFFF,BackColour=&H99000000,BorderStyle=3,Outline=6,Shadow=0,Alignment=2,MarginV=${marginV}`;
  const capOut = `final-captions${SUFFIX}.mp4`;
  const r2 = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', path.basename(videoFile),
    '-vf', `subtitles=narration.srt:force_style='${style}'`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'copy', capOut],
  { cwd: RENDERS, stdio: 'inherit' });
  if (r2.status !== 0) { console.error('caption burn failed'); process.exit(1); }
  console.log('wrote', path.join(RENDERS, capOut), '(narration preview)');
}

const full = from === 0 && to === meta.frames - 1;
const finalFile = path.join(RENDERS, opt('out', `final${SUFFIX}.mp4`));
if (!flag('no-mux') && !onlyAudio && full) {
  const args = ['-y', '-hide_banner', '-loglevel', 'error',
    '-framerate', String(meta.fps), '-i', path.join(FR, 'f%04d.png'),
    ...(fs.existsSync(wavPath) && !flag('no-audio') ? ['-i', wavPath, '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k'] : ['-map', '0:v:0']),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-r', String(meta.fps),
    '-frames:v', String(meta.frames), '-movflags', '+faststart', finalFile];
  const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (r.status !== 0) { console.error('ffmpeg failed'); process.exit(1); }
  console.log('wrote', finalFile);
  burnCaptions(finalFile);
}
// --only-audio: swap the new score into the existing master without re-rendering frames
if (onlyAudio && !flag('no-mux') && fs.existsSync(finalFile)) {
  const tmp = path.join(RENDERS, `final-remux${SUFFIX}.mp4`);
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', finalFile, '-i', wavPath,
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(meta.frames / meta.fps), '-movflags', '+faststart', tmp], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('remux failed'); process.exit(1); }
  fs.renameSync(tmp, finalFile);
  console.log('remuxed the new audio into', finalFile);
  burnCaptions(finalFile);
}
// --share: a smaller encode for sending to a phone (CRF 24)
if (flag('share') && fs.existsSync(finalFile)) {
  const out = path.join(RENDERS, `share${SUFFIX}.mp4`);
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', finalFile, '-c:v', 'libx264', '-crf', '24', '-preset', 'slow',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('share encode failed'); process.exit(1); }
  console.log('wrote', out);
}
