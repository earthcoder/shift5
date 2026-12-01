import React, { useEffect, useState } from 'react';
import { LeaderboardEntry, LevelConfig, MachineType, SimState } from '../game/types';
import { formatShiftTime } from '../game/shapes';
import { buildShareText } from '../game/engine';
import { ShapePreviewSvg } from './ShapePreviewSvg';
import { MachineIconSvg } from './MachineIconSvg';
import { PWAInstallButton } from './PWAInstallButton';
import { isLiveAdSenseConfigured, showLiveRewardedAd } from '../game/adsense';
import {
  X,
  Trophy,
  PlayCircle,
  Share2,
  Check,
  RotateCcw,
  Shuffle,
  Tv,
  ArrowRight,
  Clock,
  Sparkles,
  LogIn,
} from 'lucide-react';

interface RecipeModalProps {
  level: LevelConfig;
  onClose: () => void;
}

const MACHINE_LABEL: Record<MachineType, string> = {
  belt: 'Belt',
  bridge: 'Bridge',
  splitter: 'Splitter',
  cutter: 'Cutter (1×2)',
  rotator: 'Rotator',
  painter: 'Painter / Mixer',
  stacker: 'Stacker (2×1)',
  trash: 'Trash',
};

export const RecipeModal: React.FC<RecipeModalProps> = ({ level, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-xl bg-[#131F35] border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <div className="text-xs text-sky-400 font-mono-tabular">
              BLUEPRINT SPEC · {level.dateLabel}
            </div>
            <h2 className="font-display text-lg font-bold text-white">{level.recipeTitle}</h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close recipe"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Input Ports */}
          <div>
            <div className="text-xs font-semibold text-slate-400 mb-2">Left Wall Input Ports (1 every 1.0s)</div>
            <div className="flex flex-wrap gap-3">
              {level.ports.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0D1626] border border-slate-800"
                >
                  <ShapePreviewSvg shape={p.shape} size={24} />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-200">{p.label}</div>
                    <div className="text-slate-400 font-mono-tabular">Row {p.y + 1}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Hopper Recipes */}
          {level.hoppers.map((h) => (
            <div key={h.id} className="space-y-3 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-lg bg-[#0B1220] border border-amber-500/50 flex items-center justify-center">
                    <ShapePreviewSvg shape={h.target} size={32} />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">{h.productName}</div>
                    <div className="text-xs text-amber-400 font-mono-tabular">
                      Hopper {h.id} (Row {h.y + 1}) · Quota: {h.quota} units
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {h.recipeSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[#0D1626] border border-slate-800/90 flex flex-col gap-2"
                  >
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-xs font-mono-tabular text-slate-500">0{idx + 1}.</span>
                      <div className="flex items-center gap-1.5">
                        {step.inputs.map((inp, i) => (
                          <React.Fragment key={i}>
                            {i > 0 && <span className="text-xs text-slate-500">+</span>}
                            <ShapePreviewSvg shape={inp} size={22} />
                          </React.Fragment>
                        ))}
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                        <MachineIconSvg tool={step.machine === 'bridge' ? 'belt' : step.machine} size={18} />
                        <span>{MACHINE_LABEL[step.machine]}</span>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                      <ShapePreviewSvg shape={step.output} size={24} />
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{step.note}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}

          {/* Quick Machine Rules */}
          <div className="text-xs text-slate-400 pt-2 border-t border-slate-800 leading-relaxed">
            <span className="text-slate-200 font-semibold">Quick Tips:</span> Drag belts straight
            across a perpendicular belt to auto-place a <span className="text-sky-300">Bridge</span>.
            Painters take the Shape in the back and Dye from either side. Stackers take Base in the
            back tile and Top from either side of the front tile.
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
          >
            Back to Floor
          </button>
        </div>
      </div>
    </div>
  );
};

interface LeaderboardModalProps {
  level: LevelConfig;
  entries: LeaderboardEntry[];
  isSignedIn?: boolean;
  onSignIn?: () => void;
  onClose: () => void;
  onWatchReplay: (entry: LeaderboardEntry) => void;
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  level,
  entries,
  isSignedIn = false,
  onSignIn,
  onClose,
  onWatchReplay,
}) => {
  const topGhost = entries.find((e) => e.isGhostAvailable && e.actionLog && e.actionLog.length > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-xl bg-[#131F35] border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[86dvh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {level.isDaily ? 'Global Daily Leaderboard' : 'Practice Seed Ranks'}
              </h2>
              <div className="text-xs text-slate-400 font-mono-tabular">
                {level.dateLabel} · {level.recipeTitle}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Close leaderboard"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {level.isDaily && !isSignedIn && onSignIn && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#0D1626] border border-sky-500/35">
              <span className="text-xs text-slate-300">
                Sign in with Google to submit ranked runs &amp; sync your 3 daily shifts.
              </span>
              <button
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            </div>
          )}
          {topGhost && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[#0D1626] border border-emerald-500/35">
              <div>
                <div className="text-xs text-emerald-400 font-medium">Top Ghost Recording</div>
                <div className="text-sm font-semibold text-white">
                  {topGhost.name} ·{' '}
                  <span className="font-mono-tabular text-amber-400">
                    {topGhost.quotaTicks !== null ? formatShiftTime(topGhost.quotaTicks) : 'DNF'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => onWatchReplay(topGhost)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <PlayCircle className="w-4 h-4" />
                <span>Watch #1 Replay</span>
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-2 pr-3 font-medium">#</th>
                  <th className="py-2 pr-3 font-medium">Engineer</th>
                  <th className="py-2 pr-3 font-medium text-right">Quota Time</th>
                  <th className="py-2 pr-3 font-medium text-right">Shipped</th>
                  <th className="py-2 text-right font-medium">Replay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-sm">
                {entries.map((entry, idx) => (
                  <tr
                    key={entry.id}
                    className={entry.isPlayer ? 'bg-amber-500/10 text-amber-200' : 'text-slate-200'}
                  >
                    <td className="py-2.5 pr-3 font-mono-tabular text-slate-400">{idx + 1}</td>
                    <td className="py-2.5 pr-3 font-medium">
                      {entry.name}
                      {entry.isPlayer && (
                        <span className="ml-2 text-xs text-amber-400 font-normal">· Your Run</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono-tabular font-semibold">
                      {entry.quotaTicks !== null ? (
                        <span className={idx === 0 ? 'text-amber-400' : 'text-emerald-400'}>
                          {formatShiftTime(entry.quotaTicks)}
                        </span>
                      ) : (
                        <span className="text-slate-500">DNF</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono-tabular text-slate-300">
                      {entry.totalDelivered}
                    </td>
                    <td className="py-2.5 text-right">
                      {entry.actionLog && entry.actionLog.length > 0 ? (
                        <button
                          onClick={() => onWatchReplay(entry)}
                          className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                        >
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>Play</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

interface ShiftSummaryModalProps {
  simState: SimState;
  mode: 'quota_hit' | 'shift_finished';
  rank: number | null;
  onContinueOvertime?: () => void;
  onFinishNow?: () => void;
  onRestart: () => void;
  onPracticeNew: () => void;
  onOpenLeaderboard: () => void;
  onWatchTopReplay: () => void;
}

export const ShiftSummaryModal: React.FC<ShiftSummaryModalProps> = ({
  simState,
  mode,
  rank,
  onContinueOvertime,
  onFinishNow,
  onRestart,
  onPracticeNew,
  onOpenLeaderboard,
  onWatchTopReplay,
}) => {
  const [copied, setCopied] = useState(false);

  const shareText = buildShareText(simState);
  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = shareText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const quotaMet = simState.quotaTick !== null;
  const totalQuota = simState.level.hoppers.reduce((sum, h) => sum + h.quota, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-lg bg-[#131F35] border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-800">
          <div className="text-xs font-mono-tabular text-emerald-400">
            {mode === 'quota_hit'
              ? 'QUOTA COMPLETE · OVERTIME UNLOCKED'
              : quotaMet
              ? 'SHIFT COMPLETE'
              : 'SHIFT ENDED · QUOTA MISSED'}
          </div>
          <h2 className="font-display text-2xl font-bold text-white mt-0.5">
            {mode === 'quota_hit'
              ? 'Target Quota Delivered'
              : quotaMet
              ? 'Final Production Report'
              : 'Time Expired'}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {simState.level.dateLabel} · {simState.level.recipeTitle}
          </p>
        </div>

        <div className="p-6 space-y-5">
          {/* Metrics row */}
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3 rounded-lg bg-[#0B1220] border border-slate-800">
              <div className="text-[11px] text-slate-400">Quota Time</div>
              <div className="font-mono-tabular text-lg font-bold text-amber-400 mt-0.5">
                {simState.quotaTick !== null ? formatShiftTime(simState.quotaTick) : 'DNF'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#0B1220] border border-slate-800">
              <div className="text-[11px] text-slate-400">Units Shipped</div>
              <div className="font-mono-tabular text-lg font-bold text-emerald-400 mt-0.5">
                {simState.totalDelivered}
                <span className="text-xs text-slate-500">/{totalQuota}</span>
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#0B1220] border border-slate-800">
              <div className="text-[11px] text-slate-400">Rank</div>
              <div className="font-mono-tabular text-lg font-bold text-sky-400 mt-0.5">
                {rank !== null ? `#${rank}` : '—'}
              </div>
            </div>
          </div>

          {mode === 'quota_hit' ? (
            <p className="text-sm text-slate-300 leading-relaxed">
              Your quota time is locked in at{' '}
              <span className="font-mono-tabular font-semibold text-amber-300">
                {simState.quotaTick !== null ? formatShiftTime(simState.quotaTick) : ''}
              </span>
              . Finish now to submit, or keep running until 05:00.0 to push Total Units Shipped!
            </p>
          ) : (
            <pre className="p-3.5 rounded-lg bg-[#0B1220] border border-slate-800 text-xs font-mono-tabular text-slate-300 whitespace-pre leading-snug overflow-x-auto text-center">
              {shareText}
            </pre>
          )}

          {/* Actions */}
          {mode === 'quota_hit' ? (
            <div className="flex flex-wrap gap-3">
              <button
                onClick={onContinueOvertime}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                <Clock className="w-4 h-4" />
                <span>Run Overtime</span>
              </button>
              <button
                onClick={onFinishNow}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Finish &amp; Submit</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2.5">
                <button
                  onClick={handleShare}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
                  <span>{copied ? 'Copied Result!' : 'Share Result'}</span>
                </button>
                <button
                  onClick={onWatchTopReplay}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-semibold text-sm transition-colors cursor-pointer"
                >
                  <PlayCircle className="w-4 h-4" />
                  <span>Watch #1 Replay</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  onClick={onRestart}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retry Seed</span>
                </button>
                <button
                  onClick={onPracticeNew}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm transition-colors cursor-pointer"
                >
                  <Shuffle className="w-4 h-4 text-sky-400" />
                  <span>Practice Seed</span>
                </button>
                <button
                  onClick={onOpenLeaderboard}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-medium text-sm transition-colors cursor-pointer"
                >
                  <Trophy className="w-4 h-4" />
                  <span>Ranks</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface WatchAdModalProps {
  canWatchAd?: boolean;
  isSignedIn?: boolean;
  busy?: boolean;
  onSignIn?: () => void;
  onComplete: () => void;
  onClose: () => void;
}

export const WatchAdModal: React.FC<WatchAdModalProps> = ({
  canWatchAd = true,
  isSignedIn = true,
  busy = false,
  onSignIn,
  onComplete,
  onClose,
}) => {
  const liveAdEnabled = isLiveAdSenseConfigured();
  const [secondsLeft, setSecondsLeft] = useState(liveAdEnabled ? 0 : 3);
  const [adState, setAdState] = useState<'idle' | 'loading' | 'dismissed' | 'unavailable'>('idle');

  useEffect(() => {
    if (liveAdEnabled || !canWatchAd || !isSignedIn) return;
    if (secondsLeft <= 0) return;
    const t = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [secondsLeft, liveAdEnabled, canWatchAd, isSignedIn]);

  const handleTriggerLiveAd = async () => {
    if (adState === 'loading' || busy) return;
    setAdState('loading');
    const outcome = await showLiveRewardedAd();
    if (outcome.rewarded) {
      setAdState('idle');
      onComplete();
    } else if (outcome.reason === 'dismissed') {
      setAdState('dismissed');
    } else {
      setAdState('unavailable');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4">
      <div className="w-full max-w-md bg-[#131F35] border border-slate-700 rounded-xl shadow-2xl p-6 space-y-5 text-center">
        <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center mx-auto text-amber-400">
          <Tv className="w-6 h-6" />
        </div>

        {!isSignedIn && onSignIn ? (
          <>
            <div>
              <h2 className="font-display text-xl font-bold text-white">Sign In for Extra Shifts</h2>
              <p className="text-sm text-slate-400 mt-1">
                Sign in with Google so your 3 daily shifts and rewarded bonus shifts save to your
                account across devices.
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={onSignIn}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In with Google</span>
              </button>
            </div>
          </>
        ) : !canWatchAd ? (
          <>
            <div>
              <h2 className="font-display text-xl font-bold text-white">Daily Bonus Cap Reached</h2>
              <p className="text-sm text-slate-400 mt-1">
                You have claimed all 10 bonus shifts for today&apos;s Daily Seed. Unlimited Practice
                Seeds remain open, and your 3 free shifts reset tomorrow.
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-full px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold cursor-pointer"
            >
              Close
            </button>
          </>
        ) : liveAdEnabled ? (
          <>
            <div>
              <h2 className="font-display text-xl font-bold text-white">Watch Ad (+1 Daily Shift)</h2>
              <p className="text-sm text-slate-400 mt-1">
                Watch a short rewarded video ad to unlock one additional ranked Daily Shift attempt.
              </p>
            </div>

            {adState === 'dismissed' && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-300">
                Ad closed early — finish the video to earn +1 Daily Shift.
              </div>
            )}
            {adState === 'unavailable' && (
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-300">
                No rewarded ad is available right now. Please try again in a moment.
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={onClose}
                disabled={adState === 'loading' || busy}
                className="flex-1 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={adState === 'loading' || busy}
                onClick={handleTriggerLiveAd}
                className="flex-1 px-4 py-2.5 rounded-lg bg-amber-500 disabled:bg-slate-700 disabled:text-slate-400 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                {adState === 'loading' || busy ? 'Loading Ad…' : 'Watch Rewarded Ad'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h2 className="font-display text-xl font-bold text-white">Sponsor Break (+1 Shift)</h2>
              <p className="text-sm text-slate-400 mt-1">
                Earn an extra ranked Daily Shift synced to your account.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-[#0B1220] border border-slate-800 space-y-1.5">
              <div className="font-mono-tabular text-xs text-slate-300">
                {secondsLeft > 0 ? (
                  <span>Reward unlocking in {secondsLeft}s…</span>
                ) : (
                  <span className="text-emerald-400 font-semibold">
                    Reward Ready · +1 Daily Shift
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                Test preview · Live Google H5 Games Ads activate when VITE_ADSENSE_PUB_ID is set.
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={onClose}
                disabled={busy}
                className="flex-1 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={secondsLeft > 0 || busy}
                onClick={onComplete}
                className="flex-1 px-4 py-2.5 rounded-lg bg-amber-500 disabled:bg-slate-700 disabled:text-slate-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                {busy ? 'Saving…' : secondsLeft > 0 ? `Wait ${secondsLeft}s` : 'Claim +1 Shift'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

interface PauseModalProps {
  level: LevelConfig;
  onResume: () => void;
  onRestart: () => void;
  onPracticeNew: () => void;
  onTitleMenu: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  level,
  onResume,
  onRestart,
  onPracticeNew,
  onTitleMenu,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-sm bg-[#131F35] border border-slate-700 rounded-xl shadow-2xl p-6 space-y-4">
        <div>
          <div className="text-xs font-mono-tabular text-slate-400">{level.dateLabel}</div>
          <h2 className="font-display text-xl font-bold text-white">Shift Paused</h2>
        </div>

        <div className="flex flex-col gap-2.5 pt-1">
          <button
            onClick={onResume}
            className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
          >
            Resume Shift
          </button>
          <button
            onClick={onRestart}
            className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm cursor-pointer"
          >
            Restart Current Seed
          </button>
          <button
            onClick={onPracticeNew}
            className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium text-sm cursor-pointer"
          >
            New Random Practice Seed
          </button>
          <PWAInstallButton variant="full" />
          <button
            onClick={onTitleMenu}
            className="w-full py-2.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 font-medium text-sm cursor-pointer"
          >
            Main Title Screen
          </button>
        </div>
      </div>
    </div>
  );
};
