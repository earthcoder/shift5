import { ActionEvent, LeaderboardEntry, LevelConfig } from './types';
import { createRng } from './levelGen';
import { SolvedBlueprint } from './solver';

const LEADERBOARD_KEY = 'shift5_leaderboard_v1';
const ATTEMPTS_KEY = 'shift5_attempts_v1';

const RIVAL_NAMES = [
  'K. Takahashi',
  'M. Lindholm',
  'R. Kowalski',
  'S. Patel',
  'J. Mercer',
  'A. Moreau',
  'E. Sato',
  'D. Vance',
  'L. Brandt',
  'N. Okafor',
];

interface StoredLeaderboards {
  [seed: string]: LeaderboardEntry[];
}

interface StoredAttempts {
  date: string;
  remaining: number;
  max: number;
}

function readLeaderboards(): StoredLeaderboards {
  try {
    const raw = localStorage.getItem(LEADERBOARD_KEY);
    return raw ? (JSON.parse(raw) as StoredLeaderboards) : {};
  } catch {
    return {};
  }
}

function writeLeaderboards(data: StoredLeaderboards): void {
  try {
    localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

export function sortLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (a.quotaTicks !== null && b.quotaTicks === null) return -1;
    if (a.quotaTicks === null && b.quotaTicks !== null) return 1;
    if (a.quotaTicks !== null && b.quotaTicks !== null && a.quotaTicks !== b.quotaTicks) {
      return a.quotaTicks - b.quotaTicks;
    }
    if (b.totalDelivered !== a.totalDelivered) {
      return b.totalDelivered - a.totalDelivered;
    }
    return a.machineCount - b.machineCount;
  });
}

export function getLeaderboardForSeed(
  level: LevelConfig,
  solved: SolvedBlueprint
): LeaderboardEntry[] {
  const all = readLeaderboards();
  if (all[level.seed] && all[level.seed].length > 0) {
    // Ensure #1 rival ghost always carries the latest verified actionLog
    const list = all[level.seed].map((e) =>
      e.id === `ghost_${level.seed}` ? { ...e, actionLog: solved.actionLog, isGhostAvailable: true } : e
    );
    return sortLeaderboard(list);
  }

  // Seed realistic rival scores anchored around the real solved factory benchmark!
  const rng = createRng(`RIVALS::${level.seed}`);
  const pickedNames = [...RIVAL_NAMES].sort(() => rng() - 0.5).slice(0, 5);

  const baseQuota = solved.quotaTicks ?? 1120; // ~01:52.0 fallback if tight seed
  const baseDelivered = Math.max(
    level.hoppers.reduce((s, h) => s + h.quota, 0) + 12,
    solved.totalDelivered
  );

  const seeded: LeaderboardEntry[] = [
    {
      id: `ghost_${level.seed}`,
      name: `${pickedNames[0]} (Ghost)`,
      quotaTicks: baseQuota,
      totalDelivered: baseDelivered,
      machineCount: solved.machineCount,
      isPlayer: false,
      isGhostAvailable: true,
      actionLog: solved.actionLog,
      timestamp: Date.now() - 3600_000 * 6,
    },
    {
      id: `rival_2_${level.seed}`,
      name: pickedNames[1],
      quotaTicks: Math.min(2850, baseQuota + 95 + Math.floor(rng() * 120)),
      totalDelivered: Math.max(10, baseDelivered - Math.floor(rng() * 14)),
      machineCount: solved.machineCount + 3 + Math.floor(rng() * 6),
      isPlayer: false,
      timestamp: Date.now() - 3600_000 * 5,
    },
    {
      id: `rival_3_${level.seed}`,
      name: pickedNames[2],
      quotaTicks: Math.min(2900, baseQuota + 240 + Math.floor(rng() * 180)),
      totalDelivered: Math.max(10, baseDelivered - 10 - Math.floor(rng() * 16)),
      machineCount: solved.machineCount + 6 + Math.floor(rng() * 8),
      isPlayer: false,
      timestamp: Date.now() - 3600_000 * 4,
    },
    {
      id: `rival_4_${level.seed}`,
      name: pickedNames[3],
      quotaTicks: Math.min(2950, baseQuota + 460 + Math.floor(rng() * 240)),
      totalDelivered: Math.max(10, baseDelivered - 20 - Math.floor(rng() * 18)),
      machineCount: solved.machineCount + 9 + Math.floor(rng() * 10),
      isPlayer: false,
      timestamp: Date.now() - 3600_000 * 3,
    },
    {
      id: `rival_5_${level.seed}`,
      name: pickedNames[4],
      quotaTicks: Math.min(2980, baseQuota + 720 + Math.floor(rng() * 260)),
      totalDelivered: Math.max(8, baseDelivered - 30 - Math.floor(rng() * 16)),
      machineCount: solved.machineCount + 12 + Math.floor(rng() * 10),
      isPlayer: false,
      timestamp: Date.now() - 3600_000 * 2,
    },
  ];

  // Store without bloating localStorage with full actionLog on the seeded ghost (regenerated deterministically)
  all[level.seed] = seeded.map((e) =>
    e.id === `ghost_${level.seed}` ? { ...e, actionLog: undefined } : e
  );
  writeLeaderboards(all);

  return sortLeaderboard(seeded);
}

export function savePlayerScore(
  level: LevelConfig,
  solved: SolvedBlueprint,
  entry: {
    quotaTicks: number | null;
    totalDelivered: number;
    machineCount: number;
    actionLog: ActionEvent[];
  }
): LeaderboardEntry[] {
  const current = getLeaderboardForSeed(level, solved);
  const playerEntry: LeaderboardEntry = {
    id: `player_${Date.now()}`,
    name: 'You',
    quotaTicks: entry.quotaTicks,
    totalDelivered: entry.totalDelivered,
    machineCount: entry.machineCount,
    isPlayer: true,
    isGhostAvailable: entry.actionLog.length > 0,
    actionLog: entry.actionLog,
    timestamp: Date.now(),
  };

  // Keep best player run plus rivals (or keep top 10 overall)
  const merged = sortLeaderboard([...current, playerEntry]).slice(0, 10);
  const all = readLeaderboards();
  all[level.seed] = merged.map((e) =>
    e.id === `ghost_${level.seed}` ? { ...e, actionLog: undefined } : e
  );
  writeLeaderboards(all);
  return merged;
}

export function getDailyAttempts(todayDate: string): { remaining: number; max: number } {
  try {
    const raw = localStorage.getItem(ATTEMPTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredAttempts;
      if (parsed.date === todayDate) {
        return { remaining: parsed.remaining, max: parsed.max };
      }
    }
  } catch {
    // ignore
  }
  const fresh = { date: todayDate, remaining: 3, max: 3 };
  try {
    localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(fresh));
  } catch {
    // ignore
  }
  return { remaining: 3, max: 3 };
}

export function consumeDailyAttempt(todayDate: string): { remaining: number; max: number } {
  const cur = getDailyAttempts(todayDate);
  const next = {
    date: todayDate,
    remaining: Math.max(0, cur.remaining - 1),
    max: cur.max,
  };
  try {
    localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return { remaining: next.remaining, max: next.max };
}

export function grantBonusAttempt(todayDate: string): { remaining: number; max: number } {
  const cur = getDailyAttempts(todayDate);
  const next = {
    date: todayDate,
    remaining: cur.remaining + 1,
    max: Math.max(cur.max, cur.remaining + 1),
  };
  try {
    localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return { remaining: next.remaining, max: next.max };
}
