export type ConfluenceMode = "required" | "supporting" | "observe";
export type WorkspaceProfile = "clean-hybrid" | "smc-focus" | "quant-focus" | "full-analysis" | "custom";
export type SessionFilter = "any" | "london" | "new-york" | "asia";

export interface WorkspaceDisplaySettings {
  showSummaryMetrics: boolean;
  showRadar: boolean;
  showActiveSetupLevels: boolean;
  showMssMarkers: boolean;
  showSweepMarkers: boolean;
  showStructureMarkers: boolean;
  showRetestMarkers: boolean;
  showSwingLabels: boolean;
  showSwingLevels: boolean;
  showLiquidityLevels: boolean;
  showEquilibrium: boolean;
  showFvgZones: boolean;
  showOrderBlockZones: boolean;
  showStructurePanel: boolean;
  showQuantPanel: boolean;
  showIntermarketPanel: boolean;
  showConfluenceTrace: boolean;
  showAuditHistory: boolean;
}

export interface WorkspaceSettings {
  schemaVersion: 1;
  profile: WorkspaceProfile;
  display: WorkspaceDisplaySettings;
  confluences: {
    orderBlockOverlap: ConfluenceMode;
    premiumDiscount: ConfluenceMode;
    session: ConfluenceMode;
  };
  smc: { sessionFilter: SessionFilter };
}

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  schemaVersion: 1,
  profile: "clean-hybrid",
  display: {
    showSummaryMetrics: false,
    showRadar: true,
    showActiveSetupLevels: true,
    showMssMarkers: true,
    showSweepMarkers: true,
    showStructureMarkers: false,
    showRetestMarkers: true,
    showSwingLabels: false,
    showSwingLevels: false,
    showLiquidityLevels: false,
    showEquilibrium: false,
    showFvgZones: false,
    showOrderBlockZones: false,
    showStructurePanel: false,
    showQuantPanel: true,
    showIntermarketPanel: true,
    showConfluenceTrace: true,
    showAuditHistory: false,
  },
  confluences: {
    orderBlockOverlap: "supporting",
    premiumDiscount: "supporting",
    session: "observe",
  },
  smc: { sessionFilter: "any" },
};

const DISPLAY_KEYS: Array<keyof WorkspaceDisplaySettings> = [
  "showSummaryMetrics", "showRadar", "showActiveSetupLevels",
  "showMssMarkers", "showSweepMarkers", "showStructureMarkers", "showRetestMarkers",
  "showSwingLabels", "showSwingLevels", "showLiquidityLevels", "showEquilibrium",
  "showFvgZones", "showOrderBlockZones", "showStructurePanel", "showQuantPanel",
  "showIntermarketPanel", "showConfluenceTrace", "showAuditHistory",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isMode(value: unknown): value is ConfluenceMode {
  return value === "required" || value === "supporting" || value === "observe";
}
function isSessionFilter(value: unknown): value is SessionFilter {
  return value === "any" || value === "london" || value === "new-york" || value === "asia";
}
function isProfile(value: unknown): value is WorkspaceProfile {
  return value === "clean-hybrid" || value === "smc-focus" || value === "quant-focus" ||
    value === "full-analysis" || value === "custom";
}

export function parseWorkspaceSettings(input: unknown): WorkspaceSettings {
  let parsed = input;
  if (typeof input === "string") {
    try { parsed = JSON.parse(input) as unknown; } catch { parsed = null; }
  }
  const root = isRecord(parsed) ? parsed : {};
  const displayInput = isRecord(root.display) ? root.display : {};
  const confluenceInput = isRecord(root.confluences) ? root.confluences : {};
  const smcInput = isRecord(root.smc) ? root.smc : {};
  const display = { ...DEFAULT_WORKSPACE_SETTINGS.display };
  for (const key of DISPLAY_KEYS) {
    if (typeof displayInput[key] === "boolean") {
      (display as unknown as Record<string, boolean>)[key] = displayInput[key] as boolean;
    }
  }
  return {
    schemaVersion: 1,
    profile: isProfile(root.profile) ? root.profile : "clean-hybrid",
    display,
    confluences: {
      orderBlockOverlap: isMode(confluenceInput.orderBlockOverlap) ? confluenceInput.orderBlockOverlap : DEFAULT_WORKSPACE_SETTINGS.confluences.orderBlockOverlap,
      premiumDiscount: isMode(confluenceInput.premiumDiscount) ? confluenceInput.premiumDiscount : DEFAULT_WORKSPACE_SETTINGS.confluences.premiumDiscount,
      session: isMode(confluenceInput.session) ? confluenceInput.session : DEFAULT_WORKSPACE_SETTINGS.confluences.session,
    },
    smc: {
      sessionFilter: isSessionFilter(smcInput.sessionFilter) ? smcInput.sessionFilter : "any",
    },
  };
}

export function applyWorkspaceProfile(profile: WorkspaceProfile): WorkspaceSettings {
  const base = parseWorkspaceSettings(DEFAULT_WORKSPACE_SETTINGS);
  if (profile === "smc-focus") {
    return {
      ...base,
      profile,
      display: {
        ...base.display,
        showSummaryMetrics: true,
        showStructureMarkers: true,
        showSwingLabels: true,
        showSwingLevels: true,
        showLiquidityLevels: true,
        showEquilibrium: true,
        showFvgZones: true,
        showOrderBlockZones: true,
        showStructurePanel: true,
        showConfluenceTrace: true,
        showAuditHistory: true,
      },
      confluences: { orderBlockOverlap: "supporting", premiumDiscount: "supporting", session: "observe" },
    };
  }
  if (profile === "quant-focus") {
    return {
      ...base,
      profile,
      display: {
        ...base.display,
        showSummaryMetrics: true,
        showMssMarkers: false,
        showSweepMarkers: false,
        showRetestMarkers: false,
        showStructureMarkers: false,
        showSwingLabels: false,
        showSwingLevels: false,
        showLiquidityLevels: false,
        showEquilibrium: false,
        showFvgZones: false,
        showOrderBlockZones: false,
        showStructurePanel: false,
        showQuantPanel: true,
        showIntermarketPanel: true,
      },
      confluences: { orderBlockOverlap: "observe", premiumDiscount: "observe", session: "observe" },
    };
  }
  if (profile === "full-analysis") {
    return {
      ...base,
      profile,
      display: Object.fromEntries(DISPLAY_KEYS.map((key) => [key, true])) as WorkspaceDisplaySettings,
    };
  }
  if (profile === "custom") return { ...base, profile };
  return base;
}

export function toSmcOverrides(settings: WorkspaceSettings) {
  return {
    orderBlockMode: settings.confluences.orderBlockOverlap,
    premiumDiscountMode: settings.confluences.premiumDiscount,
    sessionMode: settings.confluences.session,
    sessionFilter: settings.smc.sessionFilter,
  };
}
