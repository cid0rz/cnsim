/**
 * A private headless Chromium showing the app, for the handbook's pictures. It has its own empty
 * profile, so nothing saved in anyone's browser is read or changed.
 *
 * The pictures show the app as someone with Factorio sees it, with the game's icons, which the app's
 * server reads from the installed game. The art belongs to Wube Software; it may be shown in the
 * documentation, never shipped with the program (see NOTICE.md). Without icons no picture is taken,
 * so that one set of pictures does not end up half and half.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** What runs inside the page: the app's board and camera, found through React. */
const HELPERS = `
window.__cn = {
  board() {
    let f = document.querySelector('canvas');
    f = f[Object.keys(f).find((k) => k.startsWith('__reactFiber'))];
    while (f && !(f.memoizedProps && f.memoizedProps.world && f.memoizedProps.onSelect)) f = f.return;
    let cam;
    for (let h = f.memoizedState; h; h = h.next) {
      const v = h.memoizedState;
      if (v && v.current && typeof v.current.zoom === 'number') cam = v;
    }
    return { props: f.memoizedProps, cam };
  },
  canvas() { return document.querySelector('canvas').getBoundingClientRect(); },
  /** Frames a rectangle of the board in the canvas, leaving room at the bottom for the minimap. */
  view(r, pad = 1, bottom = 0) {
    const c = this.canvas(), { cam } = this.board();
    const w = r.x1 - r.x0 + pad * 2, h = r.y1 - r.y0 + pad * 2;
    const zoom = Math.min(c.width / w, (c.height - bottom) / h);
    cam.current = { zoom, x: c.width / 2 - ((r.x0 + r.x1) / 2) * zoom, y: (c.height - bottom) / 2 - ((r.y0 + r.y1) / 2) * zoom };
  },
  /** Where a rectangle of the board is on the page. */
  rect(r, pad = 0) {
    const c = this.canvas(), z = this.board().cam.current;
    const x = c.left + (r.x0 - pad) * z.zoom + z.x, y = c.top + (r.y0 - pad) * z.zoom + z.y;
    return { x, y, width: (r.x1 - r.x0 + pad * 2) * z.zoom, height: (r.y1 - r.y0 + pad * 2) * z.zoom };
  },
  point(wx, wy) {
    const c = this.canvas(), z = this.board().cam.current;
    return { x: c.left + wx * z.zoom + z.x, y: c.top + wy * z.zoom + z.y };
  },
  buttons(text) {
    return [...document.querySelectorAll('button')].filter((b) => (b.title || '').startsWith(text) || b.textContent.trim() === text || b.textContent.trim().startsWith(text + ' '));
  },
  box(el) {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }
};
`;

