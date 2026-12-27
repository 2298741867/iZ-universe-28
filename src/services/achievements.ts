import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp
} from 'firebase/firestore';
import { auth, handleFirestoreError, OperationType, requireFirestore } from './firebase';
import {
  AchievementDefinition,
  AchievementProgress,
  AchievementStats,
  PilotAchievementStore,
  RunTelemetrySnapshot
} from '../types/achievements';

const LOCAL_STORAGE_KEY = 'ag_pilot_achievements_v1';

// Synchronized validation bounds matching firebase-blueprint.json & firestore.rules
export const ACHIEVEMENT_LIMITS = {
  MAX_TOTAL_SCORE: 100000000,
  MAX_BEST_RUN_SCORE: 1000000,
  MAX_TOTAL_NEAR_MISSES: 1000000,
  MAX_BEST_RUN_NEAR_MISSES: 100000,
  MAX_TOTAL_CORES_DESTROYED: 1000000,
  MAX_BEST_RUN_CORES_DESTROYED: 100000,
  MAX_TOTAL_DISTANCE: 10000000,
  MAX_TOTAL_SHIELD_REPELS: 1000000,
  MIN_TIER: 1,
  MAX_TIER: 1000,
  MAX_TOTAL_FLIGHTS: 1000000,
  MAX_UNLOCKED_IDS: 24,
  MAX_ID_LEN: 64
} as const;

export const EMPTY_ACHIEVEMENT_STATS: AchievementStats = {
  totalScore: 0,
  bestRunScore: 0,
  totalNearMisses: 0,
  bestRunNearMisses: 0,
  totalCoresDestroyed: 0,
  bestRunCoresDestroyed: 0,
  totalDistance: 0,
  totalShieldRepels: 0,
  highestDifficultyTier: 1,
  totalFlights: 0
};

export const ACHIEVEMENT_CATALOG: AchievementDefinition[] = [
  {
    id: 'first_launch',
    title: 'Orbital Ignition',
    subtitle: 'First Flight Milestone',
    description: 'Score 100+ points during an Antigravity flight sortie.',
    tier: 'bronze',
    category: 'flight',
    metricKey: 'bestRunScore',
    target: 100,
    unit: 'pts'
  },
  {
    id: 'near_miss_10',
    title: 'Gravity Skimmer',
    subtitle: 'Evasion Citation',
    description: 'Perform 10 high-risk near-miss flybys past gravity wells.',
    tier: 'bronze',
    category: 'evasion',
    metricKey: 'totalNearMisses',
    target: 10,
    unit: 'near misses'
  },
  {
    id: 'cores_5',
    title: 'Core Breaker',
    subtitle: 'Ordnance Specialist',
    description: 'Disintegrate 5 rogue planetary cores with plasma lasers.',
    tier: 'bronze',
    category: 'combat',
    metricKey: 'totalCoresDestroyed',
    target: 5,
    unit: 'cores'
  },
  {
    id: 'near_miss_run_15',
    title: 'Singularity Whisperer',
    subtitle: 'Single-Sortie Mastery',
    description: 'Thread the event horizon for 15 near misses in a single flight.',
    tier: 'silver',
    category: 'evasion',
    metricKey: 'bestRunNearMisses',
    target: 15,
    unit: 'near misses'
  },
  {
    id: 'score_2500',
    title: 'Orbital Ace',
    subtitle: 'Flight Wing Distinction',
    description: 'Accumulate 2,500 total score across Antigravity missions.',
    tier: 'silver',
    category: 'score',
    metricKey: 'totalScore',
    target: 2500,
    unit: 'pts'
  },
  {
    id: 'shield_repel_25',
    title: 'Refractive Bastion',
    subtitle: 'Shield Engineering Cross',
    description: 'Push back 25 incoming gravity wells with your repulsion shield.',
    tier: 'silver',
    category: 'shield',
    metricKey: 'totalShieldRepels',
    target: 25,
    unit: 'repels'
  },
  {
    id: 'near_miss_50',
    title: 'Horizon Dancer',
    subtitle: 'Elite Evasion Medal',
    description: 'Execute 50 cumulative near misses without hull collapse.',
    tier: 'gold',
    category: 'evasion',
    metricKey: 'totalNearMisses',
    target: 50,
    unit: 'near misses'
  },
  {
    id: 'cores_20',
    title: 'Planetary Annihilator',
    subtitle: 'Heavy Assault Medallion',
    description: 'Destroy 20 planetary cores with dual plasma fire.',
    tier: 'gold',
    category: 'combat',
    metricKey: 'totalCoresDestroyed',
    target: 20,
    unit: 'cores'
  },
  {
    id: 'score_10000',
    title: 'Ten-Thousand Club',
    subtitle: 'Vanguard Honor Star',
    description: 'Reach 10,000 flight score across deep-space operations.',
    tier: 'gold',
    category: 'score',
    metricKey: 'totalScore',
    target: 10000,
    unit: 'pts'
  },
  {
    id: 'surge_tier_4',
    title: 'Surge Sovereign',
    subtitle: 'Extreme Gravity Medal',
    description: 'Endure escalating physics through Gravitational Surge Tier 4.',
    tier: 'gold',
    category: 'flight',
    metricKey: 'highestDifficultyTier',
    target: 4,
    unit: 'tier'
  },
  {
    id: 'cores_50',
    title: 'Starforge Executioner',
    subtitle: 'Supreme Tactical Emblem',
    description: 'Shatter 50 planetary cores across deep-space engagements.',
    tier: 'prismatic',
    category: 'combat',
    metricKey: 'totalCoresDestroyed',
    target: 50,
    unit: 'cores'
  },
  {
    id: 'score_25000',
    title: 'Apex Vanguard',
    subtitle: 'Command Fleet Crest',
    description: 'Amass 25,000 cumulative telemetry score in service.',
    tier: 'prismatic',
    category: 'score',
    metricKey: 'totalScore',
    target: 25000,
    unit: 'pts'
  }
];

