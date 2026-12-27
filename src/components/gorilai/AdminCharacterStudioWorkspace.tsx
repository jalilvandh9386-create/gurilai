"use client";

import { HttpAIProvider } from "@gurilai/character-ai";
import { useGurilaiCharacter } from "@gurilai/character-react";
import type {
  ModelPricingConfig,
  StudioTabId,
  TaskCostSummary,
  TokenPricingSettings,
} from "@gurilai/shared-types";
import {
  BookmarkPlus,
  Coins,
  Film,
  FolderOpen,
  Glasses,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  Package,
  RotateCcw,
  Search,
  Shirt,
  Sparkles,
  User,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CharacterViewport } from "@/components/studio/CharacterViewport";
import { TokenPricingModal } from "@/components/studio/TokenPricingModal";
import { AccessoriesWorkspace } from "@/components/studio/tabs/AccessoriesWorkspace";
import { AllWorkspace } from "@/components/studio/tabs/AllWorkspace";
import { AnimationMotionWorkspace } from "@/components/studio/tabs/AnimationMotionWorkspace";
import { BackgroundWorkspace } from "@/components/studio/tabs/BackgroundWorkspace";
import { CharacterPreviewWorkspace } from "@/components/studio/tabs/CharacterPreviewWorkspace";
import { ClothingWorkspace } from "@/components/studio/tabs/ClothingWorkspace";
import { ManifestInspectorWorkspace } from "@/components/studio/tabs/ManifestInspectorWorkspace";
import { ObjectsWorkspace } from "@/components/studio/tabs/ObjectsWorkspace";
import { useStudioState } from "@/components/studio/useStudioState";
import {
  calculateAssetCostUsd,
  formatCostUsd,
  resolveModelDefaultRates,
} from "@/components/studio/usageMetrics";
import type {
  CharacterCategory,
  UnifiedCharacterRecord,
  UnifiedCharacterSummary,
} from "@/lib/gorilai/characters/types";
import { buildStudioSnapshotFromRole } from "@/lib/gorilai/characters/engineAdapter";
import { useRoles } from "@/lib/gorilai/roles/store";
import { AppHeader } from "./AppHeader";
import { OceanLink } from "./OceanWaveTransition";
import { StudioCharacterLibraryModal } from "./StudioCharacterLibraryModal";

interface TabConfig {
  id: StudioTabId;
  label: string;
  icon: typeof Shirt;
  badge?: number;
}

