import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe,
  Cpu,
  Terminal,
  Activity,
  Play,
  Square,
  Rocket,
  Lock,
  CheckCircle2,
  Volume2,
  VolumeX,
  Send,
  AlertTriangle,
  Sparkles,
  Server,
  Clock,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight
} from 'lucide-react';
import { CloudNode } from '../types/cloud';
import {
  WORLD_DESTINATIONS,
  WorldDestination,
  ExpeditionProvisionReport,
  provisionWorldExpedition
} from '../services/worldExpeditions';
import {
  GenieMoveKey,
  GenieSessionController,
  startGenieWorld
} from '../services/genieWorld';

interface WorldExpeditionPanelProps {
  cloudNodes: CloudNode[];
  highestSectorCleared: number;
  onPlaySector: (sector?: number) => void;
}

type SessionStatus = 'idle' | 'provisioning' | 'connecting' | 'live' | 'stopping' | 'error';

const KEY_TO_GENIE: Record<string, GenieMoveKey> = {
  w: 'key_w',
  a: 'key_a',
  s: 'key_s',
  d: 'key_d',
  arrowup: 'arrow_up',
  arrowdown: 'arrow_down',
  arrowleft: 'arrow_left',
  arrowright: 'arrow_right'
};

export const WorldExpeditionPanel: React.FC<WorldExpeditionPanelProps> = ({
  cloudNodes,
  highestSectorCleared,
  onPlaySector
}) => {
  const isUnlocked = highestSectorCleared >= 1;

  const [selectedId, setSelectedId] = useState<string>(WORLD_DESTINATIONS[0].id);
  const [report, setReport] = useState<ExpeditionProvisionReport | null>(null);
  const [telemetryBusy, setTelemetryBusy] = useState(false);

  const [sessionStatus, setSessionStatus] = useState<SessionStatus>('idle');
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(120);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [activeImpulseKey, setActiveImpulseKey] = useState<string | null>(null);
  const [impulseCooldownUntil, setImpulseCooldownUntil] = useState<number>(0);
  const [customDirective, setCustomDirective] = useState<string>('');
  const [pressedMoves, setPressedMoves] = useState<GenieMoveKey[]>([]);
  const [showTerraformCode, setShowTerraformCode] = useState<boolean>(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controllerRef = useRef<GenieSessionController | null>(null);
  const pressedKeysRef = useRef<Set<GenieMoveKey>>(new Set());
  const mountedRef = useRef<boolean>(true);

  const selectedDestination: WorldDestination = useMemo(
    () => WORLD_DESTINATIONS.find((d) => d.id === selectedId) ?? WORLD_DESTINATIONS[0],
    [selectedId]
  );

  const matchedNode: CloudNode = useMemo(() => {
    return (
      cloudNodes.find((n) => n.id === selectedDestination.nodeId) ??
      cloudNodes[0]
    );
  }, [cloudNodes, selectedDestination.nodeId]);

  // Run real OTel + TensorFlow + Terraform blueprint provisioning whenever destination/node changes
  useEffect(() => {
    let cancelled = false;
    setTelemetryBusy(true);
    void provisionWorldExpedition(
      selectedDestination,
      matchedNode,
      Math.max(1, highestSectorCleared)
    )
      .then((res) => {
        if (!cancelled) {
          setReport(res);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setTelemetryBusy(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDestination, matchedNode, highestSectorCleared]);

  const releaseAllKeys = useCallback(async () => {
    const ctrl = controllerRef.current;
    const keys = Array.from(pressedKeysRef.current);
    pressedKeysRef.current.clear();
    setPressedMoves([]);
    if (!ctrl || keys.length === 0) return;
    await Promise.all(keys.map((k) => ctrl.sendKey('key_up', k)));
  }, []);

  const stopActiveSession = useCallback(async () => {
    await releaseAllKeys();
    const ctrl = controllerRef.current;
    controllerRef.current = null;
    if (ctrl) {
      if (mountedRef.current) {
        setSessionStatus('stopping');
      }
      try {
        await ctrl.stop();
      } catch {
        // Detach fallback already handled inside GenieSessionController.stop()
      }
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (mountedRef.current) {
      setInteractionId(null);
      setRemainingSeconds(120);
      setSessionStatus('idle');
    }
  }, [releaseAllKeys]);

  // Mandatory cleanup when leaving tab / unmounting component so Genie 4 billing stops immediately
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const ctrl = controllerRef.current;
      controllerRef.current = null;
      if (ctrl) {
        void ctrl.stop();
      }
    };
  }, []);

  // 120s Genie 4 session countdown timer (caps session cleanly at ceiling)
  useEffect(() => {
    if (sessionStatus !== 'live') return;
    const interval = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          void stopActiveSession();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [sessionStatus, stopActiveSession]);

  const triggerWorldImpulse = useCallback(
    async (label: string, promptText: string) => {
      const ctrl = controllerRef.current;
      if (!ctrl || sessionStatus !== 'live') return;
      if (Date.now() < impulseCooldownUntil) return;

      const sent = await ctrl.steerWorld(promptText);
      if (sent && mountedRef.current) {
        setActiveImpulseKey(label);
        setImpulseCooldownUntil(Date.now() + 2000);
        window.setTimeout(() => {
          if (mountedRef.current) setActiveImpulseKey(null);
        }, 1600);
      }
    },
    [sessionStatus, impulseCooldownUntil]
  );

  // Keyboard controls: WASD/Arrows for locomotion, E/Q/R/Space for impulses
  useEffect(() => {
    if (sessionStatus !== 'live') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.repeat) return;

      const lower = e.key.toLowerCase();
      const moveKey = KEY_TO_GENIE[lower];
      if (moveKey) {
        e.preventDefault();
        if (!pressedKeysRef.current.has(moveKey)) {
          pressedKeysRef.current.add(moveKey);
          setPressedMoves(Array.from(pressedKeysRef.current));
          void controllerRef.current?.sendKey('key_down', moveKey);
        }
        return;
      }

      const impulseKey =
        e.code === 'Space'
          ? 'Space'
          : lower === 'e'
          ? 'E'
          : lower === 'q'
          ? 'Q'
          : lower === 'r'
          ? 'R'
          : null;

      if (impulseKey) {
        e.preventDefault();
        const impulse = selectedDestination.impulseActions.find(
          (a) => a.key === impulseKey
        );
        if (impulse) {
          void triggerWorldImpulse(impulse.key, impulse.prompt);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const moveKey = KEY_TO_GENIE[e.key.toLowerCase()];
      if (!moveKey) return;
      if (pressedKeysRef.current.has(moveKey)) {
        pressedKeysRef.current.delete(moveKey);
        setPressedMoves(Array.from(pressedKeysRef.current));
        void controllerRef.current?.sendKey('key_up', moveKey);
      }
    };

    const handleBlur = () => {
      void releaseAllKeys();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [sessionStatus, selectedDestination, triggerWorldImpulse, releaseAllKeys]);

  const handleSelectDestination = async (destId: string) => {
    if (destId === selectedId) return;
    if (controllerRef.current || sessionStatus === 'connecting' || sessionStatus === 'live') {
      await stopActiveSession();
    }
    setSessionError(null);
    setSelectedId(destId);
  };

  const handleLaunchWorld = async () => {
    if (!isUnlocked) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    setSessionError(null);
    if (controllerRef.current) {
      await stopActiveSession();
    }

    setSessionStatus('provisioning');
    try {
      // Fresh OTel + TensorFlow + Terraform dispatch telemetry immediately prior to stream startup
      const freshReport = await provisionWorldExpedition(
        selectedDestination,
        matchedNode,
        Math.max(1, highestSectorCleared)
      );
      if (!mountedRef.current) return;
      setReport(freshReport);
      setSessionStatus('connecting');

      const controller = await startGenieWorld({
        videoEl,
        regionId: selectedDestination.terraformRegion,
        regionName: `${selectedDestination.city}, ${selectedDestination.country}`,
        worldPrompt: selectedDestination.worldPrompt,
        onConnected: (id) => {
          if (!mountedRef.current) return;
          setInteractionId(id);
          setRemainingSeconds(120);
          setSessionStatus('live');
        },
        onError: (message) => {
          if (!mountedRef.current) return;
          setSessionError(message);
          setSessionStatus('error');
        },
        onEnded: () => {
          if (!mountedRef.current) return;
          controllerRef.current = null;
          setInteractionId(null);
          setSessionStatus('idle');
        }
      });

      if (!mountedRef.current) {
        await controller.stop();
        return;
      }

      controllerRef.current = controller;
      setInteractionId(controller.interactionId);
      setSessionStatus('live');
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Unable to establish Genie 4 world session.';
      setSessionError(msg);
      setSessionStatus('error');
    }
  };

  const handleCustomDirectiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customDirective.trim();
    if (!trimmed || sessionStatus !== 'live') return;
    await triggerWorldImpulse('CUSTOM', trimmed);
    setCustomDirective('');
  };

  const holdMoveKey = (key: GenieMoveKey, down: boolean) => {
    if (sessionStatus !== 'live') return;
    if (down) {
      if (!pressedKeysRef.current.has(key)) {
        pressedKeysRef.current.add(key);
        setPressedMoves(Array.from(pressedKeysRef.current));
        void controllerRef.current?.sendKey('key_down', key);
      }
    } else if (pressedKeysRef.current.has(key)) {
      pressedKeysRef.current.delete(key);
      setPressedMoves(Array.from(pressedKeysRef.current));
      void controllerRef.current?.sendKey('key_up', key);
    }
  };

  const cooldownActive = Date.now() < impulseCooldownUntil;

  return (
    <section className="space-y-6">
      {/* Header & Unlock Status */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-400">
            <Globe className="w-4 h-4" />
            <span>Global Planetary Expeditions · Telemetry + Terraform + Genie 4</span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white font-display mt-1">
            Deploy &amp; Fly Regional Worlds
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Clearing orbital sectors unlocks regional cloud dispatch. Select a continent below to provision regional
            Terraform infrastructure, evaluate OpenTelemetry &amp; TensorFlow telemetry, and pilot live interactive worlds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isUnlocked ? (
            <div className="px-3.5 py-2 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Sector {highestSectorCleared} Cleared · Global Dispatch Active</span>
            </div>
          ) : (
            <div className="px-3.5 py-2 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>Beat Sector 1 to Unlock Live Flight Dispatch</span>
            </div>
          )}

          <button
            onClick={() => onPlaySector(Math.max(1, highestSectorCleared + 1))}
            className="px-4 py-2 rounded-xl bg-slate-900 border border-cyan-500/40 hover:border-cyan-400 text-cyan-300 text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Rocket className="w-3.5 h-3.5" />
            <span>
              {isUnlocked ? `Play Sector ${highestSectorCleared + 1}` : 'Launch Sector 1 Mission'}
            </span>
          </button>
        </div>
      </div>

      {/* 7 Global Destination Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
        {WORLD_DESTINATIONS.map((dest) => {
          const node = cloudNodes.find((n) => n.id === dest.nodeId);
          const isSelected = dest.id === selectedDestination.id;
          const isFailing = node?.status === 'failing' || node?.status === 'degraded';

          return (
            <button
              key={dest.id}
              onClick={() => {
                void handleSelectDestination(dest.id);
              }}
              className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                isSelected
                  ? 'bg-slate-900 border-cyan-400 ring-1 ring-cyan-400/50 shadow-lg shadow-cyan-950/50'
                  : 'bg-slate-900/70 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <span className="truncate">{dest.continent}</span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isFailing ? 'bg-rose-400' : 'bg-emerald-400'
                    }`}
                  />
                </div>
                <div className="text-sm font-bold text-white mt-1 truncate">{dest.city}</div>
                <div className="text-[11px] text-slate-400 truncate">{dest.country}</div>
              </div>

              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono-num">
                <span className="text-cyan-400 truncate">{dest.terraformRegion}</span>
                <span className="text-slate-400 shrink-0">{node?.latencyMs ?? 18}ms</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Split: Playable Genie 4 World Canvas + Live Telemetry / Terraform Stack */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Left 2 Columns: Playable Interactive World Stream */}
        <div className="xl:col-span-2 bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
          {/* Top Telemetry Strip */}
          <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-cyan-950 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shrink-0">
                <Globe className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">
                  {selectedDestination.city}, {selectedDestination.country} — {selectedDestination.biomeTitle}
                </div>
                <div className="text-[11px] text-slate-400 font-mono-num truncate">
                  {selectedDestination.coordinatesLabel} · Terraform {selectedDestination.terraformRegion} · Node {matchedNode.name}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {sessionStatus === 'live' && (
                <div className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-num flex items-center gap-1.5">
                  <Clock className={`w-3.5 h-3.5 ${remainingSeconds <= 20 ? 'text-rose-400' : 'text-cyan-400'}`} />
                  <span className={remainingSeconds <= 20 ? 'text-rose-300 font-bold' : 'text-slate-200'}>
                    {remainingSeconds}s
                  </span>
                </div>
              )}

              <button
                onClick={() => setIsMuted((m) => !m)}
                className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                title={isMuted ? 'Unmute World Audio' : 'Mute World Audio'}
              >
                {isMuted ? <VolumeX className="w-4 h-4 text-slate-500" /> : <Volume2 className="w-4 h-4 text-cyan-400" />}
              </button>

              {sessionStatus === 'live' || sessionStatus === 'connecting' || sessionStatus === 'provisioning' ? (
                <button
                  onClick={() => {
                    void stopActiveSession();
                  }}
                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>End World Session</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    void handleLaunchWorld();
                  }}
                  disabled={!isUnlocked}
                  className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                    isUnlocked
                      ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer shadow-lg shadow-cyan-500/20'
                      : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                  }`}
                >
                  {isUnlocked ? <Play className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  <span>
                    {isUnlocked ? 'Launch Playable Genie 4 World' : 'Clear Sector 1 to Launch'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* 16:9 Live WebRTC Video Stage */}
          <div className="relative aspect-video bg-[#070B14] w-full overflow-hidden">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted={isMuted}
              className="w-full h-full object-cover"
            />

            {/* Idle / Locked / Connecting / Error Overlays (Solid dark surfaces, zero blur) */}
            {sessionStatus !== 'live' && (
              <div className="absolute inset-0 bg-[#070B14]/92 flex flex-col items-center justify-center p-6 text-center">
                {sessionStatus === 'provisioning' || sessionStatus === 'connecting' ? (
                  <div className="max-w-md space-y-3">
                    <div className="w-12 h-12 mx-auto rounded-xl bg-cyan-950 border border-cyan-500/50 flex items-center justify-center text-cyan-400">
                      <Cpu className="w-6 h-6 animate-spin" />
                    </div>
                    <h3 className="text-lg font-bold text-white">
                      {sessionStatus === 'provisioning'
                        ? `Dispatching Terraform & Telemetry to ${selectedDestination.city}...`
                        : `Connecting Genie 4 WebRTC World Stream (${selectedDestination.terraformRegion})...`}
                    </h3>
                    <p className="text-xs text-slate-400">
                      Minting ephemeral v1beta auth token, applying regional Terraform outputs, and initializing first-person flight video.
                    </p>
                  </div>
                ) : sessionStatus === 'error' ? (
                  <div className="max-w-lg space-y-4">
                    <div className="w-12 h-12 mx-auto rounded-xl bg-rose-950 border border-rose-500/50 flex items-center justify-center text-rose-400">
                      <AlertTriangle className="w-6 h-6" />
                    </div>
                    <h3 className="text-lg font-bold text-white">World Dispatch Error</h3>
                    <p className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-lg px-4 py-3 font-mono">
                      {sessionError || 'Unable to launch Genie 4 WebRTC session.'}
                    </p>
                    <div className="flex items-center justify-center gap-3">
                      <button
                        onClick={() => {
                          void handleLaunchWorld();
                        }}
                        className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
                      >
                        Retry Launch
                      </button>
                      <button
                        onClick={() => {
                          setSessionError(null);
                          setSessionStatus('idle');
                        }}
                        className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : !isUnlocked ? (
                  <div className="max-w-lg space-y-4">
                    <div className="w-12 h-12 mx-auto rounded-xl bg-amber-950 border border-amber-500/40 flex items-center justify-center text-amber-400">
                      <Lock className="w-6 h-6" />
                    </div>
                    <h3 className="text-xl font-bold text-white">
                      Beat Sector 1 to Unlock Global World Travel
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Destroy <span className="text-cyan-300 font-semibold">4 planetary cores</span> or navigate{' '}
                      <span className="text-cyan-300 font-semibold">4.0 AU</span> in the 3D Flight Simulator to clear Sector 1.
                      Once cleared, you can dispatch your ship across {WORLD_DESTINATIONS.length} global Terraform regions in real time.
                    </p>
                    <button
                      onClick={() => onPlaySector(1)}
                      className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Rocket className="w-4 h-4" />
                      <span>Launch Sector 1 Flight Mission</span>
                    </button>
                  </div>
                ) : (
                  <div className="max-w-lg space-y-4">
                    <div className="w-12 h-12 mx-auto rounded-xl bg-cyan-950 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
                      <Sparkles className="w-6 h-6" />
                    </div>
                    <h3 className="text-xl font-bold text-white">
                      Ready to Travel: {selectedDestination.city}, {selectedDestination.country}
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {selectedDestination.summary} Regional OpenTelemetry tracing, TensorFlow health scoring, and Terraform
                      stack blueprints are synced for <span className="text-cyan-300 font-mono">{selectedDestination.terraformRegion}</span>.
                    </p>
                    <button
                      onClick={() => {
                        void handleLaunchWorld();
                      }}
                      className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer shadow-lg shadow-cyan-500/20"
                    >
                      <Play className="w-4 h-4" />
                      <span>Deploy Terraform &amp; Enter {selectedDestination.city} (720p)</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Live Bottom-Left HUD Bar inside video (compact, solid dark surface, no blur) */}
            {sessionStatus === 'live' && (
              <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num">
                <div className="px-3 py-1.5 rounded-lg bg-slate-950/90 border border-slate-700 text-slate-200 flex items-center gap-3">
                  <span className="text-emerald-400 font-bold">GENIE 4 LIVE</span>
                  <span className="text-slate-500">|</span>
                  <span>MOVE: WASD / ARROWS</span>
                  <span className="text-slate-500">|</span>
                  <span>IMPULSES: E · Q · R · SPACE</span>
                </div>

                {activeImpulseKey && (
                  <div className="px-3 py-1.5 rounded-lg bg-cyan-950 border border-cyan-400 text-cyan-200 font-bold">
                    STEERING IMPULSE [{activeImpulseKey}] APPLIED
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Interactive Pilot Controls + Mid-Session World Steering Bar */}
          <div className="p-4 bg-slate-900 border-t border-slate-800 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              {/* Directional Pad for Pointer/Touch + Keyboard State Feedback */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
                  Flight Controls:
                </span>
                {(
                  [
                    { key: 'key_w' as GenieMoveKey, label: 'W', icon: ArrowUp },
                    { key: 'key_a' as GenieMoveKey, label: 'A', icon: ArrowLeft },
                    { key: 'key_s' as GenieMoveKey, label: 'S', icon: ArrowDown },
                    { key: 'key_d' as GenieMoveKey, label: 'D', icon: ArrowRight }
                  ] as const
                ).map(({ key, label, icon: Icon }) => {
                  const active = pressedMoves.includes(key);
                  return (
                    <button
                      key={key}
                      disabled={sessionStatus !== 'live'}
                      onMouseDown={() => holdMoveKey(key, true)}
                      onMouseUp={() => holdMoveKey(key, false)}
                      onMouseLeave={() => holdMoveKey(key, false)}
                      onTouchStart={() => holdMoveKey(key, true)}
                      onTouchEnd={() => holdMoveKey(key, false)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono-num font-bold flex items-center gap-1 select-none transition-colors ${
                        sessionStatus !== 'live'
                          ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                          : active
                          ? 'bg-cyan-500 border-cyan-400 text-slate-950'
                          : 'bg-slate-950 border-slate-700 text-slate-200 hover:border-cyan-500 cursor-pointer'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Regional Impulse Buttons (E / Q / R / Space) */}
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedDestination.impulseActions.map((act) => (
                  <button
                    key={act.key}
                    disabled={sessionStatus !== 'live' || cooldownActive}
                    onClick={() => {
                      void triggerWorldImpulse(act.key, act.prompt);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${
                      sessionStatus !== 'live' || cooldownActive
                        ? 'bg-slate-950 border-slate-800 text-slate-600 cursor-not-allowed'
                        : activeImpulseKey === act.key
                        ? 'bg-cyan-500 border-cyan-400 text-slate-950 font-bold'
                        : 'bg-slate-950 border-slate-700 text-cyan-300 hover:border-cyan-400 cursor-pointer'
                    }`}
                    title={act.prompt}
                  >
                    <span className="font-mono-num text-[10px] px-1 py-0.5 rounded bg-slate-800 text-slate-200">
                      {act.key}
                    </span>
                    <span>{act.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Mid-Session Text Directive */}
            <form onSubmit={handleCustomDirectiveSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={customDirective}
                onChange={(e) => setCustomDirective(e.target.value)}
                disabled={sessionStatus !== 'live'}
                placeholder={
                  sessionStatus === 'live'
                    ? `Type custom maneuver in ${selectedDestination.city} (e.g. "bank left toward the glowing telemetry spire")...`
                    : 'Launch the live world stream above to send mid-flight directives...'
                }
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sessionStatus !== 'live' || !customDirective.trim() || cooldownActive}
                className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Steer World</span>
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Live OpenTelemetry + TensorFlow + Terraform Dispatch Inspector */}
        <div className="space-y-4">
          {/* OpenTelemetry & TensorFlow Health Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-400">
                <Activity className="w-4 h-4" />
                <span>OpenTelemetry + TensorFlow</span>
              </div>
              <span className="text-[11px] font-mono-num text-slate-400">
                {telemetryBusy ? 'Evaluating...' : `${report?.spanDurationMs ?? 1} ms span`}
              </span>
            </div>

            {report && (
              <>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">TensorFlow Health</div>
                    <div
                      className={`text-lg font-extrabold font-mono-num mt-0.5 ${
                        report.tensorInference.status === 'OPTIMAL'
                          ? 'text-emerald-400'
                          : report.tensorInference.status === 'DEGRADED'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {report.tensorInference.healthScore}/100 · {report.tensorInference.status}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                      Backend: {report.tensorInference.backend}
                    </div>
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">Regional Node</div>
                    <div className="text-lg font-extrabold font-mono-num text-white mt-0.5">
                      {report.node.latencyMs} ms
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                      {report.node.throughputGbps} Gbps · {report.node.gravitonFieldStrength}% Field
                    </div>
                  </div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1.5 text-[11px] font-mono-num">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>W3C traceparent</span>
                    <span className="text-emerald-400">SAMPLED</span>
                  </div>
                  <div className="text-cyan-300 truncate">{report.traceparent}</div>
                  {interactionId && (
                    <div className="text-slate-400 pt-1 border-t border-slate-800/80 truncate">
                      Genie Interaction: <span className="text-white">{interactionId}</span>
                    </div>
                  )}
                </div>

                {/* Recent Spans */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Recent OTel Trace Spans
                  </div>
                  <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                    {report.recentSpans.map((sp) => {
                      let spanMs = 0;
                      try {
                        spanMs = Math.max(
                          1,
                          Math.round(Number(BigInt(sp.endTimeUnixNano) - BigInt(sp.startTimeUnixNano)) / 1_000_000)
                        );
                      } catch {
                        spanMs = 1;
                      }
                      return (
                        <div
                          key={sp.spanId}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800/80 flex items-center justify-between text-[11px] font-mono-num"
                        >
                          <span className="text-slate-200 truncate">{sp.name}</span>
                          <span className="text-cyan-400 shrink-0 ml-2">{spanMs}ms</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Terraform Infrastructure Provisioner Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-400">
                <Server className="w-4 h-4" />
                <span>Terraform Expedition Plan</span>
              </div>
              <button
                onClick={() => setShowTerraformCode((s) => !s)}
                className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer flex items-center gap-1"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>{showTerraformCode ? 'Hide HCL' : 'Show HCL'}</span>
              </button>
            </div>

            {report && (
              <>
                <div className="space-y-1.5">
                  {report.provisionedResources.map((res) => (
                    <div
                      key={res}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono-num text-emerald-300 flex items-center gap-2 truncate"
                    >
                      <span className="text-emerald-500">+</span>
                      <span className="truncate">{res}</span>
                    </div>
                  ))}
                </div>

                {showTerraformCode && (
                  <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[10px] leading-relaxed font-mono text-slate-300 overflow-x-auto max-h-64">
                    {report.terraformHcl}
                  </pre>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