const VALID_BADGE_ID_SET = new Set(ACHIEVEMENT_CATALOG.map((item) => item.id));

export function sanitizeStats(raw?: Partial<AchievementStats> | null): AchievementStats {
  const s = raw || {};
  return {
    totalScore: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_TOTAL_SCORE, Math.round(Number(s.totalScore) || 0))),
    bestRunScore: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_BEST_RUN_SCORE, Math.round(Number(s.bestRunScore) || 0))),
    totalNearMisses: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_TOTAL_NEAR_MISSES, Math.round(Number(s.totalNearMisses) || 0))),
    bestRunNearMisses: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_BEST_RUN_NEAR_MISSES, Math.round(Number(s.bestRunNearMisses) || 0))),
    totalCoresDestroyed: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_TOTAL_CORES_DESTROYED, Math.round(Number(s.totalCoresDestroyed) || 0))),
    bestRunCoresDestroyed: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_BEST_RUN_CORES_DESTROYED, Math.round(Number(s.bestRunCoresDestroyed) || 0))),
    totalDistance: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_TOTAL_DISTANCE, Math.round((Number(s.totalDistance) || 0) * 100) / 100)),
    totalShieldRepels: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_TOTAL_SHIELD_REPELS, Math.round(Number(s.totalShieldRepels) || 0))),
    highestDifficultyTier: Math.max(ACHIEVEMENT_LIMITS.MIN_TIER, Math.min(ACHIEVEMENT_LIMITS.MAX_TIER, Math.round(Number(s.highestDifficultyTier) || 1))),
    totalFlights: Math.max(0, Math.min(ACHIEVEMENT_LIMITS.MAX_TOTAL_FLIGHTS, Math.round(Number(s.totalFlights) || 0)))
  };
}

export function sanitizeUnlockedIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const unique: string[] = [];
  for (const id of ids) {
    if (
      typeof id === 'string' &&
      id.length >= 1 &&
      id.length <= ACHIEVEMENT_LIMITS.MAX_ID_LEN &&
      VALID_BADGE_ID_SET.has(id) &&
      !unique.includes(id)
    ) {
      unique.push(id);
    }
    if (unique.length >= ACHIEVEMENT_LIMITS.MAX_UNLOCKED_IDS) break;
  }
  return unique;
}

export function combineBaselineWithActiveRun(
  baseline: AchievementStats,
  activeRun: RunTelemetrySnapshot | null
): AchievementStats {
  if (!activeRun) return sanitizeStats(baseline);
  return sanitizeStats({
    totalScore: baseline.totalScore + Math.max(0, Math.round(activeRun.score)),
    bestRunScore: Math.max(baseline.bestRunScore, Math.round(activeRun.score)),
    totalNearMisses: baseline.totalNearMisses + Math.max(0, Math.round(activeRun.nearMisses)),
    bestRunNearMisses: Math.max(baseline.bestRunNearMisses, Math.round(activeRun.nearMisses)),
    totalCoresDestroyed: baseline.totalCoresDestroyed + Math.max(0, Math.round(activeRun.coresDestroyed)),
    bestRunCoresDestroyed: Math.max(baseline.bestRunCoresDestroyed, Math.round(activeRun.coresDestroyed)),
    totalDistance: baseline.totalDistance + Math.max(0, activeRun.distance),
    totalShieldRepels: baseline.totalShieldRepels + Math.max(0, Math.round(activeRun.shieldRepels)),
    highestDifficultyTier: Math.max(baseline.highestDifficultyTier, Math.round(activeRun.difficultyTier || 1)),
    totalFlights: baseline.totalFlights
  });
}

