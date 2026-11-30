/**
 * Pictures of the live view. It needs an app whose relay talks to a game that has the 2.0 demo
 * built: for the handbook a second, headless game on its own UDP port, so that the game being
 * played is left alone (start the app with CNSIM_GAME_PORT set to that port, and pass its address):
 *   CNSIM_URL=http://localhost:3010 node docs/handbook/capture/live.mjs
 */
import fs from 'node:fs';
import { openApp, wait } from './browser.mjs';

const url = process.env.CNSIM_URL;
if (!url || url.includes(':3000')) throw new Error('set CNSIM_URL to an app that talks to a test game, not to the game being played');
const root = new URL('..', import.meta.url).pathname.replaceAll('%20', ' ');
const IMG = `${root}img`;
const demo = fs.readFileSync(`${root}data/demo-board.json`, 'utf8');
const parts = JSON.parse(fs.readFileSync(`${root}data/parts.json`, 'utf8'));
const img = (n) => `${IMG}/${n}.webp`;

const app = await openApp({ url });
const text = () => app.js(`[...document.querySelectorAll('aside')].pop().innerText`);
const until = async (what, test, ms = 60000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await test()) return;
    await wait(400);
  }
  throw new Error(`timed out waiting for ${what}:\n${await text()}`);
};
try {
  await app.size(1440, 900);
  await app.load(demo);
  await app.click('Game');
  await until('the game', async () => /Follow it where it is built/.test(await text()) && !(await app.js(`__cn.buttons('Follow it where it is built')[0].disabled`)));
  await wait(1000);
  await app.shot(img('live-ready'));
  await app.click('Follow it where it is built');
  await until('the live view', async () => app.js(`__cn.board().props.world.live`));
  await app.view(parts.bounds, 14);
  await wait(9000);
  await app.shot(img('live-following'));
  console.log(await text());
  await app.click('Trains');
  await wait(1500);
  await app.shot(img('live-trains'));
  // one dispatcher row close up, with the game's values, and its inspector
  const order = parts.stages.order.entities.find((e) => e.title === 'SEND THE ORDER');
  await app.js(`__cn.board().props.onSelect(${order.id}); 1`);
  await app.view({ x0: 54, y0: 90, x1: 90, y1: 104 }, 1);
  await wait(1500);
  await app.shot(img('live-inspector'));
  await app.view(parts.bounds, 14);
  await app.video(`${IMG}/clip-live.mp4`, 90, { x: 70, y: 60, width: 1330, height: 744 }, async () => wait(120), 8);
  await app.click('Game');
  await app.click('Pause game');
  await wait(1500);
  await app.shot(img('live-paused'));
  console.log(await text());
  await app.click('Resume game');
  await wait(800);
  await app.click('Stop').catch((e) => console.log(e.message));
  await wait(800);
  if (app.errors.length) console.log('page errors:', app.errors.slice(0, 5));
} finally {
  app.close();
}