export async function openApp({ url = 'http://localhost:3000', work }) {
  const profile = fs.mkdtempSync(path.join(work ?? os.tmpdir(), 'cnsim-shots-'));
  const chrome = spawn('chromium', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  const portFile = `${profile}/DevToolsActivePort`;
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await wait(100);
  await wait(300);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (socket.onopen = r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  /** The game's icons the page has received. */
  const icons = [];
  socket.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === 'Network.responseReceived' && /\/factorio\//.test(d.params.response.url) && d.params.response.status === 200) icons.push(d.params.response.url);
    // a confirm() would stop everything: the answer is yes, this board is a throwaway
    if (d.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
    pending.get(d.id)?.(d);
    pending.delete(d.id);
  };
  const send = (method, params = {}) => new Promise((r) => (pending.set(++id, r), socket.send(JSON.stringify({ id, method, params }))));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  const app = {
    errors,
    /** Evaluates an expression in the page and returns its value. */
    async js(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) throw new Error(`${r.result.exceptionDetails.exception?.description}\nin: ${expression.slice(0, 200)}`);
      return r.result?.result?.value;
    },
    async goto(address) {
      await send('Page.navigate', { url: address });
      await wait(1500);
    },
    async frames(n = 3) {
      await app.js(`new Promise((r) => { let n = ${n}; const f = () => (--n ? requestAnimationFrame(f) : r(1)); requestAnimationFrame(f); })`);
    },
    async size(width, height, scale = 1.25) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
      await wait(250);
    },
    /** Starts the app afresh with a saved board (or an empty one). */
    async load(board, { panel = 'open', saves } = {}) {
      await send('Page.navigate', { url: `${url}/LICENSE` });
      await wait(500);
      await app.js(`localStorage.clear(); ${board ? `localStorage.setItem('cnsim.board.v2', ${JSON.stringify(board)});` : ''} ${panel === 'folded' ? `localStorage.setItem('cnsim.panel', 'folded');` : ''} 1`);
      await send('Page.navigate', { url: `${url}/` });
      for (let i = 0; i < 100; i++) {
        await wait(150);
        if (await app.js(`!!document.querySelector('canvas')`).catch(() => false)) break;
      }
      await wait(1500);
      await app.js(HELPERS + '1');
      await app.frames();
    },
    async click(text, nth = 0) {
      const ok = await app.js(`(() => { const b = __cn.buttons(${JSON.stringify(text)})[${nth}]; if (b) b.click(); return !!b; })()`);
      if (!ok) throw new Error(`no button "${text}"`);
      await wait(250);
    },
    async key(key, shift = false) {
      await app.js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, shiftKey: ${shift}, bubbles: true })); 1`);
      await wait(120);
    },
    /** Runs the board on by `n` ticks, redrawing once at the end. */
    async step(n) {
      if (n <= 0) return;
      await app.js(`(() => { const { props } = __cn.board(); for (let i = 0; i < ${n - 1}; i++) props.world.step(); return 1; })()`);
      await app.key('.');
      await app.frames();
    },
    async tick() {
      return app.js(`__cn.board().props.world.currentTick`);
    },
    async view(rect, pad = 1, bottom = 0) {
      await app.js(`__cn.view(${JSON.stringify(rect)}, ${pad}, ${bottom}); 1`);
      await app.frames();
    },
    async mouse(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await wait(250);
    },
    async mouseClick(x, y, clickCount = 1) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount });
      await wait(300);
    },
    async drag(x0, y0, x1, y1) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0 });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 8; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + ((x1 - x0) * i) / 8, y: y0 + ((y1 - y0) * i) / 8, button: 'left', buttons: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', clickCount: 1 });
      await wait(300);
    },
    /** Hides the hint over the top left of the board (for close-ups of circuits). */
    async hideHint(hidden = true) {
      await app.js(`(() => { for (const d of document.querySelectorAll('main div.pointer-events-none')) if (d.className.includes('top-2') && d.className.includes('left-2')) d.style.display = ${hidden} ? 'none' : ''; return 1; })()`);
    },
    /** A screenshot of the page or part of it, as WebP (or PNG, by the file's name). */
    async shot(file, clip, quality = 86) {
      if (!icons.length) throw new Error("the app is not showing the game's icons: install Factorio, or point cnsim.config.json at it, then restart the app");
      const params = { format: file.endsWith('.png') ? 'png' : 'webp' };
      if (params.format === 'webp') params.quality = quality;
      if (clip) params.clip = { ...clip, scale: 1 };
      const r = await send('Page.captureScreenshot', params);
      fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    },
    /** A clip: `frame(i)` prepares each picture, which are then joined into an MP4. */
    async video(file, count, clip, frame, fps = 20, crf = 28) {
      const dir = fs.mkdtempSync(path.join(work ?? os.tmpdir(), 'cnsim-frames-'));
      for (let i = 0; i < count; i++) {
        await frame(i);
        await app.shot(`${dir}/f${String(i).padStart(5, '0')}.png`, clip);
      }
      const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(fps), '-i', `${dir}/f%05d.png`, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', file], { stdio: 'inherit' });
      if (r.status !== 0) throw new Error('ffmpeg failed');
      fs.rmSync(dir, { recursive: true, force: true });
    },
    close() {
      socket.close();
      chrome.kill();
      setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 500);
    }
  };
  return app;
}
