import React, { useEffect, useRef } from 'react';
import { User } from 'firebase/auth';
import { LevelConfig, LeaderboardEntry } from '../game/types';
import { SolvedBlueprint } from '../game/solver';
import { applyAction, createSimState, stepTick } from '../game/engine';
import { renderFactoryCanvas } from '../game/renderer';
import { formatShiftTime } from '../game/shapes';
import { ShiftLogoSvg } from './MachineIconSvg';
import { ShapePreviewSvg } from './ShapePreviewSvg';
import { PWAInstallButton } from './PWAInstallButton';
import { Play, Shuffle, Trophy, PlayCircle, PlusCircle, LogIn, LogOut } from 'lucide-react';

interface TitleScreenProps {
  dailyLevel: LevelConfig;
  dailySolved: SolvedBlueprint;
  leaderboard: LeaderboardEntry[];
  attempts: { remaining: number; max: number };
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onStartDaily: () => void;
  onStartPractice: () => void;
  onWatchGhost: () => void;
  onOpenLeaderboard: () => void;
  onOpenWatchAd: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  dailyLevel,
  dailySolved,
  leaderboard,
  attempts,
  user,
  authLoading,
  authError,
  onSignIn,
  onSignOut,
  onStartDaily,
  onStartPractice,
  onWatchGhost,
  onOpenLeaderboard,
  onOpenWatchAd,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Live atmospheric background simulation running today's real solved factory!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sim = createSimState(dailyLevel);
    // Instantly construct the solved factory so the background is alive with moving shapes!
    for (const ev of dailySolved.actionLog) {
      if (ev.type === 'start_shift') continue;
      applyAction(sim, { type: ev.type, x: ev.x, y: ev.y, dir: ev.dir, tool: ev.tool, dir2: ev.dir2 }, false);
    }
    sim.phase = 'live';
    // Warm up 55 ticks so belts are already populated with shapes
    for (let i = 0; i < 55; i++) {
      stepTick(sim);
    }

