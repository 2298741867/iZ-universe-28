export type MedalTier = 'bronze' | 'silver' | 'gold' | 'prismatic';

export type AchievementCategory = 'combat' | 'evasion' | 'score' | 'shield' | 'flight';

export interface AchievementStats {
  totalScore: number;
  bestRunScore: number;
  totalNearMisses: number;
  bestRunNearMisses: number;
  totalCoresDestroyed: number;
  bestRunCoresDestroyed: number;
  totalDistance: number;
  totalShieldRepels: number;
  highestDifficultyTier: number;
  totalFlights: number;
}

export interface RunTelemetrySnapshot {
  score: number;
  distance: number;
  nearMisses: number;
  coresDestroyed: number;
  shieldRepels: number;
  difficultyTier: number;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  tier: MedalTier;
  category: AchievementCategory;
  metricKey: keyof AchievementStats;
  target: number;
  unit: string;
}

export interface AchievementProgress {
  definition: AchievementDefinition;
  unlocked: boolean;
  unlockedAt: string | null;
  current: number;
  percent: number;
}

export interface PilotAchievementStore {
  baseline: AchievementStats;
  unlockedIds: string[];
  unlockedAtMap: Record<string, string>;
}
