"use client";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  applyWorkspaceProfile,
  type ConfluenceMode,
  type WorkspaceDisplaySettings,
  type WorkspaceProfile,
  type WorkspaceSettings,
} from "@/lib/settings/confluence";

interface LiveSettingsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: WorkspaceSettings;
  onChange: (settings: WorkspaceSettings) => void;
  onSave: () => void;
  saving: boolean;
  version: number;
}

const profiles: Array<{ key: WorkspaceProfile; label: string; detail: string }> = [
  { key: "clean-hybrid", label: "Clean Hybrid", detail: "Minimal chart, active plan and essential context" },
  { key: "smc-focus", label: "SMC Focus", detail: "Expose structure, liquidity and institutional zones" },
  { key: "quant-focus", label: "Quant Focus", detail: "Prioritize quant alignment and market context" },
  { key: "full-analysis", label: "Full Analysis", detail: "Show every available visual layer" },
];

const displayOptions: Array<{ key: keyof WorkspaceDisplaySettings; label: string; detail: string }> = [
  { key: "showSummaryMetrics", label: "Summary metric strip", detail: "Provider quote, structure and active-zone metrics" },
  { key: "showRadar", label: "Cross-market opportunity radar", detail: "Active plans across the supported instrument universe" },
  { key: "showActiveSetupLevels", label: "Active setup levels", detail: "Entry zone, midpoint, invalidation and target" },
  { key: "showMssMarkers", label: "MSS markers", detail: "Confirmed market structure shift markers" },
  { key: "showSweepMarkers", label: "Liquidity sweep markers", detail: "Confirmed buy-side and sell-side raids" },
  { key: "showStructureMarkers", label: "BOS / CHoCH markers", detail: "Internal and external structure break markers" },
  { key: "showRetestMarkers", label: "Retest markers", detail: "Closed-bar setup trigger markers" },
  { key: "showSwingLabels", label: "HH / HL / LH / LL labels", detail: "Confirmed external swing classification" },
  { key: "showSwingLevels", label: "Latest swing high / low", detail: "Confirmed external swing price levels" },
  { key: "showLiquidityLevels", label: "EQH / EQL liquidity levels", detail: "Unswept equal-high and equal-low pools" },
  { key: "showEquilibrium", label: "Equilibrium level", detail: "Midpoint of the current external dealing range" },
  { key: "showFvgZones", label: "Fair Value Gap zones", detail: "Active and unmitigated imbalance zones" },
  { key: "showOrderBlockZones", label: "Order Block zones", detail: "Active opposing-candle origin zones" },
  { key: "showStructurePanel", label: "Structure detail panel", detail: "Expanded structure and liquidity diagnostics" },
  { key: "showQuantPanel", label: "Quant engine alignment", detail: "Saved strategy direction and HTF gate state" },
  { key: "showIntermarketPanel", label: "Inter-market context", detail: "NQ, VIX and GC backdrop, without fixed correlation assumptions" },
  { key: "showConfluenceTrace", label: "Selected setup confluence trace", detail: "Evidence, pass/fail state and original config version" },
  { key: "showAuditHistory", label: "Internal trace history", detail: "Persisted events and qualified/rejected evaluations" },
];

