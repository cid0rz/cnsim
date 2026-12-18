import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SimulationWorld } from './core/engine/simulation-world.js';
import { CircuitCanvas, Tool, WireView } from './renderer/circuit-canvas.js';
import { Probe, channelOf, BenchFocus, freeColor, insertProbe } from './core/probes.js';
import { openBoard, packBoard, boardInfo, hasContent } from './core/board.js';
import { BOARD_KEY, browserStore, keepCopy, putSave, listSaves, startBoard, Startup } from './core/board-store.js';
import { BoardsModal } from './ui/components/BoardsModal.js';
import { NoticeList } from './ui/components/NoticeList.js';
import { TestBenchPanel, addStimulus, addCheck, applyPick } from './ui/components/TestBenchPanel.js';
import { pinPosition } from './core/geometry.js';
import { WaveformOscilloscope } from './debugger/waveform-oscilloscope.js';
import { PinMenu } from './ui/components/PinMenu.js';
import { Settings, copySettings, pasteSettings, takesSettings } from './core/engine/settings-clipboard.js';
import { WireInspector } from './ui/components/WireInspector.js';
import { prettyName } from './renderer/circuit-canvas.js';
import { pins } from './core/geometry.js';
import { EntityConfigModal } from './ui/components/EntityConfigModal.js';
import { EntityInspector } from './ui/components/EntityInspector.js';
import { BlueprintModal } from './ui/components/BlueprintModal.js';
import { BlueprintWorkbench } from './ui/components/workbench/BlueprintWorkbench.js';
import { VersionBadge } from './ui/components/VersionBadge.js';
import { LibraryModal } from './ui/components/LibraryModal.js';
import { ModWizard } from './ui/components/ModWizard.js';
import { addToLibrary, replaceInLibrary } from './core/blueprint/library.js';
import { MinigamePanel } from './ui/components/MinigamePanel.js';
import { GamePanel } from './ui/components/GamePanel.js';
import { ChallengeBanner } from './ui/components/ChallengeBanner.js';
import { useGameBridge, ReceivedCapture } from './bridge/use-game-bridge.js';
import { GameFrame, LiveStream, renumberFrame } from './core/live.js';
import { APP_VERSION, WANTED_MOD } from './core/version.js';
import { PALETTE } from './core/entities/factory.js';
import { EntityIcon } from './ui/components/EntityIcon.js';
import { EntityPalette } from './ui/components/EntityPalette.js';
import { catalogEntry } from './core/entity-catalog.js';
import { encodeShare, linkProblem, shareFromHash, SHARE_PREFIX } from './core/share.js';
import { longWires, longWireWarning } from './core/wire-reach.js';
import { LongWireNotice } from './ui/components/LongWireNotice.js';
import { Clip, copySelection, clipToString, clipFromText, rotateGroup } from './core/engine/clipboard.js';
import { EXAMPLES, loadExample } from './minigame/examples.js';
import { TrainsPanel } from './ui/components/TrainsPanel.js';
import { Pacer } from './core/pacer.js';
import { activeCase, caseLength, checkProgress } from './core/engine/test-bench.js';
import { checkWords, pieceName } from './ui/components/challenge-words.js';
import { TestRunBar } from './ui/components/TestRunBar.js';
import { ChallengeEditor } from './ui/components/ChallengeEditor.js';
import {
  CHALLENGE_PREFIX, StoredChallenge, challengeLink, deleteChallenge, editableBoard, listChallenges, parseChallenge, putChallenge, receiveChallenge,
  restoreFixtures, setupChallenge
} from './core/challenge.js';
import { PUZZLE_LEVELS, LevelRun, recordLevel } from './minigame/puzzle-definitions.js';
import { Script } from './core/engine/script.js';
import { signalDisplay } from './core/types/signal-catalog.js';
import { descriptionBody, setDescription } from './core/entities/base-entity.js';
import { downloadText } from './ui/download.js';
import { SignalID, signalKey } from './core/types/signal.js';
import { Direction } from './core/entities/base-entity.js';
import {
  Play, Pause, StepForward, StepBack, RotateCcw, Package, MousePointer2, Undo2, Redo2, Eye, EyeOff, HelpCircle, Trash2, FastForward, Spline, PanelRightClose, PanelRightOpen, Save, BookOpen, Calculator, Timer, Blocks
} from 'lucide-react';
import { stopwatch, StopwatchResult } from './core/stopwatch.js';
import { isSolutionText, readSolution } from './core/solution-file.js';
import { StopwatchPanel } from './ui/components/StopwatchPanel.js';
import { pinLabel } from './ui/components/TestBenchPanel.js';
import { Measure, measureArea } from './core/metrics.js';
import { MeasurePanel } from './ui/components/MetricsCard.js';

const SPEEDS = [1, 5, 15, 30, 60, 120, 300, 600, 3000];
const PANEL_KEY = 'cnsim.panel';
const SIDE_TABS = ['inspect', 'tests', 'challenges', 'game', 'trains'] as const;
type SideTab = (typeof SIDE_TABS)[number];
const SIDE_TAB_LABELS: Record<SideTab, string> = { inspect: 'Inspector', tests: 'Test bench', challenges: 'Challenges', game: 'Game', trains: 'Trains' };

