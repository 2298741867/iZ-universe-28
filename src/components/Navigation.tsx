import React from 'react';
import { Rocket, Globe, Shield, Activity, Download, Volume2, VolumeX, HardDrive, Trophy, Medal, Compass } from 'lucide-react';

export type AppTab = 'flight' | 'worlds' | 'planetary' | 'telemetry' | 'medals' | 'leaderboard' | 'drive' | 'export';

interface NavigationProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onTriggerFlight: () => void;
  unlockedMedalCount?: number;
  totalMedalCount?: number;
  worldsUnlocked?: boolean;
  highestSectorCleared?: number;
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  setActiveTab,
  audioEnabled,
  onToggleAudio,
  onTriggerFlight,
  unlockedMedalCount = 0,
  totalMedalCount = 12,
  worldsUnlocked = false
}) => {
  return (
    <header className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-800 bg-slate-950/85 backdrop-blur-md sticky top-0 z-50">
      {/* Zone 1: Single text element wordmark in display face */}
      <div className="flex items-center gap-3 shrink-0">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('flight');
          }}
          className="text-lg font-bold tracking-tight text-white font-display flex items-center gap-2 whitespace-nowrap"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
          <span>Antigravity Global</span>
        </a>
      </div>

      {/* Zone 2: Clean single-line text navigation links */}
      <nav className="hidden lg:flex items-center gap-5 text-xs xl:text-sm font-medium text-slate-400">
        <button
          onClick={() => setActiveTab('flight')}
          className={`hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'flight' ? 'text-cyan-400 font-semibold' : ''
          }`}
        >
          <Rocket className="w-4 h-4" />
          <span>Flight Simulator</span>
        </button>

        <button
          onClick={() => setActiveTab('worlds')}
          className={`hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'worlds' ? 'text-emerald-400 font-semibold' : ''
          }`}
        >
          <Compass className={`w-4 h-4 ${worldsUnlocked ? 'text-emerald-400' : 'text-slate-500'}`} />
          <span>World Map</span>
        </button>

        <button
          onClick={() => setActiveTab('planetary')}
          className={`hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'planetary' ? 'text-cyan-400 font-semibold' : ''
          }`}
        >
          <Globe className="w-4 h-4" />
          <span>Planetary Mesh</span>
        </button>

        <button
          onClick={() => setActiveTab('telemetry')}
          className={`hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'telemetry' ? 'text-cyan-400 font-semibold' : ''
          }`}
        >
          <Activity className="w-4 h-4" />
          <span>Telemetry</span>
        </button>

        <button
          onClick={() => setActiveTab('medals')}
          className={`hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'medals' ? 'text-amber-300 font-semibold' : ''
          }`}
        >
          <Medal className="w-4 h-4 text-amber-400" />
          <span>Medals</span>
          <span className="font-mono-num text-[11px] text-amber-300/90">
            {unlockedMedalCount}/{totalMedalCount}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('leaderboard')}
          className={`hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'leaderboard' ? 'text-amber-400 font-semibold' : ''
          }`}
        >
          <Trophy className="w-4 h-4 text-amber-400" />
          <span>Leaderboard</span>
        </button>

        <button
          onClick={() => setActiveTab('drive')}
          className={`hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'drive' ? 'text-cyan-400 font-semibold' : ''
          }`}
        >
          <HardDrive className="w-4 h-4 text-cyan-400" />
          <span>Google Drive</span>
        </button>

        <button
          onClick={() => setActiveTab('export')}
          className={`hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'export' ? 'text-cyan-400 font-semibold' : ''
          }`}
        >
          <Download className="w-4 h-4" />
          <span>Export HTML</span>
        </button>
      </nav>

      {/* Zone 3: 1 primary action */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          onClick={onToggleAudio}
          className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer"
          title={audioEnabled ? 'Mute Audio' : 'Unmute Audio'}
          aria-label={audioEnabled ? 'Mute Audio' : 'Unmute Audio'}
        >
          {audioEnabled ? <Volume2 className="w-4 h-4 text-cyan-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
        </button>

        <button
          onClick={onTriggerFlight}
          className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-sky-500 to-indigo-600 rounded-lg hover:from-sky-400 hover:to-indigo-500 transition-all shadow-md shadow-indigo-500/20 whitespace-nowrap flex items-center gap-2 cursor-pointer"
        >
          <Shield className="w-3.5 h-3.5" />
          <span>Engage Flight</span>
        </button>
      </div>
    </header>
  );
};