function ToggleRow({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 py-2 border-b border-[#1c2b38] last:border-0 cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 accent-[#73a8e8]"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-semibold text-[#d5e0e9]">{label}</span>
        <span className="block text-[9px] text-[#8193a3] mt-0.5">{detail}</span>
      </span>
    </label>
  );
}

function ModeRow({
  label,
  detail,
  value,
  onChange,
}: {
  label: string;
  detail: string;
  value: ConfluenceMode;
  onChange: (value: ConfluenceMode) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 border-b border-[#1c2b38] last:border-0">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold text-[#d5e0e9]">{label}</div>
        <div className="text-[9px] text-[#8193a3] mt-0.5">{detail}</div>
      </div>
      <select
        aria-label={label + " mode"}
        value={value}
        onChange={(event) => onChange(event.target.value as ConfluenceMode)}
        className="h-8 shrink-0 rounded-md border border-[#2a4052] bg-[#0a141d] px-2 text-[10px] text-[#d5e0e9]"
      >
        <option value="required">Required</option>
        <option value="supporting">Supporting</option>
        <option value="observe">Observe only</option>
      </select>
    </div>
  );
}

export function LiveSettingsSheet({
  open,
  onOpenChange,
  settings,
  onChange,
  onSave,
  saving,
  version,
}: LiveSettingsSheetProps) {
  const changeDisplay = (key: keyof WorkspaceDisplaySettings, value: boolean) => {
    onChange({ ...settings, profile: "custom", display: { ...settings.display, [key]: value } });
  };
  const changeConfluence = (key: "orderBlockOverlap" | "premiumDiscount" | "session", value: ConfluenceMode) => {
    onChange({ ...settings, profile: "custom", confluences: { ...settings.confluences, [key]: value } });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[min(100vw,480px)] max-w-[480px] border-[#263b4d] bg-[#0c151e] text-[#d5e0e9] p-0">
        <SheetHeader className="border-b border-[#1f303d] pr-12">
          <SheetTitle className="text-[#e7f0f8]">Chart & confluence settings</SheetTitle>
          <SheetDescription className="text-[#8193a3] text-[10px]">
            Control what is visible without stopping AMI from calculating or recording hidden data.
          </SheetDescription>
          <div className="text-[9px] text-[#687e90]">Saved workspace config · version {version}</div>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto ami-scroll px-4 py-3 space-y-4">
          <section>
            <div className="text-[9px] font-extrabold tracking-[0.12em] text-[#73a8e8] mb-2">VIEW PROFILES</div>
            <div className="grid grid-cols-2 gap-2">
              {profiles.map((profile) => (
                <button
                  key={profile.key}
                  type="button"
                  onClick={() => onChange(applyWorkspaceProfile(profile.key))}
                  aria-pressed={settings.profile === profile.key}
                  className={
                    "rounded-md border p-2 text-left transition-colors " +
                    (settings.profile === profile.key
                      ? "border-[#668db9] bg-[#172a3b]"
                      : "border-[#263746] bg-[#0a141d] hover:bg-[#132230]")
                  }
                >
                  <span className="block text-[10px] font-bold text-[#d5e0e9]">{profile.label}</span>
                  <span className="block text-[8px] leading-relaxed text-[#8193a3] mt-1">{profile.detail}</span>
                </button>
              ))}
            </div>
            {settings.profile === "custom" && <div className="text-[9px] text-[#e7b86d] mt-2">Custom profile · manual changes are active</div>}
          </section>

          <section className="rounded-lg border border-[#263746] bg-[#0a141d] p-3">
            <div className="text-[9px] font-extrabold tracking-[0.12em] text-[#73a8e8] mb-1">CHART VISIBILITY</div>
            <div className="text-[9px] text-[#8193a3] mb-2">Presentation only. Hidden overlays remain calculated and retained in AMI history.</div>
            {displayOptions.map((option) => (
              <ToggleRow
                key={option.key}
                label={option.label}
                detail={option.detail}
                checked={settings.display[option.key]}
                onChange={(value) => changeDisplay(option.key, value)}
              />
            ))}
          </section>

          <section className="rounded-lg border border-[#263746] bg-[#0a141d] p-3">
            <div className="text-[9px] font-extrabold tracking-[0.12em] text-[#73a8e8] mb-1">OPTIONAL SMC CONFLUENCES</div>
            <div className="text-[9px] text-[#8193a3] mb-2">Required can block a candidate. Supporting is recorded qualitative context, not a weighted score. Observe only records evidence without affecting qualification.</div>
            <ModeRow
              label="Order Block overlap"
              detail="Require an opposing-candle OB to overlap the displacement FVG."
              value={settings.confluences.orderBlockOverlap}
              onChange={(value) => changeConfluence("orderBlockOverlap", value)}
            />
            <ModeRow
              label="Premium / Discount"
              detail="Require bullish entries below, or bearish entries above, range equilibrium."
              value={settings.confluences.premiumDiscount}
              onChange={(value) => changeConfluence("premiumDiscount", value)}
            />
            <ModeRow
              label="Trading session"
              detail="Apply the selected UTC session window as a qualification gate."
              value={settings.confluences.session}
              onChange={(value) => changeConfluence("session", value)}
            />
            <div className="pt-3">
              <label className="block text-[10px] font-semibold text-[#d5e0e9] mb-1" htmlFor="ami-session-filter">Session window</label>
              <select
                id="ami-session-filter"
                value={settings.smc.sessionFilter}
                onChange={(event) => onChange({
                  ...settings,
                  profile: "custom",
                  smc: { ...settings.smc, sessionFilter: event.target.value as WorkspaceSettings["smc"]["sessionFilter"] },
                })}
                className="h-8 w-full rounded-md border border-[#2a4052] bg-[#0a141d] px-2 text-[10px] text-[#d5e0e9]"
              >
                <option value="any">Any session</option>
                <option value="asia">Asia · UTC 00:00–08:00</option>
                <option value="london">London · UTC 07:00–13:00</option>
                <option value="new-york">New York · UTC 13:00–21:00</option>
              </select>
            </div>
          </section>

          <section className="rounded-lg border border-[#263746] bg-[#0a141d] p-3">
            <div className="text-[9px] font-extrabold tracking-[0.12em] text-[#73a8e8] mb-1">LOCKED CORE & CONTEXT-ONLY INPUTS</div>
            <p className="text-[9px] leading-relaxed text-[#8193a3]">
              The SMC core sequence remains mandatory: confirmed liquidity sweep → opposite structure break → displacement → valid FVG. Quant strategy votes, higher-timeframe state and inter-market instruments are calculated/displayed as context; they are not silently promoted into an entry gate or a synthetic score.
            </p>
          </section>
        </div>
        <SheetFooter className="border-t border-[#1f303d]">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="border-[#2a4052] bg-transparent text-[#c1d0dc]">Close</Button>
          <Button onClick={onSave} disabled={saving} className="bg-[#315a7d] text-white hover:bg-[#3c6b94]">
            {saving ? "Saving…" : "Save settings"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
