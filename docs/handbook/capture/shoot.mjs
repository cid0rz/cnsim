/**
 * The handbook's pictures of the app. With the app running (`npm run dev`) and the data captured:
 *   node docs/handbook/capture/shoot.mjs [group...]      (no group: all of them)
 * Pictures go to docs/handbook/img, with a .json beside those that get numbered callouts.
 * The Game tab is not opened here (it would talk to the game that is running): see live.mjs.
 */
import fs from 'node:fs';
import { openApp, wait } from './browser.mjs';

const root = new URL('..', import.meta.url).pathname.replaceAll('%20', ' ');
const IMG = `${root}img`;
fs.mkdirSync(IMG, { recursive: true });
const read = (n) => JSON.parse(fs.readFileSync(`${root}data/${n}`, 'utf8'));
const demo = fs.readFileSync(`${root}data/demo-board.json`, 'utf8');
const parts = read('parts.json');

const app = await openApp({ url: process.env.CNSIM_URL ?? 'http://localhost:3000' });
const img = (n) => `${IMG}/${n}.webp`;
const marks = (name, list, clip) => {
  const o = clip ?? { x: 0, y: 0, width: 1440, height: 900 };
  fs.writeFileSync(`${IMG}/${name}.json`, JSON.stringify(list.map((m) => ({ label: m.label, x: (m.x - o.x) / o.width, y: (m.y - o.y) / o.height, w: m.width / o.width, h: m.height / o.height }))));
};
const union = (boxes) => ({ x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) });
const stations = (ids) => union(ids.map((i) => parts.stations[i].box));
const ROWS = union(Object.values(parts.stages).map((s) => s.box));
/** The dispatcher with the signs that name its rows. */
const DISPATCHER = { ...ROWS, x0: ROWS.x0 - 4.5 };
/** The demo without its probes, whose rings would sit on the pictures. */
const bare = JSON.stringify({ ...JSON.parse(demo), cnsim_probes: undefined });

const box = (selector) => app.js(`__cn.box(${selector})`);
const clickContaining = async (text) => {
  const ok = await app.js(`(() => { const b = [...document.querySelectorAll('button, [class*="cursor-pointer"]')].find((e) => e.textContent.includes(${JSON.stringify(text)})); if (b) b.click(); return !!b; })()`);
  if (!ok) throw new Error(`nothing says "${text}"`);
  await wait(400);
};
const world = (expr) => app.js(`(() => { const { props } = __cn.board(); const world = props.world; return ${expr}; })()`);
const select = async (id) => {
  await app.js(`__cn.board().props.onSelect(${id}); 1`);
  await wait(300);
};
const edit = async (id) => {
  await app.js(`__cn.board().props.onEdit(${id}); 1`);
  await wait(500);
};
const tab = (label) => app.click(label);
const dialog = async (name, margin = 12) => {
  const b = await app.js(`(() => { const d = [...document.querySelectorAll('.fixed.inset-0')].pop(); return __cn.box(d.firstElementChild.tagName === 'DIV' ? d.firstElementChild : d); })()`);
  await app.shot(img(name), { x: b.x - margin, y: b.y - margin, width: b.width + margin * 2, height: b.height + margin * 2 }, 90);
};
/** The n-th check (or stimulus) card of the test case on screen, scrolled into view. */
const benchCard = (kind, n) =>
  app.js(`(() => { const b = [...document.querySelectorAll('aside button[title="Show it on the board"]')].filter((x) => x.textContent.trim() === '${kind === 'check' ? '✓' : ''}')[${n}]; if (!b) return null; const el = b.parentElement.parentElement; el.scrollIntoView({ block: 'center' }); return __cn.box(el); })()`);
