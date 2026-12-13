import React from 'react';
import { AchievementCategory, MedalTier } from '../types/achievements';

interface MedalBadgeIconProps {
  tier: MedalTier;
  category: AchievementCategory;
  unlocked: boolean;
  size?: number;
  uid?: string;
}

const TIER_PALETTES: Record<
  MedalTier,
  {
    rimStart: string;
    rimEnd: string;
    coreStart: string;
    coreEnd: string;
    ribbonLeft: string;
    ribbonRight: string;
    accent: string;
    glow: string;
  }
> = {
  bronze: {
    rimStart: '#f59e0b',
    rimEnd: '#92400e',
    coreStart: '#451a03',
    coreEnd: '#78350f',
    ribbonLeft: '#b45309',
    ribbonRight: '#78350f',
    accent: '#fbbf24',
    glow: 'rgba(245, 158, 11, 0.35)'
  },
  silver: {
    rimStart: '#f8fafc',
    rimEnd: '#64748b',
    coreStart: '#0f172a',
    coreEnd: '#334155',
    ribbonLeft: '#38bdf8',
    ribbonRight: '#0369a1',
    accent: '#e2e8f0',
    glow: 'rgba(226, 232, 240, 0.35)'
  },
  gold: {
    rimStart: '#fde047',
    rimEnd: '#d97706',
    coreStart: '#422006',
    coreEnd: '#854d0e',
    ribbonLeft: '#f59e0b',
    ribbonRight: '#b45309',
    accent: '#fef08a',
    glow: 'rgba(250, 204, 21, 0.45)'
  },
  prismatic: {
    rimStart: '#22d3ee',
    rimEnd: '#c084fc',
    coreStart: '#0f172a',
    coreEnd: '#312e81',
    ribbonLeft: '#06b6d4',
    ribbonRight: '#7c3aed',
    accent: '#67e8f9',
    glow: 'rgba(34, 211, 238, 0.5)'
  }
};

export const MedalBadgeIcon: React.FC<MedalBadgeIconProps> = ({
  tier,
  category,
  unlocked,
  size = 64,
  uid = 'badge'
}) => {
  const palette = TIER_PALETTES[tier];
  const gradRim = `rim-${tier}-${uid}`;
  const gradCore = `core-${tier}-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={unlocked ? { filter: `drop-shadow(0 4px 10px ${palette.glow})` } : undefined}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradRim} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={unlocked ? palette.rimStart : '#334155'} />
          <stop offset="100%" stopColor={unlocked ? palette.rimEnd : '#1e293b'} />
        </linearGradient>
        <linearGradient id={gradCore} x1="16" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={unlocked ? palette.coreStart : '#0f172a'} />
          <stop offset="100%" stopColor={unlocked ? palette.coreEnd : '#020617'} />
        </linearGradient>
      </defs>

      {/* Upper suspension ribbon */}
      <path
        d="M20 5L27 20H21L14 5H20Z"
        fill={unlocked ? palette.ribbonLeft : '#1e293b'}
        opacity={unlocked ? 0.95 : 0.6}
      />
      <path
        d="M44 5L37 20H43L50 5H44Z"
        fill={unlocked ? palette.ribbonRight : '#0f172a'}
        opacity={unlocked ? 0.95 : 0.6}
      />
      <rect
        x="24"
        y="4"
        width="16"
        height="4"
        rx="1.5"
        fill={unlocked ? palette.accent : '#334155'}
      />

      {/* Outer octagonal medallion frame */}
      <polygon
        points="32,14 48,20.5 54,36 46,51.5 32,58 18,51.5 10,36 16,20.5"
        fill={`url(#${gradRim})`}
      />
      {/* Inner recessed core */}
      <polygon
        points="32,18 45,23.5 50,36 43.5,48.5 32,54 20.5,48.5 14,36 19,23.5"
        fill={`url(#${gradCore})`}
        stroke={unlocked ? palette.accent : '#334155'}
        strokeWidth="1.2"
        strokeOpacity={unlocked ? 0.7 : 0.5}
      />

      {/* Tier star notches */}
      <circle
        cx="32"
        cy="16"
        r="1.6"
        fill={unlocked ? palette.accent : '#475569'}
      />

      {/* Category Glyph */}
      {category === 'combat' && (
        <g stroke={unlocked ? palette.accent : '#475569'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="32" cy="36" r="8" fill="none" />
          <circle cx="32" cy="36" r="2.5" fill={unlocked ? palette.accent : '#475569'} stroke="none" />
          <line x1="32" y1="24" x2="32" y2="29" />
          <line x1="32" y1="43" x2="32" y2="48" />
          <line x1="20" y1="36" x2="25" y2="36" />
          <line x1="39" y1="36" x2="44" y2="36" />
        </g>
      )}

      {category === 'evasion' && (
        <path
          d="M34 24L24 37H32L30 48L40 35H32L34 24Z"
          fill={unlocked ? palette.accent : '#475569'}
        />
      )}

      {category === 'score' && (
        <path
          d="M32 24L35.2 31.2L43 32.1L37.2 37.4L38.8 45.2L32 41.3L25.2 45.2L26.8 37.4L21 32.1L28.8 31.2L32 24Z"
          fill={unlocked ? palette.accent : '#475569'}
        />
      )}

      {category === 'shield' && (
        <path
          d="M32 24L41 28V35.5C41 41.2 37.1 45.9 32 48C26.9 45.9 23 41.2 23 35.5V28L32 24Z"
          stroke={unlocked ? palette.accent : '#475569'}
          strokeWidth="2.2"
          fill={unlocked ? palette.accent : '#475569'}
          fillOpacity={unlocked ? 0.22 : 0.15}
        />
      )}

      {category === 'flight' && (
        <g stroke={unlocked ? palette.accent : '#475569'} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M32 24L38 38L32 35.5L26 38L32 24Z"
            fill={unlocked ? palette.accent : '#475569'}
            fillOpacity={unlocked ? 0.3 : 0.15}
          />
          <path d="M27 43C29.5 45.5 34.5 45.5 37 43" fill="none" />
        </g>
      )}
    </svg>
  );
};