export function AdminCharacterStudioWorkspace({
  requestedRoleId,
}: {
  requestedRoleId?: string;
}) {
  const { roles, linkCharacterToRole } = useRoles();
  const [selectedRoleId, setSelectedRoleId] = useState<string>(
    () => requestedRoleId || roles[0]?.id || "",
  );
  const [activeCharacterId, setActiveCharacterId] = useState<string | undefined>(undefined);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [providerName, setProviderName] = useState("none");
  const [configuredModels, setConfiguredModels] = useState({
    textModel: "gemini-3.5-flash-lite",
    imageModel: "live-pixel-rig-synthesizer",
  });
  const [usageHistory, setUsageHistory] = useState<TaskCostSummary[]>([]);
  const [pricingConfig, setPricingConfig] = useState<ModelPricingConfig | undefined>(undefined);
  const [isPricingModalOpen, setIsPricingModalOpen] = useState(false);
  const [libraryState, setLibraryState] = useState<{ open: boolean; mode: "save" | "library" }>({
    open: false,
    mode: "save",
  });
  const [savedCount, setSavedCount] = useState(0);
  const [linkBanner, setLinkBanner] = useState<string | null>(null);

  // Admin auth gate state (server-verified scrypt passcode or first-run setup claim)
  const [authLoading, setAuthLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const character = useGurilaiCharacter({
    characterId: "gurilai-admin-studio",
    role: "default",
    appearance: { expression: "happy" },
    showScene: true,
    syncTelemetry: true,
  });

  const aiProvider = useMemo(() => new HttpAIProvider("/api/ai"), []);

  const {
    activeTab,
    setActiveTab,
    assets,
    motionHistory,
    addMotionRecord,
    replaceMotionHistory,
    replaceAllAssets,
    tokenPricing,
    setTokenPricing,
    selectedModel,
    setSelectedModel,
    initDefaultModelIfUnset,
    selectedAssetId,
    setSelectedAssetId,
    isProcessing,
    errorMessage,
    statusMessage,
    addOrUpdateAsset,
    removeAsset,
    approveAsset,
    approveAssetsBatch,
    rejectAsset,
    regenerateIndividualAsset,
  } = useStudioState(character, aiProvider);

  const activeTextModel = selectedModel || configuredModels.textModel;
  const modelDefaultRates = useMemo(
    () => resolveModelDefaultRates(activeTextModel, pricingConfig),
    [activeTextModel, pricingConfig],
  );

  // Check admin auth status
  useEffect(() => {
    void fetch("/api/admin/auth", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        setIsAdmin(Boolean(data.isAdmin));
        setNeedsSetup(Boolean(data.needsSetup));
      })
      .catch(() => {})
      .finally(() => setAuthLoading(false));
  }, []);

  // Load AI health, usage, and character count
  const refreshUsageHistory = useCallback(async () => {
    try {
      const r = await fetch("/api/usage");
      if (!r.ok) return;
      const data = await r.json();
      if (Array.isArray(data.tasks)) setUsageHistory(data.tasks);
    } catch {}
  }, []);

  useEffect(() => {
    void fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        setAiConfigured(Boolean(data.aiConfigured));
        if (data.provider) setProviderName(String(data.provider));
        if (data.textModel && data.imageModel) {
          setConfiguredModels({ textModel: data.textModel, imageModel: data.imageModel });
          initDefaultModelIfUnset(String(data.textModel));
        }
        if (data.pricingConfig) {
          setPricingConfig(data.pricingConfig as ModelPricingConfig);
        }
      })
      .catch(() => {});

    const timer = window.setTimeout(() => {
      void refreshUsageHistory();
    }, 0);
    void fetch("/api/characters", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.characters)) setSavedCount(d.characters.length);
      })
      .catch(() => {});
    return () => window.clearTimeout(timer);
  }, [initDefaultModelIfUnset, refreshUsageHistory]);

  // Load selected predefined agent's linked character directly (NEVER regenerate)
  const loadRoleCharacterIntoStudio = useCallback(
    async (roleId: string) => {
      setSelectedRoleId(roleId);
      setLinkBanner(null);
      const role = roles.find((r) => r.id === roleId);
      if (!role) return;

      if (role.linkedCharacterId) {
        try {
          const res = await fetch(`/api/characters/${encodeURIComponent(role.linkedCharacterId)}`, {
            cache: "no-store",
            headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
          });
          if (res.ok) {
            const data = await res.json();
            if (data.character) {
              const rec = data.character as UnifiedCharacterRecord;
              setActiveCharacterId(rec.id);
              replaceAllAssets(rec.assets ?? []);
              replaceMotionHistory((rec.motionHistory as never) ?? []);
              character.restoreCharacterSnapshot(rec.character);
              setLinkBanner(`Loaded saved v${rec.version} character linked to "${role.name}".`);
              return;
            }
          }
        } catch {
          // Fall through to baseline snapshot from role
        }
      }

      // Baseline rig from RoleConfig without overwriting role intelligence
      setActiveCharacterId(undefined);
      replaceAllAssets([]);
      replaceMotionHistory([]);
      character.restoreCharacterSnapshot(buildStudioSnapshotFromRole(role));
      setLinkBanner(`Loaded baseline gorilla rig for "${role.name}". Customize and click Save & Link.`);
    },
    [roles, adminToken, character, replaceAllAssets, replaceMotionHistory],
  );

  // Sync initial role on mount
  useEffect(() => {
    const targetId = requestedRoleId || roles[0]?.id;
    if (!targetId) return;
    const timer = window.setTimeout(() => {
      void loadRoleCharacterIntoStudio(targetId);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedRoleId]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const action = needsSetup ? "setup" : "login";
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, passcode: passcodeInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Authentication failed.");
      setIsAdmin(true);
      setNeedsSetup(false);
      setAdminToken(data.token || null);
      setPasscodeInput("");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed.");
    }
  };

  const handleUpdatePricing = useCallback(
    (next: TokenPricingSettings) => {
      setTokenPricing(next);
      void fetch("/api/usage/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      }).catch(() => {});
    },
    [setTokenPricing],
  );

  const handleBuildSavePayload = useCallback(
    (name: string, linkedRoleId?: string, category?: CharacterCategory) => {
      const snap = character.core.getState();
      const thumbnailDataUrl = character.captureSnapshotDataUrl() ?? undefined;
      return {
        name,
        category: category ?? "admin",
        linkedRoleId,
        thumbnailDataUrl,
        character: {
          characterId: snap.identity.id,
          role: snap.role,
          outfit: snap.outfit,
          accessories: snap.accessories,
          objects: snap.objects,
          scene: snap.scene,
          expression: snap.expression,
          facialParams: snap.facialParams,
          activeMotionPlan: snap.activeMotionPlan,
          activeActionLabel: snap.activeActionLabel,
          isPlaying: snap.isPlaying,
          isPaused: snap.isPaused,
        },
        assets,
        motionHistory,
      };
    },
    [character, assets, motionHistory],
  );

  const handleQuickSaveAndLink = async () => {
    const role = roles.find((r) => r.id === selectedRoleId);
    if (!role) return;
    setLinkBanner(null);
    const payload = handleBuildSavePayload(`${role.name} Gorilla`, role.id, "admin");
    try {
      const res = await fetch("/api/characters", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
        },
        body: JSON.stringify({
          ...payload,
          ...(activeCharacterId && activeCharacterId !== "base-gorilla"
            ? { id: activeCharacterId }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save character.");
      const saved = data.character as UnifiedCharacterSummary;
      setActiveCharacterId(saved.id);
      linkCharacterToRole(role.id, saved.id, "admin");
      setLinkBanner(
        `Saved v${saved.version} and linked to "${role.name}" — system prompt & personality preserved.`,
      );
      setSavedCount((c) => c + 1);
    } catch (err) {
      setLinkBanner(err instanceof Error ? err.message : "Failed to save.");
    }
  };

  const handleLoadRecord = useCallback(
    (record: UnifiedCharacterRecord) => {
      setActiveCharacterId(record.id);
      replaceAllAssets(record.assets ?? []);
      replaceMotionHistory((record.motionHistory as never) ?? []);
      character.restoreCharacterSnapshot(record.character);
      if (record.linkedRoleId) setSelectedRoleId(record.linkedRoleId);
      setLinkBanner(`Loaded "${record.name}" (v${record.version}).`);
    },
    [character, replaceAllAssets, replaceMotionHistory],
  );

  const handleSavedSuccess = useCallback(
    (summary: UnifiedCharacterSummary) => {
      setActiveCharacterId(summary.id);
      if (summary.linkedRoleId) {
        linkCharacterToRole(summary.linkedRoleId, summary.id, summary.category);
      }
      setLinkBanner(
        `Saved "${summary.name}" (v${summary.version})${summary.linkedRoleId ? " and linked to agent." : "."}`,
      );
    },
    [linkCharacterToRole],
  );

  const studioTabs: TabConfig[] = [
    { id: "all", label: "All", icon: Layers },
    { id: "clothing", label: "Clothing", icon: Shirt, badge: assets.filter((a) => a.category === "clothing").length },
    { id: "objects", label: "Objects", icon: Package, badge: assets.filter((a) => a.category === "object").length },
    { id: "accessories", label: "Accessories", icon: Glasses, badge: assets.filter((a) => a.category === "accessory").length },
    { id: "background", label: "Background", icon: ImageIcon, badge: assets.filter((a) => a.category === "background").length },
    { id: "animation", label: "Animation & Motion", icon: Film },
    { id: "inspector", label: "Manifest Inspector", icon: Search, badge: assets.filter((a) => a.approvalStatus === "pending").length },
    { id: "preview", label: "Character Preview", icon: User },
  ];

  const totalSessionCost = [...assets.map((a) => a.usage), ...motionHistory.map((m) => m.usage)].reduce(
    (acc, u) => acc + (calculateAssetCostUsd(u, tokenPricing) ?? 0),
    0,
  );

  return (
    <div className="relative z-10 min-h-dvh pb-14">
      <AppHeader
        action={
          <OceanLink
            href={selectedRoleId ? `/admin?role=${encodeURIComponent(selectedRoleId)}` : "/admin"}
            className="tg-btn whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-bold glass-soft"
            style={{
              backgroundColor: "var(--g-surface-soft)",
              borderColor: "var(--g-border-strong)",
              color: "var(--g-text)",
            }}
          >
            بازگشت به تنظیمات دستیار
          </OceanLink>
        }
      />

      <main dir="ltr" className="mx-auto max-w-[1520px] px-3 py-4 sm:px-5 lg:px-6 space-y-4">
        {/* Tropical Glass Top Studio Control Strip */}
        <section
          className="glass-panel rounded-3xl border p-4 shadow-xl"
          style={{
            backgroundColor: "var(--g-surface)",
            borderColor: "var(--g-border-strong)",
            boxShadow: "var(--g-shadow)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#35D6C8]" />
                <h1 className="text-lg font-extrabold tracking-tight" style={{ color: "var(--g-text)" }}>
                  Gurilai Character Studio
                </h1>
                <span
                  className="rounded-lg border px-2 py-0.5 text-[10px] font-bold uppercase"
                  style={{ borderColor: "var(--g-border-strong)", color: "var(--g-accent-ink)" }}
                >
                  Admin Engine
                </span>
              </div>
              <p className="mt-0.5 text-xs" style={{ color: "var(--g-text-muted)" }}>
                46-bone GorillaRig · PixiJS v8 · Provider:{" "}
                <strong className="uppercase">{providerName}</strong> (
                {aiConfigured ? "AI Connected" : "Missing API Key — set GEMINI_API_KEY or OPENAI_API_KEY"})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void refreshUsageHistory();
                  setIsPricingModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold glass-soft"
                style={{
                  backgroundColor: "var(--g-surface-soft)",
                  borderColor: "var(--g-border)",
                  color: "var(--g-text)",
                }}
              >
                <Coins className="h-3.5 w-3.5 text-amber-500" />
                <span>Tokens ({formatCostUsd(totalSessionCost)})</span>
              </button>

              <button
                type="button"
                onClick={() => setLibraryState({ open: true, mode: "library" })}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold glass-soft"
                style={{
                  backgroundColor: "var(--g-surface-soft)",
                  borderColor: "var(--g-border)",
                  color: "var(--g-text)",
                }}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Library ({savedCount})</span>
              </button>

              <button
                type="button"
                onClick={() => setLibraryState({ open: true, mode: "save" })}
                disabled={!isAdmin}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                style={{
                  backgroundColor: "var(--g-accent-soft)",
                  borderColor: "var(--g-border-strong)",
                  color: "var(--g-accent-ink)",
                }}
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Save As...</span>
              </button>

              <button
                type="button"
                onClick={() => character.reset()}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: "var(--g-surface-soft)",
                  borderColor: "var(--g-border)",
                  color: "var(--g-text)",
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Rig</span>
              </button>
            </div>
          </div>

          {/* Predefined Agent Linking Bar */}
          <div
            className="mt-3 flex flex-wrap items-center gap-2.5 rounded-2xl border p-3"
            style={{ backgroundColor: "var(--g-surface-soft)", borderColor: "var(--g-border)" }}
          >
            <Link2 className="h-4 w-4 shrink-0" style={{ color: "var(--g-accent-ink)" }} />
            <span className="text-xs font-bold" style={{ color: "var(--g-text-secondary)" }}>
              Predefined Agent:
            </span>
            <select
              value={selectedRoleId}
              onChange={(e) => void loadRoleCharacterIntoStudio(e.target.value)}
              className="rounded-xl border px-3 py-1.5 text-xs font-bold outline-none"
              style={{
                backgroundColor: "var(--g-select-bg)",
                borderColor: "var(--g-border-strong)",
                color: "var(--g-text)",
              }}
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.profession}){r.linkedCharacterId ? " · Linked" : ""}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void handleQuickSaveAndLink()}
              disabled={!isAdmin || !selectedRoleId}
              className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition disabled:opacity-50"
              style={{ backgroundColor: "var(--g-cta-bg)", color: "var(--g-cta-text)" }}
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>Save &amp; Link to Agent</span>
            </button>

            {linkBanner && (
              <span className="text-xs font-semibold" style={{ color: "var(--g-accent-ink)" }}>
                {linkBanner}
              </span>
            )}
          </div>
        </section>

        {/* Admin Auth Gate (Inline first-run claim or sign-in when unauthenticated) */}
        {!authLoading && !isAdmin && (
          <section
            className="glass-panel rounded-3xl border p-5"
            style={{
              backgroundColor: "var(--g-surface-strong)",
              borderColor: "var(--g-border-strong)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Lock className="mt-0.5 h-5 w-5" style={{ color: "var(--g-accent-ink)" }} />
                <div>
                  <h2 className="text-sm font-extrabold">
                    {needsSetup
                      ? "First-Run Admin Setup: Claim Studio Passcode"
                      : "Admin Sign-In Required to Save & Link Characters"}
                  </h2>
                  <p className="text-xs" style={{ color: "var(--g-text-muted)" }}>
                    {needsSetup
                      ? "Set an admin passcode to protect predefined agent characters (or set ADMIN_PASSCODE in server secrets)."
                      : "You can preview and experiment freely; sign in to save and link characters to predefined agents."}
                  </p>
                </div>
              </div>

              <form onSubmit={handleAuthSubmit} className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder={needsSetup ? "Choose passcode (min 4 chars)" : "Enter admin passcode"}
                  className="rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{
                    backgroundColor: "var(--g-input-bg)",
                    borderColor: "var(--g-border-strong)",
                    color: "var(--g-text)",
                  }}
                />
                <button
                  type="submit"
                  className="rounded-xl px-4 py-2 text-xs font-bold"
                  style={{ backgroundColor: "var(--g-cta-bg)", color: "var(--g-cta-text)" }}
                >
                  {needsSetup ? "Claim Admin Access" : "Sign In"}
                </button>
              </form>
            </div>
            {authError && (
              <p className="mt-2 text-xs font-semibold text-rose-400">{authError}</p>
            )}
          </section>
        )}

        {/* Workspace Tab Navigation */}
        <div
          className="glass-soft flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-2"
          style={{ backgroundColor: "var(--g-surface)", borderColor: "var(--g-border)" }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {studioTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition"
                  style={{
                    backgroundColor: isActive ? "var(--g-cta-bg)" : "var(--g-surface-soft)",
                    color: isActive ? "var(--g-cta-text)" : "var(--g-text-secondary)",
                    borderColor: isActive ? "var(--g-cta-bg)" : "var(--g-border)",
                  }}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  {typeof tab.badge === "number" && tab.badge > 0 && (
                    <span className="rounded-full bg-black/20 px-1.5 text-[10px] font-bold">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {statusMessage && (
            <div
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold"
              style={{
                backgroundColor: "var(--g-accent-soft)",
                borderColor: "var(--g-border-strong)",
                color: "var(--g-accent-ink)",
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>

        {errorMessage && (
          <div
            className="rounded-2xl border px-4 py-2.5 text-xs font-semibold"
            style={{
              backgroundColor: "var(--g-danger-bg)",
              borderColor: "var(--g-danger-border)",
              color: "var(--g-danger-text)",
            }}
          >
            {errorMessage}
          </div>
        )}

        {/* Active Studio Grid */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          {activeTab === "preview" ? (
            <div className="studio-tropical-shell lg:col-span-12 rounded-3xl border p-4 glass-panel"
              style={{ backgroundColor: "var(--g-surface)", borderColor: "var(--g-border)" }}
            >
              <CharacterPreviewWorkspace
                character={character}
                assets={assets}
                motionHistory={motionHistory}
                pricing={tokenPricing}
                selectedModel={selectedModel}
                defaultServerModel={configuredModels.textModel}
                onSelectModel={setSelectedModel}
                onNavigateTab={setActiveTab}
                onSelectForInspection={(id) => {
                  setSelectedAssetId(id);
                  setActiveTab("inspector");
                }}
              />
            </div>
          ) : (
            <>
              <div
                className="studio-tropical-shell glass-panel lg:col-span-7 rounded-3xl border p-4 sm:p-5 min-h-[600px]"
                style={{
                  backgroundColor: "rgba(9, 25, 38, 0.78)",
                  borderColor: "var(--g-border-strong)",
                  boxShadow: "var(--g-shadow)",
                }}
              >
                {activeTab === "all" && (
                  <AllWorkspace
                    character={character}
                    aiProvider={aiProvider}
                    assets={assets}
                    pricing={tokenPricing}
                    selectedModel={selectedModel}
                    defaultServerModel={configuredModels.textModel}
                    onSelectModel={setSelectedModel}
                    onAddOrUpdateAsset={addOrUpdateAsset}
                    onApproveAssetsBatch={approveAssetsBatch}
                    onAddMotionRecord={addMotionRecord}
                    onNavigateTab={setActiveTab}
                  />
                )}
                {activeTab === "clothing" && (
                  <ClothingWorkspace
                    character={character}
                    aiProvider={aiProvider}
                    assets={assets}
                    pricing={tokenPricing}
                    selectedModel={selectedModel}
                    defaultServerModel={configuredModels.textModel}
                    onSelectModel={setSelectedModel}
                    onAddOrUpdateAsset={addOrUpdateAsset}
                    onRemoveAsset={removeAsset}
                    onApproveAsset={approveAsset}
                    onRejectAsset={rejectAsset}
                    onRegenerateAsset={regenerateIndividualAsset}
                    onSelectForInspection={(id) => {
                      setSelectedAssetId(id);
                      setActiveTab("inspector");
                    }}
                  />
                )}
                {activeTab === "objects" && (
                  <ObjectsWorkspace
                    character={character}
                    aiProvider={aiProvider}
                    assets={assets}
                    pricing={tokenPricing}
                    selectedModel={selectedModel}
                    defaultServerModel={configuredModels.textModel}
                    onSelectModel={setSelectedModel}
                    onAddOrUpdateAsset={addOrUpdateAsset}
                    onRemoveAsset={removeAsset}
                    onApproveAsset={approveAsset}
                    onApproveAssetsBatch={approveAssetsBatch}
                    isBatchProcessing={isProcessing}
                    onRejectAsset={rejectAsset}
                    onRegenerateAsset={regenerateIndividualAsset}
                    onSelectForInspection={(id) => {
                      setSelectedAssetId(id);
                      setActiveTab("inspector");
                    }}
                  />
                )}
                {activeTab === "accessories" && (
                  <AccessoriesWorkspace
                    character={character}
                    aiProvider={aiProvider}
                    assets={assets}
                    pricing={tokenPricing}
                    selectedModel={selectedModel}
                    defaultServerModel={configuredModels.textModel}
                    onSelectModel={setSelectedModel}
                    onAddOrUpdateAsset={addOrUpdateAsset}
                    onRemoveAsset={removeAsset}
                    onApproveAsset={approveAsset}
                    onApproveAssetsBatch={approveAssetsBatch}
                    isBatchProcessing={isProcessing}
                    onRejectAsset={rejectAsset}
                    onRegenerateAsset={regenerateIndividualAsset}
                    onSelectForInspection={(id) => {
                      setSelectedAssetId(id);
                      setActiveTab("inspector");
                    }}
                  />
                )}
                {activeTab === "background" && (
                  <BackgroundWorkspace
                    character={character}
                    aiProvider={aiProvider}
                    assets={assets}
                    pricing={tokenPricing}
                    selectedModel={selectedModel}
                    defaultServerModel={configuredModels.textModel}
                    onSelectModel={setSelectedModel}
                    onAddOrUpdateAsset={addOrUpdateAsset}
                    onRemoveAsset={removeAsset}
                    onApproveAsset={approveAsset}
                    onRejectAsset={rejectAsset}
                    onRegenerateAsset={regenerateIndividualAsset}
                    onSelectForInspection={(id) => {
                      setSelectedAssetId(id);
                      setActiveTab("inspector");
                    }}
                  />
                )}
                {activeTab === "animation" && (
                  <AnimationMotionWorkspace
                    character={character}
                    aiProvider={aiProvider}
                    assets={assets}
                    pricing={tokenPricing}
                    selectedModel={selectedModel}
                    defaultServerModel={configuredModels.textModel}
                    onSelectModel={setSelectedModel}
                    motionHistory={motionHistory}
                    onAddMotionRecord={addMotionRecord}
                    onNavigateTab={setActiveTab}
                  />
                )}
                {activeTab === "inspector" && (
                  <ManifestInspectorWorkspace
                    assets={assets}
                    selectedAssetId={selectedAssetId}
                    pricing={tokenPricing}
                    selectedModel={selectedModel}
                    defaultServerModel={configuredModels.textModel}
                    onSelectModel={setSelectedModel}
                    isProcessing={isProcessing}
                    onSelectAsset={setSelectedAssetId}
                    onUpdateAsset={addOrUpdateAsset}
                    onApproveAsset={approveAsset}
                    onApproveAssetsBatch={approveAssetsBatch}
                    onRejectAsset={rejectAsset}
                    onRegenerateAsset={regenerateIndividualAsset}
                    onDeleteAsset={removeAsset}
                  />
                )}
              </div>

              <div
                className="studio-tropical-shell glass-panel lg:col-span-5 rounded-3xl border p-3.5"
                style={{
                  backgroundColor: "rgba(9, 25, 38, 0.72)",
                  borderColor: "var(--g-border-strong)",
                  boxShadow: "var(--g-shadow)",
                }}
              >
                <CharacterViewport character={character} />
              </div>
            </>
          )}
        </div>
      </main>

      <TokenPricingModal
        isOpen={isPricingModalOpen}
        onClose={() => setIsPricingModalOpen(false)}
        pricing={tokenPricing}
        modelDefaultRates={modelDefaultRates}
        activeTextModel={activeTextModel}
        onUpdatePricing={handleUpdatePricing}
        assets={assets}
        motionHistory={motionHistory}
        usageHistory={usageHistory}
        onClearHistory={() => {
          void fetch("/api/usage", { method: "DELETE" }).then(() => setUsageHistory([]));
        }}
      />

      <StudioCharacterLibraryModal
        open={libraryState.open}
        mode={libraryState.mode}
        onClose={() => setLibraryState((prev) => ({ ...prev, open: false }))}
        roles={roles}
        selectedRoleId={selectedRoleId}
        activeCharacterId={activeCharacterId}
        adminToken={adminToken}
        onBuildSavePayload={handleBuildSavePayload}
        onLoadRecord={handleLoadRecord}
        onSavedSuccess={handleSavedSuccess}
      />
    </div>
  );
}
