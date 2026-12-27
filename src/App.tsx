import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { AppTab, Navigation } from './components/Navigation';
import { AntigravityGameCanvas } from './components/AntigravityGameCanvas';
import { PlanetaryMeshCanvas } from './components/PlanetaryMeshCanvas';
import { CloudNodeInspector } from './components/CloudNodeInspector';
import { AnomalySimulator } from './components/AnomalySimulator';
import { StandaloneGameModal } from './components/StandaloneGameModal';
import { PolluxCopilotModal } from './components/PolluxCopilotModal';
import { GoogleDriveWorkspace } from './components/GoogleDriveWorkspace';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { AchievementMedalsPanel } from './components/AchievementMedalsPanel';
import { AchievementToast } from './components/AchievementToast';
import { WorldExpeditionPanel } from './components/WorldExpeditionPanel';
import { ExpansionPackModal } from './components/ExpansionPackModal';
import { INITIAL_CLOUD_NODES, INITIAL_NETWORK_CONNECTIONS } from './data/mockCloudMesh';
import { CloudNode } from './types/cloud';
import {
  AchievementDefinition,
  PilotAchievementStore,
  RunTelemetrySnapshot
} from './types/achievements';
import {
  ACHIEVEMENT_CATALOG,
  combineBaselineWithActiveRun,
  commitRunToBaseline,
  computeAchievementProgressList,
  evaluateNewUnlocks,
  fetchCloudAchievements,
  loadLocalAchievementStore,
  mergeStores,
  resetAllAchievements,
  saveLocalAchievementStore,
  syncAchievementsToCloud
} from './services/achievements';
import { onDriveAuthStateChanged, signInWithGoogle } from './services/firebase';
import { audioSynth } from './utils/audio';
import {
  ExpansionEntitlement,
  fetchCloudExpansionEntitlement,
  loadLocalExpansionEntitlement,
  saveLocalExpansionEntitlement,
  startExpansionCheckout,
  syncExpansionEntitlementToCloud,
  verifyStripeExpansionSession,
} from './services/expansion';
import {
  Rocket,
  Globe,
  Activity,
  Download,
  ChevronUp,
  ChevronDown,
  Bot,
  Music,
  Crosshair,
  Award,
  HardDrive,
  Trophy,
  Medal,
  Compass,
  Flame,
} from 'lucide-react';

const SECTOR_STORAGE_KEY = 'ag_highest_sector_cleared_v1';