export function commitRunToBaseline(
  baseline: AchievementStats,
  finishedRun: RunTelemetrySnapshot
): AchievementStats {
  const combined = combineBaselineWithActiveRun(baseline, finishedRun);
  const didFly =
    finishedRun.distance > 0.05 ||
    finishedRun.score > 0 ||
    finishedRun.nearMisses > 0 ||
    finishedRun.coresDestroyed > 0 ||
    finishedRun.shieldRepels > 0;
  return sanitizeStats({
    ...combined,
    totalFlights: baseline.totalFlights + (didFly ? 1 : 0)
  });
}

export function evaluateNewUnlocks(
  stats: AchievementStats,
  unlockedIds: string[]
): AchievementDefinition[] {
  const unlockedSet = new Set(unlockedIds);
  const newlyUnlocked: AchievementDefinition[] = [];
  for (const def of ACHIEVEMENT_CATALOG) {
    if (unlockedSet.has(def.id)) continue;
    const val = Number(stats[def.metricKey] || 0);
    if (val >= def.target) {
      newlyUnlocked.push(def);
    }
  }
  return newlyUnlocked;
}

export function computeAchievementProgressList(
  stats: AchievementStats,
  unlockedIds: string[],
  unlockedAtMap: Record<string, string>
): AchievementProgress[] {
  const unlockedSet = new Set(unlockedIds);
  return ACHIEVEMENT_CATALOG.map((definition) => {
    const rawCurrent = Number(stats[definition.metricKey] || 0);
    const unlocked = unlockedSet.has(definition.id) || rawCurrent >= definition.target;
    const current = unlocked ? Math.max(rawCurrent, definition.target) : rawCurrent;
    const percent = Math.min(100, Math.round((current / definition.target) * 100));
    return {
      definition,
      unlocked,
      unlockedAt: unlockedAtMap[definition.id] || null,
      current,
      percent
    };
  });
}

export function loadLocalAchievementStore(): PilotAchievementStore {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      return {
        baseline: { ...EMPTY_ACHIEVEMENT_STATS },
        unlockedIds: [],
        unlockedAtMap: {}
      };
    }
    const parsed = JSON.parse(raw) as Partial<PilotAchievementStore>;
    const unlockedIds = sanitizeUnlockedIds(parsed.unlockedIds);
    const unlockedAtMap: Record<string, string> = {};
    if (parsed.unlockedAtMap && typeof parsed.unlockedAtMap === 'object') {
      for (const id of unlockedIds) {
        const ts = parsed.unlockedAtMap[id];
        if (typeof ts === 'string' && ts.length <= 64) {
          unlockedAtMap[id] = ts;
        }
      }
    }
    return {
      baseline: sanitizeStats(parsed.baseline),
      unlockedIds,
      unlockedAtMap
    };
  } catch {
    return {
      baseline: { ...EMPTY_ACHIEVEMENT_STATS },
      unlockedIds: [],
      unlockedAtMap: {}
    };
  }
}

export function saveLocalAchievementStore(store: PilotAchievementStore): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota or sandboxed iframe storage blocks
  }
}

