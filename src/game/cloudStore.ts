import { User } from 'firebase/auth';
import {
  Unsubscribe,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { ActionEvent, LeaderboardEntry, LevelConfig } from './types';
import { SolvedBlueprint } from './solver';
import { sortLeaderboard } from './storage';

const MAX_DISPLAY_NAME = 40;
const MAX_REPLAY_ACTIONS = 400;
const BASE_DAILY_SHIFTS = 3;
const MAX_BONUS_SHIFTS = 10;

export interface CloudAttemptsState {
  remaining: number;
  max: number;
  usedShifts: number;
  bonusShifts: number;
  canWatchAd: boolean;
}

function sanitizeDisplayName(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'Shift Engineer';
  return trimmed.slice(0, MAX_DISPLAY_NAME);
}

function sanitizeReplayActions(actions: ActionEvent[]): Record<string, unknown>[] {
  return actions.slice(0, MAX_REPLAY_ACTIONS).map((ev) => {
    const clean: Record<string, unknown> = {
      tick: Math.max(0, Math.floor(ev.tick)),
      phase: ev.phase === 'blueprint' ? 'blueprint' : 'live',
      type: ev.type,
      x: Math.max(0, Math.min(15, Math.floor(ev.x))),
      y: Math.max(0, Math.min(13, Math.floor(ev.y))),
      dir: Math.max(0, Math.min(3, Math.floor(ev.dir))),
    };
    if (ev.tool) clean.tool = ev.tool;
    if (ev.dir2 !== undefined) clean.dir2 = Math.max(0, Math.min(3, Math.floor(ev.dir2)));
    return clean;
  });
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = sanitizeDisplayName(user.displayName || user.email?.split('@')[0]);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (existing?.displayName !== displayName) {
        await updateDoc(ref, {
          displayName,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchOrInitCloudAttempts(
  uid: string,
  dateKey: string
): Promise<CloudAttemptsState> {
  const path = `users/${uid}/dailyAttempts/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailyAttempts', dateKey);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        dateKey,
        usedShifts: 0,
        bonusShifts: 0,
        maxBaseShifts: BASE_DAILY_SHIFTS,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        remaining: BASE_DAILY_SHIFTS,
        max: BASE_DAILY_SHIFTS,
        usedShifts: 0,
        bonusShifts: 0,
        canWatchAd: true,
      };
    }

    const data = snap.data();
    const used = Number(data.usedShifts ?? 0);
    const bonus = Number(data.bonusShifts ?? 0);
    const maxTotal = BASE_DAILY_SHIFTS + bonus;
    return {
      remaining: Math.max(0, maxTotal - used),
      max: maxTotal,
      usedShifts: used,
      bonusShifts: bonus,
      canWatchAd: bonus < MAX_BONUS_SHIFTS,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function consumeCloudDailyAttempt(
  uid: string,
  dateKey: string
): Promise<CloudAttemptsState> {
  const path = `users/${uid}/dailyAttempts/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailyAttempts', dateKey);

  try {
    const current = await fetchOrInitCloudAttempts(uid, dateKey);
    if (current.remaining <= 0) {
      return current;
    }
    const nextUsed = current.usedShifts + 1;
    await updateDoc(ref, {
      usedShifts: nextUsed,
      updatedAt: serverTimestamp(),
    });
    const maxTotal = BASE_DAILY_SHIFTS + current.bonusShifts;
    return {
      remaining: Math.max(0, maxTotal - nextUsed),
      max: maxTotal,
      usedShifts: nextUsed,
      bonusShifts: current.bonusShifts,
      canWatchAd: current.bonusShifts < MAX_BONUS_SHIFTS,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function grantCloudBonusAttempt(
  uid: string,
  dateKey: string
): Promise<CloudAttemptsState> {
  const path = `users/${uid}/dailyAttempts/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailyAttempts', dateKey);

  try {
    const current = await fetchOrInitCloudAttempts(uid, dateKey);
    if (current.bonusShifts >= MAX_BONUS_SHIFTS) {
      return current;
    }
    const nextBonus = current.bonusShifts + 1;
    await updateDoc(ref, {
      bonusShifts: nextBonus,
      updatedAt: serverTimestamp(),
    });
    const maxTotal = BASE_DAILY_SHIFTS + nextBonus;
    return {
      remaining: Math.max(0, maxTotal - current.usedShifts),
      max: maxTotal,
      usedShifts: current.usedShifts,
      bonusShifts: nextBonus,
      canWatchAd: nextBonus < MAX_BONUS_SHIFTS,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitCloudDailyScore(
  user: User,
  level: LevelConfig,
  entry: {
    quotaTicks: number | null;
    totalDelivered: number;
    machineCount: number;
    actionLog: ActionEvent[];
  }
): Promise<boolean> {
  if (!level.isDaily) return false;
  const scoreId = `${level.seed}_${user.uid}`;
  const path = `dailyScores/${scoreId}`;
  const ref = doc(db, 'dailyScores', scoreId);

  const normalizedQuota =
    entry.quotaTicks !== null ? Math.max(1, Math.min(3000, Math.floor(entry.quotaTicks))) : 9999;
  const normalizedDelivered = Math.max(0, Math.min(2000, Math.floor(entry.totalDelivered)));
  const normalizedMachines = Math.max(0, Math.min(224, Math.floor(entry.machineCount)));
  const displayName = sanitizeDisplayName(user.displayName || user.email?.split('@')[0]);
  const replayActions = sanitizeReplayActions(entry.actionLog);

  try {
    await ensureUserProfile(user);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        seed: level.seed,
        isPublic: true,
        quotaTicks: normalizedQuota,
        totalDelivered: normalizedDelivered,
        machineCount: normalizedMachines,
        replayActions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return true;
    }

    const prev = snap.data();
    const prevQuota = Number(prev.quotaTicks ?? 9999);
    const prevDelivered = Number(prev.totalDelivered ?? 0);
    const improved =
      normalizedQuota < prevQuota ||
      (normalizedQuota === prevQuota && normalizedDelivered >= prevDelivered);

    if (!improved) return false;

    await updateDoc(ref, {
      displayName,
      quotaTicks: normalizedQuota,
      totalDelivered: normalizedDelivered,
      machineCount: normalizedMachines,
      replayActions,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeDailyLeaderboard(
  level: LevelConfig,
  solved: SolvedBlueprint,
  currentUid: string | null,
  onEntries: (entries: LeaderboardEntry[]) => void
): Unsubscribe {
  const path = 'dailyScores';
  const q = query(
    collection(db, path),
    where('seed', '==', level.seed),
    where('isPublic', '==', true),
    limit(50)
  );

  const ghostBenchmark: LeaderboardEntry = {
    id: `ghost_${level.seed}`,
    name: 'Factory Par (Ghost)',
    quotaTicks: solved.quotaTicks,
    totalDelivered: solved.totalDelivered,
    machineCount: solved.machineCount,
    isPlayer: false,
    isGhostAvailable: true,
    actionLog: solved.actionLog,
    timestamp: 0,
  };

  return onSnapshot(
    q,
    (snapshot) => {
      const liveEntries: LeaderboardEntry[] = snapshot.docs.map((d) => {
        const data = d.data();
        const rawTicks = Number(data.quotaTicks ?? 9999);
        const actions = Array.isArray(data.replayActions)
          ? (data.replayActions as ActionEvent[])
          : [];
        return {
          id: d.id,
          name: String(data.displayName ?? 'Engineer'),
          quotaTicks: rawTicks >= 9999 ? null : rawTicks,
          totalDelivered: Number(data.totalDelivered ?? 0),
          machineCount: Number(data.machineCount ?? 0),
          isPlayer: currentUid !== null && data.uid === currentUid,
          isGhostAvailable: actions.length > 0,
          actionLog: actions,
          timestamp: data.updatedAt?.toMillis?.() ?? Date.now(),
        };
      });

      const merged = sortLeaderboard([ghostBenchmark, ...liveEntries]);
      onEntries(merged);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}