function loadHighestSectorCleared(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(SECTOR_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('flight');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [cloudNodes, setCloudNodes] = useState<CloudNode[]>(INITIAL_CLOUD_NODES);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(INITIAL_CLOUD_NODES[0]?.id ?? null);
  const selectedNode = useMemo(
    () => cloudNodes.find((node) => node.id === selectedNodeId) ?? null,
    [cloudNodes, selectedNodeId]
  );
  const [isDockCollapsed, setIsDockCollapsed] = useState(false);
  const [isCopilotOpen, setIsCopilotOpen] = useState(false);

  const [highestSectorCleared, setHighestSectorCleared] = useState<number>(() =>
    loadHighestSectorCleared()
  );
  const [currentSectorLevel, setCurrentSectorLevel] = useState<number>(() =>
    Math.max(1, loadHighestSectorCleared() + 1)
  );

  // Firebase User & Achievement Store state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [achievementStore, setAchievementStore] = useState<PilotAchievementStore>(() =>
    loadLocalAchievementStore()
  );
  const achievementStoreRef = useRef<PilotAchievementStore>(achievementStore);
  achievementStoreRef.current = achievementStore;

  const [expansionEntitlement, setExpansionEntitlement] = useState<ExpansionEntitlement | null>(() =>
    loadLocalExpansionEntitlement()
  );
  const expansionEntitlementRef = useRef<ExpansionEntitlement | null>(expansionEntitlement);
  expansionEntitlementRef.current = expansionEntitlement;
  const [isExpansionModalOpen, setIsExpansionModalOpen] = useState(false);
  const [isPurchasingExpansion, setIsPurchasingExpansion] = useState(false);
  const [expansionPurchaseError, setExpansionPurchaseError] = useState<string | null>(null);

  const [toastQueue, setToastQueue] = useState<AchievementDefinition[]>([]);

  // Active flight run telemetry
  const [telemetry, setTelemetry] = useState({
    score: 0,
    distance: 0,
    nearMisses: 0,
    coresDestroyed: 0,
    shieldRepels: 0,
    shieldEnergy: 1.0,
    difficultyTier: 1,
    speed: 14.0
  });

  const runActiveRef = useRef(false);
  const latestRunRef = useRef<RunTelemetrySnapshot>({
    score: 0,
    distance: 0,
    nearMisses: 0,
    coresDestroyed: 0,
    shieldRepels: 0,
    difficultyTier: 1
  });

  // Auto-dismiss active medal unlock toast after 5 seconds
  useEffect(() => {
    if (toastQueue.length === 0) return;
    const timer = window.setTimeout(() => {
      setToastQueue((prev) => prev.slice(1));
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [toastQueue]);

  // Verify Stripe Checkout return URL query params on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const sessionId = url.searchParams.get('expansion_session_id');
    const canceled = url.searchParams.get('expansion_canceled');
    if (!sessionId && !canceled) return;

    url.searchParams.delete('expansion_session_id');
    url.searchParams.delete('expansion_canceled');
    window.history.replaceState({}, '', url.pathname + (url.search || '') + url.hash);

    if (sessionId) {
      setIsExpansionModalOpen(true);
      setIsPurchasingExpansion(true);
      setExpansionPurchaseError(null);
      void verifyStripeExpansionSession(sessionId, authUser?.uid)
        .then(async (entitlement) => {
          expansionEntitlementRef.current = entitlement;
          setExpansionEntitlement(entitlement);
          audioSynth.playStepChime();
          if (authUser && authUser.emailVerified) {
            await syncExpansionEntitlementToCloud(entitlement).catch(() => {});
          }
        })
        .catch((err: unknown) => {
          setExpansionPurchaseError(
            err instanceof Error ? err.message : 'Unable to verify Stripe payment.'
          );
        })
        .finally(() => {
          setIsPurchasingExpansion(false);
        });
    }
  }, [authUser]);

  // Subscribe to Firebase auth and merge cloud achievement progress + expansion entitlement on sign-in
  useEffect(() => {
    const unsub = onDriveAuthStateChanged(async (user) => {
      setAuthUser(user);
      if (!user || !user.emailVerified) return;

      setCloudSyncing(true);
      setCloudSyncError(null);
      try {
        const cloudData = await fetchCloudAchievements(user.uid);
        if (cloudData) {
          const merged = mergeStores(achievementStoreRef.current, cloudData);
          achievementStoreRef.current = merged;
          setAchievementStore(merged);
          saveLocalAchievementStore(merged);

          const needsUpload =
            merged.unlockedIds.length > cloudData.unlockedIds.length ||
            merged.baseline.totalScore > cloudData.stats.totalScore ||
            merged.baseline.totalNearMisses > cloudData.stats.totalNearMisses ||
            merged.baseline.totalCoresDestroyed > cloudData.stats.totalCoresDestroyed;

          if (needsUpload) {
            await syncAchievementsToCloud(merged.baseline, merged.unlockedIds);
          }
        } else {
          const current = achievementStoreRef.current;
          const hasLocalProgress =
            current.unlockedIds.length > 0 ||
            current.baseline.totalScore > 0 ||
            current.baseline.totalFlights > 0;
          if (hasLocalProgress) {
            await syncAchievementsToCloud(current.baseline, current.unlockedIds);
          }
        }

        const cloudExpansion = await fetchCloudExpansionEntitlement(user.uid).catch(() => null);
        if (cloudExpansion?.unlocked) {
          expansionEntitlementRef.current = cloudExpansion;
          setExpansionEntitlement(cloudExpansion);
          saveLocalExpansionEntitlement(cloudExpansion);
        } else if (expansionEntitlementRef.current?.unlocked) {
          await syncExpansionEntitlementToCloud(expansionEntitlementRef.current).catch(() => {});
        }
      } catch (err: unknown) {
        let msg = err instanceof Error ? err.message : 'Unable to sync achievements.';
        try {
          const parsed = JSON.parse(msg);
          msg = parsed.error || msg;
        } catch {
          // Keep string message
        }
        setCloudSyncError(msg);
      } finally {
        setCloudSyncing(false);
      }
    });
    return () => unsub();
  }, []);

  const persistStoreAndSync = useCallback((nextStore: PilotAchievementStore) => {
    achievementStoreRef.current = nextStore;
    setAchievementStore(nextStore);
    saveLocalAchievementStore(nextStore);

    if (authUser && authUser.emailVerified) {
      setCloudSyncing(true);
      void syncAchievementsToCloud(nextStore.baseline, nextStore.unlockedIds)
        .then(() => setCloudSyncError(null))
        .catch((err: unknown) => {
          let msg = err instanceof Error ? err.message : 'Failed to save cloud medals.';
          try {
            const parsed = JSON.parse(msg);
            msg = parsed.error || msg;
          } catch {
            // Keep string
          }
          setCloudSyncError(msg);
        })
        .finally(() => setCloudSyncing(false));
    }
  }, [authUser]);

  const applyNewUnlocks = useCallback(
    (effectiveStats: ReturnType<typeof combineBaselineWithActiveRun>, persistCloudOnUnlock: boolean) => {
      const store = achievementStoreRef.current;
      const newUnlocks = evaluateNewUnlocks(effectiveStats, store.unlockedIds);
      if (newUnlocks.length === 0) return false;

      const nowIso = new Date().toISOString();
      const nextUnlockedIds = [...store.unlockedIds];
      const nextAtMap = { ...store.unlockedAtMap };
      for (const medal of newUnlocks) {
        if (!nextUnlockedIds.includes(medal.id)) {
          nextUnlockedIds.push(medal.id);
          nextAtMap[medal.id] = nowIso;
        }
      }

      const nextStore: PilotAchievementStore = {
        baseline: store.baseline,
        unlockedIds: nextUnlockedIds,
        unlockedAtMap: nextAtMap
      };
      achievementStoreRef.current = nextStore;
      setAchievementStore(nextStore);
      saveLocalAchievementStore(nextStore);

      audioSynth.playStepChime();
      setToastQueue((prev) => [...prev, ...newUnlocks]);

      if (persistCloudOnUnlock && authUser && authUser.emailVerified) {
        void syncAchievementsToCloud(effectiveStats, nextUnlockedIds).catch(() => {});
      }
      return true;
    },
    [authUser]
  );

  const handleRunStart = useCallback(() => {
    // Commit any unfinished active run before resetting buffers
    if (runActiveRef.current) {
      const finished = latestRunRef.current;
      const didProgress =
        finished.score > 0 ||
        finished.distance > 0.05 ||
        finished.nearMisses > 0 ||
        finished.coresDestroyed > 0;
      if (didProgress) {
        const current = achievementStoreRef.current;
        const nextBaseline = commitRunToBaseline(current.baseline, finished);
        const extraUnlocks = evaluateNewUnlocks(nextBaseline, current.unlockedIds);
        const nowIso = new Date().toISOString();
        const nextIds = [...current.unlockedIds];
        const nextAt = { ...current.unlockedAtMap };
        for (const m of extraUnlocks) {
          if (!nextIds.includes(m.id)) {
            nextIds.push(m.id);
            nextAt[m.id] = nowIso;
          }
        }
        persistStoreAndSync({ baseline: nextBaseline, unlockedIds: nextIds, unlockedAtMap: nextAt });
        if (extraUnlocks.length > 0) {
          setToastQueue((prev) => [...prev, ...extraUnlocks]);
        }
      }
    }

    runActiveRef.current = true;
    latestRunRef.current = {
      score: 0,
      distance: 0,
      nearMisses: 0,
      coresDestroyed: 0,
      shieldRepels: 0,
      difficultyTier: 1
    };
  }, [persistStoreAndSync]);

  const handleRunEnd = useCallback(
    (snapshot: RunTelemetrySnapshot) => {
      runActiveRef.current = false;
      latestRunRef.current = snapshot;

      const current = achievementStoreRef.current;
      const nextBaseline = commitRunToBaseline(current.baseline, snapshot);
      const extraUnlocks = evaluateNewUnlocks(nextBaseline, current.unlockedIds);
      const nowIso = new Date().toISOString();
      const nextIds = [...current.unlockedIds];
      const nextAt = { ...current.unlockedAtMap };
      for (const m of extraUnlocks) {
        if (!nextIds.includes(m.id)) {
          nextIds.push(m.id);
          nextAt[m.id] = nowIso;
        }
      }

      persistStoreAndSync({
        baseline: nextBaseline,
        unlockedIds: nextIds,
        unlockedAtMap: nextAt
      });

      if (extraUnlocks.length > 0) {
        audioSynth.playStepChime();
        setToastQueue((prev) => [...prev, ...extraUnlocks]);
      }
    },
    [persistStoreAndSync]
  );

  const handleScoreUpdate = useCallback(
    (
      score: number,
      distance: number,
      nearMisses: number,
      difficultyTier?: number,
      coresDestroyed?: number,
      shieldRepels?: number
    ) => {
      const snapshot: RunTelemetrySnapshot = {
        score,
        distance,
        nearMisses,
        coresDestroyed: coresDestroyed ?? latestRunRef.current.coresDestroyed,
        shieldRepels: shieldRepels ?? latestRunRef.current.shieldRepels,
        difficultyTier: difficultyTier ?? latestRunRef.current.difficultyTier
      };
      latestRunRef.current = snapshot;
      runActiveRef.current = true;

      setTelemetry((prev) => ({
        ...prev,
        score,
        distance,
        nearMisses,
        coresDestroyed: snapshot.coresDestroyed,
        shieldRepels: snapshot.shieldRepels,
        difficultyTier: snapshot.difficultyTier
      }));

      const effective = combineBaselineWithActiveRun(achievementStoreRef.current.baseline, snapshot);
      applyNewUnlocks(effective, true);
    },
    [applyNewUnlocks]
  );

  const effectiveStats = useMemo(() => {
    const active = runActiveRef.current
      ? {
          score: telemetry.score,
          distance: telemetry.distance,
          nearMisses: telemetry.nearMisses,
          coresDestroyed: telemetry.coresDestroyed,
          shieldRepels: telemetry.shieldRepels,
          difficultyTier: telemetry.difficultyTier
        }
      : null;
    return combineBaselineWithActiveRun(achievementStore.baseline, active);
  }, [achievementStore.baseline, telemetry]);

  const achievementProgressList = useMemo(
    () =>
      computeAchievementProgressList(
        effectiveStats,
        achievementStore.unlockedIds,
        achievementStore.unlockedAtMap
      ),
    [effectiveStats, achievementStore.unlockedIds, achievementStore.unlockedAtMap]
  );

  const unlockedMedalCount = useMemo(
    () => achievementProgressList.filter((item) => item.unlocked).length,
    [achievementProgressList]
  );

  const handleResetAchievements = useCallback(async () => {
    const cleared = await resetAllAchievements(Boolean(authUser));
    runActiveRef.current = false;
    latestRunRef.current = {
      score: 0,
      distance: 0,
      nearMisses: 0,
      coresDestroyed: 0,
      shieldRepels: 0,
      difficultyTier: 1
    };
    setAchievementStore(cleared);
    achievementStoreRef.current = cleared;
    setToastQueue([]);
  }, [authUser]);

  const handleSignInMedals = useCallback(async () => {
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setCloudSyncError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  }, []);

  // Sector Progression & Global World Expeditions
  const handleSectorCleared = useCallback(
    (clearedSector: number, snapshot: RunTelemetrySnapshot) => {
      handleRunEnd(snapshot);
      audioSynth.playStepChime();
      setHighestSectorCleared((prev) => {
        const next = Math.max(prev, clearedSector);
        try {
          window.localStorage.setItem(SECTOR_STORAGE_KEY, String(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      setCurrentSectorLevel(clearedSector + 1);
    },
    [handleRunEnd]
  );

  const handlePlaySector = useCallback((sector?: number) => {
    if (typeof sector === 'number' && sector >= 1) {
      if (sector >= 4 && !expansionEntitlementRef.current?.unlocked) {
        setIsExpansionModalOpen(true);
        return;
      }
      setCurrentSectorLevel(sector);
    }
    setActiveTab('flight');
  }, []);

  const handlePurchaseExpansion = useCallback(async () => {
    setIsPurchasingExpansion(true);
    setExpansionPurchaseError(null);
    try {
      const result = await startExpansionCheckout(authUser?.uid);
      if (result.mode === 'stripe') {
        window.location.assign(result.checkoutUrl);
        return;
      }
      expansionEntitlementRef.current = result.entitlement;
      setExpansionEntitlement(result.entitlement);
      audioSynth.playStepChime();
      if (authUser && authUser.emailVerified) {
        await syncExpansionEntitlementToCloud(result.entitlement).catch(() => {});
      }
    } catch (err: unknown) {
      setExpansionPurchaseError(
        err instanceof Error ? err.message : 'Unable to process $1.99 expansion pass.'
      );
    } finally {
      setIsPurchasingExpansion(false);
    }
  }, [authUser]);

  // Audio Toggle
  const handleToggleAudio = () => {
    const isNowOn = audioSynth.toggle();
    setAudioEnabled(isNowOn);
  };

  // Node Actions
  const handleSelectNode = (node: CloudNode) => {
    setSelectedNodeId(node.id);
    audioSynth.playNearMiss();
  };

  const handleActivateRepulsion = (nodeId: string) => {
    audioSynth.playReroutePulse();
    setCloudNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              repulsionShieldActive: !n.repulsionShieldActive,
              gravitonFieldStrength: 100,
              status: 'healthy',
              latencyMs: Math.max(8, n.latencyMs - 6)
            }
          : n
      )
    );
  };

  const handleInduceFailure = (nodeId: string) => {
    audioSynth.playExplosion();
    setCloudNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              status: 'failing',
              latencyMs: n.latencyMs * 4,
              gravitonFieldStrength: 22,
              repulsionShieldActive: false
            }
          : n
      )
    );
  };

  const handleRestoreNode = (nodeId: string) => {
    audioSynth.playNearMiss();
    setCloudNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              status: 'healthy',
              latencyMs: Math.round(n.latencyMs / 4),
              gravitonFieldStrength: 95
            }
          : n
      )
    );
  };

  const handleTriggerGlobalRebalance = () => {
    setCloudNodes((prev) =>
      prev.map((n) => ({
        ...n,
        status: 'healthy',
        gravitonFieldStrength: 98,
        repulsionShieldActive: true,
        latencyMs: Math.min(n.latencyMs, 25)
      }))
    );
  };

  const handleSimulateOutage = (nodeId: string) => {
    handleInduceFailure(nodeId);
    setSelectedNodeId(nodeId);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Top Bar Navigation */}
      <Navigation
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        audioEnabled={audioEnabled}
        onToggleAudio={handleToggleAudio}
        onTriggerFlight={() => setActiveTab('flight')}
        unlockedMedalCount={unlockedMedalCount}
        totalMedalCount={ACHIEVEMENT_CATALOG.length}
        worldsUnlocked={highestSectorCleared >= 1}
        highestSectorCleared={highestSectorCleared}
      />

      {/* Non-Blocking Live Achievement Unlock Toast */}
      <AchievementToast
        achievement={toastQueue[0] ?? null}
        queueCount={toastQueue.length}
        onDismiss={() => setToastQueue((prev) => prev.slice(1))}
        onViewMedals={() => {
          setToastQueue((prev) => prev.slice(1));
          setActiveTab('medals');
        }}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 pb-32">
        {/* Mode Switcher Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-900 border border-slate-800 rounded-xl w-fit">
            <button
              onClick={() => setActiveTab('flight')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === 'flight'
                  ? 'bg-cyan-500 text-slate-950 shadow-sm shadow-cyan-500/30 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>3D Flight Simulator</span>
            </button>

            <button
              onClick={() => setActiveTab('worlds')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === 'worlds'
                  ? 'bg-emerald-400 text-slate-950 shadow-sm shadow-emerald-400/30 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>World Map</span>
            </button>

            <button
              onClick={() => setActiveTab('planetary')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === 'planetary'
                  ? 'bg-cyan-500 text-slate-950 shadow-sm shadow-cyan-500/30 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Planetary Mesh</span>
            </button>

            <button
              onClick={() => setActiveTab('telemetry')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === 'telemetry'
                  ? 'bg-cyan-500 text-slate-950 shadow-sm shadow-cyan-500/30 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Graviton Telemetry</span>
            </button>

            <button
              onClick={() => setActiveTab('medals')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === 'medals'
                  ? 'bg-amber-400 text-slate-950 shadow-sm shadow-amber-400/30 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Medal className="w-3.5 h-3.5" />
              <span>Medals ({unlockedMedalCount}/{ACHIEVEMENT_CATALOG.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('leaderboard')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === 'leaderboard'
                  ? 'bg-amber-400 text-slate-950 shadow-sm shadow-amber-400/30 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Leaderboard</span>
            </button>

            <button
              onClick={() => setActiveTab('drive')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === 'drive'
                  ? 'bg-cyan-500 text-slate-950 shadow-sm shadow-cyan-500/30 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>Google Drive</span>
            </button>

            <button
              onClick={() => setActiveTab('export')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === 'export'
                  ? 'bg-cyan-500 text-slate-950 shadow-sm shadow-cyan-500/30 font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>HTML5 Export</span>
            </button>
          </div>

          {/* Quick Expansion Store & Copilot Launchers */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={() => setIsExpansionModalOpen(true)}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-all whitespace-nowrap ${
                expansionEntitlement?.unlocked
                  ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300 hover:border-emerald-400'
                  : 'bg-amber-950/60 border-amber-400/50 text-amber-200 hover:bg-amber-900/70'
              }`}
            >
              <Flame className="w-4 h-4 text-amber-400" />
              <span>
                {expansionEntitlement?.unlocked
                  ? 'Vanguard Pack Active'
                  : '$1.99 Extra Levels & Missiles'}
              </span>
            </button>

            <button
              onClick={() => setIsCopilotOpen(true)}
              className="px-4 py-2 rounded-xl bg-slate-900 border border-cyan-500/40 hover:border-cyan-400 text-cyan-300 text-xs font-bold flex items-center gap-2 shadow-lg shadow-cyan-950/40 cursor-pointer transition-all"
            >
              <Bot className="w-4 h-4 text-cyan-400" />
              <span>Pollux AI Copilot</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            </button>
          </div>
        </div>

        {/* View 1: 3D Antigravity Game Flight Simulator */}
        {activeTab === 'flight' && (
          <section className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-3xl font-extrabold tracking-tight text-white font-display">
                  Antigravity Flight Simulation
                </h1>
                <p className="text-sm text-slate-400 mt-1 max-w-2xl">
                  Pilot the experimental AGP-1 starcraft. Blast rogue planetary cores with plasma blasters,
                  activate your antigravity repulsion shield, and navigate through intense gravitational distortion.
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="font-semibold text-cyan-400">Weaponry:</span>
                <span>Dual Plasma Lasers</span>
                <span className="text-slate-600">·</span>
                <span>
                  {expansionEntitlement?.unlocked ? 'Heat-Seeking Missiles [H]' : 'Repulsion Radius 5.0'}
                </span>
                <span className="text-slate-600">·</span>
                <span>Synthwave Audio</span>
              </div>
            </div>

            {/* Embedded High-Performance Three.js Game */}
            <AntigravityGameCanvas
              onScoreUpdate={handleScoreUpdate}
              onRunStart={handleRunStart}
              onRunEnd={handleRunEnd}
              onSectorCleared={handleSectorCleared}
              onOpenWorldExpeditions={() => setActiveTab('worlds')}
              worldsUnlocked={highestSectorCleared >= 1}
              sectorLevel={currentSectorLevel}
              expansionUnlocked={Boolean(expansionEntitlement?.unlocked)}
              onOpenExpansionStore={() => setIsExpansionModalOpen(true)}
              onOpenCopilot={() => setIsCopilotOpen(true)}
              onSaveToDrive={() => setActiveTab('drive')}
              onOpenLeaderboard={() => setActiveTab('leaderboard')}
              onOpenMedals={() => setActiveTab('medals')}
              unlockedMedalCount={unlockedMedalCount}
              totalMedalCount={ACHIEVEMENT_CATALOG.length}
            />

            {/* Feature Highlights Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
              <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Plasma Blasters</span>
                </div>
                <div className="text-base font-bold text-white mt-1">Shoot Planets & Wells</div>
                <div className="text-xs text-slate-500 mt-0.5">Left-Click or F key to fire</div>
              </div>

              <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Synthwave Audio</span>
                </div>
                <div className="text-base font-bold text-indigo-400 mt-1">124 BPM Cyberpunk BGM</div>
                <div className="text-xs text-slate-500 mt-0.5">Dynamic banking & rumble SFX</div>
              </div>

              <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-amber-400" />
                  <span>Flight Academy</span>
                </div>
                <div className="text-base font-bold text-amber-400 mt-1">Step-by-Step Tutorial</div>
                <div className="text-xs text-slate-500 mt-0.5">Visual goals & skippable</div>
              </div>

              <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Pollux AI Copilot</span>
                </div>
                <div className="text-base font-bold text-emerald-400 mt-1">Live Flight Companion</div>
                <div className="text-xs text-slate-500 mt-0.5">Tactical telemetry analysis</div>
              </div>
            </div>
          </section>
        )}

        {/* View 1.5: Global World Expeditions (Telemetry + Terraform + Genie 4 Playable Worlds) */}
        {activeTab === 'worlds' && (
          <WorldExpeditionPanel
            cloudNodes={cloudNodes}
            highestSectorCleared={highestSectorCleared}
            onPlaySector={handlePlaySector}
          />
        )}

        {/* View 2: Planetary Multi-Cloud Mesh & Node Inspector */}
        {activeTab === 'planetary' && (
          <section className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-3xl font-extrabold tracking-tight text-white font-display">
                  Global Multi-Cloud Planetary Mesh
                </h1>
                <p className="text-sm text-slate-400 mt-1 max-w-2xl">
                  Interactive real-time topology of global cloud regions (GCP, AWS, Azure, Sovereign Edge).
                  The Antigravity Protocol neutralizes data gravity barriers, allowing instant zero-inertia workload distribution.
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="font-semibold text-emerald-400">Topology:</span>
                <span>11 Global Nodes</span>
                <span className="text-slate-600">·</span>
                <span>12 Subsea Geodesics</span>
                <span className="text-slate-600">·</span>
                <span>Active Consensus</span>
              </div>
            </div>

            {/* 3D Planetary Canvas + Node Telemetry Split */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
              <div className="lg:col-span-2 min-h-[520px]">
                <PlanetaryMeshCanvas
                  nodes={cloudNodes}
                  connections={INITIAL_NETWORK_CONNECTIONS}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={handleSelectNode}
                />
              </div>

              <div className="lg:col-span-1">
                <CloudNodeInspector
                  node={selectedNode}
                  onActivateRepulsion={handleActivateRepulsion}
                  onInduceFailure={handleInduceFailure}
                  onRestoreNode={handleRestoreNode}
                />
              </div>
            </div>

            {/* Anomaly & Chaos Simulator Strip */}
            <AnomalySimulator
              nodes={cloudNodes}
              onTriggerGlobalRebalance={handleTriggerGlobalRebalance}
              onSimulateOutage={handleSimulateOutage}
            />
          </section>
        )}

        {/* View 3: Multi-Cloud Telemetry & Graviton Metrics Table */}
        {activeTab === 'telemetry' && (
          <section className="space-y-6">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white font-display">
                Multi-Cloud Graviton Telemetry
              </h1>
              <p className="text-sm text-slate-400 mt-1 max-w-2xl">
                Real-time latency matrix, data repulsion field status, and workload distribution across all global edge points.
              </p>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/80 text-slate-400 uppercase tracking-wider border-b border-slate-800 font-semibold">
                    <tr>
                      <th className="px-6 py-4">Node / Region</th>
                      <th className="px-6 py-4">Provider</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="px-6 py-4">Latency</th>
                      <th className="px-6 py-4">Throughput</th>
                      <th className="px-6 py-4">Graviton Shield</th>
                      <th className="px-6 py-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono-num text-slate-300">
                    {cloudNodes.map((node) => {
                      const isFailing = node.status === 'failing' || node.status === 'degraded';
                      return (
                        <tr key={node.id} className="hover:bg-slate-800/40 transition-colors">
                          <td className="px-6 py-4 font-sans font-medium text-white">
                            <div className="font-semibold">{node.name}</div>
                            <div className="text-[11px] text-slate-500 font-normal">{node.locationName}</div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-800 border border-slate-700 text-slate-300">
                              {node.provider}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase ${
                              isFailing
                                ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                                : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                            }`}>
                              {node.status}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-white">
                            {node.latencyMs} ms
                          </td>
                          <td className="px-6 py-4 text-white">
                            {node.throughputGbps} Gbps
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <div className="w-16 h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                                <div
                                  className={`h-full ${
                                    isFailing ? 'bg-rose-500' : 'bg-cyan-400'
                                  }`}
                                  style={{ width: `${node.gravitonFieldStrength}%` }}
                                />
                              </div>
                              <span className="text-[11px] text-slate-400">{node.gravitonFieldStrength}%</span>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <button
                              onClick={() => {
                                setSelectedNodeId(node.id);
                                setActiveTab('planetary');
                              }}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-cyan-400 bg-cyan-950/40 border border-cyan-800/40 hover:bg-cyan-900/50 transition-colors cursor-pointer"
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* View 3.25: Achievement Medals & Milestones */}
        {activeTab === 'medals' && (
          <section className="space-y-6">
            <AchievementMedalsPanel
              progressList={achievementProgressList}
              effectiveStats={effectiveStats}
              user={authUser}
              cloudSyncing={cloudSyncing}
              cloudSyncError={cloudSyncError}
              onSignIn={handleSignInMedals}
              onResetProgress={handleResetAchievements}
              onPlayFlight={() => setActiveTab('flight')}
            />
          </section>
        )}

        {/* View 3.5: Firestore Persistent High-Score Leaderboard */}
        {activeTab === 'leaderboard' && (
          <section className="space-y-6">
            <LeaderboardPanel
              currentFlightTelemetry={telemetry}
              onPlayFlight={() => setActiveTab('flight')}
            />
          </section>
        )}

        {/* View 4: Google Drive Workspace App */}
        {activeTab === 'drive' && (
          <section className="space-y-6">
            <GoogleDriveWorkspace
              currentFlightTelemetry={telemetry}
              onSwitchToFlight={() => setActiveTab('flight')}
            />
          </section>
        )}

        {/* View 5: Standalone Deliverable Export */}
        {activeTab === 'export' && (
          <section className="space-y-6">
            <StandaloneGameModal />
          </section>
        )}
      </main>

      {/* Floating Pollux AI Copilot Dialog */}
      <PolluxCopilotModal
        isOpen={isCopilotOpen}
        onClose={() => setIsCopilotOpen(false)}
        flightTelemetry={telemetry}
      />

      {/* $1.99 Vanguard Tactical Expansion Modal */}
      <ExpansionPackModal
        isOpen={isExpansionModalOpen}
        onClose={() => setIsExpansionModalOpen(false)}
        entitlement={expansionEntitlement}
        onPurchase={handlePurchaseExpansion}
        onLaunchSector={(sec) => {
          setCurrentSectorLevel(sec);
          setActiveTab('flight');
        }}
        purchasing={isPurchasingExpansion}
        purchaseError={expansionPurchaseError}
      />

      {/* Ergonomic Collapsible Bottom Dock (Zero Viewport Occlusion) */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-2xl w-[94vw]">
        <div className="flex justify-center -mb-2">
          <button
            onClick={() => setIsDockCollapsed(!isDockCollapsed)}
            className="px-3 py-1 rounded-t-lg bg-slate-900/90 border-t border-x border-slate-700/80 text-[11px] font-semibold text-slate-400 hover:text-white transition-colors flex items-center gap-1.5 shadow-lg backdrop-blur-md cursor-pointer"
          >
            {isDockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{isDockCollapsed ? 'Show Controls Dock' : 'Collapse Dock (Cinema Mode)'}</span>
          </button>
        </div>

        {!isDockCollapsed && (
          <div className="bg-slate-900/95 border border-slate-700/80 rounded-2xl p-3 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                onClick={() => setActiveTab('flight')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'flight' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                Flight
              </button>
              <button
                onClick={() => setActiveTab('worlds')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
                  activeTab === 'worlds' ? 'bg-emerald-400 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Compass className="w-3 h-3" />
                <span>Worlds</span>
              </button>
              <button
                onClick={() => setActiveTab('planetary')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'planetary' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                Planetary Mesh
              </button>
              <button
                onClick={() => setActiveTab('medals')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
                  activeTab === 'medals' ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Medal className="w-3 h-3" />
                <span>Medals</span>
              </button>
              <button
                onClick={() => setActiveTab('leaderboard')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
                  activeTab === 'leaderboard' ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Trophy className="w-3 h-3" />
                <span>Leaderboard</span>
              </button>
              <button
                onClick={() => setActiveTab('drive')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
                  activeTab === 'drive' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                <HardDrive className="w-3 h-3" />
                <span>Drive</span>
              </button>
              <button
                onClick={() => setActiveTab('export')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  activeTab === 'export' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                HTML Game
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => setIsCopilotOpen(!isCopilotOpen)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-cyan-950/60 border border-cyan-500/40 text-cyan-300 hover:text-white transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <Bot className="w-3.5 h-3.5 text-cyan-400" />
                <span>Pollux</span>
              </button>

              <button
                onClick={handleToggleAudio}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                {audioEnabled ? '🔊 Sound: ON' : '🔇 Sound: OFF'}
              </button>
              <a
                href="/antigravity_game.html"
                download="antigravity_game.html"
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save HTML</span>
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