export function mergeStores(
  localStore: PilotAchievementStore,
  cloudData: { stats: AchievementStats; unlockedIds: string[] }
): PilotAchievementStore {
  const mergedStats = sanitizeStats({
    totalScore: Math.max(localStore.baseline.totalScore, cloudData.stats.totalScore),
    bestRunScore: Math.max(localStore.baseline.bestRunScore, cloudData.stats.bestRunScore),
    totalNearMisses: Math.max(localStore.baseline.totalNearMisses, cloudData.stats.totalNearMisses),
    bestRunNearMisses: Math.max(localStore.baseline.bestRunNearMisses, cloudData.stats.bestRunNearMisses),
    totalCoresDestroyed: Math.max(localStore.baseline.totalCoresDestroyed, cloudData.stats.totalCoresDestroyed),
    bestRunCoresDestroyed: Math.max(localStore.baseline.bestRunCoresDestroyed, cloudData.stats.bestRunCoresDestroyed),
    totalDistance: Math.max(localStore.baseline.totalDistance, cloudData.stats.totalDistance),
    totalShieldRepels: Math.max(localStore.baseline.totalShieldRepels, cloudData.stats.totalShieldRepels),
    highestDifficultyTier: Math.max(localStore.baseline.highestDifficultyTier, cloudData.stats.highestDifficultyTier),
    totalFlights: Math.max(localStore.baseline.totalFlights, cloudData.stats.totalFlights)
  });

  const mergedIds = sanitizeUnlockedIds([...localStore.unlockedIds, ...cloudData.unlockedIds]);
  const unlockedAtMap = { ...localStore.unlockedAtMap };
  const nowIso = new Date().toISOString();
  for (const id of mergedIds) {
    if (!unlockedAtMap[id]) {
      unlockedAtMap[id] = nowIso;
    }
  }

  return {
    baseline: mergedStats,
    unlockedIds: mergedIds,
    unlockedAtMap
  };
}

let knownCloudDocUid: string | null = null;

export async function fetchCloudAchievements(
  uid: string
): Promise<{ stats: AchievementStats; unlockedIds: string[] } | null> {
  const docPath = `pilot_achievements/${uid}`;
  try {
    const snap = await getDoc(doc(requireFirestore(), 'pilot_achievements', uid));
    if (!snap.exists()) {
      knownCloudDocUid = null;
      return null;
    }
    knownCloudDocUid = uid;
    const data = snap.data();
    return {
      stats: sanitizeStats({
        totalScore: data.totalScore,
        bestRunScore: data.bestRunScore,
        totalNearMisses: data.totalNearMisses,
        bestRunNearMisses: data.bestRunNearMisses,
        totalCoresDestroyed: data.totalCoresDestroyed,
        bestRunCoresDestroyed: data.bestRunCoresDestroyed,
        totalDistance: data.totalDistance,
        totalShieldRepels: data.totalShieldRepels,
        highestDifficultyTier: data.highestDifficultyTier,
        totalFlights: data.totalFlights
      }),
      unlockedIds: sanitizeUnlockedIds(data.unlockedIds)
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function syncAchievementsToCloud(
  stats: AchievementStats,
  unlockedIds: string[]
): Promise<void> {
  const user = auth?.currentUser;
  if (!user || !user.emailVerified) return;

  const firestore = requireFirestore();
  const uid = user.uid;
  const docPath = `pilot_achievements/${uid}`;
  const cleanStats = sanitizeStats(stats);
  const cleanIds = sanitizeUnlockedIds(unlockedIds);

  const mutablePayload = {
    totalScore: cleanStats.totalScore,
    bestRunScore: cleanStats.bestRunScore,
    totalNearMisses: cleanStats.totalNearMisses,
    bestRunNearMisses: cleanStats.bestRunNearMisses,
    totalCoresDestroyed: cleanStats.totalCoresDestroyed,
    bestRunCoresDestroyed: cleanStats.bestRunCoresDestroyed,
    totalDistance: cleanStats.totalDistance,
    totalShieldRepels: cleanStats.totalShieldRepels,
    highestDifficultyTier: cleanStats.highestDifficultyTier,
    totalFlights: cleanStats.totalFlights,
    unlockedIds: cleanIds,
    updatedAt: serverTimestamp()
  };

  try {
    const ref = doc(firestore, 'pilot_achievements', uid);
    if (knownCloudDocUid === uid) {
      await updateDoc(ref, mutablePayload);
    } else {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        knownCloudDocUid = uid;
        await updateDoc(ref, mutablePayload);
      } else {
        await setDoc(ref, {
          userId: uid,
          ...mutablePayload,
          createdAt: serverTimestamp()
        });
        knownCloudDocUid = uid;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function resetAllAchievements(clearCloud: boolean): Promise<PilotAchievementStore> {
  const emptyStore: PilotAchievementStore = {
    baseline: { ...EMPTY_ACHIEVEMENT_STATS },
    unlockedIds: [],
    unlockedAtMap: {}
  };
  saveLocalAchievementStore(emptyStore);

  const user = auth?.currentUser;
  if (clearCloud && user?.emailVerified) {
    const uid = user.uid;
    const docPath = `pilot_achievements/${uid}`;
    try {
      await deleteDoc(doc(requireFirestore(), 'pilot_achievements', uid));
      knownCloudDocUid = null;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  }

  return emptyStore;
}
