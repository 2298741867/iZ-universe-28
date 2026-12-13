import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AchievementCategory,
  AchievementProgress,
  AchievementStats,
  MedalTier
} from '../types/achievements';
import { MedalBadgeIcon } from './MedalBadgeIcon';
import {
  Award,
  CheckCircle2,
  Lock,
  Rocket,
  RotateCcw,
  LogIn,
  ShieldCheck,
  AlertTriangle
} from 'lucide-react';

interface AchievementMedalsPanelProps {
  progressList: AchievementProgress[];
  effectiveStats: AchievementStats;
  user: User | null;
  cloudSyncing: boolean;
  cloudSyncError: string | null;
  onSignIn: () => void;
  onResetProgress: () => Promise<void>;
  onPlayFlight: () => void;
}

type StatusFilter = 'all' | 'unlocked' | 'locked';
type CategoryFilter = 'all' | AchievementCategory;

const TIER_LABEL: Record<MedalTier, string> = {
  bronze: 'BRONZE MEDAL',
  silver: 'SILVER MEDAL',
  gold: 'GOLD MEDAL',
  prismatic: 'PRISMATIC CREST'
};

const TIER_CARD_STYLES: Record<MedalTier, { unlockedBorder: string; accentText: string; barGradient: string }> = {
  bronze: {
    unlockedBorder: 'border-amber-600/50 bg-slate-900/90',
    accentText: 'text-amber-400',
    barGradient: 'from-amber-600 to-amber-400'
  },
  silver: {
    unlockedBorder: 'border-slate-300/45 bg-slate-900/90',
    accentText: 'text-slate-200',
    barGradient: 'from-sky-400 to-slate-200'
  },
  gold: {
    unlockedBorder: 'border-yellow-400/55 bg-slate-900/90',
    accentText: 'text-yellow-300',
    barGradient: 'from-amber-500 to-yellow-300'
  },
  prismatic: {
    unlockedBorder: 'border-cyan-400/60 bg-slate-900/90',
    accentText: 'text-cyan-300',
    barGradient: 'from-cyan-400 via-sky-400 to-violet-400'
  }
};