const hideScope = async () => {
  if (await app.js(`__cn.buttons('Hide').length`)) await app.click('Hide');
};
/** The board alone, large: no side panel, no analyzer, no hint. */
const closeUp = async (width = 1600, height = 900, scale = 1.25) => {
  await app.size(width, height, scale);
  await app.load(bare, { panel: 'folded' });
  await hideScope();
  await app.hideHint();
};
/** Frames a part of the board and photographs just that. */
const crop = async (name, rect, pad = 1.2, quality = 86) => {
  await app.view(rect, pad, 150);
  const clip = await app.js(`__cn.rect(${JSON.stringify(rect)}, ${pad})`);
  await app.shot(img(name), clip, quality);
  return clip;
};
const named = (title) => {
  for (const s of [...Object.values(parts.stages), ...Object.values(parts.stations)]) {
    const e = s.entities.find((x) => x.title === title);
    if (e) return e;
  }
  throw new Error(`no entity ${title}`);
};

const groups = {
  async fcpu() {
    await app.size(1440, 900);
    await app.load(bare);
    await app.click('Examples');
    await clickContaining('CTS 2: the polling');
    await wait(1500);
    const id = await world(`(() => { const s = [...world.entities.values()].find((e) => (e.notes ?? '').startsWith('Run once\\nSwitch')); s.enabled = true; s.commitOutputs(); for (let i = 0; i < 40; i++) world.step(); return [...world.entities.values()].find((e) => e.name === 'fcpu' && (e.customName ?? '').startsWith('Depot: main')).id; })()`);
    await edit(id);
    await dialog('fcpu-line');
    await app.key?.('Escape');
  },
  async tour() {
    await app.size(1440, 900);
    await app.load(demo);
    await app.step(620);
    await tab('Trains');
    await app.view(parts.bounds, 14);
    await app.frames(5);
    await app.shot(img('hero'));
    const c = await app.js('__cn.canvas().toJSON()');
    const list = [
      { label: 'time', ...(await box(`__cn.buttons('Step back 1 tick')[0].parentElement`)) },
      { label: 'edit', ...(await box(`__cn.buttons('Undo')[0].parentElement`)) },
      { label: 'files', ...(await app.js(`(() => { const a = __cn.buttons('Save, open')[0].getBoundingClientRect(), b = __cn.buttons('Help')[0].getBoundingClientRect(); return { x: a.x, y: a.y, width: b.right - a.x, height: a.height }; })()`)) },
      { label: 'tools', ...(await box(`document.querySelector('aside')`)) },
      { label: 'board', x: c.x, y: c.y, width: c.width, height: c.height },
      { label: 'analyzer', ...(await box(`document.querySelector('main').children[1]`)) },
      { label: 'panel', ...(await box(`[...document.querySelectorAll('aside')].pop()`)) },
      { label: 'minimap', x: c.x + 10, y: c.y + c.height - 126, width: 170, height: 116 }
    ];
    marks('hero', list);
  },

  async build() {
    await app.size(1440, 900);
    await app.load(undefined);
    await app.click('Examples');
    await dialog('examples-dialog');
    await clickContaining('Clock (0 → 59)');
    await app.size(1180, 640, 1.5);
    await app.step(34);
    await hideScope();
    await app.view({ x0: -2, y0: -2.5, x1: 9, y1: 3 }, 0.5);
    const ids = await world(`[...world.entities.values()].map((e) => ({ id: e.id, kind: e.kind, x: e.position.x, y: e.position.y }))`);
    const decider = ids.find((e) => e.kind === 'decider');
    await select(decider.id);
    await app.shot(img('clock-inspector'));
    // hovering the wire between the two combinators
    const pin = await app.js(`(async () => { const g = await import('/src/core/geometry.ts'); const { props } = __cn.board(); const p = g.pins(props.world.getEntity(${decider.id})).find((x) => x.connectorId === 3); return __cn.point(p.x, p.y); })()`);
    await app.mouse(pin.x, pin.y);
    await app.shot(img('clock-tooltip'));
    await app.mouse(5, 400);
    await app.size(1440, 900);
    await edit(decider.id);
    await dialog('config-decider');
    await app.js(`(() => { const d = document.querySelector('.fixed.inset-0'); const b = [...d.querySelectorAll('button')].find((x) => /signal|choose|pick/i.test(x.title || '')); if (b) b.click(); return !!b; })()`);
    await wait(600);
    await app.shot(img('signal-picker'), { x: 340, y: 170, width: 760, height: 560 }, 90);
    await app.load(demo);
    await app.click('All entities');
    await app.shot(img('palette'), { x: 0, y: 48, width: 480, height: 852 }, 90);
    await app.load(demo);
    await app.click('Blueprint');
    await dialog('blueprint-import');
    await app.click('Export');
    await dialog('blueprint-export');
    await app.load(demo);
    await app.click('Save, open');
    await dialog('boards');
    await app.load(demo);
    await app.key('?');
    await dialog('help');
  },

  async debug() {
    await app.size(1440, 900);
    await app.load(demo);
    await app.step(460);
    const near = union([parts.stages.amount.box, parts.stages.order.box]);
    await app.view(near, 1);
    const order = named('SEND THE ORDER');
    await select(order.id);
    await app.shot(img('debug-inspector'));
    await app.key('w');
    await app.key('w');
    await wait(2500);
    await app.frames();
    await app.shot(img('wires-focus'), await box(`document.querySelector('main').children[0]`));
    await app.key('w');
    // the analyzer, made taller by its top edge
    let bar = await box(`document.querySelector('main').children[1]`);
    await app.drag(bar.x + 400, bar.y + 2, bar.x + 400, bar.y - 330);
    bar = await box(`document.querySelector('main').children[1]`);
    await app.shot(img('analyzer'), bar, 90);
    await app.size(1440, 900);
    await app.load(demo);
    await app.step(460);
    await app.view(near, 1);
    await select(order.id);
    await wait(500);
    await app.shot(img('alt-on'), await box(`document.querySelector('main').children[0]`));
    await app.key('Tab');
    await wait(400);
    await app.shot(img('alt-off'), await box(`document.querySelector('main').children[0]`));
  },

  async tests() {
    await app.size(1440, 900);
    await app.load(demo);
    await tab('Test bench');
    await app.click('Run all');
    await wait(1000);
    await clickContaining('5. Priority');
    await app.shot(img('tests-report'));
    await clickContaining('2. The first order');
    await app.click('Step through');
    await app.step(146);
    await app.view(union([parts.stages.amount.box, parts.stages.order.box]), 1);
    const card = await benchCard('check', 4);
    if (card) await app.mouse(card.x + card.width - 40, card.y + card.height - 8);
    else console.log('tests: no card to point at');
    await app.frames(5);
    await app.shot(img('tests-stepping'));
  },

  async trains() {
    await app.size(1440, 900);
    await app.load(demo);
    await app.step(900);
    await tab('Trains');
    await app.view(stations(['A', 'B', 'C', 'D']), 3);
    await app.frames(5);
    await app.shot(img('trains-tab'));
    const loco = await world(`world.trains.trains[0].cars[0].id`);
    await edit(loco);
    await app.shot(img('schedule-editor'));
    await app.js(`(() => { const d = [...document.querySelectorAll('.fixed.inset-0 *')].find((e) => e.scrollHeight > e.clientHeight + 40 && getComputedStyle(e).overflowY !== 'visible'); if (d) d.scrollTop = 420; return 1; })()`);
    await wait(300);
    await app.shot(img('schedule-interrupts'));
  },

  async challenges() {
    await app.size(1440, 900);
    await app.load(undefined);
    await tab('Challenges');
    await app.shot(img('challenges'));
    await clickContaining('One-second clock');
    await app.view(await world(`(() => { const all = [...world.entities.values()].map((e) => e.position); return { x0: Math.min(...all.map((p) => p.x)), y0: Math.min(...all.map((p) => p.y)), x1: Math.max(...all.map((p) => p.x)), y1: Math.max(...all.map((p) => p.y)) }; })()`), 3);
    await app.click('Show hint (1/', 0).catch(() => {});
    await wait(600);
    await app.shot(img('challenge-level'));
  },

  async overview() {
    await app.size(1100, 1150, 1.25);
    await app.load(bare, { panel: 'folded' });
    await hideScope();
    await app.hideHint();
    await app.step(600);
    const clip = await crop('overview', parts.bounds, 6, 90);
    const area = async (label, r) => ({ label, ...(await app.js(`__cn.rect(${JSON.stringify(r)}, 2)`)) });
    marks(
      'overview',
      [
        await area('providers', stations(['A', 'B', 'C', 'D'])),
        await area('dispatcher', DISPATCHER),
        await area('depots', stations(['1', '2', '3'])),
        await area('dump', parts.stations.dump.box),
        await area('requesters', stations(['W', 'X', 'Y', 'Z']))
      ],
      clip
    );
    // the same view along the way
    await app.load(bare, { panel: 'folded' });
    await hideScope();
    await app.hideHint();
    let t = 0;
    for (const at of [160, 600, 1150, 1720, 2240, 3760]) {
      await app.step(at - t);
      t = at;
      await crop(`story-${at}`, parts.bounds, 6, 82);
    }
  },

  async rows() {
    await closeUp(1000, 700, 1.5);
    const at = { tables: 10, clock: 70, poll: 69, 'offer board': 69, 'demand board': 133, 'choose the item': 141, 'find the stations': 143, amount: 144, order: 146 };
    let t = 0;
    for (const [stage, tick] of Object.entries(at).sort((a, b) => a[1] - b[1])) {
      await app.step(tick - t);
      t = tick;
      // a row is too long to read in one picture: pieces of at most 15 tiles
      const pieces = [];
      for (const e of [...parts.stages[stage].entities].sort((a, b) => a.x - b.x)) {
        const piece = pieces.at(-1);
        if (piece && e.x - piece[0].x <= 15) piece.push(e);
        else pieces.push([e]);
      }
      for (let n = 0; n < pieces.length; n++) {
        const y = parts.stages[stage].box.y0;
        const r = { x0: pieces[n][0].x - 2.2, x1: pieces[n][0].x + 17.4, y0: y - 1.4, y1: y + 2.3 };
        const name = `row-${stage.replaceAll(' ', '-')}-${n + 1}`;
        const clip = await crop(name, r, 0, 90);
        const list = [];
        for (const e of pieces[n]) list.push({ label: e.title, ...(await app.js(`__cn.rect(${JSON.stringify({ x0: e.x - 0.5, y0: e.y - 0.5, x1: e.x + 0.5, y1: e.y + 0.5 })}, 0)`)) });
        marks(name, list, clip);
      }
    }
    await closeUp(1500, 1100, 1.25);
    await app.step(146);
    const clip = await crop('dispatcher', DISPATCHER, 1.5, 90);
    const list = [];
    for (const [k, s] of Object.entries(parts.stages)) list.push({ label: k, ...(await app.js(`__cn.rect(${JSON.stringify(s.box)}, 0.6)`)) });
    marks('dispatcher', list, clip);
  },

  async stationShots() {
    await closeUp(1000, 1500, 1.25);
    await app.step(147);
    await crop('station-depot', parts.stations['1'].box, 1.6, 90);
    await crop('station-dump', { x0: -63, x1: -51.5, y0: 80, y1: 116 }, 0.3, 90);
    await closeUp(1600, 900, 1.25);
    await app.step(850);
    await crop('station-provider', parts.stations.A.box, 2, 90);
    await app.step(1900 - 850);
    await crop('station-requester', parts.stations.W.box, 2, 90);
  },

  async run20() {
    // the app as a newcomer meets it
    await app.size(1440, 900);
    await app.load(undefined);
    await app.click('Examples');
    await app.js(`(() => { const d = document.querySelector('.fixed.inset-0 .overflow-y-auto'); d.scrollTop = d.scrollHeight; return 1; })()`);
    await wait(300);
    await app.shot(img('v2-examples'));
    await clickContaining('Rail dispatcher 2.0');
    await wait(800);
    await app.shot(img('v2-loaded'));
    await app.step(160);
    await app.frames(5);
    await app.shot(img('v2-first-order'));
    await app.step(740);
    await tab('Trains');
    await app.shot(img('v2-trains'));
    const loco = await world(`world.trains.trains[2].cars[0]`);
    const mark = await world(`world.trains.marks().find((m) => !m.moving)`);
    await select(mark.ref.car);
    await app.js(`__cn.board().cam.current.zoom = 12; 1`);
    await app.view({ x0: mark.at.x - 20, y0: mark.at.y - 8, x1: mark.at.x + 20, y1: mark.at.y + 8 }, 1);
    await app.shot(img('v2-train-inspector'));
    void loco;
  },

  async lessons() {
    const cases = read('lessons.json');
    const show = [
      { tick: 135, area: union([parts.stages.poll.box, parts.stages['demand board'].box]), card: ['check', 2] },
      { tick: 146, area: union([parts.stages.amount.box, parts.stages.order.box]), card: ['check', 3] },
      { tick: 850, area: parts.stations.A.box, card: ['check', 1] },
      { tick: 4800, area: parts.stations.W.box, card: ['check', 0] },
      { tick: 146, area: union([parts.stages['demand board'].box, parts.stages.order.box]), card: ['stimulus', 0] },
      { tick: 146, area: union([parts.stages['choose the item'].box, parts.stages.order.box]), card: ['stimulus', 0] },
      { tick: 450, area: parts.stages.order.box, card: ['stimulus', 0] }
    ];
    for (let i = 0; i < show.length; i++) {
      await app.size(1440, 900);
      await app.load(demo);
      await tab('Test bench');
      await clickContaining(cases[i].name);
      await app.click('Step through');
      await app.step(show[i].tick);
      await app.view(show[i].area, 2);
      const card = await benchCard(...show[i].card);
      if (card) await app.mouse(card.x + card.width - 40, card.y + card.height - 8);
      else console.log(`lesson ${i + 1}: no card found to point at`);
      await app.frames(5);
      await app.shot(img(`lesson-${i + 1}`));
    }
  },

  async videos() {
    await closeUp(1280, 860, 1);
    await app.view(DISPATCHER, 1.5, 150);
    let clip = await app.js(`__cn.rect(${JSON.stringify(DISPATCHER)}, 1.5)`);
    let t = 0;
    await app.video(
      `${IMG}/clip-dispatcher.mp4`,
      176,
      clip,
      async (i) => {
        if (i) await app.step(1);
        else await app.frames();
        // the tick, so that the clip can be followed along the text
        await app.js(`(() => { let d = document.getElementById('cn-tick'); if (!d) { d = document.createElement('div'); d.id = 'cn-tick'; document.body.append(d); Object.assign(d.style, { position: 'fixed', zIndex: 99, background: '#000c', color: '#fbbf24', font: 'bold 20px monospace', padding: '4px 10px', borderRadius: '6px', left: '${Math.round(clip.x) + 10}px', top: '${Math.round(clip.y) + 10}px' }); } d.textContent = 'tick ' + __cn.board().props.world.currentTick; return 1; })()`);
      },
      10
    );
    const follow = async (name, rect, from, to, every, fps, width, height, pad) => {
      await closeUp(width, height, 1);
      await app.step(from);
      t = from;
      await app.view(rect, pad, 150);
      clip = await app.js(`__cn.rect(${JSON.stringify(rect)}, ${pad})`);
      await app.video(`${IMG}/${name}.mp4`, Math.floor((to - from) / every) + 1, clip, async (i) => {
        if (i) await app.step(every);
        else await app.frames();
        await app.js(`(() => { let d = document.getElementById('cn-tick'); if (!d) { d = document.createElement('div'); d.id = 'cn-tick'; document.body.append(d); Object.assign(d.style, { position: 'fixed', zIndex: 99, background: '#000c', color: '#fbbf24', font: 'bold 20px monospace', padding: '4px 10px', borderRadius: '6px', left: '${Math.round(clip.x) + 10}px', top: '${Math.round(clip.y) + 10}px' }); } const n = __cn.board().props.world.currentTick; d.textContent = 'tick ' + n + '  ·  ' + (n / 60).toFixed(0) + ' s'; return 1; })()`);
        t += every;
      }, fps);
    };
    await follow('clip-delivery', parts.bounds, 0, 7320, 24, 24, 900, 1100, 5);
    await follow('clip-loading', parts.stations.A.box, 540, 1120, 3, 20, 1200, 800, 2);
  }
};

try {
  const wanted = process.argv.slice(2);
  for (const name of wanted.length ? wanted : Object.keys(groups)) {
    const started = Date.now();
    await groups[name]();
    console.log(`${name}: done in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
  if (app.errors.length) console.log('page errors:', app.errors.slice(0, 5));
} finally {
  app.close();
}