export const App: React.FC = () => {
  const worldRef = useRef<SimulationWorld | null>(null);
  const startRef = useRef<Startup | null>(null);
  const [store] = useState(browserStore);
  if (!worldRef.current) {
    const w = new SimulationWorld();
    // a shared link wins over the autosave, which is copied aside first
    startRef.current = startBoard(w, store, window.location.hash, Date.now(), (fresh) => loadExample(fresh, EXAMPLES[0]));
    worldRef.current = w;
  }
  const startup = startRef.current!;
  const world = worldRef.current;

  const [, setFrame] = useState(0);
  const rerender = useCallback(() => setFrame((f) => f + 1), []);
  const [playing, setPlaying] = useState(false);
  const [tps, setTps] = useState(60);
  /** A challenge's test being shown on the board. */
  const [shown, setShown] = useState<{ script: Script; revision: number; caseIndex?: number; level?: LevelRun; end: number } | null>(null);
  /** The challenge editor, open on a new one or on one kept here. */
  const [challengeEditor, setChallengeEditor] = useState<{ existing?: StoredChallenge } | null>(null);
  const [mine, setMine] = useState<StoredChallenge[]>([]);
  /** The challenge last saved or opened for editing, which the editor offers to update. */
  const editedChallenge = useRef<string | null>(null);
  /** The test being stepped through on the board, and whether its stimuli were live before. */
  const [testRun, setTestRun] = useState<{ caseId: string; wasLive: boolean } | null>(null);
  /** Set while the board cannot keep up with `tps`. */
  const [reached, setReached] = useState<number>();
  const [tool, setTool] = useState<Tool>({ mode: 'select' });
  /** What the measure tool last measured, and its figures. */
  /** Draws the whole board on a picture of its own; set by the board. */
  const boardPicture = useRef<(() => Promise<Blob | null>) | null>(null);
  const [measured, setMeasured] = useState<{ ids: number[]; measure: Measure } | null>(null);
  type Pin = { entityId: number; connectorId: number };
  /** What the stopwatch last timed: from which pin to which, and what it found. */
  const [timed, setTimed] = useState<{ from: Pin; to: Pin; result: StopwatchResult } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [placeDir, setPlaceDir] = useState<Direction>(4);
  /**
   * Takes an entity in hand to place, facing the default way (a combinator's input on the left,
   * its output on the right): a turn given to the last one is not kept. The pipette (Q) keeps the
   * way the copied entity faces.
   */
  const takeEntity = (name: string) => {
    setPlaceDir(4);
    setTool({ mode: 'place', name });
  };
  const [selectedId, setSelectedIdRaw] = useState<number | null>(null);
  const [selection, setSelection] = useState<number[]>([]);
  /** The wire whose network the Inspector shows, in place of an entity. */
  const [wireId, setWireId] = useState<string | null>(null);
  const [entityMenu, setEntityMenu] = useState<{ entityId: number; x: number; y: number } | null>(null);
  /** The settings last copied from an entity. */
  const settings = useRef<Settings | null>(null);
  /** The entity under the pointer on the board. */
  const hoveredId = useRef<number | null>(null);
  const [pinMenu, setPinMenu] = useState<{ entityId: number; connectorId: number; x: number; y: number } | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const setSelectedId = (id: number | null) => {
    setLiveTrain(null);
    setWireId(null);
    setSelectedIdRaw(id);
    setSelection(id === null ? [] : [id]);
  };
  /** Measures entities of the board and shows what was found, picking them. */
  const measure = (ids: number[]) => {
    if (!ids.length) {
      setMeasured(null);
      showToast('Nothing there to measure: drag a rectangle over a circuit, or click an entity.', 'warn');
      return;
    }
    setTimed(null);
    setMeasured({ ids, measure: measureArea(world, ids) });
    selectMany(ids);
  };
  /** Times two pins with the stopwatch and shows what was found. */
  const time = (from: Pin, to: Pin) => {
    setMeasured(null);
    setTimed({ from, to, result: stopwatch(world, from, to) });
  };
  /** A pin clicked with the stopwatch: the input first, then the output. */
  const stopwatchPin = (entityId: number, connectorId: number) => {
    if (tool.mode !== 'stopwatch') return;
    if (!tool.from) {
      setTimed(null);
      setTool({ mode: 'stopwatch', from: { entityId, connectorId } });
      return;
    }
    time(tool.from, { entityId, connectorId });
    setTool({ mode: 'stopwatch' });
  };
  /** Takes the measure tool; what is selected is measured at once. */
  const takeMeasureTool = () => {
    setTool({ mode: 'measure' });
    if (selection.length) measure(selection);
  };
  const selectMany = (ids: number[]) => {
    setLiveTrain(null);
    setWireId(null);
    setSelection(ids);
    setSelectedIdRaw(ids.length === 1 ? ids[0] : null);
    if (ids.length === 1) setSideTab('inspect');
  };
  const [editingId, setEditingId] = useState<number | null>(null);
  /** The test item the pointer is on, shown on the board and in the analyzer. */
  const [pointed, setPointed] = useState<BenchFocus | null>(null);
  /** The game's train picked in the live view. */
  const [liveTrain, setLiveTrain] = useState<number | null>(null);
  const [altMode, setAltMode] = useState(true);
  const [wireView, setWireView] = useState<WireView>('normal');
  const [probes, setProbes] = useState<Probe[]>(startup.board.probes);
  /** The name the board was saved or opened as; saving again goes there. */
  const [boardName, setBoardName] = useState(startup.board.name);
  const probesRef = useRef(probes);
  probesRef.current = probes;
  const nameRef = useRef(boardName);
  nameRef.current = boardName;
  const [boardsOpen, setBoardsOpen] = useState(false);
  const [notices, setNotices] = useState(startup.notices);
  const notify = (notice: string) => setNotices((n) => (n.includes(notice) ? n : [...n, notice]));
  const [scopeOpen, setScopeOpen] = useState(true);
  const [chosenTab, setSideTab] = useState<SideTab>('inspect');
  /** The colours of each probe's traces, written by the logic analyzer and read by the board. */
  const traceColors = useRef(new Map<string, string[]>());
  const [centerOn, setCenterOn] = useState<{ x: number; y: number; zoom?: number }>();
  /** The right-hand panel can be folded away to give the board its room. */
  const [panelOpen, setPanelOpen] = useState(() => {
    try {
      return localStorage.getItem(PANEL_KEY) !== 'folded';
    } catch {
      return true;
    }
  });
  const foldPanel = (open: boolean) => {
    setPanelOpen(open);
    try {
      localStorage.setItem(PANEL_KEY, open ? 'open' : 'folded');
    } catch {
      /* storage unavailable */
    }
  };
  /** The bridge connects when the Game tab is first opened and then stays connected. */
  const [bridgeOn, setBridgeOn] = useState(false);
  const [watching, setWatchingState] = useState<number | null>(null);
  const [pauseOnBreakpoint, setPauseOnBreakpoint] = useState(true);
  const [bpOpen, setBpOpen] = useState<null | 'import' | 'export' | 'examples'>(null);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [modsOpen, setModsOpen] = useState(false);
  /** The mods the game runs, when the importer was opened from the Game tab. */
  const [modsRunning, setModsRunning] = useState<string[]>([]);
  /** A library entry to open in the workbench. */
  const [workbenchRequest, setWorkbenchRequest] = useState<{ text: string; seq: number; libraryId?: string }>();
  const [toast, setToast] = useState<{ text: string; kind: 'info' | 'warn' | 'bp' } | null>(null);
  const [focusReq, setFocusReq] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);

  interface UndoEntry {
    s: string;
    tick: number;
    probes: Probe[];
    name?: string;
    /** The step replaced the whole board, so probes and name go back with it. */
    board: boolean;
  }
  const undoStack = useRef<UndoEntry[]>(
    // a share link took the place of this board
    startup.replaced ? [{ s: startup.replaced, tick: 0, ...boardInfo(startup.replaced), board: true }] : []
  );
  const redoStack = useRef<UndoEntry[]>([]);
  const editSnapshot = useRef<UndoEntry | null>(null);
  // in the live view the tick belongs to the game, so there is nothing to replay to
  const snap = (board = false): UndoEntry => ({
    s: world.serialize(),
    tick: world.live ? 0 : world.currentTick,
    probes: probesRef.current,
    name: nameRef.current,
    board
  });

  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (text: string, kind: 'info' | 'warn' | 'bp' = 'info') => {
    setToast({ text, kind });
    // a ref: an earlier message's timer must not cut this one short
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), kind === 'info' ? 2500 : 6000);
  };

  // ---------------------------------------------------------------- undo / redo
  const pushUndo = useCallback(
    (board = false) => {
      undoStack.current.push(snap(board));
      if (undoStack.current.length > 100) undoStack.current.shift();
      redoStack.current = [];
    },
    [world]
  );
  /** Before another circuit takes the board: it is no longer the save it was. */
  const pushBoardUndo = () => {
    // another board takes this one's place: it is no longer the one a challenge was made on
    editedChallenge.current = null;
    pushUndo(true);
    setBoardName(undefined);
  };

  const restore = (e: UndoEntry) => {
    const existed = new Set(world.entities.keys());
    world.deserialize(e.s, e.tick);
    setWireId(null); // wires are numbered anew
    if (selectedId !== null && !world.getEntity(selectedId)) setSelectedId(null);
    setSelection((sel) => sel.filter((id) => world.getEntity(id)));
    const present = (p: Probe) => !!world.getEntity(p.entityId);
    if (e.board) {
      setProbes(e.probes.filter(present));
      setBoardName(e.name);
    } else {
      // probes of entities that come back with this step come back with them
      setProbes((ps) => [...ps.filter(present), ...e.probes.filter((p) => !existed.has(p.entityId) && present(p) && !ps.some((q) => q.id === p.id))]);
    }
    rerender();
  };
  const undo = () => {
    const s = undoStack.current.pop();
    if (!s) return showToast('Nothing to undo');
    redoStack.current.push(snap(s.board));
    restore(s);
    showToast('Undone');
  };
  const redo = () => {
    const s = redoStack.current.pop();
    if (!s) return;
    undoStack.current.push(snap(s.board));
    restore(s);
  };

  // ---------------------------------------------------------------- autosave
  const lastSaved = useRef<{ revision: number; probes: Probe[]; name?: string } | null>(null);
  useEffect(() => {
    if (!startup.autosave) return;
    const save = () => {
      const probes = probesRef.current;
      const name = nameRef.current;
      const last = lastSaved.current;
      if (last && last.revision === world.revision && last.probes === probes && last.name === name) return;
      try {
        store.setItem(BOARD_KEY, packBoard(world, { probes, name }));
        lastSaved.current = { revision: world.revision, probes, name };
      } catch {
        notify('Autosave is failing: browser storage is full or blocked. Download the board from Boards to keep it.');
      }
    };
    const id = window.setInterval(save, 1000);
    // the last second's changes, when the page is closed or put away
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', save);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', save);
    };
  }, [world]);

  // ---------------------------------------------------------------- boards
  const currentBoard = (name = nameRef.current) => packBoard(world, { probes: probesRef.current, name });
  const saveBoard = (name: string): string | undefined => {
    try {
      putSave(store, { name, savedAt: Date.now(), data: currentBoard(name) });
    } catch {
      return 'Could not save: browser storage is full or blocked. “Download as a file” still works.';
    }
    setBoardName(name);
    showToast(`Saved as “${name}”`);
  };
  /** Replaces the board with a saved one; throws, changing nothing, if it cannot be read. */
  const loadBoard = (data: string, name?: string) => {
    openBoard(new SimulationWorld(), data);
    stopWatching();
    pushBoardUndo();
    const board = openBoard(world, data);
    setPlaying(false);
    setSelectedId(null);
    setProbes(board.probes);
    setBoardName(name);
    setFocusReq((f) => f + 1);
    rerender();
  };
  /** A share link pasted into the address bar of the open app. */
  const openShared = (hash: string) => {
    let shared: string | null;
    try {
      shared = shareFromHash(hash);
      if (shared === null) throw new Error('unreadable link');
      openBoard(new SimulationWorld(), shared);
    } catch (e) {
      return showToast(linkProblem(e), 'warn');
    }
    const mine = currentBoard();
    if (hasContent(mine)) {
      try {
        const name = keepCopy(store, mine, 'replaced', Date.now());
        notify(`Opened a shared board. Yours is kept in Boards as “${name}” (Ctrl+Z also brings it back).`);
      } catch {
        if (!confirm('There is no room to keep a copy of your board. Open the shared one anyway? Ctrl+Z restores yours until you reload.')) return;
      }
    }
    loadBoard(shared);
  };
  // a share link has done its work once read: left in the address bar, a reload would undo every later edit
  const forgetLink = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);
  useEffect(() => {
    if (window.location.hash.startsWith(SHARE_PREFIX)) forgetLink();
  }, []);
  useEffect(() => {
    const onHash = () => {
      if (!window.location.hash.startsWith(SHARE_PREFIX)) return;
      const hash = window.location.hash;
      forgetLink();
      openShared(hash);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });

  // ---------------------------------------------------------------- breakpoints follow probes
  useEffect(() => {
    world.breakpoints = probes
      .filter((p) => !!p.breakpoint?.enabled && (!!p.signal || p.mode === 'status'))
      .map((p) => ({
        id: p.id,
        entityId: p.entityId,
        connectorId: p.connectorId,
        signal: p.signal,
        mode: p.mode,
        status: p.status,
        name: p.names?.[channelOf(p.mode === 'status' ? undefined : p.signal)],
        comparator: p.breakpoint!.comparator,
        value: p.breakpoint!.value,
        enabled: true
      }));
  }, [probes, world]);

  // ---------------------------------------------------------------- simulation loop
  useEffect(() => {
    if (!playing) return;
    if (world.live) return setPlaying(false);
    let raf = 0;
    let last = performance.now();
    const pacer = new Pacer();
    // playing a stepped test stops at its end; played on from there it is the plain simulation
    const stopAt = () => {
      if (shown && world.script === shown.script) return shown.end;
      const tc = testRun && activeCase(world.bench);
      return tc ? caseLength(tc) : Infinity;
    };
    const toEnd = world.currentTick < stopAt();
    const loop = (now: number) => {
      const r = pacer.frame(world, now - last, tps, toEnd ? stopAt() : Infinity);
      last = now;
      setReached(pacer.reached);
      if (r.ran > 0) rerender();
      if (r.breakpoint) {
        setPlaying(false);
        showToast(`Breakpoint hit at tick ${world.currentTick}: ${world.describeBreakpoint(r.breakpoint)}`, 'bp');
        return;
      }
      if (toEnd && world.currentTick >= stopAt()) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      setReached(undefined);
    };
  }, [playing, tps, testRun, shown, world, rerender]);

  const step = (n = 1) => {
    setPlaying(false);
    const r = world.run(n);
    if (r.breakpoint) showToast(`Breakpoint hit at tick ${world.currentTick}`, 'bp');
    rerender();
  };
  const stepBack = () => {
    setPlaying(false);
    if (!world.stepBackward()) showToast('No earlier history (history keeps the last 3600 ticks)');
    rerender();
  };
  const rewindTo = (tick: number) => {
    setPlaying(false);
    while (world.currentTick > tick && world.stepBackward()) {
      /* rewind */
    }
    rerender();
  };
  const resetSim = () => {
    setPlaying(false);
    world.resetSimulation();
    rerender();
  };

  // ---------------------------------------------------------------- entity actions
  const changed = () => {
    world.touch();
    // entities can also be removed on the board itself
    setProbes((ps) => (ps.every((p) => world.getEntity(p.entityId)) ? ps : ps.filter((p) => world.getEntity(p.entityId))));
    rerender();
  };
  const lockedNotice = () =>
    showToast('That piece is a locked challenge fixture: you can wire it, but not move, rotate or delete it. “Leave challenge” unlocks it.', 'warn');
  const leaveChallenge = () => {
    pushUndo();
    world.leaveChallenge();
    showToast('Challenge left: every piece can be edited now (Ctrl+Z goes back)');
    rerender();
  };
  const rotate = (id: number, ccw = false) => {
    const e = world.getEntity(id);
    if (e?.locked) return lockedNotice();
    if (!e || !e.rotatable) return;
    pushUndo();
    rotateGroup([e], ccw);
    changed();
  };
  const remove = (id: number) => {
    const e = world.getEntity(id);
    if (e?.locked) return lockedNotice();
    if (!e) return;
    pushUndo();
    world.removeEntity(id);
    setProbes((ps) => ps.filter((p) => p.entityId !== id));
    if (selectedId === id) setSelectedId(null);
    changed();
  };
  const removeSelection = () => {
    const ids = selection.filter((id) => world.getEntity(id) && !world.getEntity(id)!.locked);
    if (!ids.length) {
      if (selection.some((id) => world.getEntity(id)?.locked)) lockedNotice();
      return;
    }
    pushUndo();
    ids.forEach((id) => world.removeEntity(id));
    setProbes((ps) => ps.filter((p) => !ids.includes(p.entityId)));
    setSelectedId(null);
    changed();
    showToast(`Removed ${ids.length} entit${ids.length === 1 ? 'y' : 'ies'}`);
  };
  const copySel = (cut = false) => {
    const c = copySelection(world, selection);
    if (!c) return showToast('Nothing selected');
    setClip(c);
    navigator.clipboard?.writeText(clipToString(c)).catch(() => {});
    showToast(`Copied ${c.bp.entities!.length} entit${c.bp.entities!.length === 1 ? 'y' : 'ies'} (also as a Factorio blueprint string)`);
    if (cut) removeSelection();
  };
  const startPaste = (c: Clip | null) => {
    if (!c) return showToast('Clipboard is empty — select entities and press Ctrl+C');
    setClip(c);
    setTool({ mode: 'paste' });
  };
  const rotateSelection = (ccw: boolean) => {
    const ents = selection.map((id) => world.getEntity(id)).filter((e): e is NonNullable<typeof e> => !!e);
    if (!ents.length) return;
    pushUndo();
    rotateGroup(ents, ccw);
    changed();
  };
  const takeSettings = (id: number) => {
    const e = world.getEntity(id);
    if (!e) return;
    settings.current = copySettings(e);
    showToast(`Copied the settings of ${prettyName(e)}: Shift+click another to paste them`);
  };
  const giveSettings = (id: number) => {
    const e = world.getEntity(id);
    if (!e) return;
    if (!settings.current) return showToast('No settings copied yet: Shift+right click an entity first', 'warn');
    if (e.locked) return lockedNotice();
    if (!takesSettings(settings.current, e)) return showToast(`The settings of a ${settings.current.name.replace(/-/g, ' ')} do not fit ${prettyName(e)}`, 'warn');
    pushUndo();
    pasteSettings(world, settings.current, id);
    changed();
    showToast(`Pasted the settings onto ${prettyName(e)}`);
  };
  const entityMenuItems = () => {
    const e = world.getEntity(entityMenu!.entityId);
    if (!e) return null;
    const id = e.id;
    // one of several selected stands for all of them
    const group = selection.length > 1 && selection.includes(id);
    const copy = (cut: boolean) => {
      const c = copySelection(world, group ? selection : [id]);
      if (!c) return;
      setClip(c);
      navigator.clipboard?.writeText(clipToString(c)).catch(() => {});
      showToast(`Copied (also as a Factorio blueprint string)`);
      if (!cut) return;
      if (group) removeSelection();
      else remove(id);
    };
    return {
      title: group ? `${selection.length} entities` : prettyName(e),
      items: [
        ...(group ? [] : [{ label: 'Configure', hint: 'E', run: () => openEditor(id) }]),
        ...(!e.locked && (group || e.rotatable) ? [{ label: 'Rotate', hint: 'R', run: () => (group ? rotateSelection(false) : rotate(id)) }] : []),
        ...(group ? [] : [{ label: 'Copy settings', hint: 'Shift+right click', run: () => takeSettings(id) }]),
        ...(!group && !e.locked && settings.current && takesSettings(settings.current, e) ? [{ label: 'Paste settings', hint: 'Shift+click', run: () => giveSettings(id) }] : []),
        { label: 'Copy', hint: 'Ctrl+C', run: () => copy(false) },
        ...(e.locked && !group ? [] : [
          { label: 'Cut', hint: 'Ctrl+X', run: () => copy(true) },
          { label: 'Delete', hint: 'Del', run: () => (group ? removeSelection() : remove(id)) }
        ])
      ]
    };
  };
  const openEditor = (id: number) => {
    editSnapshot.current = snap();
    setEditingId(id);
  };
  const closeEditor = () => {
    if (editSnapshot.current && editSnapshot.current.s !== world.serialize()) {
      undoStack.current.push(editSnapshot.current);
      redoStack.current = [];
    }
    editSnapshot.current = null;
    setEditingId(null);
  };
  /** Without a signal the whole pin is plotted. */
  const addProbe = (entityId: number, connectorId: number, signal: SignalID | undefined, mode: Probe['mode'], status?: string) => {
    const key = (s?: SignalID) => (s ? signalKey(s) : '');
    setProbes((ps) => {
      if (ps.some((p) => p.entityId === entityId && p.connectorId === connectorId && p.mode === mode && p.status === status && key(p.signal) === key(signal))) return ps;
      // one that no trace shown has, as long as the palette lasts
      const color = freeColor(ps.flatMap((p) => traceColors.current.get(p.id) ?? [p.color]));
      return insertProbe(ps, { id: `p${Date.now()}${Math.random()}`, entityId, connectorId, signal, mode, status, color });
    });
    setScopeOpen(true);
  };
  const cycleWireView = () => {
    setWireView((v) => {
      const next: WireView = v === 'normal' ? 'dim' : v === 'dim' ? 'focus' : 'normal';
      showToast(`Wires: ${next === 'normal' ? 'all visible' : next === 'dim' ? 'dimmed (selection highlighted)' : 'only the selected / hovered entity'}`);
      return next;
    });
  };
  // ---------------------------------------------------------------- stepping through a test
  /** The case being stepped through, as long as the board still runs it. */
  const stepped = testRun && !world.script && !world.live && world.bench.live && world.bench.activeCaseId === testRun.caseId ? activeCase(world.bench) : undefined;
  const progress = stepped ? checkProgress(world, stepped) : [];
  // another case chosen, stimuli switched off, another board or the live view: the stepping is over
  useEffect(() => {
    if (!testRun || stepped) return;
    // choosing another case leaves the stimuli as they were set before the stepping
    const chosen = world.bench.activeCaseId !== testRun.caseId && world.bench.cases.some((c) => c.id === testRun.caseId);
    if (chosen && !world.live) {
      world.bench.live = testRun.wasLive;
      world.touch();
      rerender();
    }
    setTestRun(null);
  });
  /** An edit of the test bench; during a stepped test the run follows it. */
  const editBench = (fn: () => void) => {
    if (stepped && world.editTest(fn)) showToast(`The test was run again up to tick ${world.currentTick} with the changed stimuli`);
    else if (!stepped) {
      fn();
      world.touch();
    }
    rerender();
  };
  const wire = wireId === null ? undefined : world.getAllWires().find((w) => w.id === wireId);
  const openWire = (id: string) => {
    setSelectedId(null);
    setWireId(id);
    setSideTab('inspect');
    foldPanel(true);
  };
  const pinMenuItems = () => {
    const { entityId, connectorId } = pinMenu!;
    const e = world.getEntity(entityId);
    if (!e) return null;
    const pin = pins(e).find((p) => p.connectorId === connectorId);
    if (!pin) return null;
    const at = stepped ? world.currentTick : undefined;
    return {
      title: `${prettyName(e)} · ${pin.kind === 'io' ? '' : `${pin.kind} `}${pin.color} pin`,
      items: [
        {
          label: 'Show in the Inspector',
          run: () => {
            setSelectedId(entityId);
            openTab('inspect');
          }
        },
        { label: 'Add to the logic analyzer', run: () => addProbe(entityId, connectorId, undefined, 'network') },
        { label: '⚡ Inject a test stimulus', run: () => benchEdit(() => addStimulus(world, entityId, connectorId, at ?? 0)) },
        { label: '✓ Make a test check', run: () => benchEdit(() => addCheck(world, entityId, connectorId, 'network', at)) },
        ...(e.kind === 'lamp' ? [{ label: '✓ Check that the lamp is lit', run: () => benchEdit(() => addCheck(world, entityId, 1, 'lamp', at)) }] : [])
      ]
    };
  };
  /** A pin of the board was clicked while a stimulus or check waited for one. */
  const finishPick = (entityId: number, connectorId: number) => {
    if (tool.mode !== 'pick') return;
    const request = tool.request;
    const e = world.getEntity(entityId);
    if (!e) return;
    if (request.lampOnly && e.kind !== 'lamp') return showToast('Pick a lamp', 'warn');
    editBench(() => applyPick(world, request, entityId, connectorId, stepped ? tick : undefined));
    setTool({ mode: 'select' });
  };
  /** Selects the entity of a stimulus or check and brings its pin to the middle of the board, close enough to see it. */
  /** Brings a point of the board to the middle of the view, close enough to see it. */
  const centerAt = (x: number, y: number) => setCenterOn({ x, y, zoom: 24 });
  /** Where a probe is: its pin, or the entity for a state. */
  const showProbe = (p: Probe) => {
    const e = world.getEntity(p.entityId);
    if (!e) return showToast('That probe\'s entity is not on the board any more', 'warn');
    const at = (p.mode === 'status' ? undefined : pinPosition(e, p.connectorId)) ?? e.position;
    centerAt(at.x, at.y);
  };
  const showFixture = (entityId: number, connectorId: number) => {
    const e = world.getEntity(entityId);
    if (!e) return showToast('That entity is not on the board any more: pick another pin', 'warn');
    setSelectedId(entityId);
    const at = pinPosition(e, connectorId) ?? e.position;
    centerAt(at.x, at.y);
  };
  const benchEdit = (fn: () => void) => {
    editBench(fn);
    openTab('tests');
  };
  const stepThrough = (caseId: string) => {
    const wasLive = stepped ? testRun!.wasLive : world.bench.live;
    stopWatching();
    setPlaying(false);
    world.endScript();
    world.bench.activeCaseId = caseId;
    world.bench.live = true;
    world.resetSimulation();
    setTestRun({ caseId, wasLive });
    rerender();
  };
  const stopStepping = () => {
    if (!testRun) return;
    setPlaying(false);
    world.bench.live = testRun.wasLive;
    world.touch();
    setTestRun(null);
    rerender();
  };
  // ---------------------------------------------------------------- challenges
  const showing = shown && world.script === shown.script && !world.live ? shown : null;
  /** Shows a test of the challenge on the board, run from tick 0 and stopped at `tick`. */
  const showTest = (caseIndex: number | undefined, tick: number) => {
    stopWatching();
    stopStepping();
    setPlaying(false);
    world.endScript();
    const def = world.challengeDef;
    let next: Omit<NonNullable<typeof shown>, 'revision'>;
    if (def && caseIndex !== undefined) {
      // tried on a copy first, so that nothing is added to undo when the fixtures are as they should be
      if (restoreFixtures(world.clone(), def)) {
        pushUndo();
        restoreFixtures(world, def);
        showToast('The fixtures were set back to what the challenge has them (Ctrl+Z goes back)');
      }
      const testCase = def.cases[caseIndex];
      next = { script: { testCase }, caseIndex, end: caseLength(testCase) };
    } else {
      const level = PUZZLE_LEVELS.find((l) => l.id === world.challenge);
      if (!level) return;
      const run = recordLevel(world, level);
      next = { script: { drive: run.drive }, level: run, end: run.end };
    }
    world.startScript(next.script);
    world.replayTo(Math.min(tick, next.end));
    setShown({ ...next, revision: world.revision });
    rerender();
  };
  const stopShowing = () => {
    setPlaying(false);
    world.endScript();
    setShown(null);
    rerender();
  };
  // an edit of the circuit during a shown test runs it again up to the same tick; another board ends it
  useEffect(() => {
    if (!shown) return;
    if (world.script !== shown.script) return setShown(null);
    if (world.revision === shown.revision || world.live) return;
    const tick = world.currentTick;
    // a level's test is recorded again: what it finds depends on the circuit
    let { script, level, end } = shown;
    if (level) {
      const found = PUZZLE_LEVELS.find((l) => l.id === world.challenge);
      if (!found) return stopShowing();
      world.endScript();
      level = recordLevel(world, found);
      script = { drive: level.drive };
      end = level.end;
    }
    world.startScript(script);
    world.replayTo(Math.min(tick, end));
    setShown({ ...shown, script, level, end, revision: world.revision });
    rerender();
  });

  const refreshChallenges = () => setMine(listChallenges(store));
  useEffect(refreshChallenges, []);
  const shareChallenge = (c: StoredChallenge) => {
    let url: string;
    try {
      url = challengeLink(`${window.location.origin}${window.location.pathname}`, c.def);
    } catch (e) {
      return showToast(`${(e as Error).message} Download it as a file instead.`, 'warn');
    }
    navigator.clipboard?.writeText(url).then(
      () => showToast(`Link to “${c.def.title}” copied: it holds its pieces and tests, not your solution`),
      () => showToast('Could not access the clipboard: download it as a file instead', 'warn')
    );
  };
  const saveChallenge = (c: StoredChallenge, copyLink: boolean): string | undefined => {
    try {
      putChallenge(store, c);
    } catch {
      return 'Could not save: browser storage is full or blocked.';
    }
    editedChallenge.current = c.def.id;
    refreshChallenges();
    setChallengeEditor(null);
    openTab('challenges');
    if (copyLink) shareChallenge(c);
    else showToast(`Challenge “${c.def.title}” saved under Challenges`);
  };
  /** The editor on the board on screen: a new challenge, or the one this board was last saved or opened as. */
  const newChallenge = (update = false) => {
    stopShowing();
    const existing = update ? listChallenges(store).find((c) => c.def.id === editedChallenge.current) : undefined;
    setChallengeEditor({ existing });
  };
  const editChallenge = (c: StoredChallenge) => {
    if (world.entities.size > 0 && !confirm(`Edit “${c.def.title}”? The current board will be replaced (Ctrl+Z restores it).`)) return;
    stopShowing();
    loadBoard(c.solution ?? editableBoard(c.def));
    editedChallenge.current = c.def.id;
    setChallengeEditor({ existing: c });
  };
  /** A solution someone sent: its challenge is kept, and the solution put on the board to run. */
  const importSolution = (text: string): string | undefined => {
    let file;
    try {
      file = readSolution(text);
    } catch (e) {
      return (e as Error).message;
    }
    const builtin = 'builtin' in file.challenge ? PUZZLE_LEVELS.find((l) => l.id === (file.challenge as { builtin: string }).builtin) : undefined;
    if ('builtin' in file.challenge && !builtin) return `This solution is for “${file.challenge.title}”, a challenge this CNSim does not have. A newer version may.`;
    const def = 'def' in file.challenge ? receiveChallenge(store, file.challenge.def, Date.now()) : undefined;
    refreshChallenges();
    const title = builtin?.title ?? def!.title;
    if (world.entities.size > 0 && !confirm(`Open this solution of “${title}”? The current board will be replaced (Ctrl+Z restores it).`)) return undefined;
    pushBoardUndo();
    stopShowing();
    try {
      world.deserialize(file.board);
    } catch {
      return 'The board in this solution cannot be opened.';
    }
    if (def) {
      world.challenge = def.id;
      world.challengeDef = def;
      // the pieces the challenge gives are as it has them, whatever the file says
      restoreFixtures(world, def);
    } else {
      world.challengeDef = undefined;
      world.challenge = builtin!.id;
    }
    world.resetSimulation();
    setProbes([]);
    setSelectedId(null);
    setBoardName(undefined);
    setFocusReq((f) => f + 1);
    rerender();
    showToast(`A solution of “${title}” is on the board: Run tests to see its figures`);
    return undefined;
  };
  const importChallenge = (text: string): string | undefined => {
    if (isSolutionText(text)) return importSolution(text);
    try {
      const def = receiveChallenge(store, parseChallenge(text), Date.now());
      refreshChallenges();
      showToast(`“${def.title}” added under Challenges`);
    } catch (e) {
      return (e as Error).message;
    }
  };
  /** A challenge link was opened: keep it, and play it unless the board is worth asking about. */
  const openChallengeLink = (hash: string) => {
    try {
      const def = receiveChallenge(store, parseChallenge(hash), Date.now());
      refreshChallenges();
      openTab('challenges');
      if (world.entities.size > 0 && !confirm(`Play the challenge “${def.title}”? The current board will be replaced (Ctrl+Z restores it). It is kept under Challenges either way.`)) return;
      pushBoardUndo();
      stopShowing();
      setupChallenge(world, def);
      setProbes([]);
      setSelectedId(null);
      setBoardName(undefined);
      setFocusReq((f) => f + 1);
      rerender();
    } catch (e) {
      showToast((e as Error).message, 'warn');
    }
  };
  const takeLink = () => {
    if (!window.location.hash.startsWith(CHALLENGE_PREFIX)) return;
    const hash = window.location.hash;
    forgetLink();
    openChallengeLink(hash);
  };
  useEffect(takeLink, []);
  useEffect(() => {
    window.addEventListener('hashchange', takeLink);
    return () => window.removeEventListener('hashchange', takeLink);
  });
  const challengeBar = () => {
    if (!showing) return null;
    const tick = world.currentTick;
    const { level, caseIndex, end } = showing;
    const testCase = showing.script.testCase;
    const common = {
      world,
      playing,
      end,
      onPoint: setPointed,
      onRestart: () => showTest(caseIndex, 0),
      onBack: stepBack,
      onStep: () => step(1),
      onPlay: () => setPlaying(!playing),
      onToEnd: () => step(Math.max(0, end - world.currentTick)),
      onStop: stopShowing
    };
    const checkTicks = level ? level.report.log.map((l) => l.tick) : testCase!.checks.map((c) => c.from);
    const onNextCheck = () => step(Math.max(0, Math.min(end, ...checkTicks.filter((t) => t > tick)) - tick));
    if (!level) {
      const progress = checkProgress(world, testCase!);
      const failed = progress.find((p) => p.state === 'failed');
      const check = failed && testCase!.checks.find((c) => c.id === failed.checkId);
      return (
        <TestRunBar
          {...common}
          name={testCase!.name}
          testCase={testCase}
          progress={progress}
          onNextCheck={onNextCheck}
          note={check && { ok: false, text: `At tick ${failed!.failTick} got ${failed!.actual}, expected ${checkWords(world, check)}` }}
        />
      );
    }
    const progress = level.report.log.map((l, i) => ({
      checkId: `${i}`,
      state: l.tick > tick ? ('pending' as const) : l.ok ? ('passed' as const) : ('failed' as const),
      evaluated: l.tick > tick ? 0 : 1
    }));
    const set = new Map(level.changes.filter((c) => c.tick < tick).map((c) => [c.id, c]));
    const lines = Array.from(set.values(), (c) => {
      const values = (c.filters ?? c.items ?? []).map(([signal, count]) => `${signalDisplay(signal).label} = ${count}`).join(', ');
      return `${pieceName(world, c.id)}: ${values || 'empty'}`;
    });
    const last = level.report.log.filter((l) => l.tick <= tick).pop();
    return (
      <TestRunBar
        {...common}
        name={PUZZLE_LEVELS.find((l) => l.id === world.challenge)?.title ?? 'Challenge test'}
        lines={lines}
        progress={progress}
        onNextCheck={onNextCheck}
        note={last && { ok: last.ok, text: `Tick ${last.tick}: ${last.text}` }}
      />
    );
  };

  const clearBoard = () => {
    if (!confirm('Remove every entity from the board? (Ctrl+Z restores it)')) return;
    pushBoardUndo();
    world.clear();
    setSelectedId(null);
    setProbes([]);
    rerender();
  };

  // ---------------------------------------------------------------- live bridge
  const liveRef = useRef({
    capture: null as number | null,
    revision: 0,
    started: false,
    hit: false,
    ids: undefined as number[] | undefined,
    stream: new LiveStream(),
    /** Asked the game for a full frame and not received it yet. */
    resync: false,
    /** The game numbers its frames, so it reports every tick it can (mod 0.6.0 and later). */
    numbered: false
  });
  /** The board sent to the game to be followed: its blueprint and its entity ids by blueprint number. */
  const sentRef = useRef<{ bp: string; ids: number[] } | null>(null);
  const [following, setFollowing] = useState<'placing' | 'looking' | null>(null);
  const repaint = useRef(0);
  const setWatching = (capture: number | null, ids?: number[]) => {
    liveRef.current = { capture, revision: world.revision, started: false, hit: false, ids, stream: new LiveStream(), resync: false, numbered: false };
    setWatchingState(capture);
  };
  const askGame = async (message: Parameters<typeof bridge.send>[0]) => {
    const problem = await bridge.send(message);
    if (problem) showToast(problem, 'warn');
  };
  const stopWatching = () => {
    if (liveRef.current.capture === null) return;
    setWatching(null);
    if (world.live) world.resetSimulation();
    askGame({ t: 'unwatch' });
    rerender();
  };
  const onFrame = (frame: GameFrame) => {
    const live = liveRef.current;
    if (live.capture !== frame.capture) return;
    // the board must still be the one that was loaded for this selection, untouched
    if (live.started ? !world.live : world.revision !== live.revision) return stopWatching();
    const shown = live.stream.take(frame);
    if (shown === 'resync') {
      if (!live.resync) askGame({ t: 'refresh' });
      live.resync = true;
      return;
    }
    live.resync = false;
    live.numbered = frame.seq !== undefined;
    live.started = true;
    const ids = live.ids;
    const { breakpoint } = world.applyLiveFrame(ids ? renumberFrame(shown, (n) => ids[n - 1]) : shown);
    if (breakpoint && !live.hit) {
      showToast(`Breakpoint hit at game tick ${frame.tick}: ${world.describeBreakpoint(breakpoint)}`, 'bp');
      if (pauseOnBreakpoint && !frame.paused) askGame({ t: 'pause' });
    }
    live.hit = !!breakpoint;
    // several frames may arrive between two paints
    if (!repaint.current) {
      repaint.current = requestAnimationFrame(() => {
        repaint.current = 0;
        rerender();
      });
    }
  };
  const bridge = useGameBridge(bridgeOn, {
    onFrame,
    onCapture: (c) => {
      // asked for with Join: load the circuit another player watches, and watch it too
      if (c.shared) {
        loadCapture(c, true);
        return showToast(`Watching with ${c.owner ?? 'the others'}. Ctrl+Z brings your board back.`);
      }
      if (c.id === undefined) {
        // a blueprint or book held in the game: it goes to the library
        try {
          const { entry, existed } = addToLibrary(store, c.bp, 'game', Date.now());
          return showToast(`“${entry.label}” arrived from the game${existed ? ', already in your library' : ' and is in your library'}: press B to see it`);
        } catch (e) {
          return showToast(`A blueprint arrived from the game, but it could not be kept in the library: ${(e as Error).message} Open the Game tab to load it.`, 'warn');
        }
      }
      showToast(`${c.count} entities arrived from the game: open the Game tab to load them`);
    },
    onFollow: (found) => {
      const sent = sentRef.current;
      if (!sent) return;
      sentRef.current = null;
      setFollowing(null);
      if (world.exportBlueprint() !== sent.bp) {
        askGame({ t: 'unwatch' });
        return showToast('The board changed since it was sent: send it again', 'warn');
      }
      setPlaying(false);
      setWatching(found.id, sent.ids);
      askGame({ t: 'watch', capture: found.id, every: 1 });
      showToast(found.count < found.of ? `Following: ${found.count} of ${found.of} combinators and stations found` : 'Following the board in the game');
      rerender();
    },
    onNotice: (m) => {
      if (m.t === 'done' && m.re === 'watch-ended') {
        if (liveRef.current.capture !== null) stopWatching();
        showToast(`Factorio: ${m.message ?? 'the shared watch ended'}`, 'warn');
      } else if (m.t === 'error') {
        if (m.re === 'follow') {
          sentRef.current = null;
          setFollowing(null);
        }
        showToast(`Factorio: ${m.message}`, 'warn');
      }
      else if (m.re === 'blueprint') {
        const long = longWires(world).length;
        if (long) showToast(`The blueprint is in your cursor in Factorio, but ${longWireWarning(long)}.`, 'warn');
        else showToast('The blueprint is in your cursor in Factorio');
      }
    }
  });
  /** Sends the board to the game to follow it: as a blueprint to place, or to be found there. */
  const followBoard = async (place: boolean) => {
    if (!world.entities.size) return showToast('The board is empty');
    stopWatching();
    setPlaying(false);
    const ids = Array.from(world.entities.keys()).sort((a, b) => a - b);
    sentRef.current = { bp: world.exportBlueprint(), ids };
    setFollowing(place ? 'placing' : 'looking');
    const long = place ? longWires(world).length : 0;
    if (long) showToast(longWireWarning(long), 'warn');
    const problem = await bridge.send({ t: 'follow', bp: sentRef.current.bp, place });
    if (problem) {
      cancelFollow();
      showToast(problem, 'warn');
    }
  };
  const cancelFollow = () => {
    sentRef.current = null;
    setFollowing(null);
    askGame({ t: 'unwatch' });
  };
  const loadCapture = (capture: Pick<ReceivedCapture, 'bp' | 'id'>, watch: boolean) => {
    stopWatching();
    if (sentRef.current) cancelFollow();
    pushBoardUndo();
    let warnings: string[];
    try {
      warnings = world.loadBlueprint(capture.bp);
    } catch (e) {
      return showToast((e as Error).message, 'warn');
    }
    setPlaying(false);
    setSelectedId(null);
    setProbes([]);
    setFocusReq((f) => f + 1);
    if (watch && capture.id !== undefined) {
      setWatching(capture.id);
      askGame({ t: 'watch', capture: capture.id, every: 1 });
    } else if (warnings.length) showToast(warnings.join(' · '), 'warn');
    rerender();
  };
  // an edit or reset ends the live view in the engine: tell the game too
  useEffect(() => {
    if (liveRef.current.started && !world.live) stopWatching();
  });

  // the Trains tab is there only for boards with trains
  const hasTrains = world.trains.trains.length > 0 || !!world.liveTrains?.length;
  const selectLiveTrain = (id: number) => {
    setSelectedId(null);
    setLiveTrain(id);
    setSideTab('inspect');
  };
  const tabs = SIDE_TABS.filter((t) => t !== 'trains' || hasTrains);
  const sideTab: SideTab = tabs.includes(chosenTab) ? chosenTab : 'inspect';

  /** Shows a tab of the right-hand panel, unfolding it if need be. */
  const openTab = (tab: SideTab) => {
    setSideTab(tab);
    if (tab === 'game') setBridgeOn(true);
    foldPanel(true);
  };

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault(); // not the browser's "save page"
        if (editingId !== null || bpOpen || boardsOpen || workbenchOpen || libraryOpen || modsOpen || challengeEditor) return;
        const known = boardName !== undefined && listSaves(store).some((s) => s.name === boardName);
        const problem = known ? saveBoard(boardName) : undefined;
        if (!known) setBoardsOpen(true);
        else if (problem) showToast(problem, 'warn');
        return;
      }
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (editingId !== null || bpOpen || boardsOpen || workbenchOpen || libraryOpen || modsOpen || challengeEditor) return;
      const k = e.key;
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lk = k.toLowerCase();
        if (lk === 'c') { e.preventDefault(); copySel(false); }
        else if (lk === 'x') { e.preventDefault(); copySel(true); }
        else if (lk === 'a') { e.preventDefault(); selectMany(Array.from(world.entities.keys())); }
        return;
      }
      // the game's own keys for taking a wire in hand
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyR' || e.code === 'KeyG')) {
        e.preventDefault();
        setTool({ mode: 'wire', color: e.code === 'KeyR' ? 'red' : 'green' });
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const under = hoveredId.current === null ? undefined : world.getEntity(hoveredId.current);
      if (k === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (k === '.' || k === 'ArrowRight') step(e.shiftKey ? 10 : 1);
      else if (k === ',' || k === 'ArrowLeft') stepBack();
      else if ((k === 'q' || k === 'Q') && tool.mode === 'select' && under) {
        // pipette: take one like the entity under the pointer, facing the same way
        setPlaceDir(under.direction);
        setTool({ mode: 'place', name: under.name });
      }
      else if (k === 'Escape' || k === 'q' || k === 'Q') {
        if (tool.mode === 'select' && (selection.length || wireId)) setSelectedId(null);
        if (k === 'Escape') {
          setMeasured(null);
          setTimed(null);
        }
        setTool({ mode: 'select' });
      }
      else if (k === 'v' || k === 'V') setTool({ mode: 'select' });
      else if (k === '1') setTool({ mode: 'wire', color: 'red' });
      else if (k === '2') setTool({ mode: 'wire', color: 'green' });
      else if (k === 'x' || k === 'X') setTool({ mode: 'cutter' });
      else if (k === 'm' || k === 'M') takeMeasureTool();
      else if (k === 't' || k === 'T') setTool({ mode: 'stopwatch' });
      else if (k === 'r' || k === 'R') {
        if (tool.mode === 'place') setPlaceDir((d) => (d + (e.shiftKey ? 12 : 4)) % 16);
        else if (selection.length > 1 && (!under || selection.includes(under.id))) rotateSelection(e.shiftKey);
        // as in the game, the entity under the pointer, else the selected one
        else if (under) rotate(under.id, e.shiftKey);
        else if (selectedId !== null) rotate(selectedId, e.shiftKey);
      } else if (k === 'Delete' || k === 'Backspace') {
        if (selection.length > 1) removeSelection();
        else if (selectedId !== null) remove(selectedId);
      } else if (k === 'e' || k === 'E' || k === 'Enter') {
        if (selectedId !== null) openEditor(selectedId);
      } else if (k === 'Tab') {
        e.preventDefault();
        setAltMode((a) => !a);
      } else if (e.shiftKey && e.code === 'KeyW') cycleWireView();
      // W, A, S and D move the view (the board's canvas listens for them)
      else if (k === '?') setHelpOpen((h) => !h);
      else if (k === 'f' || k === 'F') setFocusReq((f) => f + 1);
      else if (k === 'b' || k === 'B') setLibraryOpen(true);
      else {
        const entry = PALETTE.find((p) => p.hotkey === k);
        if (entry) takeEntity(entry.name);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Alt tapped by itself toggles alt mode, as in the game
  const altAlone = useRef(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => (altAlone.current = e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey);
    const up = (e: KeyboardEvent) => {
      if (e.key !== 'Alt' || !altAlone.current) return;
      altAlone.current = false;
      if (editingId !== null || bpOpen || boardsOpen || workbenchOpen || libraryOpen || modsOpen || challengeEditor) return;
      e.preventDefault(); // not the browser's menu
      setAltMode((a) => !a);
    };
    const away = () => (altAlone.current = false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', away);
    window.addEventListener('mousedown', away);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', away);
      window.removeEventListener('mousedown', away);
    };
  });

  // Ctrl+V: a blueprint string from the system clipboard (e.g. copied in Factorio) or the board clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (editingId !== null || bpOpen || boardsOpen || workbenchOpen || libraryOpen || modsOpen || challengeEditor) return;
      const text = e.clipboardData?.getData('text') ?? '';
      let fromText: Clip | null = null;
      try {
        fromText = text ? clipFromText(text) : null;
      } catch (problem) {
        e.preventDefault();
        return showToast((problem as Error).message, 'warn');
      }
      e.preventDefault();
      startPaste(fromText ?? clip);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const editing = editingId !== null ? world.getEntity(editingId) ?? null : null;
  const tick = world.currentTick;

  return (
    <div className="flex flex-col h-screen w-screen bg-zinc-950 text-zinc-100 overflow-hidden select-none">
      {/* ---------------------------------------------------------------- header */}
      <header className="h-12 bg-zinc-900 border-b border-zinc-800 px-3 flex items-center gap-3 z-20 shrink-0">
        <div className="flex items-center gap-2 mr-2">
          <div className="w-7 h-7 rounded bg-gradient-to-br from-amber-500 to-orange-700 flex items-center justify-center border border-amber-400/40">
            <span className="font-mono font-black text-[10px] text-zinc-950">CN</span>
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-sm">CNSim</span>
              <VersionBadge store={store} onNewer={(v) => showToast(`CNSim ${v} is out: click the version next to the name for the link`)} />
            </div>
            <div className="text-[9px] text-zinc-500">Factorio 2.x circuit simulator</div>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-zinc-950 px-1.5 py-1 rounded-lg border border-zinc-800">
          <HBtn onClick={stepBack} title="Step back 1 tick (, or ←)">
            <StepBack className="w-4 h-4" />
          </HBtn>
          <button
            onClick={() => setPlaying(!playing)}
            disabled={world.live}
            title={world.live ? 'The board is showing the game (reset or edit to simulate again)' : 'Play / pause (Space)'}
            className={`px-3 py-1 rounded font-semibold text-xs flex items-center gap-1.5 disabled:opacity-40 ${playing ? 'bg-amber-500 text-zinc-950' : 'bg-emerald-600 hover:bg-emerald-500 text-white'}`}
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'Pause' : 'Run'}
          </button>
          <HBtn onClick={() => step(1)} title="Step 1 tick (. or →)">
            <StepForward className="w-4 h-4" />
          </HBtn>
          <HBtn onClick={() => step(60)} title="Step 60 ticks (1 s)">
            <FastForward className="w-4 h-4" />
          </HBtn>
          <HBtn onClick={resetSim} title="Reset simulation to tick 0 (keeps the circuit)">
            <RotateCcw className="w-4 h-4" />
          </HBtn>
          <div className="w-px h-5 bg-zinc-800 mx-1" />
          <select value={tps} onChange={(e) => setTps(Number(e.target.value))} title="Simulation speed (ticks per second)" className="bg-zinc-900 border border-zinc-700 rounded text-[11px] px-1 py-0.5 font-mono">
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s === 60 ? '60 UPS (1×)' : `${s} UPS (${s / 60 >= 1 ? `${s / 60}×` : `1/${60 / s}×`})`}
              </option>
            ))}
          </select>
          {reached !== undefined && (
            <span className="text-[11px] font-mono text-amber-400 whitespace-nowrap" title="This board is too large for that speed here: it runs as fast as it can">
              runs {reached}
            </span>
          )}
          <div className="px-2 font-mono text-[11px] text-zinc-400 min-w-[110px]">
            {world.live && <span className="mr-1 px-1 rounded bg-red-600 text-white text-[9px] font-bold">LIVE</span>}
            tick <span className="text-amber-400 font-bold">{tick}</span>
            {!world.live && <span className="text-zinc-600"> · {(tick / 60).toFixed(2)}s</span>}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <HBtn onClick={undo} title="Undo (Ctrl+Z)">
            <Undo2 className="w-4 h-4" />
          </HBtn>
          <HBtn onClick={redo} title="Redo (Ctrl+Shift+Z)">
            <Redo2 className="w-4 h-4" />
          </HBtn>
          <HBtn onClick={() => setAltMode(!altMode)} title="Alt mode: show settings and outputs on the board (Tab)" active={altMode}>
            {altMode ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </HBtn>
          <HBtn onClick={cycleWireView} title={`Wire display: ${wireView} (Shift+W cycles all / dimmed / focus)`} active={wireView !== 'normal'}>
            <Spline className={`w-4 h-4 ${wireView === 'focus' ? 'text-sky-300' : ''}`} />
          </HBtn>
        </div>

        <div className="flex-1" />
        <button
          onClick={() => setBoardsOpen(true)}
          title="Save, open and download boards (Ctrl+S saves)"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 shrink-0"
        >
          <Save className="w-3.5 h-3.5 text-amber-400 shrink-0" /> <span className="hidden xl:inline truncate max-w-40">{boardName ?? 'Boards'}</span>
        </button>
        <button onClick={() => setBpOpen('examples')} className="px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700">
          Examples
        </button>
        <button
          onClick={() => setLibraryOpen(true)}
          title="Blueprint library (B): blueprints and books sent from the game or kept here"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 shrink-0"
        >
          <BookOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" /> <span className="hidden xl:inline">Library</span>
        </button>
        <button
          onClick={() => {
            setModsRunning(bridge.status?.mods ?? []);
            setModsOpen(true);
          }}
          title="Mods: import the entities, signals and recipes of the mods you have installed"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 shrink-0"
        >
          <Blocks className="w-3.5 h-3.5 text-amber-400 shrink-0" /> <span className="hidden xl:inline">Mods</span>
        </button>
        <button
          onClick={() => setWorkbenchOpen(true)}
          title="Blueprint workbench: what a blueprint takes to build, and orders for it"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 shrink-0"
        >
          <Package className="w-3.5 h-3.5 text-amber-400 shrink-0" /> <span className="hidden xl:inline">Workbench</span>
        </button>
        <button
          onClick={() => {
            let url: string;
            try {
              url = `${window.location.origin}${window.location.pathname}${SHARE_PREFIX}${encodeShare(currentBoard(''))}`;
            } catch (e) {
              return showToast(`${(e as Error).message} Download it as a file instead (Boards).`, 'warn');
            }
            navigator.clipboard?.writeText(url).then(
              () => showToast(url.length > 8000 ? `Link copied (${url.length} chars — very long, some apps may cut it)` : 'Share link copied: it contains the whole board'),
              () => showToast('Could not access the clipboard', 'warn')
            );
          }}
          title="Copy a link that opens this exact board (circuit, test bench and chest contents)"
          className="px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700"
        >
          Share
        </button>
        <HBtn onClick={clearBoard} title="Clear board">
          <Trash2 className="w-4 h-4" />
        </HBtn>
        <HBtn onClick={() => setHelpOpen(true)} title="Help & shortcuts (?)">
          <HelpCircle className="w-4 h-4" />
        </HBtn>
      </header>

      <div className="flex-1 flex min-h-0 relative">
        {/* ---------------------------------------------------------------- toolbar */}
        <aside className="w-14 bg-zinc-900 border-r border-zinc-800 flex flex-col items-center py-2 gap-1.5 shrink-0 overflow-y-auto">
          <ToolBtn active={tool.mode === 'select'} onClick={() => setTool({ mode: 'select' })} title="Select / move (V, Esc)">
            <MousePointer2 className="w-4 h-4" />
          </ToolBtn>
          <ToolBtn active={tool.mode === 'wire' && tool.color === 'red'} onClick={() => setTool({ mode: 'wire', color: 'red' })} title="Red wire (1 or Alt+R) — click pin after pin">
            <span className="w-4 h-1.5 rounded-full bg-red-500 rotate-[-30deg]" />
          </ToolBtn>
          <ToolBtn active={tool.mode === 'wire' && tool.color === 'green'} onClick={() => setTool({ mode: 'wire', color: 'green' })} title="Green wire (2 or Alt+G) — click pin after pin">
            <span className="w-4 h-1.5 rounded-full bg-emerald-500 rotate-[-30deg]" />
          </ToolBtn>
          <ToolBtn active={tool.mode === 'measure'} onClick={takeMeasureTool} title="Measure (M) — drag a rectangle over a circuit, or click an entity: its size, timing and run cost. With entities selected, measures them at once">
            <Calculator className="w-4 h-4" />
          </ToolBtn>
          <ToolBtn active={tool.mode === 'stopwatch'} onClick={() => setTool({ mode: 'stopwatch' })} title="Stopwatch (T) — click an input pin, then an output pin: how many ticks a change at the input takes to change the output">
            <Timer className="w-4 h-4" />
          </ToolBtn>
          <div className="w-8 h-px bg-zinc-800 my-1" />
          {PALETTE.map((p) => (
            <ToolBtn
              key={p.name}
              active={tool.mode === 'place' && tool.name === p.name}
              onClick={() => takeEntity(p.name)}
              title={`${p.label}${p.hotkey ? ` (${p.hotkey})` : ''} — R to rotate`}
            >
              <EntityIcon name={p.name} size={28} fallback={p.short} />
              {p.hotkey && <span className="absolute bottom-0 right-0.5 text-[8px] text-zinc-500">{p.hotkey}</span>}
            </ToolBtn>
          ))}
          <div className="w-8 h-px bg-zinc-800 my-1" />
          <ToolBtn active={paletteOpen || (tool.mode === 'place' && !PALETTE.some((p) => p.name === tool.name))} onClick={() => setPaletteOpen((o) => !o)} title="All entities — belts, inserters, trains, machines…">
            <span className="text-lg leading-none">⋯</span>
          </ToolBtn>
        </aside>
        {paletteOpen && (
          <EntityPalette
            current={tool.mode === 'place' ? tool.name : undefined}
            onClose={() => setPaletteOpen(false)}
            onPick={(name) => {
              takeEntity(name);
              setPaletteOpen(false);
            }}
          />
        )}

        {/* ---------------------------------------------------------------- board */}
        <main className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 relative min-h-0">
            <CircuitCanvas
              keyPan={!(editingId !== null || bpOpen || boardsOpen || workbenchOpen || libraryOpen || modsOpen || challengeEditor || helpOpen)}
              world={world}
              tool={tool}
              placeDirection={placeDir}
              selectedId={selectedId}
              selection={selection}
              onSelectMany={selectMany}
              clip={clip}
              altMode={altMode}
              wireView={wireView}
              probes={probes}
              focusRequest={focusReq}
              centerOn={centerOn}
              traceColors={traceColors}
              onSelect={(id) => {
                setSelectedId(id);
                if (id !== null) setSideTab('inspect');
              }}
              pointed={pointed}
              liveTrain={liveTrain}
              onSelectLiveTrain={selectLiveTrain}
              onSelectWire={openWire}
              selectedWireId={wireId}
              onPinMenu={(entityId, connectorId, x, y) => setPinMenu({ entityId, connectorId, x, y })}
              onStartWire={(color) => setTool({ mode: 'wire', color })}
              onEntityMenu={(entityId, x, y) => setEntityMenu({ entityId, x, y })}
              onMeasure={measure}
              snapshot={boardPicture}
              onStopwatchPin={stopwatchPin}
              markedPins={
                tool.mode === 'stopwatch' && tool.from
                  ? [{ ...tool.from, color: '#34d399', label: 'in' }]
                  : timed
                    ? [{ ...timed.from, color: '#34d399', label: 'in' }, { ...timed.to, color: '#fb7185', label: 'out' }]
                    : undefined
              }
              onCopySettings={takeSettings}
              onPasteSettings={giveSettings}
              hovered={hoveredId}
              onEdit={openEditor}
              onBeforeChange={pushUndo}
              onChange={changed}
              onToolDone={() => setTool({ mode: 'select' })}
              onPickPin={finishPick}
              onLocked={lockedNotice}
              onTooFar={(reach) => showToast(`Too far: this wire reaches ${reach} tiles. Put an electric pole in between.`, 'warn')}
            />
            {tool.mode === 'pick' && (
              <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-lg border border-amber-500/70 bg-zinc-900/95 px-3 py-1.5 text-xs text-amber-200 shadow-lg">
                <span>
                  {tool.request.lampOnly
                    ? 'Click a lamp on the board'
                    : tool.request.id
                      ? `Click the new pin for this ${tool.request.kind === 'stimulus' ? '⚡ stimulus' : '✓ check'}`
                      : `Click a pin on the board to add a ${tool.request.kind === 'stimulus' ? '⚡ stimulus' : '✓ check'}`}
                </span>
                <button onClick={() => setTool({ mode: 'select' })} className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200">
                  Cancel (Esc)
                </button>
              </div>
            )}
            {timed && (
              <StopwatchPanel
                from={`${pieceName(world, timed.from.entityId)}, ${pinLabel(world, timed.from.entityId, timed.from.connectorId)}`}
                to={`${pieceName(world, timed.to.entityId)}, ${pinLabel(world, timed.to.entityId, timed.to.connectorId)}`}
                result={timed.result}
                onAgain={() => (world.getEntity(timed.from.entityId) && world.getEntity(timed.to.entityId) ? time(timed.from, timed.to) : setTimed(null))}
                onClose={() => setTimed(null)}
              />
            )}
            {tool.mode === 'stopwatch' && (
              <div className="absolute top-2 left-2 z-20 flex items-center gap-3 rounded-lg border border-sky-500/70 bg-zinc-900/95 px-3 py-1.5 text-xs text-sky-200 shadow-lg">
                <Timer className="w-3.5 h-3.5" />
                <span>{tool.from ? 'Now click the output pin' : 'Stopwatch: click the input pin'}</span>
                <button onClick={() => setTool({ mode: 'select' })} className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200">
                  Done (Esc)
                </button>
              </div>
            )}
            {measured && <MeasurePanel measure={measured.measure} onAgain={() => measure(measured.ids.filter((id) => world.getEntity(id)))} onClose={() => setMeasured(null)} />}
            <ChallengeBanner world={world} onOpen={() => openTab('challenges')} onLeave={leaveChallenge} />
            <LongWireNotice world={world} onShow={selectMany} />
            {challengeBar()}
            {stepped && (
              <TestRunBar
                onPoint={setPointed}
                world={world}
                name={stepped.name}
                end={caseLength(stepped)}
                testCase={stepped}
                progress={progress}
                playing={playing}
                onRestart={() => stepThrough(stepped.id)}
                onBack={stepBack}
                onStep={() => step(1)}
                onPlay={() => setPlaying(!playing)}
                onToEnd={() => step(Math.max(0, caseLength(stepped) - world.currentTick))}
                onStop={stopStepping}
              />
            )}
            <NoticeList notices={notices} onDismiss={(n) => setNotices((all) => all.filter((x) => x !== n))} />
            <div className="absolute top-2 left-2 text-[11px] text-zinc-400 bg-zinc-900/85 border border-zinc-800 rounded px-2 py-1 pointer-events-none">
              {tool.mode === 'select' && (selection.length > 1 ? `${selection.length} selected · drag to move · R rotates · Ctrl+C / X copy / cut · Del removes · Esc clears` : 'Drag to move · click a pin to wire · double-click configures · right-click for more · Shift+right / Shift+left click copy / paste settings')}
              {tool.mode === 'paste' && 'Click to paste (repeat as often as you like) · right-click / Esc to stop'}
              {tool.mode === 'wire' && `${tool.color} wire: click a pin, then the next, and so on (an existing pair is removed) · right-click puts it away`}
              {tool.mode === 'cutter' && 'Click a wire to cut it, or a terminal to cut all its wires'}
              {tool.mode === 'place' && `Click to place ${PALETTE.find((p) => p.name === tool.name)?.label ?? catalogEntry(tool.name)?.label ?? tool.name} · R rotates · right-click / Esc to stop`}
            </div>
            {toast && (
              <div
                className={`absolute top-10 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded shadow-lg text-xs border z-30 max-w-[70%] ${
                  toast.kind === 'bp' ? 'bg-red-900/90 border-red-600 text-red-50' : toast.kind === 'warn' ? 'bg-amber-900/90 border-amber-600 text-amber-50' : 'bg-zinc-800/95 border-zinc-600'
                }`}
              >
                {toast.text}
              </div>
            )}
          </div>
          <WaveformOscilloscope traceColors={traceColors} onShowProbe={showProbe} pointed={pointed} world={world} tick={tick} probes={probes} setProbes={setProbes} expanded={scopeOpen} onToggle={() => setScopeOpen(!scopeOpen)} onRewind={rewindTo} />
        </main>

        {/* ---------------------------------------------------------------- sidebar */}
        {!panelOpen && (
          <aside className="w-8 bg-zinc-900 border-l border-zinc-800 flex flex-col items-center shrink-0 overflow-y-auto">
            <button onClick={() => foldPanel(true)} title="Show the panel" className="w-full h-9 shrink-0 flex items-center justify-center text-zinc-400 hover:text-amber-300 border-b border-zinc-800">
              <PanelRightOpen className="w-4 h-4" />
            </button>
            {tabs.map((t) => (
              <button
                key={t}
                onClick={() => openTab(t)}
                className={`pt-3 pb-3 w-full shrink-0 text-[11px] [writing-mode:vertical-rl] border-b border-b-zinc-800 border-r-2 ${sideTab === t ? 'border-r-amber-500 text-amber-300' : 'border-r-transparent text-zinc-400 hover:text-zinc-200'}`}
              >
                {SIDE_TAB_LABELS[t]}
              </button>
            ))}
          </aside>
        )}
        {/* folded, the panel stays mounted so that hints, reports and drafts survive */}
        <aside className={`w-80 bg-zinc-900 border-l border-zinc-800 flex-col shrink-0 ${panelOpen ? 'flex' : 'hidden'}`}>
          <div className="flex border-b border-zinc-800 text-xs">
            <button onClick={() => foldPanel(false)} title="Fold the panel to the right" className="px-2 text-zinc-500 hover:text-amber-300">
              <PanelRightClose className="w-4 h-4" />
            </button>
            {tabs.map((t) => (
              <button
                key={t}
                onClick={() => openTab(t)}
                className={`flex-auto px-1 py-2 whitespace-nowrap border-b-2 ${sideTab === t ? 'border-amber-500 text-amber-300' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}
              >
                {SIDE_TAB_LABELS[t]}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto">
            {sideTab === 'game' ? (
              <GamePanel
                onOpenMods={(running) => {
                  setModsRunning(running);
                  setModsOpen(true);
                }}
                bridge={bridge}
                watching={watching}
                rate={watching === null || !liveRef.current.started ? undefined : { every: liveRef.current.stream.every, missed: liveRef.current.stream.missed, numbered: liveRef.current.numbered }}
                tick={tick}
                pauseOnBreakpoint={pauseOnBreakpoint}
                setPauseOnBreakpoint={setPauseOnBreakpoint}
                following={following}
                onFollow={followBoard}
                onCancelFollow={cancelFollow}
                onSendBoard={() => (world.entities.size ? askGame({ t: 'blueprint', bp: world.exportBlueprint() }) : showToast('The board is empty'))}
                onLoad={loadCapture}
                onStop={stopWatching}
                onJoin={() => askGame({ t: 'join' })}
                onSpeed={(speed) => askGame({ t: 'speed', speed })}
                onPause={() => askGame({ t: 'pause' })}
                onResume={() => askGame({ t: 'resume' })}
              />
            ) : sideTab === 'inspect' && wire ? (
              <WireInspector
                world={world}
                wire={wire}
                shownId={selection.length === 1 && selectedId === null ? selection[0] : undefined}
                onShow={(id) => {
                  const e = world.getEntity(id);
                  if (!e) return;
                  // framed on the board while the panel stays on the wire
                  setSelection([id]);
                  centerAt(e.position.x, e.position.y);
                }}
                onInspect={(id) => setSelectedId(id)}
                onClose={() => setSelectedId(null)}
              />
            ) : sideTab === 'inspect' ? (
              <EntityInspector
                onBeforeEdit={pushUndo}
                onDescribe={(change) => {
                  change();
                  // words only: the circuit, and a live view of the game, stay as they are
                  world.revision++;
                  rerender();
                }}
                world={world}
                entityId={selectedId}
                liveTrain={liveTrain}
                tick={tick}
                onShow={(id) => {
                  const e = world.getEntity(id);
                  if (e) centerAt(e.position.x, e.position.y);
                }}
                onProbe={addProbe}
                onProbeStatus={(id, status) => addProbe(id, 0, undefined, 'status', status)}
                onEdit={openEditor}
                onRotate={(id) => rotate(id)}
                onDelete={remove}
                onStimulus={(id, conn) => benchEdit(() => addStimulus(world, id, conn, stepped ? world.currentTick : 0))}
                onCheck={(id, conn, mode) => benchEdit(() => addCheck(world, id, conn, mode, stepped ? world.currentTick : undefined))}
              />
            ) : sideTab === 'trains' ? (
              <TrainsPanel
                world={world}
                tick={tick}
                selectedId={selectedId}
                liveTrain={liveTrain}
                onChange={changed}
                onShow={(at) => setCenterOn({ ...at })}
                onSelect={(id) => {
                  setSelectedId(id);
                  setSideTab('inspect');
                }}
                onSelectLive={selectLiveTrain}
                onEdit={openEditor}
              />
            ) : sideTab === 'tests' ? (
              <TestBenchPanel
                onPoint={setPointed}
                world={world}
                tick={tick}
                onEdit={editBench}
                onStepThrough={stepThrough}
                run={stepped ? { caseId: stepped.id, progress } : undefined}
                onShow={showFixture}
                onPick={(request) => setTool(request ? { mode: 'pick', request } : { mode: 'select' })}
                picking={tool.mode === 'pick' ? tool.request : null}
                onNotice={(text) => showToast(text, 'warn')}
                onMakeChallenge={() => newChallenge(true)}
                updates={mine.find((c) => c.def.id === editedChallenge.current)?.def.title}
              />
            ) : (
              <MinigamePanel
                world={world}
                activeLevel={world.challenge ?? null}
                onStep={showTest}
                stepping={showing ? { caseIndex: showing.caseIndex } : undefined}
                mine={mine}
                onNew={() => newChallenge()}
                onEditChallenge={editChallenge}
                onShare={shareChallenge}
                onDownload={(c) => downloadText(`${c.def.title.replace(/[^\w-]+/g, '-') || 'challenge'}.cnsim-challenge.json`, JSON.stringify(c.def, null, 1), 'application/json')}
                onDelete={(c) => {
                  if (!confirm(`Delete the challenge “${c.def.title}”${c.solution ? ' and your solution of it' : ''}? This cannot be undone.`)) return;
                  deleteChallenge(store, c.def.id);
                  refreshChallenges();
                }}
                onImport={importChallenge}
                store={store}
                boardPicture={() => boardPicture.current?.() ?? Promise.resolve(null)}
                onBeforeChange={pushBoardUndo}
                onLevelLoaded={() => {
                  setPlaying(false);
                  setSelectedId(null);
                  setProbes([]);
                  setFocusReq((f) => f + 1);
                  rerender();
                }}
              />
            )}
          </div>
        </aside>
      </div>

      <EntityConfigModal world={world} entity={editing} onClose={closeEditor} onUpdate={changed} />
      {(() => {
        const menu = pinMenu && pinMenuItems();
        return menu && <PinMenu x={pinMenu.x} y={pinMenu.y} title={menu.title} items={menu.items} onClose={() => setPinMenu(null)} />;
      })()}
      {(() => {
        const menu = entityMenu && entityMenuItems();
        return menu && <PinMenu x={entityMenu.x} y={entityMenu.y} title={menu.title} items={menu.items} onClose={() => setEntityMenu(null)} />;
      })()}
      <BlueprintWorkbench
        isOpen={workbenchOpen}
        onClose={() => setWorkbenchOpen(false)}
        boardString={() => (world.entities.size ? world.exportBlueprint(boardName ?? 'CNSim circuit') : null)}
        selectionString={() => {
          const c = copySelection(world, selection);
          return c ? clipToString(c) : null;
        }}
        gameString={bridge.capture?.bp}
        request={workbenchRequest}
        onKeep={(text, libraryId) => {
          try {
            if (libraryId) {
              const entry = replaceInLibrary(store, libraryId, text);
              return { done: `“${entry.label}” is back in the library with the changes.`, libraryId: entry.id };
            }
            const { entry, existed } = addToLibrary(store, text, 'workbench', Date.now());
            return { done: existed ? `“${entry.label}” was already in the library.` : `“${entry.label}” is in the library (B).`, libraryId: entry.id };
          } catch (e) {
            return { error: (e as Error).message, done: '', libraryId: libraryId ?? '' };
          }
        }}
        onPlace={(text) => {
          setWorkbenchOpen(false);
          startPaste(clipFromText(text));
        }}
        onOpenOnBoard={(text) => {
          setWorkbenchOpen(false);
          loadCapture({ bp: text }, false);
        }}
        onSendToGame={
          bridge.online
            ? (text) => {
                setWorkbenchOpen(false);
                askGame({ t: 'blueprint', bp: text });
              }
            : undefined
        }
      />
      <BlueprintModal
        world={world}
        isOpen={bpOpen !== null}
        initialTab={bpOpen ?? 'import'}
        onClose={() => setBpOpen(null)}
        onBeforeChange={pushBoardUndo}
        onLoaded={(warnings, loaded = []) => {
          setPlaying(false);
          setSelectedId(null);
          setProbes(loaded);
          setFocusReq((f) => f + 1);
          if (warnings.length) showToast(warnings.join(' · '), 'warn');
          rerender();
        }}
      />
      {challengeEditor && (
        <ChallengeEditor
          world={world}
          existing={challengeEditor.existing}
          onClose={() => setChallengeEditor(null)}
          onSave={saveChallenge}
          onLabel={(labels) => {
            const renamed = Array.from(labels).flatMap(([id, label]) => {
              const e = world.getEntity(id);
              return e && label.trim() !== (e.customName?.split('\n')[0] ?? '') ? [{ e, label: label.trim() }] : [];
            });
            if (!renamed.length) return;
            pushUndo();
            for (const { e, label } of renamed) setDescription(e, label, descriptionBody(e));
            world.revision++;
            rerender();
          }}
        />
      )}
      {modsOpen && <ModWizard store={store} running={modsRunning} onClose={() => setModsOpen(false)} onChanged={rerender} />}
      {libraryOpen && (
        <LibraryModal
          store={store}
          boardString={() => (world.entities.size ? world.exportBlueprint(boardName ?? 'CNSim circuit') : null)}
          onOpenOnBoard={(text) => {
            setLibraryOpen(false);
            loadCapture({ bp: text }, false);
          }}
          onPlace={(text) => {
            setLibraryOpen(false);
            startPaste(clipFromText(text));
          }}
          onWorkbench={(text, id) => {
            setLibraryOpen(false);
            setWorkbenchRequest((r) => ({ text, libraryId: id, seq: (r?.seq ?? 0) + 1 }));
            setWorkbenchOpen(true);
          }}
          onSendToGame={
            bridge.online
              ? (text) => {
                  setLibraryOpen(false);
                  askGame({ t: 'blueprint', bp: text });
                }
              : undefined
          }
          onExportBoard={() => {
            setLibraryOpen(false);
            setBpOpen('export');
          }}
          onClose={() => setLibraryOpen(false)}
        />
      )}
      {boardsOpen && (
        <BoardsModal
          store={store}
          currentName={boardName}
          current={currentBoard}
          onSave={saveBoard}
          onLoad={loadBoard}
          figures={world.entities.size ? () => measureArea(world, Array.from(world.entities.keys())) : undefined}
          onClose={() => setBoardsOpen(false)}
        />
      )}
      {helpOpen && <HelpOverlay onClose={() => setHelpOpen(false)} />}
    </div>
  );
};

const HBtn: React.FC<{ onClick: () => void; title: string; children: React.ReactNode; active?: boolean }> = ({ onClick, title, children, active }) => (
  <button onClick={onClick} title={title} className={`p-1.5 rounded text-zinc-300 hover:bg-zinc-700 ${active ? 'bg-zinc-700 text-amber-300' : 'bg-zinc-800'}`}>
    {children}
  </button>
);

const ToolBtn: React.FC<{ active: boolean; onClick: () => void; title: string; children: React.ReactNode }> = ({ active, onClick, title, children }) => (
  <button
    onClick={onClick}
    title={title}
    className={`relative w-10 h-10 rounded-lg flex items-center justify-center border ${
      active ? 'bg-amber-600/25 text-amber-300 border-amber-500' : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 border-zinc-700/60'
    }`}
  >
    {children}
  </button>
);

const HelpOverlay: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const rows: [string, string][] = [
    ['Space', 'Run / pause'],
    ['. or →  (Shift: ×10)', 'Step forward'],
    [', or ←', 'Step backward (time travel)'],
    ['Click a pin · 1 / 2 · Alt+R / Alt+G', 'Wire in hand: click pin after pin; right-click puts it away'],
    ['X', 'Wire cutter'],
    ['M', 'Measure: drag over a circuit, or click an entity'],
    ['T', 'Stopwatch: click an input pin, then an output pin'],
    ['3 – 0', 'Place combinators, lamp, display, chest, pole'],
    ['R / Shift+R', 'Rotate what is under the pointer, the selection or the placement'],
    ['Shift+right click / Shift+click', 'Copy / paste the settings of an entity'],
    ['Q', 'Pipette: take the entity under the pointer; otherwise empty the hand'],
    ['E / Enter / double-click', 'Configure selected entity'],
    ['Click a wire', 'See its whole network and what it joins'],
    ['Right-click a pin', 'Inspect it, plot it, inject a stimulus or add a check'],
    ['Right-click an entity', 'Menu: configure, rotate, copy, delete…'],
    ['Del · right-click a wire', 'Remove the selection · the wire'],
    ['Alt or Tab', 'Toggle alt mode (settings & outputs on the board)'],
    ['W A S D', 'Move the view, as in the game'],
    ['Shift+W', 'Cycle wire display: all / dimmed / focus on selection'],
    ['F', 'Fit view to circuit'],
    ['B', 'Blueprint library: blueprints and books sent from the game (Ctrl+Alt+V there)'],
    ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
    ['Ctrl+S', 'Save the board under its name'],
    ['Shift+drag · Ctrl+click · Ctrl+A', 'Box select · toggle · select all'],
    ['Ctrl+C / X / V', 'Copy / cut / paste (also blueprint strings from Factorio)'],
    ['Esc / Q / right-click', 'Back to select tool'],
    ['Wheel / drag empty / middle drag', 'Zoom / pan']
  ];
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="bg-zinc-900 border border-zinc-600 rounded-lg p-5 max-w-xl w-full max-h-full overflow-y-auto text-xs text-zinc-200 space-y-4" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="text-sm font-bold text-amber-300">How the simulator works</h2>
        <ul className="list-disc pl-4 space-y-1 text-zinc-300 leading-relaxed">
          <li>Signals are 32-bit signed integers; a signal with value 0 does not exist on a wire.</li>
          <li>All outputs connected by wires of the same colour form one network and are summed. Red and green networks never mix.</li>
          <li>Arithmetic, decider and selector combinators take exactly one tick: they read their input networks and their result appears on the output the next tick.</li>
          <li>Constant combinators and chests put their signals on the wire immediately. Lamps, display panels and enable conditions react one tick after the wire changes (lamp colours follow at once).</li>
          <li>Combinators have an input terminal (back) and an output terminal (arrow side). Each terminal has a red and a green connection.</li>
          <li>Radars share one red and one green channel across the whole board (Factorio 2.0).</li>
          <li>Test bench: inject signals into any pin on a schedule (⚡) and assert values or lamp states (✓). Run cases headlessly or watch them live.</li>
        </ul>
        <table className="w-full">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k} className="border-b border-zinc-800">
                <td className="py-1 pr-3 font-mono text-amber-200 whitespace-nowrap">{k}</td>
                <td className="py-1 text-zinc-300">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-[10px] text-zinc-500 leading-relaxed">
          CNSim {APP_VERSION} (made for bridge mod {WANTED_MOD}) © 2026 cid0rz, MIT licence. An unofficial fan project, not affiliated with or endorsed by Wube Software. Factorio, its art and its game data belong to Wube Software Ltd.
        </p>
        <div className="text-right">
          <button onClick={onClose} className="px-3 py-1 rounded bg-amber-600 text-zinc-950 font-semibold">
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
