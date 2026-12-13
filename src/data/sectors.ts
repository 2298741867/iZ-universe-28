export interface ExtraSectorDefinition {
  sector: number;
  codeName: string;
  subtitle: string;
  description: string;
  coresTarget: number;
  distanceTarget: number;
  accentHex: string;
  gridHex: string;
  isPremium: boolean;
}

export const CAMPAIGN_SECTORS: ExtraSectorDefinition[] = [
  {
    sector: 1,
    codeName: 'Orbital Threshold',
    subtitle: 'Free Sector I',
    description: 'Clear 4 planetary cores or 4.0 AU to open global Telemetry & Terraform Expeditions.',
    coresTarget: 4,
    distanceTarget: 4.0,
    accentHex: '#38bdf8',
    gridHex: '#1e293b',
    isPremium: false,
  },
  {
    sector: 2,
    codeName: 'Helios Corridor',
    subtitle: 'Free Sector II',
    description: 'Escalating pulsing gravity wells along the inner solar relay arc.',
    coresTarget: 7,
    distanceTarget: 6.5,
    accentHex: '#6366f1',
    gridHex: '#1e1b4b',
    isPremium: false,
  },
  {
    sector: 3,
    codeName: 'Kronos Perimeter',
    subtitle: 'Free Sector III',
    description: 'High-velocity binary planetary orbits testing defensive hull timing.',
    coresTarget: 10,
    distanceTarget: 9.0,
    accentHex: '#a855f7',
    gridHex: '#2e1065',
    isPremium: false,
  },
  {
    sector: 4,
    codeName: 'Magnetar Veil',
    subtitle: 'Extra Level IV ($1.99 Pack)',
    description: 'Charged magnetar debris belt with amplified gravitational pull and heavy core swarms.',
    coresTarget: 13,
    distanceTarget: 11.5,
    accentHex: '#f43f5e',
    gridHex: '#4c0519',
    isPremium: true,
  },
  {
    sector: 5,
    codeName: 'Singularity Rift',
    subtitle: 'Extra Level V ($1.99 Pack)',
    description: 'Twin-well spatial rifts ideal for multi-target heat-seeking missile salvos.',
    coresTarget: 16,
    distanceTarget: 14.0,
    accentHex: '#10b981',
    gridHex: '#064e3b',
    isPremium: true,
  },
  {
    sector: 6,
    codeName: 'Hyperion Belt',
    subtitle: 'Extra Level VI ($1.99 Pack)',
    description: 'Dense pulsing asteroid cores requiring high-speed evasion and seeker locks.',
    coresTarget: 19,
    distanceTarget: 16.5,
    accentHex: '#f59e0b',
    gridHex: '#451a03',
    isPremium: true,
  },
  {
    sector: 7,
    codeName: 'Quasar Forge',
    subtitle: 'Extra Level VII ($1.99 Pack)',
    description: 'Relativistic plasma gauntlet built for upgraded ordnance and shield mastery.',
    coresTarget: 22,
    distanceTarget: 19.0,
    accentHex: '#ec4899',
    gridHex: '#500724',
    isPremium: true,
  },
  {
    sector: 8,
    codeName: 'Omega Event Horizon',
    subtitle: 'Extra Level VIII ($1.99 Pack)',
    description: 'Apex deep-space sector with maximum surge cadence and relentless binary clusters.',
    coresTarget: 25,
    distanceTarget: 21.5,
    accentHex: '#ef4444',
    gridHex: '#450a0a',
    isPremium: true,
  },
];

export function getSectorDefinition(sector: number): ExtraSectorDefinition {
  const safe = Math.max(1, Math.floor(sector));
  const preset = CAMPAIGN_SECTORS.find((s) => s.sector === safe);
  if (preset) return preset;
  return {
    sector: safe,
    codeName: `Deep Void ${safe}`,
    subtitle: safe >= 4 ? `Extra Level ${safe} ($1.99 Pack)` : `Sector ${safe}`,
    description: 'Procedural deep-space sector with escalating gravitational harmonics.',
    coresTarget: 4 + (safe - 1) * 3,
    distanceTarget: Number((4.0 + (safe - 1) * 2.5).toFixed(1)),
    accentHex: '#ef4444',
    gridHex: '#450a0a',
    isPremium: safe >= 4,
  };
}
