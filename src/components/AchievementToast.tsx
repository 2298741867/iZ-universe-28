import React from 'react';
import { AchievementDefinition } from '../types/achievements';
import { MedalBadgeIcon } from './MedalBadgeIcon';
import { X, ArrowRight } from 'lucide-react';

interface AchievementToastProps {
  achievement: AchievementDefinition | null;
  queueCount: number;
  onDismiss: () => void;
  onViewMedals: () => void;
}

const TIER_BORDER_COLORS: Record<AchievementDefinition['tier'], string> = {
  bronze: 'border-amber-600/60',
  silver: 'border-slate-300/60',
  gold: 'border-yellow-400/70',
  prismatic: 'border-cyan-400/75'
};

const TIER_TEXT_COLORS: Record<AchievementDefinition['tier'], string> = {
  bronze: 'text-amber-400',
  silver: 'text-slate-200',
  gold: 'text-yellow-300',
  prismatic: 'text-cyan-300'
};

export const AchievementToast: React.FC<AchievementToastProps> = ({
  achievement,
  queueCount,
  onDismiss,
  onViewMedals
}) => {
  if (!achievement) return null;

  return (
    <div
      className={`fixed top-20 right-5 z-50 w-80 sm:w-96 bg-slate-950/95 border ${TIER_BORDER_COLORS[achievement.tier]} rounded-2xl p-4 shadow-2xl transition-transform duration-300`}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start gap-3.5">
        <div className="shrink-0">
          <MedalBadgeIcon
            tier={achievement.tier}
            category={achievement.category}
            unlocked={true}
            size={52}
            uid={`toast-${achievement.id}`}
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] font-bold uppercase tracking-widest ${TIER_TEXT_COLORS[achievement.tier]}`}>
              Medal Unlocked · {achievement.tier}
            </span>
            <button
              onClick={onDismiss}
              className="p-0.5 text-slate-400 hover:text-white rounded cursor-pointer"
              aria-label="Dismiss medal alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="text-sm font-extrabold text-white font-display truncate">
            {achievement.title}
          </div>

          <p className="text-xs text-slate-300 leading-snug">
            {achievement.description}
          </p>

          <div className="pt-1.5 flex items-center justify-between gap-2">
            <button
              onClick={onViewMedals}
              className="text-[11px] font-bold text-cyan-300 hover:text-cyan-200 flex items-center gap-1 cursor-pointer"
            >
              <span>Inspect Medal Vault</span>
              <ArrowRight className="w-3 h-3" />
            </button>

            {queueCount > 1 && (
              <span className="text-[10px] font-mono-num text-slate-400">
                +{queueCount - 1} more
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
