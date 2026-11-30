#!/usr/bin/env node
// After the website build: a page file per case, so GitHub Pages answers /play/<case> and /dev/strip
// itself (any other address gets 404.html, the same app). Also sends old links (/?v=<version>) to /classic/.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
let html = readFileSync('build/index.html', 'utf8');
for (const dir of ['play', 'dev']) mkdirSync(`build/${dir}`, { recursive: true });
const ids = readdirSync('src/lib/game/cues').flatMap((f) => [...readFileSync(`src/lib/game/cues/${f}`, 'utf8').matchAll(/^\s*id: '([a-z-]+)',/gm)].map((m) => m[1]));
if (ids.length !== 13) throw new Error(`expected 13 cases, found ${ids.length}`);
for (const p of [...ids.map((id) => `play/${id}`), 'dev/strip', '404']) writeFileSync(`build/${p}.html`, html);
html = html.replace('<head>', `<head><script>{const v=new URLSearchParams(location.search).get('v');if(v)location.replace('classic/?v='+encodeURIComponent(v))}</script>`);
writeFileSync('build/index.html', html);
console.log(`website pages: ${ids.length} cases`);
