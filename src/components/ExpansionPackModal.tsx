import React, { useEffect, useState } from 'react';
import {
  X,
  Crosshair,
  Flame,
  Rocket,
  Lock,
  CheckCircle2,
  ShieldCheck,
  CreditCard,
  Sparkles,
  AlertTriangle
} from 'lucide-react';
import {
  CAMPAIGN_SECTORS,
  EXPANSION_PRICE_DISPLAY,
  ExpansionEntitlement,
  ExpansionServerConfig,
  fetchExpansionServerConfig
} from '../services/expansion';

interface ExpansionPackModalProps {
  isOpen: boolean;
  onClose: () => void;
  entitlement: ExpansionEntitlement | null;
  onPurchase: () => Promise<void>;
  onLaunchSector: (sector: number) => void;
  purchasing: boolean;
  purchaseError: string | null;
}

export const ExpansionPackModal: React.FC<ExpansionPackModalProps> = ({
  isOpen,
  onClose,
  entitlement,
  onPurchase,
  onLaunchSector,
  purchasing,
  purchaseError
}) => {
  const [serverConfig, setServerConfig] = useState<ExpansionServerConfig | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void fetchExpansionServerConfig()
      .then((cfg) => {
        if (!cancelled) setServerConfig(cfg);
      })
      .catch(() => {
        // Fallback info handled gracefully in UI
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isUnlocked = Boolean(entitlement?.unlocked);
  const extraSectors = CAMPAIGN_SECTORS.filter((s) => s.isPremium);
  const isStripeLive = Boolean(serverConfig?.stripeConfigured);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4 overflow-y-auto">
      <div className="max-w-2xl w-full bg-slate-900 border border-amber-400/40 rounded-2xl overflow-hidden shadow-2xl shadow-amber-950/40 my-8">
        {/* Header */}
        <div className="px-6 py-5 bg-slate-950 border-b border-slate-800 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-400">
              <Flame className="w-4 h-4" />
              <span>Vanguard Tactical Expansion · {EXPANSION_PRICE_DISPLAY}</span>
            </div>
            <h2 className="text-2xl font-extrabold text-white font-display mt-1">
              Extra Sectors 4–8 &amp; Heat-Seeking Missiles
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Upgrade the AGP-1 starcraft with twin homing missile racks and unlock all five deep-space bonus campaign levels.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-white cursor-pointer"
            aria-label="Close expansion dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Core Weapon & Level Benefits */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-300 uppercase tracking-wider">
                <Crosshair className="w-4 h-4 text-amber-400" />
                <span>Twin Heat-Seeking Missiles</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Locks onto the nearest rogue planetary cores in 3D space and fires curved homing salvos (<strong className="text-white">H key</strong>, <strong className="text-white">Right-Click</strong>, or voice command) with a regenerating 4-salvo rack.
              </p>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-cyan-300 uppercase tracking-wider">
                <Rocket className="w-4 h-4 text-cyan-400" />
                <span>5 Extra App Levels (Sectors 4–8)</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Unlocks direct warp deployment to Magnetar Veil, Singularity Rift, Hyperion Belt, Quasar Forge, and Omega Event Horizon with amplified gravity physics.
              </p>
            </div>
          </div>

          {/* Extra Sectors Preview / Quick Launch Grid */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold uppercase tracking-wider text-slate-400">
                Bonus Deep-Space Sectors Included
              </span>
              <span className="font-mono-num text-slate-400">
                {isUnlocked ? 'All 5 Sectors Active' : 'Locked until $1.99 Unlock'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {extraSectors.map((sec) => (
                <button
                  key={sec.sector}
                  disabled={!isUnlocked}
                  onClick={() => {
                    onLaunchSector(sec.sector);
                    onClose();
                  }}
                  className={`text-left p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                    isUnlocked
                      ? 'bg-slate-950 border-emerald-500/40 hover:border-emerald-400 cursor-pointer'
                      : 'bg-slate-950/70 border-slate-800 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      Sector {sec.sector}: {sec.codeName}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono-num">
                      {sec.coresTarget} Cores · {sec.distanceTarget} AU
                    </div>
                  </div>
                  {isUnlocked ? (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold shrink-0">
                      Play
                    </span>
                  ) : (
                    <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                </button>
              ))}
            </div>
          </div>

          {purchaseError && (
            <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{purchaseError}</span>
            </div>
          )}

          {/* Checkout / Status Footer */}
          {isUnlocked && entitlement ? (
            <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Vanguard Tactical Expansion Active</span>
                </div>
                <div className="text-[11px] text-slate-400 font-mono-num">
                  Receipt: {entitlement.receiptId} · Mode: {entitlement.billingMode === 'stripe' ? 'Stripe Verified' : 'Sandbox Preview ($1.99)'}
                </div>
              </div>

              <button
                onClick={() => {
                  onLaunchSector(4);
                  onClose();
                }}
                className="px-4 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer shrink-0"
              >
                <Rocket className="w-4 h-4" />
                <span>Launch Sector 4 Now</span>
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <ShieldCheck className="w-4 h-4 text-cyan-400" />
                  <span>
                    {isStripeLive
                      ? 'Secure Stripe Checkout ($1.99 USD one-time)'
                      : 'Sandbox Preview Checkout ($1.99 — no live card charge)'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  {isStripeLive
                    ? 'Verified server-side via Stripe and synced to your pilot profile.'
                    : 'Set STRIPE_SECRET_KEY in Settings > Secrets for live card processing, or activate preview pass now.'}
                </p>
              </div>

              <button
                onClick={() => {
                  void onPurchase();
                }}
                disabled={purchasing}
                className="px-5 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-amber-500/20 shrink-0 whitespace-nowrap"
              >
                {isStripeLive ? <CreditCard className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                <span>
                  {purchasing
                    ? 'Processing...'
                    : isStripeLive
                      ? 'Unlock with Stripe — $1.99'
                      : 'Activate $1.99 Expansion Pass'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
