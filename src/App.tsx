import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import {
  ActionEvent,
  BLUEPRINT_TICKS,
  DIR_LABELS,
  Dir,
  LeaderboardEntry,
  LevelConfig,
  MachineType,
  SHIFT_DURATION_TICKS,
  SimPhase,
  SimState,
  TICK_RATE,
  ToolType,
  isPerpendicular,
  rotateCW,
} from './game/types';
import { generateLevel, getTodayDateString, randomPracticeSeed } from './game/levelGen';
import { applyAction, createSimState, getEntityAt, stepTick } from './game/engine';
import { solveLevelBlueprint } from './game/solver';
import {
  BoardMetrics,
  HoverPreview,
  computeBoardMetrics,
  renderFactoryCanvas,
  screenToGrid,
} from './game/renderer';
import {
  getDailyAttempts,
  getLeaderboardForSeed,
  grantBonusAttempt,
  savePlayerScore,
} from './game/storage';
import {
  consumeCloudDailyAttempt,
  ensureUserProfile,
  fetchOrInitCloudAttempts,
  grantCloudBonusAttempt,
  submitCloudDailyScore,
  subscribeDailyLeaderboard,
} from './game/cloudStore';
import { formatShiftTime } from './game/shapes';
import { sound } from './game/sound';
import { TitleScreen } from './components/TitleScreen';
import { MachineIconSvg, ShiftLogoSvg } from './components/MachineIconSvg';
import { ShapePreviewSvg } from './components/ShapePreviewSvg';
import {
  LeaderboardModal,
  PauseModal,
  RecipeModal,
  ShiftSummaryModal,
  WatchAdModal,
} from './components/GameModals';
import { OfflineIndicator } from './components/PWAInstallButton';
import {
  BookOpen,
  FastForward,
  Flag,
  Lightbulb,
  Pause,
  Play,
  PlusCircle,
  RotateCw,
  Shuffle,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

type ScreenState = 'TITLE_MENU' | 'PLAYING' | 'REPLAY';

interface HudSnapshot {
  phase: SimPhase;
  tick: number;
  blueprintTick: number;
  quotaTick: number | null;
  hopperCounts: number[];
  totalDelivered: number;
  entityCount: number;
}

const TOOLS: {
  id: ToolType;
  key: string;
  label: string;
  tip: string;
}[] = [
  {
    id: 'belt',
    key: '1',
    label: 'Belt',
    tip: 'Drag to route belts. Crossing a perpendicular belt auto-creates a Bridge.',
  },
  {
    id: 'splitter',
    key: '2',
    label: 'Splitter',
    tip: 'Splitter / Merger (1×1): Alternates outputs or merges 2 belts onto 1.',
  },
  {
    id: 'cutter',
    key: '3',
    label: 'Cutter',
    tip: 'Cutter (1×2): Slices shapes into Left (L) and Right (R) halves in 0.8s.',
  },
  {
    id: 'rotator',
    key: '4',
    label: 'Rotator',
    tip: 'Rotator (1×1): Rotates shapes 90° clockwise in 0.4s.',
  },
  {
    id: 'painter',
    key: '5',
    label: 'Painter',
    tip: 'Painter / Mixer (1×1): Back = Shape, Side = Dye. Mixes R+Y=O, B+Y=G, R+B=P.',
  },
  {
    id: 'stacker',
    key: '6',
    label: 'Stacker',
    tip: 'Stacker (2×1): Back tile = Base shape, Front tile side = Top shape.',
  },
  {
    id: 'trash',
    key: '7',
    label: 'Trash',
    tip: 'Incinerator (1×1): Destroys unwanted cutter halves so belts never clog.',
  },
  {
    id: 'bulldoze',
    key: '8',
    label: 'Delete',
    tip: 'Bulldoze: Click or drag to remove belts and machines (or right-click).',
  },
];

function snapshotSim(s: SimState): HudSnapshot {
  return {
    phase: s.phase,
    tick: s.tick,
    blueprintTick: s.blueprintTick,
    quotaTick: s.quotaTick,
    hopperCounts: s.hoppers.map((h) => h.delivered),
    totalDelivered: s.totalDelivered,
    entityCount: s.entities.size,
  };
}

export default function App() {
  const todayDate = useMemo(() => getTodayDateString(), []);
  const dailyLevel = useMemo(() => generateLevel(todayDate, true), [todayDate]);
  const dailySolved = useMemo(() => solveLevelBlueprint(dailyLevel), [dailyLevel]);

  const [screen, setScreen] = useState<ScreenState>('TITLE_MENU');
  const [activeLevel, setActiveLevel] = useState<LevelConfig>(dailyLevel);
  const activeSolved = useMemo(
    () => (activeLevel.seed === dailyLevel.seed ? dailySolved : solveLevelBlueprint(activeLevel)),
    [activeLevel, dailyLevel.seed, dailySolved]
  );

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() =>
    getLeaderboardForSeed(dailyLevel, dailySolved)
  );
  const [attempts, setAttempts] = useState<{ remaining: number; max: number }>(() =>
    getDailyAttempts(todayDate)
  );
  const [canWatchAd, setCanWatchAd] = useState(true);
  const [adBusy, setAdBusy] = useState(false);

  // Firebase Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  // Gameplay UI state
  const [selectedTool, setSelectedTool] = useState<ToolType>('belt');
  const [placementDir, setPlacementDir] = useState<Dir>(1); // Default facing East
  const [speedMult, setSpeedMult] = useState<1 | 2 | 4>(1);
  const [isPaused, setIsPaused] = useState(false);
  const [muted, setMuted] = useState(() => sound.isMuted());
  const [showHint, setShowHint] = useState(false);
  const [showRecipe, setShowRecipe] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showWatchAd, setShowWatchAd] = useState(false);
  const [summaryMode, setSummaryMode] = useState<'quota_hit' | 'shift_finished' | null>(null);
  const [lastRank, setLastRank] = useState<number | null>(null);
  const [replayEntry, setReplayEntry] = useState<LeaderboardEntry | null>(null);

  // Refs for isolated 60fps canvas & 10Hz deterministic simulation loop
  const simRef = useRef<SimState>(createSimState(dailyLevel));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const metricsRef = useRef<BoardMetrics>(computeBoardMetrics(800, 600));
  const hoverRef = useRef<HoverPreview | null>(null);
  const replayCursorRef = useRef<number>(0);
  const replayLogRef = useRef<ActionEvent[]>([]);
  const scoreSubmittedRef = useRef<boolean>(false);

  // Synced refs for animation loop without re-mounting
  const isPausedRef = useRef(isPaused);
  const speedRef = useRef(speedMult);
  const screenRef = useRef(screen);
  const showHintRef = useRef(showHint);
  const hintTilesRef = useRef(activeSolved.hintTiles);
  const selectedToolRef = useRef(selectedTool);
  const placementDirRef = useRef(placementDir);

  isPausedRef.current = isPaused || summaryMode !== null || showRecipe || showLeaderboard || showWatchAd;
  speedRef.current = speedMult;
  screenRef.current = screen;
  showHintRef.current = showHint;
  hintTilesRef.current = activeSolved.hintTiles;
  selectedToolRef.current = selectedTool;
  placementDirRef.current = placementDir;

  const [hud, setHud] = useState<HudSnapshot>(() => snapshotSim(simRef.current));

  // Sync Firebase Auth + cloud daily attempts
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setAuthError(null);
        try {
          await ensureUserProfile(nextUser);
          const cloudAttempts = await fetchOrInitCloudAttempts(nextUser.uid, todayDate);
          setAttempts({ remaining: cloudAttempts.remaining, max: cloudAttempts.max });
          setCanWatchAd(cloudAttempts.canWatchAd);
        } catch (err) {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
        }
      } else {
        setAttempts(getDailyAttempts(todayDate));
        setCanWatchAd(true);
      }
    });
    return () => unsub();
  }, [todayDate]);

  // Subscribe to real-time Firestore daily leaderboard for daily seeds, local storage for practice
  useEffect(() => {
    if (!activeLevel.isDaily) {
      setLeaderboard(getLeaderboardForSeed(activeLevel, activeSolved));
      return;
    }

    // Show Factory Par benchmark immediately while live Firestore snapshot loads
    setLeaderboard(getLeaderboardForSeed(activeLevel, activeSolved));
    const unsub = subscribeDailyLeaderboard(
      activeLevel,
      activeSolved,
      user?.uid ?? null,
      (entries) => {
        setLeaderboard(entries);
      }
    );
    return () => unsub();
  }, [activeLevel, activeSolved, user?.uid]);

  // Keep summary rank synced with real-time Firestore leaderboard updates
  useEffect(() => {
    if (!summaryMode) return;
    const myIdx = leaderboard.findIndex((e) => e.isPlayer);
    if (myIdx !== -1) {
      setLastRank(myIdx + 1);
    }
  }, [leaderboard, summaryMode]);

  const handleSignIn = useCallback(async (): Promise<User | null> => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await ensureUserProfile(result.user);
      const cloudAttempts = await fetchOrInitCloudAttempts(result.user.uid, todayDate);
      setAttempts({ remaining: cloudAttempts.remaining, max: cloudAttempts.max });
      setCanWatchAd(cloudAttempts.canWatchAd);
      return result.user;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked by your browser. Please allow popups and retry.');
      } else {
        setAuthError('Could not complete Google Sign-In. Please try again.');
      }
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, [todayDate]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      setAuthError(null);
    } catch {
      setAuthError('Sign-out failed. Please try again.');
    }
  }, []);

  // Pointer / Touch drag tracking refs
  const pointerStateRef = useRef<{
    active: boolean;
    button: number;
    startTile: { x: number; y: number } | null;
    lastTile: { x: number; y: number } | null;
    lastDir: Dir | null;
    crossedBelt: { x: number; y: number; origDir: Dir; enterDir: Dir } | null;
    draggedTiles: number;
    longPressTimer: number | null;
    longPressTriggered: boolean;
  }>({
    active: false,
    button: 0,
    startTile: null,
    lastTile: null,
    lastDir: null,
    crossedBelt: null,
    draggedTiles: 0,
    longPressTimer: null,
    longPressTriggered: false,
  });

  const commitScore = useCallback(
    (state: SimState) => {
      if (scoreSubmittedRef.current) return;
      scoreSubmittedRef.current = true;

      if (state.level.isDaily && user) {
        void submitCloudDailyScore(user, state.level, {
          quotaTicks: state.quotaTick,
          totalDelivered: state.totalDelivered,
          machineCount: state.entities.size,
          actionLog: [...state.actionLog],
        }).catch((err) => {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
        });
        return;
      }

      const updated = savePlayerScore(state.level, activeSolved, {
        quotaTicks: state.quotaTick,
        totalDelivered: state.totalDelivered,
        machineCount: state.entities.size,
        actionLog: [...state.actionLog],
      });
      setLeaderboard(updated);
      const myIdx = updated.findIndex((e) => e.isPlayer);
      setLastRank(myIdx !== -1 ? myIdx + 1 : null);
    },
    [activeSolved, user]
  );

  const openFreshLevel = useCallback((level: LevelConfig) => {
    setActiveLevel(level);
    const fresh = createSimState(level);
    simRef.current = fresh;
    scoreSubmittedRef.current = false;
    setHud(snapshotSim(fresh));
    setReplayEntry(null);
    setSummaryMode(null);
    setLastRank(null);
    setShowHint(false);
    setShowRecipe(false);
    setShowLeaderboard(false);
    setIsPaused(false);
    setSpeedMult(1);
    setSelectedTool('belt');
    setPlacementDir(1);
    setScreen('PLAYING');
  }, []);

  const launchLevel = useCallback(
    async (level: LevelConfig, consumeAttemptIfDaily: boolean) => {
      if (consumeAttemptIfDaily && level.isDaily) {
        let activeUser = user;
        if (!activeUser) {
          activeUser = await handleSignIn();
          if (!activeUser) return;
        }
        try {
          const cur = await fetchOrInitCloudAttempts(activeUser.uid, todayDate);
          setAttempts({ remaining: cur.remaining, max: cur.max });
          setCanWatchAd(cur.canWatchAd);
          if (cur.remaining <= 0) {
            setShowWatchAd(true);
            return;
          }
          const next = await consumeCloudDailyAttempt(activeUser.uid, todayDate);
          setAttempts({ remaining: next.remaining, max: next.max });
          setCanWatchAd(next.canWatchAd);
        } catch (err) {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
          return;
        }
      }
      openFreshLevel(level);
    },
    [user, handleSignIn, todayDate, openFreshLevel]
  );

  const startDailyShift = useCallback(() => {
    void launchLevel(dailyLevel, true);
  }, [dailyLevel, launchLevel]);

  const startPracticeShift = useCallback(() => {
    const practice = generateLevel(randomPracticeSeed(), false);
    openFreshLevel(practice);
  }, [openFreshLevel]);

  const handleClaimBonusShift = useCallback(async () => {
    setAdBusy(true);
    try {
      if (user) {
        const next = await grantCloudBonusAttempt(user.uid, todayDate);
        setAttempts({ remaining: next.remaining, max: next.max });
        setCanWatchAd(next.canWatchAd);
      } else {
        setAttempts(grantBonusAttempt(todayDate));
      }
      setShowWatchAd(false);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setAdBusy(false);
    }
  }, [user, todayDate]);

  const startReplay = useCallback(
    (entry: LeaderboardEntry) => {
      const log = entry.actionLog && entry.actionLog.length > 0 ? entry.actionLog : activeSolved.actionLog;
      const fresh = createSimState(activeLevel);
      simRef.current = fresh;
      replayLogRef.current = log;
      replayCursorRef.current = 0;
      scoreSubmittedRef.current = true;
      setReplayEntry(entry);
      setHud(snapshotSim(fresh));
      setSummaryMode(null);
      setShowLeaderboard(false);
      setShowRecipe(false);
      setShowHint(false);
      setIsPaused(false);
      setSpeedMult(2);
      setScreen('REPLAY');
    },
    [activeLevel, activeSolved.actionLog]
  );

  const handleStartShiftEarly = useCallback(() => {
    if (screenRef.current !== 'PLAYING') return;
    const sim = simRef.current;
    if (sim.phase === 'blueprint') {
      applyAction(sim, { type: 'start_shift', x: 0, y: 0, dir: 1 }, true);
      sound.playShiftStart();
      setHud(snapshotSim(sim));
    }
  }, []);

  const handleFinishOvertimeNow = useCallback(() => {
    const sim = simRef.current;
    sim.phase = 'finished';
    commitScore(sim);
    setHud(snapshotSim(sim));
    setSummaryMode('shift_finished');
  }, [commitScore]);

  // Isolated 60fps Canvas Loop + 10Hz Deterministic Tick Accumulator
  useEffect(() => {
    if (screen === 'TITLE_MENU') return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth;
    let height = container.clientHeight;

    const resize = () => {
      if (!container || !canvas) return;
      width = container.clientWidth;
      height = container.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      metricsRef.current = computeBoardMetrics(width, height);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    let acc = 0;
    const baseTickSec = 1 / TICK_RATE;

    const frame = (now: number) => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      const sim = simRef.current;
      const paused = isPausedRef.current;

      if (!paused && sim.phase !== 'finished') {
        const tickInterval = baseTickSec / speedRef.current;
        acc += dt;
        let stepped = false;

        while (acc >= tickInterval) {
          acc -= tickInterval;
          stepped = true;

          // Execute due replay actions before stepping the tick
          if (screenRef.current === 'REPLAY') {
            const log = replayLogRef.current;
            while (replayCursorRef.current < log.length) {
              const ev = log[replayCursorRef.current];
              const simPhaseTag = sim.phase === 'blueprint' ? 'blueprint' : 'live';
              const simT = sim.phase === 'blueprint' ? sim.blueprintTick : sim.tick;
              if (ev.phase === simPhaseTag && ev.tick <= simT) {
                const res = applyAction(
                  sim,
                  {
                    type: ev.type,
                    x: ev.x,
                    y: ev.y,
                    dir: ev.dir,
                    tool: ev.tool,
                    dir2: ev.dir2,
                  },
                  false
                );
                if (res.kind === 'start_shift') sound.playShiftStart();
                else if (res.kind === 'bridge') sound.playBridge();
                else if (res.kind === 'place') sound.playPlace();
                replayCursorRef.current++;
              } else if (ev.phase === 'blueprint' && simPhaseTag === 'live') {
                // Catch up any remaining blueprint events
                applyAction(
                  sim,
                  {
                    type: ev.type,
                    x: ev.x,
                    y: ev.y,
                    dir: ev.dir,
                    tool: ev.tool,
                    dir2: ev.dir2,
                  },
                  false
                );
                replayCursorRef.current++;
              } else {
                break;
              }
            }
          }

          const evs = stepTick(sim);
          if (evs.shiftJustStarted) {
            sound.playShiftStart();
          }
          if (evs.delivered > 0) {
            sound.playDeliver();
          } else if (evs.rejected > 0) {
            sound.playReject();
          }
          if (evs.quotaJustMet) {
            sound.playQuotaComplete();
            if (screenRef.current === 'PLAYING') {
              setSummaryMode('quota_hit');
              break;
            }
          }
          if (evs.shiftJustEnded) {
            if (screenRef.current === 'PLAYING') {
              commitScore(sim);
              setSummaryMode('shift_finished');
            }
            break;
          }
        }

        if (stepped) {
          setHud(snapshotSim(sim));
        }
      }

      const tickInterval = baseTickSec / speedRef.current;
      const alpha = paused || sim.phase === 'finished' ? 0 : Math.min(1, acc / tickInterval);
      metricsRef.current = renderFactoryCanvas(
        ctx,
        width,
        height,
        sim,
        alpha,
        screenRef.current === 'PLAYING' ? hoverRef.current : null,
        showHintRef.current && screenRef.current === 'PLAYING' ? hintTilesRef.current : null
      );

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [screen, commitScore]);

  // Keyboard shortcuts (1-8 tools, R rotate, Space start/pause, Esc pause/close)
  useEffect(() => {
    if (screen === 'TITLE_MENU') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (showRecipe) setShowRecipe(false);
        else if (showLeaderboard) setShowLeaderboard(false);
        else if (showWatchAd) setShowWatchAd(false);
        else if (!summaryMode && screen === 'PLAYING') setIsPaused((p) => !p);
        return;
      }
      if (showRecipe || showLeaderboard || showWatchAd || summaryMode) return;
      if (screen !== 'PLAYING') return;

      if (e.key >= '1' && e.key <= '8') {
        const idx = Number(e.key) - 1;
        setSelectedTool(TOOLS[idx].id);
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        setPlacementDir((d) => rotateCW(d));
        sound.playRotate();
        if (hoverRef.current) {
          hoverRef.current = { ...hoverRef.current, dir: rotateCW(hoverRef.current.dir) };
        }
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (simRef.current.phase === 'blueprint') {
          handleStartShiftEarly();
        } else {
          setIsPaused((p) => !p);
        }
      }
    };
    const onBlur = () => {
      pointerStateRef.current.active = false;
      hoverRef.current = null;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [screen, showRecipe, showLeaderboard, showWatchAd, summaryMode, handleStartShiftEarly]);

  // Helper: place a connected belt step from prev -> next (fluid corners + straight-across auto-bridges)
  const handleBeltDragStep = (prev: { x: number; y: number }, curr: { x: number; y: number }) => {
    const sim = simRef.current;
    const ps = pointerStateRef.current;
    let cx = prev.x;
    let cy = prev.y;

    while (cx !== curr.x || cy !== curr.y) {
      const dx = curr.x - cx;
      const dy = curr.y - cy;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);

      // Prefer continuing along lastDir on diagonal flicks so corners stay a single smooth bend
      let moveHoriz = adx > ady;
      if (adx === ady && ps.lastDir !== null) {
        const horizMatches =
          (ps.lastDir === 1 && dx > 0) || (ps.lastDir === 3 && dx < 0);
        const vertMatches =
          (ps.lastDir === 2 && dy > 0) || (ps.lastDir === 0 && dy < 0);
        if (horizMatches && !vertMatches) moveHoriz = true;
        else if (vertMatches && !horizMatches) moveHoriz = false;
        else moveHoriz = true;
      } else if (adx === ady) {
        moveHoriz = true;
      }

      let stepDir: Dir;
      let nx = cx;
      let ny = cy;
      if (moveHoriz) {
        stepDir = dx > 0 ? 1 : 3;
        nx += dx > 0 ? 1 : -1;
      } else {
        stepDir = dy > 0 ? 2 : 0;
        ny += dy > 0 ? 1 : -1;
      }

      // 1. Resolve the tile we are LEAVING (cx, cy)
      if (ps.crossedBelt && ps.crossedBelt.x === cx && ps.crossedBelt.y === cy) {
        // Only promote to Smart Bridge when dragging STRAIGHT across the perpendicular belt
        if (stepDir === ps.crossedBelt.enterDir) {
          const res = applyAction(
            sim,
            {
              type: 'bridge',
              x: cx,
              y: cy,
              dir: ps.crossedBelt.origDir,
              dir2: stepDir,
              tool: 'bridge',
            },
            true
          );
          if (res.kind === 'bridge') sound.playBridge();
        }
        ps.crossedBelt = null;
      } else {
        // Reorient pivot belt toward stepDir so turns always form a crisp curved 90-degree corner
        const prevEnt = getEntityAt(sim, cx, cy);
        if (!prevEnt) {
          const res = applyAction(
            sim,
            { type: 'place', x: cx, y: cy, dir: stepDir, tool: 'belt' },
            true
          );
          if (res.changed) sound.playPlace();
        } else if (prevEnt.type === 'belt' && prevEnt.x === cx && prevEnt.y === cy) {
          if (prevEnt.dir !== stepDir) {
            applyAction(sim, { type: 'place', x: cx, y: cy, dir: stepDir, tool: 'belt' }, true);
          }
        }
      }

      // 2. Resolve the tile we are ENTERING (nx, ny)
      const nextEnt = getEntityAt(sim, nx, ny);
      if (!nextEnt) {
        const res = applyAction(
          sim,
          { type: 'place', x: nx, y: ny, dir: stepDir, tool: 'belt' },
          true
        );
        if (res.changed) sound.playPlace();
        ps.crossedBelt = null;
      } else if (nextEnt.type === 'belt' && nextEnt.x === nx && nextEnt.y === ny) {
        if (isPerpendicular(nextEnt.dir, stepDir)) {
          // Wait to see if player continues straight across (bridge) or stops/turns (T-merge)
          ps.crossedBelt = { x: nx, y: ny, origDir: nextEnt.dir, enterDir: stepDir };
        } else {
          const res = applyAction(
            sim,
            { type: 'place', x: nx, y: ny, dir: stepDir, tool: 'belt' },
            true
          );
          if (res.changed) sound.playPlace();
          ps.crossedBelt = null;
        }
      } else {
        ps.crossedBelt = null;
      }

      ps.lastDir = stepDir;
      setPlacementDir(stepDir);
      cx = nx;
      cy = ny;
    }

    setHud(snapshotSim(sim));
  };

  const cancelLongPress = () => {
    const ps = pointerStateRef.current;
    if (ps.longPressTimer !== null) {
      window.clearTimeout(ps.longPressTimer);
      ps.longPressTimer = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (screen !== 'PLAYING' || isPausedRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);

    const rect = canvas.getBoundingClientRect();
    const hit = screenToGrid(e.clientX, e.clientY, rect, metricsRef.current);
    if (!hit.inside) return;

    const sim = simRef.current;
    const isRightClick = e.button === 2;
    const ps = pointerStateRef.current;
    ps.active = true;
    ps.button = e.button;
    ps.startTile = { x: hit.x, y: hit.y };
    ps.lastTile = { x: hit.x, y: hit.y };
    ps.lastDir = null;
    ps.crossedBelt = null;
    ps.draggedTiles = 0;
    ps.longPressTriggered = false;
    cancelLongPress();

    // Right-click or Bulldoze tool deletes immediately
    if (isRightClick || selectedToolRef.current === 'bulldoze') {
      const res = applyAction(sim, { type: 'delete', x: hit.x, y: hit.y, dir: 0 }, true);
      if (res.changed) {
        sound.playDelete();
        setHud(snapshotSim(sim));
      }
      return;
    }

    // Touch long-press (450ms) deletes machine/belt cleanly
    if (e.pointerType === 'touch') {
      ps.longPressTimer = window.setTimeout(() => {
        if (ps.active && ps.draggedTiles === 0 && ps.startTile) {
          ps.longPressTriggered = true;
          const res = applyAction(
            simRef.current,
            { type: 'delete', x: ps.startTile.x, y: ps.startTile.y, dir: 0 },
            true
          );
          if (res.changed) {
            sound.playDelete();
            setHud(snapshotSim(simRef.current));
          }
        }
      }, 450);
    }

    // For non-belt machines, place immediately if tile empty (or rotate on pointerUp if occupied)
    if (selectedToolRef.current !== 'belt') {
      const existing = getEntityAt(sim, hit.x, hit.y);
      if (!existing || existing.type === 'belt') {
        const res = applyAction(
          sim,
          {
            type: 'place',
            x: hit.x,
            y: hit.y,
            dir: placementDirRef.current,
            tool: selectedToolRef.current as MachineType,
          },
          true
        );
        if (res.changed) {
          sound.playPlace();
          setHud(snapshotSim(sim));
          // Mark dragged so pointerUp doesn't immediately rotate what we just placed!
          ps.draggedTiles = 1;
        }
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = screenToGrid(e.clientX, e.clientY, rect, metricsRef.current);

    if (hit.inside && screen === 'PLAYING') {
      hoverRef.current = {
        x: hit.x,
        y: hit.y,
        tool: selectedToolRef.current,
        dir: placementDirRef.current,
      };
    } else {
      hoverRef.current = null;
    }

    const ps = pointerStateRef.current;
    if (!ps.active || screen !== 'PLAYING' || !hit.inside || !ps.lastTile) return;
    if (hit.x === ps.lastTile.x && hit.y === ps.lastTile.y) return;

    cancelLongPress();
    ps.draggedTiles++;

    const sim = simRef.current;
    if (ps.button === 2 || selectedToolRef.current === 'bulldoze') {
      const res = applyAction(sim, { type: 'delete', x: hit.x, y: hit.y, dir: 0 }, true);
      if (res.changed) {
        sound.playDelete();
        setHud(snapshotSim(sim));
      }
      ps.lastTile = { x: hit.x, y: hit.y };
      return;
    }

    if (selectedToolRef.current === 'belt') {
      handleBeltDragStep(ps.lastTile, { x: hit.x, y: hit.y });
      ps.lastTile = { x: hit.x, y: hit.y };
    }
  };

  const handlePointerUp = () => {
    const ps = pointerStateRef.current;
    cancelLongPress();
    if (!ps.active) return;

    const wasClickWithoutDrag =
      ps.draggedTiles === 0 &&
      !ps.longPressTriggered &&
      ps.button === 0 &&
      ps.startTile !== null &&
      selectedToolRef.current !== 'bulldoze';

    if (wasClickWithoutDrag && ps.startTile && screen === 'PLAYING') {
      const sim = simRef.current;
      const { x, y } = ps.startTile;
      const existing = getEntityAt(sim, x, y);
      if (existing) {
        // Tap/click on placed machine/belt rotates it 90 deg CW!
        const res = applyAction(sim, { type: 'rotate', x, y, dir: existing.dir }, true);
        if (res.changed) {
          sound.playRotate();
          setHud(snapshotSim(sim));
        }
      } else if (selectedToolRef.current === 'belt') {
        const res = applyAction(
          sim,
          { type: 'place', x, y, dir: placementDirRef.current, tool: 'belt' },
          true
        );
        if (res.changed) {
          sound.playPlace();
          setHud(snapshotSim(sim));
        }
      }
    }

    ps.active = false;
    ps.startTile = null;
    ps.lastTile = null;
  };

  if (fatalError) {
    throw fatalError;
  }

  if (screen === 'TITLE_MENU') {
    return (
      <>
        <TitleScreen
          dailyLevel={dailyLevel}
          dailySolved={dailySolved}
          leaderboard={leaderboard}
          attempts={attempts}
          user={user}
          authLoading={authLoading}
          authError={authError}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
          onStartDaily={startDailyShift}
          onStartPractice={startPracticeShift}
          onWatchGhost={() => {
            const top = leaderboard.find((e) => e.isGhostAvailable) ?? leaderboard[0];
            if (top) startReplay(top);
          }}
          onOpenLeaderboard={() => setShowLeaderboard(true)}
          onOpenWatchAd={() => setShowWatchAd(true)}
        />
        {showLeaderboard && (
          <LeaderboardModal
            level={dailyLevel}
            entries={leaderboard}
            isSignedIn={user !== null}
            onSignIn={() => void handleSignIn()}
            onClose={() => setShowLeaderboard(false)}
            onWatchReplay={(entry) => startReplay(entry)}
          />
        )}
        {showWatchAd && (
          <WatchAdModal
            canWatchAd={canWatchAd}
            isSignedIn={user !== null}
            busy={adBusy}
            onSignIn={() => void handleSignIn()}
            onClose={() => setShowWatchAd(false)}
            onComplete={() => void handleClaimBonusShift()}
          />
        )}
      </>
    );
  }

  const remainingLiveTicks = Math.max(0, SHIFT_DURATION_TICKS - hud.tick);
  const remainingBpSecs = Math.ceil(Math.max(0, BLUEPRINT_TICKS - hud.blueprintTick) / TICK_RATE);
  const totalQuota = activeLevel.hoppers.reduce((sum, h) => sum + h.quota, 0);
  const activeToolMeta = TOOLS.find((t) => t.id === selectedTool)!;

  return (
    <div className="h-[100dvh] w-full overflow-hidden bg-[#0B1220] text-slate-100 flex flex-col">
      {/* Compact Top HUD Strip (2 compact rows on mobile phones, 1 row on sm+) */}
      <header className="shrink-0 w-full px-2.5 sm:px-4 py-1.5 sm:py-0 sm:h-13 pt-[max(0.375rem,env(safe-area-inset-top))] sm:pt-0 bg-[#0F172A] border-b border-slate-800/90 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 z-20">
        {/* Left: Brand + Seed + Attempts */}
        <div className="order-1 flex items-center gap-3 min-w-0">
          <button
            onClick={() => {
              if (screen === 'REPLAY') {
                setActiveLevel(dailyLevel);
                setScreen('TITLE_MENU');
              } else {
                setIsPaused(true);
              }
            }}
            className="shrink-0 hover:opacity-85 transition-opacity cursor-pointer"
            aria-label="Menu"
          >
            <ShiftLogoSvg compact />
          </button>

          <div className="hidden lg:flex items-center gap-2 text-xs text-slate-400 font-mono-tabular whitespace-nowrap">
            <span className="text-slate-300 font-medium">{activeLevel.dateLabel}</span>
            <span aria-hidden="true">·</span>
            <button
              onClick={() => setShowWatchAd(true)}
              className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
              title="Daily Ranked Shift Attempts"
            >
              <span>
                {attempts.remaining}/{attempts.max} Shifts
              </span>
              <PlusCircle className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Center (Row 2 on narrow phones): Shift Clock + Target Quota + Recipe */}
        <div className="order-3 sm:order-2 w-full sm:w-auto flex items-center justify-between sm:justify-center gap-2 sm:gap-4 pt-1 sm:pt-0 border-t border-slate-800/70 sm:border-t-0 shrink-0">
          {/* Clock & Phase Control */}
          {hud.phase === 'blueprint' ? (
            <div className="flex items-center gap-2">
              <div className="text-left sm:text-right">
                <div className="text-[10px] font-mono-tabular text-sky-400 leading-none">
                  BLUEPRINT
                </div>
                <div className="font-mono-tabular text-sm sm:text-lg font-bold text-white leading-tight">
                  00:{String(remainingBpSecs).padStart(2, '0')}
                </div>
              </div>
              {screen === 'PLAYING' && (
                <button
                  onClick={handleStartShiftEarly}
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Start Shift</span>
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className="text-left sm:text-right">
                <div
                  className={`text-[10px] font-mono-tabular leading-none ${
                    hud.phase === 'overtime' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {hud.phase === 'overtime' ? 'OVERTIME' : 'SHIFT CLOCK'}
                </div>
                <div className="font-mono-tabular text-sm sm:text-lg font-bold text-white leading-tight">
                  {formatShiftTime(remainingLiveTicks)}
                </div>
              </div>
              {hud.phase === 'overtime' && screen === 'PLAYING' && (
                <button
                  onClick={handleFinishOvertimeNow}
                  className="inline-flex items-center gap-1 px-2.5 py-1 sm:py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Finish</span>
                </button>
              )}
            </div>
          )}

          <div className="h-6 w-px bg-slate-800 hidden sm:block" />

          {/* Target Recipe & Live Quota */}
          <button
            onClick={() => setShowRecipe(true)}
            className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-md bg-[#162238] hover:bg-[#1E2E4A] border border-slate-700/80 transition-colors cursor-pointer"
            title="Inspect Recipe Blueprint"
          >
            <div className="flex items-center -space-x-1">
              {activeLevel.hoppers.map((h) => (
                <ShapePreviewSvg key={h.id} shape={h.target} size={22} />
              ))}
            </div>
            <div className="text-left">
              <div className="text-[11px] font-semibold text-slate-100 hidden md:block leading-tight max-w-[140px] truncate">
                {activeLevel.recipeTitle}
              </div>
              <div className="font-mono-tabular text-xs font-bold text-emerald-400 leading-tight">
                {hud.totalDelivered}/{totalQuota}
              </div>
            </div>
            <BookOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          </button>
        </div>

        {/* Right: Speed, Hint, Leaderboard, Audio, Pause */}
        <div className="order-2 sm:order-3 flex items-center gap-1 sm:gap-1.5 shrink-0">
          {screen === 'PLAYING' && (
            <>
              <button
                onClick={() => setSpeedMult((s) => (s === 1 ? 2 : 1))}
                className={`px-2 sm:px-2.5 py-1.5 rounded-md font-mono-tabular text-xs font-bold border transition-colors cursor-pointer ${
                  speedMult === 2
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                    : 'bg-[#162238] border-slate-700 text-slate-300 hover:text-white'
                }`}
                title="Toggle 1x / 2x Simulation Speed"
              >
                {speedMult}x
              </button>

              <button
                onClick={() => setShowHint((h) => !h)}
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                  showHint
                    ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                    : 'bg-[#162238] border-slate-700 text-slate-300 hover:text-white'
                }`}
                title="Preview first 3 belt tiles from optimal solution"
                aria-label="Ghost Hint"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Ghost Hint</span>
              </button>
            </>
          )}

          <button
            onClick={() => setShowLeaderboard(true)}
            className="p-1.5 sm:p-2 rounded-md bg-[#162238] hover:bg-[#1E2E4A] border border-slate-700 text-amber-400 transition-colors cursor-pointer"
            title="Daily Leaderboard & #1 Replay"
            aria-label="Leaderboard"
          >
            <Trophy className="w-4 h-4" />
          </button>

          <button
            onClick={() => setMuted(sound.toggleMute())}
            className="p-1.5 sm:p-2 rounded-md bg-[#162238] hover:bg-[#1E2E4A] border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
            title={muted ? 'Unmute Sound' : 'Mute Sound'}
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-slate-500" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setIsPaused((p) => !p)}
            className="p-1.5 sm:p-2 rounded-md bg-[#162238] hover:bg-[#1E2E4A] border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Pause / Menu (Esc)"
            aria-label="Pause"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Isolated Factory Canvas Viewport (>= 82% of viewport) */}
      <main ref={containerRef} className="relative flex-1 min-h-0 w-full overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            hoverRef.current = null;
          }}
          onContextMenu={(e) => e.preventDefault()}
          className="block h-full w-full cursor-crosshair touch-none"
        />

        {/* Replay Mode Non-Occluding Floating Banner */}
        {screen === 'REPLAY' && replayEntry && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100vw-1rem)] flex flex-wrap items-center justify-center gap-2 sm:gap-3 px-3 sm:px-4 py-2 rounded-lg bg-[#0F172A]/95 border border-emerald-500/50 shadow-xl">
            <div className="text-xs">
              <span className="text-emerald-400 font-semibold">GHOST REPLAY</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span className="text-white font-medium">{replayEntry.name}</span>
            </div>
            <div className="flex items-center gap-1">
              {([1, 2, 4] as const).map((spd) => (
                <button
                  key={spd}
                  onClick={() => setSpeedMult(spd)}
                  className={`px-2 py-0.5 rounded font-mono-tabular text-xs font-bold cursor-pointer ${
                    speedMult === spd
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
            <button
              onClick={() => void launchLevel(activeLevel, activeLevel.isDaily)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>Play This Seed</span>
            </button>
            <button
              onClick={() => {
                setActiveLevel(dailyLevel);
                setScreen('TITLE_MENU');
              }}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Exit replay"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </main>

      {/* Bottom Touch-First Tool Hotbar (5x2 full-fit grid on phones, single centered bar on sm+) */}
      {screen === 'PLAYING' && (
        <footer className="shrink-0 w-full bg-[#0F172A] border-t border-slate-800/90 px-2 sm:px-4 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] z-20">
          {/* Compact selected tool tip line */}
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-2 pb-1.5 text-[11px] text-slate-400">
            <span className="truncate">{activeToolMeta.tip}</span>
            <div className="hidden sm:flex items-center gap-3 shrink-0 font-mono-tabular">
              <button
                onClick={startPracticeShift}
                className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                <Shuffle className="w-3 h-3" />
                <span>New Practice Seed</span>
              </button>
            </div>
          </div>

          {/* Tool Buttons: 5-col × 2-row zero-scroll grid on mobile; single flex row on sm+ */}
          <div className="max-w-5xl mx-auto grid grid-cols-5 sm:flex sm:items-center sm:justify-center gap-1 sm:gap-1.5">
            {TOOLS.map((tool) => {
              const active = selectedTool === tool.id;
              return (
                <button
                  key={tool.id}
                  onClick={() => setSelectedTool(tool.id)}
                  className={`relative flex flex-col items-center justify-center min-w-0 sm:flex-1 sm:max-w-[74px] h-11 sm:h-13 px-1 sm:px-2 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? tool.id === 'bulldoze'
                        ? 'bg-red-500/20 border-red-400 text-red-200'
                        : 'bg-amber-500/18 border-amber-400 text-amber-200'
                      : 'bg-[#162238] border-slate-800 text-slate-300 hover:bg-[#1D2C47] hover:text-white'
                  }`}
                >
                  <span className="hidden sm:block absolute top-1 left-1.5 text-[9px] font-mono-tabular text-slate-500">
                    {tool.key}
                  </span>
                  <MachineIconSvg tool={tool.id} size={20} />
                  <span className="text-[10px] sm:text-[11px] font-medium leading-none mt-1 truncate max-w-full">
                    {tool.label}
                  </span>
                </button>
              );
            })}

            <div className="hidden sm:block h-9 w-px bg-slate-800 mx-0.5 shrink-0" />

            {/* Dedicated Rotate Button (spans 2 columns on mobile to complete the 5x2 grid cleanly) */}
            <button
              onClick={() => {
                setPlacementDir((d) => rotateCW(d));
                sound.playRotate();
              }}
              className="col-span-2 sm:col-span-1 flex sm:flex-col items-center justify-center gap-1.5 sm:gap-0 min-w-0 sm:flex-1 sm:max-w-[78px] h-11 sm:h-13 px-2 rounded-lg bg-[#162238] hover:bg-[#1D2C47] border border-sky-500/40 text-sky-300 transition-colors cursor-pointer"
              title="Rotate Placement Direction (R)"
            >
              <RotateCw className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-mono-tabular font-bold leading-none sm:mt-1 whitespace-nowrap">
                <span className="sm:hidden">Rotate · </span>
                <span className="hidden sm:inline">R · </span>
                {DIR_LABELS[placementDir]}
              </span>
            </button>
          </div>
        </footer>
      )}

      {/* Modals */}
      {showRecipe && <RecipeModal level={activeLevel} onClose={() => setShowRecipe(false)} />}

      {showLeaderboard && (
        <LeaderboardModal
          level={activeLevel}
          entries={leaderboard}
          isSignedIn={user !== null}
          onSignIn={() => void handleSignIn()}
          onClose={() => setShowLeaderboard(false)}
          onWatchReplay={(entry) => startReplay(entry)}
        />
      )}

      {showWatchAd && (
        <WatchAdModal
          canWatchAd={canWatchAd}
          isSignedIn={user !== null}
          busy={adBusy}
          onSignIn={() => void handleSignIn()}
          onClose={() => setShowWatchAd(false)}
          onComplete={() => void handleClaimBonusShift()}
        />
      )}

      {isPaused && !summaryMode && (
        <PauseModal
          level={activeLevel}
          onResume={() => setIsPaused(false)}
          onRestart={() => void launchLevel(activeLevel, activeLevel.isDaily)}
          onPracticeNew={startPracticeShift}
          onTitleMenu={() => {
            setIsPaused(false);
            setActiveLevel(dailyLevel);
            setScreen('TITLE_MENU');
          }}
        />
      )}

      {summaryMode && (
        <ShiftSummaryModal
          simState={simRef.current}
          mode={summaryMode}
          rank={lastRank}
          onContinueOvertime={() => setSummaryMode(null)}
          onFinishNow={handleFinishOvertimeNow}
          onRestart={() => void launchLevel(activeLevel, activeLevel.isDaily)}
          onPracticeNew={startPracticeShift}
          onOpenLeaderboard={() => {
            setSummaryMode(null);
            setShowLeaderboard(true);
          }}
          onWatchTopReplay={() => {
            const top = leaderboard.find((e) => e.isGhostAvailable) ?? leaderboard[0];
            if (top) startReplay(top);
          }}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