export const AchievementMedalsPanel: React.FC<AchievementMedalsPanelProps> = ({
  progressList,
  effectiveStats,
  user,
  cloudSyncing,
  cloudSyncError,
  onSignIn,
  onResetProgress,
  onPlayFlight
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const unlockedCount = useMemo(
    () => progressList.filter((item) => item.unlocked).length,
    [progressList]
  );
  const totalCount = progressList.length;
  const overallPercent = totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;

  const filteredList = useMemo(() => {
    return progressList.filter((item) => {
      if (statusFilter === 'unlocked' && !item.unlocked) return false;
      if (statusFilter === 'locked' && item.unlocked) return false;
      if (categoryFilter !== 'all' && item.definition.category !== categoryFilter) return false;
      return true;
    });
  }, [progressList, statusFilter, categoryFilter]);

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      await onResetProgress();
      setConfirmResetOpen(false);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Command Commendation Header */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-slate-950 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Award className="w-7 h-7 text-amber-400" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1 className="text-2xl font-extrabold tracking-tight text-white font-display">
                  Pilot Achievement Medals
                </h1>
                <span className="text-xs font-semibold text-amber-300 font-mono-num">
                  {unlockedCount} / {totalCount} UNLOCKED · {overallPercent}%
                </span>
              </div>
              <p className="text-sm text-slate-400 max-w-2xl">
                Earn commendation medals by hitting flight milestones including 50 near misses, 10,000 cumulative score, and destroying 20 planetary cores.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {user ? (
              <div className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2 text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-slate-200 font-semibold">
                  {cloudSyncing ? 'Syncing Medals...' : 'Cloud Synced'}
                </span>
              </div>
            ) : (
              <button
                onClick={onSignIn}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In to Cloud-Sync Medals</span>
              </button>
            )}

            <button
              onClick={onPlayFlight}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>Launch Sortie</span>
            </button>
          </div>
        </div>

        {/* Overall Completion Bar */}
        <div className="mt-5">
          <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div
              className="h-full bg-gradient-to-r from-amber-500 via-yellow-400 to-cyan-400 transition-all duration-300"
              style={{ width: `${overallPercent}%` }}
            />
          </div>
        </div>

        {/* Career Telemetry Counters */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6 pt-5 border-t border-slate-800/80">
          <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Career Score
            </div>
            <div className="text-2xl font-bold font-mono-num text-white mt-1">
              {effectiveStats.totalScore.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
              Best Run: {effectiveStats.bestRunScore.toLocaleString()}
            </div>
          </div>

          <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Near Misses
            </div>
            <div className="text-2xl font-bold font-mono-num text-emerald-400 mt-1">
              {effectiveStats.totalNearMisses.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
              Best Run: {effectiveStats.bestRunNearMisses}
            </div>
          </div>

          <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Cores Destroyed
            </div>
            <div className="text-2xl font-bold font-mono-num text-amber-300 mt-1">
              {effectiveStats.totalCoresDestroyed.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
              Best Run: {effectiveStats.bestRunCoresDestroyed}
            </div>
          </div>

          <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Shield Repels · Tier
            </div>
            <div className="text-2xl font-bold font-mono-num text-cyan-300 mt-1">
              {effectiveStats.totalShieldRepels.toLocaleString()}{' '}
              <span className="text-xs text-sky-400 font-semibold">· T-{effectiveStats.highestDifficultyTier}</span>
            </div>
            <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
              Flights Logged: {effectiveStats.totalFlights}
            </div>
          </div>
        </div>
      </div>

      {cloudSyncError && (
        <div className="bg-rose-950/60 border border-rose-500/40 rounded-xl p-4 text-xs text-rose-200 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>Cloud medal sync notice: {cloudSyncError}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/75 border border-slate-800 rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: `All (${totalCount})` },
              { id: 'unlocked', label: `Unlocked (${unlockedCount})` },
              { id: 'locked', label: `Locked (${totalCount - unlockedCount})` }
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              onClick={() => setStatusFilter(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === opt.id
                  ? 'bg-amber-400 text-slate-950 font-bold'
                  : 'bg-slate-950 border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All Disciplines' },
              { id: 'combat', label: 'Combat' },
              { id: 'evasion', label: 'Evasion' },
              { id: 'score', label: 'Score' },
              { id: 'shield', label: 'Shield' },
              { id: 'flight', label: 'Flight' }
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                categoryFilter === cat.id
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : 'bg-slate-950 border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {cat.label}
            </button>
          ))}

          <button
            onClick={() => setConfirmResetOpen(true)}
            className="ml-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Reset Achievement Progress"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Medal Grid */}
      {filteredList.length === 0 ? (
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl py-16 text-center space-y-2">
          <Award className="w-10 h-10 text-slate-600 mx-auto" />
          <div className="text-sm font-semibold text-slate-300">No medals match this filter</div>
          <p className="text-xs text-slate-500">Switch filters or launch a sortie to unlock more commendations.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredList.map((item) => {
            const { definition, unlocked, unlockedAt, current, percent } = item;
            const style = TIER_CARD_STYLES[definition.tier];

            return (
              <div
                key={definition.id}
                className={`rounded-2xl border p-5 transition-colors flex flex-col justify-between gap-4 ${
                  unlocked ? style.unlockedBorder : 'border-slate-800/90 bg-slate-950/80 opacity-85'
                }`}
              >
                <div className="flex items-start gap-4">
                  <div className="shrink-0">
                    <MedalBadgeIcon
                      tier={definition.tier}
                      category={definition.category}
                      unlocked={unlocked}
                      size={60}
                      uid={`card-${definition.id}`}
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        unlocked ? style.accentText : 'text-slate-500'
                      }`}
                    >
                      {TIER_LABEL[definition.tier]} · {definition.category}
                    </div>
                    <h3 className={`text-base font-extrabold font-display ${unlocked ? 'text-white' : 'text-slate-300'}`}>
                      {definition.title}
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {definition.description}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-800/70">
                  <div className="flex items-center justify-between text-xs font-mono-num">
                    <span className={unlocked ? 'text-slate-200 font-semibold' : 'text-slate-400'}>
                      {Math.min(current, definition.target).toLocaleString()} / {definition.target.toLocaleString()}{' '}
                      <span className="font-sans text-[11px] text-slate-500">{definition.unit}</span>
                    </span>

                    {unlocked ? (
                      <span className="text-emerald-400 font-sans text-[11px] font-semibold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {unlockedAt
                            ? new Date(unlockedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
                            : 'Unlocked'}
                        </span>
                      </span>
                    ) : (
                      <span className="text-slate-500 font-sans text-[11px] flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        <span>{percent}%</span>
                      </span>
                    )}
                  </div>

                  <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className={`h-full transition-all duration-300 ${
                        unlocked ? `bg-gradient-to-r ${style.barGradient}` : 'bg-slate-600'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reset Confirmation Modal */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90">
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/30 text-rose-400">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-white text-sm">Reset Career Medals?</h3>
                <p className="text-[11px] text-slate-400">
                  Clears your local {user ? 'and Firestore cloud ' : ''}medal progression and career totals.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setConfirmResetOpen(false)}
                disabled={resetting}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmReset}
                disabled={resetting}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
              >
                {resetting ? 'Resetting...' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