    let rafId = 0;
    let lastTime = performance.now();
    let acc = 0;
    const tickInterval = 0.1; // 10Hz

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const frame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      acc += dt;
      while (acc >= tickInterval) {
        acc -= tickInterval;
        stepTick(sim);
        if (sim.tick > 2400) {
          sim.tick = 100;
        }
      }
      renderFactoryCanvas(ctx, window.innerWidth, window.innerHeight, sim, acc / tickInterval, null, null);
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [dailyLevel, dailySolved]);

  // Enter / Space starts Daily Shift immediately
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (attempts.remaining > 0) {
          onStartDaily();
        } else {
          onOpenWatchAd();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [attempts.remaining, onStartDaily, onOpenWatchAd]);

  const topScore = leaderboard[0];

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-[#0B1220]">
      {/* Atmospheric Live Factory Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full opacity-50 pointer-events-none"
      />

      {/* Directional contrast scrim leaving right side alive while left side gives calm negative space */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(105deg, rgba(11,18,32,0.96) 0%, rgba(11,18,32,0.90) 44%, rgba(11,18,32,0.48) 76%, rgba(11,18,32,0.68) 100%)',
        }}
      />

      {/* Foreground Title Layout */}
      <div className="relative z-10 h-full w-full max-w-6xl mx-auto px-4 sm:px-10 py-5 sm:py-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col justify-between gap-6 overflow-y-auto">
        {/* Top unboxed metadata strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2.5 font-mono-tabular">
            <span className="text-sky-400 font-semibold">DAILY SEED {dailyLevel.seed}</span>
            <span aria-hidden="true">·</span>
            <span>16×14 FLOOR</span>
            <span aria-hidden="true">·</span>
            <span>10HZ DETERMINISTIC</span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              onClick={onOpenWatchAd}
              className="flex items-center gap-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
            >
              <span className="font-mono-tabular">
                {attempts.remaining}/{attempts.max} Free Shifts Left
              </span>
              <span className="text-slate-500">·</span>
              <span className="inline-flex items-center gap-1 underline underline-offset-4">
                <PlusCircle className="w-3.5 h-3.5" />
                +1 Shift
              </span>
            </button>
            <button
              onClick={onOpenLeaderboard}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
              <span>Leaderboard</span>
            </button>
            <PWAInstallButton variant="compact" />
            {user ? (
              <div className="inline-flex items-center gap-2 text-xs text-slate-300">
                <span className="max-w-[130px] truncate font-medium text-slate-200">
                  {user.displayName || user.email?.split('@')[0] || 'Engineer'}
                </span>
                <span className="text-slate-600">·</span>
                <button
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
                  title="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                onClick={onSignIn}
                disabled={authLoading}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{authLoading ? 'Signing in…' : 'Sign in with Google'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Hero Block */}
        <div className="my-auto max-w-xl space-y-6">
          <ShiftLogoSvg />

          <p className="text-slate-300 text-sm sm:text-base leading-relaxed max-w-md">
            Inspect the daily blueprint for 45 seconds, route belts around fixed pillars, and ship
            quota before the 5-minute shift clock runs dry.
          </p>

          {/* Today's Contract Card (single elevation, hairline border) */}
          <div className="bg-[#131F35]/95 border border-slate-700/80 rounded-xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-sky-400 font-medium">
                  Today&apos;s Contract · {dailyLevel.difficultyLabel}
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
                  {dailyLevel.recipeTitle}
                </h2>
              </div>
              {topScore?.quotaTicks !== null && topScore?.quotaTicks !== undefined && (
                <div className="text-right font-mono-tabular">
                  <div className="text-[11px] text-slate-400">Record to Beat</div>
                  <div className="text-base font-bold text-amber-400">
                    {formatShiftTime(topScore.quotaTicks)}
                  </div>
                </div>
              )}
            </div>

            <div className="h-px bg-slate-800" />

            <div className="flex flex-wrap items-center gap-4">
              {dailyLevel.hoppers.map((h) => (
                <div key={h.id} className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-lg bg-[#0B1220] border border-slate-700 flex items-center justify-center shrink-0">
                    <ShapePreviewSvg shape={h.target} size={30} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-100">{h.productName}</div>
                    <div className="text-xs text-slate-400 font-mono-tabular">
                      Ship {h.quota} units · under 05:00.0
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {authError && (
            <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/35 rounded-lg px-3.5 py-2">
              {authError}
            </div>
          )}

          {/* Primary & Secondary CTAs */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {attempts.remaining > 0 ? (
              <button
                onClick={onStartDaily}
                disabled={authLoading}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 active:scale-[0.98] text-slate-950 font-display font-bold text-sm sm:text-base tracking-wide transition-all cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{user ? 'Start Daily Shift' : 'Sign In & Start Daily'}</span>
              </button>
            ) : (
              <button
                onClick={onOpenWatchAd}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm sm:text-base transition-all cursor-pointer whitespace-nowrap"
              >
                <PlusCircle className="w-4 h-4" />
                <span>+1 Daily Shift (Watch Ad)</span>
              </button>
            )}

            <button
              onClick={onStartPractice}
              className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-lg bg-[#162238] hover:bg-[#1E2E4A] border border-slate-700 text-slate-100 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <Shuffle className="w-4 h-4 text-sky-400" />
              <span>Practice Seed</span>
            </button>

            <button
              onClick={onWatchGhost}
              className="inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/60 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <PlayCircle className="w-4 h-4 text-emerald-400" />
              <span>Watch #1 Replay</span>
            </button>
          </div>
        </div>

        {/* Single flat control-hint footer line */}
        <div className="text-xs text-slate-400 font-mono-tabular flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Drag Belts (Auto-Bridge)</span>
          <span aria-hidden="true">·</span>
          <span>Keys 1–8 Tools</span>
          <span aria-hidden="true">·</span>
          <span>R / Tap Machine to Rotate</span>
          <span aria-hidden="true">·</span>
          <span>Right-Click / Long-Press Delete</span>
          <span aria-hidden="true">·</span>
          <span>Enter to Start</span>
        </div>
      </div>
    </div>
  );
};
