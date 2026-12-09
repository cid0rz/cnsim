/**
 * A finished challenge as a download: a picture of its figures, a picture of the board, and the
 * challenge with its solution, to be opened in another CNSim.
 */
import { isStable, SolutionStats } from '../core/metrics.js';
import { SOLUTION_ENTRY, SolutionFile } from '../core/solution-file.js';
import { makeZip } from '../core/zip.js';
import { downloadBlob, fileSafe } from './download.js';
import { formatDateTime } from '../core/dates.js';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Line = { kind: 'head'; text: string } | { kind: 'row'; label: string; value: string; ok?: boolean };

/** The figures as lines, in the order the card shows them. */
export function scoreLines(stats: SolutionStats): Line[] {
  const { correct, robust, build, timing } = stats;
  const lines: Line[] = [
    { kind: 'head', text: 'Tests' },
    { kind: 'row', label: 'Correctness', value: correct ? 'passes every test' : 'fails a test', ok: correct },
    {
      kind: 'row',
      label: 'Robustness',
      ok: robust?.passed,
      value: !robust ? 'not tried' : robust.passed ? `passes started ${robust.delays.join(', ')} ticks later` : `fails started ${plural(robust.failed!.delay, 'tick')} later`
    },
    {
      kind: 'row',
      label: 'Stability',
      ok: timing ? isStable(timing) : undefined,
      value: !timing ? 'not measured' : !isStable(timing) ? `still changing after ${plural(timing.unsettled, 'input change')}` : timing.cycle && !timing.settle ? `repeats every ${plural(timing.cycle, 'tick')}` : 'settles after every change'
    },
    { kind: 'head', text: 'Built' },
    { kind: 'row', label: 'Combinators', value: String(build.combinators) },
    { kind: 'row', label: 'Entities', value: String(build.entities) },
    { kind: 'row', label: 'Area', value: build.entities ? `${build.width} × ${build.height} = ${build.width * build.height} tiles` : '—' },
    { kind: 'row', label: 'Wires', value: String(build.wires) }
  ];
  if (timing) {
    lines.push(
      { kind: 'head', text: 'Timing' },
      { kind: 'row', label: 'Reaction time', value: timing.reaction ? plural(timing.reaction.worst, 'tick') : '—' },
      { kind: 'row', label: 'Settling time', value: timing.settle ? plural(timing.settle.worst, 'tick') : timing.cycle ? `repeats every ${timing.cycle}` : '—' },
      { kind: 'row', label: 'One-tick values', value: String(timing.flicker) },
      { kind: 'head', text: 'Run cost' },
      { kind: 'row', label: 'Signals read per tick', value: `${timing.cost.average.toFixed(1)} (at most ${timing.cost.peak})` }
    );
  }
  return lines;
}

/** A picture of a solution's figures. */
export function scoreImage(title: string, stats: SolutionStats, when: Date, app: string): Promise<Blob | null> {
  const lines = scoreLines(stats);
  const w = 640;
  const h = 150 + lines.reduce((n, l) => n + (l.kind === 'head' ? 40 : 30), 0) + 40;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const font = (size: number, bold = false) => `${bold ? '600 ' : ''}${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, w, 6);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#a1a1aa';
  ctx.font = font(15);
  ctx.fillText('CNSim · challenge solution', 32, 46);
  ctx.fillStyle = '#fcd34d';
  ctx.font = font(28, true);
  let shown = title;
  while (ctx.measureText(shown).width > w - 64 && shown.length > 4) shown = `${shown.slice(0, -2)}…`;
  ctx.fillText(shown, 32, 88);
  ctx.fillStyle = '#71717a';
  ctx.font = font(14);
  ctx.fillText(`${formatDateTime(when)} · CNSim ${app}`, 32, 116);
  let y = 150;
  for (const l of lines) {
    if (l.kind === 'head') {
      y += 14;
      ctx.fillStyle = '#71717a';
      ctx.font = font(13, true);
      ctx.fillText(l.text.toUpperCase(), 32, y);
      y += 26;
      continue;
    }
    if (l.ok !== undefined) {
      ctx.fillStyle = l.ok ? '#34d399' : '#f87171';
      ctx.beginPath();
      ctx.arc(40, y - 6, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#d4d4d8';
    ctx.font = font(17);
    ctx.fillText(l.label, l.ok !== undefined ? 58 : 32, y);
    ctx.fillStyle = '#fafafa';
    ctx.textAlign = 'right';
    ctx.fillText(l.value, w - 32, y);
    ctx.textAlign = 'left';
    y += 30;
  }
  return new Promise((done) => canvas.toBlob(done, 'image/png'));
}

const README = (title: string) => `A solution of the CNSim challenge “${title}”.

score.png     its figures, as CNSim measured them
board.png     the board
${SOLUTION_ENTRY}  the challenge and the solution

To play it in CNSim: open Challenges, press Import, then Open a file…, and pick this zip or
${SOLUTION_ENTRY}. The challenge is added, and the solution is put on the board to run.
`;

/** Puts the three together in a zip and hands it to the browser. */
export async function downloadSolution(title: string, solution: SolutionFile, stats: SolutionStats, board: Blob | null): Promise<void> {
  const enc = new TextEncoder();
  const bytes = async (b: Blob | null) => (b ? new Uint8Array(await b.arrayBuffer()) : null);
  const score = await bytes(await scoreImage(title, stats, new Date(solution.savedAt), solution.app));
  const picture = await bytes(board);
  const files = [
    ...(score ? [{ name: 'score.png', data: score }] : []),
    ...(picture ? [{ name: 'board.png', data: picture }] : []),
    { name: SOLUTION_ENTRY, data: enc.encode(JSON.stringify(solution)) },
    { name: 'README.txt', data: enc.encode(README(title)) }
  ];
  const zip = makeZip(files, new Date(solution.savedAt));
  downloadBlob(`cnsim-solution-${fileSafe(title)}.zip`, new Blob([zip as BlobPart], { type: 'application/zip' }));
}
