/**
 * The pictures and clips of the rail dispatcher 1.0 guide (docs/rail-dispatcher-1.0-how-it-works.md),
 * written to docs/images. With the app running and the data captured:
 *   node docs/handbook/capture/classic.mjs
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { openApp, wait } from './browser.mjs';

const root = new URL('..', import.meta.url).pathname.replaceAll('%20', ' ');
const OUT = `${root}../images`;
const read = (n) => fs.readFileSync(`${root}data/${n}`, 'utf8');
const board = read('classic-board.json');
const parts = JSON.parse(read('classic-parts.json'));
const bare = JSON.stringify({ ...JSON.parse(board), cnsim_probes: undefined });
const img = (n) => `${OUT}/${n}.png`;
const grow = (b, x, y = x) => ({ x0: b.x0 - x, y0: b.y0 - y, x1: b.x1 + x, y1: b.y1 + y });
// a station from its radar to its stop, train included (provider C and requester W)
const PROVIDER = { x0: 54, y0: -36, x1: 89, y1: -23 };
const REQUESTER = { x0: 47, y0: 139.5, x1: 82, y1: 152.5 };

const app = await openApp({ url: process.env.CNSIM_URL ?? 'http://localhost:3000' });
const closeUp = async (width, height, scale = 1.25, source = bare) => {
  await app.size(width, height, scale);
  await app.load(source, { panel: 'folded' });
  if (await app.js(`__cn.buttons('Hide').length`)) await app.click('Hide');
  await app.hideHint();
};
const frame = async (rect, pad) => {
  await app.view(rect, pad, 150);
  return app.js(`__cn.rect(${JSON.stringify(rect)}, ${pad})`);
};
const picture = async (name, rect, pad) => {
  const clip = await frame(rect, pad);
  await app.frames(5);
  await app.shot(img(name), clip);
};
/** A clip as an animated GIF, with the tick written on it. */
const gif = async (name, rect, pad, from, to, every, fps, width, height) => {
  await closeUp(width, height, 1);
  await app.step(from);
  const clip = await frame(rect, pad);
  const mp4 = `${OUT}/${name}.tmp.mp4`;
  await app.video(mp4, Math.floor((to - from) / every) + 1, clip, async (i) => {
    if (i) await app.step(every);
    else await app.frames();
    await app.js(`(() => { let d = document.getElementById('cn-tick'); if (!d) { d = document.createElement('div'); d.id = 'cn-tick'; document.body.append(d); Object.assign(d.style, { position: 'fixed', zIndex: 99, background: '#000c', color: '#fbbf24', font: 'bold 20px monospace', padding: '4px 10px', borderRadius: '6px', left: '${Math.round(clip.x) + 10}px', top: '${Math.round(clip.y) + 10}px' }); } d.textContent = 'tick ' + __cn.board().props.world.currentTick; return 1; })()`);
  }, fps);
  const done = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', mp4, '-vf', 'split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none', '-loop', '0', `${OUT}/${name}.gif`], { stdio: 'inherit' });
  fs.rmSync(mp4);
  if (done.status !== 0) throw new Error(`ffmpeg could not make ${name}.gif`);
};

try {
  await closeUp(1000, 950);
  await app.step(600);
  await picture('overview', parts.bounds, 6);
  await closeUp(900, 900);
  await app.step(30);
  await picture('depots', parts.depots, 3);
  await closeUp(900, 1000);
  await app.step(47);
  await picture('dispatcher', grow(parts.dispatcher, 0, 1.5), 2.5);
  await closeUp(1200, 500);
  await app.step(700);
  await picture('provider', PROVIDER, 1);
  await closeUp(1200, 600);
  await app.step(1700);
  await picture('requester', REQUESTER, 1);

  // the radio of the first two slots, in a tall analyzer
  await app.size(1440, 900);
  await app.load(board);
  await app.step(119);
  let bar = await app.js(`__cn.box(document.querySelector('main').children[1])`);
  await app.drag(bar.x + 400, bar.y + 2, bar.x + 400, 120);
  await wait(500);
  bar = await app.js(`__cn.box(document.querySelector('main').children[1])`);
  await app.shot(img('analyzer'), bar);

  await gif('loading', PROVIDER, 1, 429, 960, 6, 12, 960, 420);
  await gif('delivery', parts.bounds, 6, 0, 3900, 24, 12, 640, 620);
  if (app.errors.length) console.log('page errors:', app.errors.slice(0, 5));
  console.log('1.0 pictures: done');
} finally {
  app.close();
}
