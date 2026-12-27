"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AccessoryId,
  AnimationId,
  OutfitId,
  Personality,
  Profession,
  RoleConfig,
} from "@/lib/gorilai/types";
import { cloneRole, useRoles } from "@/lib/gorilai/roles/store";
import {
  createRoleDraft,
  getProfessionMeta,
  PRESET_ROLES,
  PROFESSION_LIST,
} from "@/lib/gorilai/roles/presets";
import {
  ANIMATION_LIST,
  animationDurationLabel,
} from "@/lib/gorilai/animation/registry";
import { animationHoldMs } from "@/lib/gorilai/chat/emotion";
import {
  buildPersonalityDirectives,
  PERSONALITY_TRAITS,
} from "@/lib/gorilai/chat/personality";
import {
  ACCESSORY_LIST,
  ACCESSORY_META,
} from "@/lib/gorilai/character/accessories";
import { OUTFIT_LIST, OUTFIT_META } from "@/lib/gorilai/character/outfits";
import { playDanceCelebrationSound } from "@/lib/gorilai/audio/soundEngine";
import { AppHeader } from "./AppHeader";
import { GorillaStage, type GorillaHandle } from "./GorillaStage";
import { OceanLink, useOceanWave } from "./OceanWaveTransition";
import {
  AgentRoomIcon,
  ChatTabIcon,
  CustomizeToolsIcon,
  FloatingHeartsOverlay,
  HeartKissIcon,
  LiveWaveform,
  TRAIT_VISUALS,
  TelegramReactionButton,
  TraitIcon,
  WaveHandIcon,
} from "./AnimatedIcons";
import { UserCharacterCreatorModal } from "./UserCharacterCreatorModal";

export function AdminWorkspace({
  requestedRoleId,
}: {
  requestedRoleId?: string;
}) {
  const { navigateWithWave } = useOceanWave();
  const {
    roles,
    activeRole,
    upsertRole,
    saveAndActivateRole,
    linkCharacterToRole,
    deleteRole,
    resetPresets,
  } = useRoles();

  const initialTarget = useMemo(() => {
    if (requestedRoleId) {
      const found = roles.find((role) => role.id === requestedRoleId);
      if (found) return found;
    }
    return activeRole;
  }, [requestedRoleId, roles, activeRole]);

  const [selectedId, setSelectedId] = useState<string>(() => initialTarget.id);
  const [editedDraft, setEditedDraft] = useState<RoleConfig | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [professionFilter, setProfessionFilter] = useState<string>("all");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [previewStatus, setPreviewStatus] = useState("آماده");
  const [previewAnimId, setPreviewAnimId] = useState<AnimationId>("idle");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [topPreviewHidden, setTopPreviewHidden] = useState(false);
  const [userCreatorOpen, setUserCreatorOpen] = useState(false);

  const previewRef = useRef<GorillaHandle>(null);
  const mobilePreviewRef = useRef<GorillaHandle>(null);
  const floatingMobilePreviewRef = useRef<GorillaHandle>(null);
  const topPreviewRef = useRef<HTMLDivElement>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, []);

  useEffect(() => {
    const target = topPreviewRef.current;
    if (!target) return;

    const syncVisibility = () => {
      const rect = target.getBoundingClientRect();
      // When the top preview banner scrolls under/above the header, show the fixed bar
      setTopPreviewHidden(rect.bottom <= 68);
    };

    syncVisibility();

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          setTopPreviewHidden(!entry.isIntersecting || entry.boundingClientRect.bottom <= 68);
        },
        { threshold: 0.05, rootMargin: "-56px 0px 0px 0px" },
      );
      observer.observe(target);
    }

    window.addEventListener("scroll", syncVisibility, { passive: true });
    window.addEventListener("resize", syncVisibility, { passive: true });

    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", syncVisibility);
      window.removeEventListener("resize", syncVisibility);
    };
  }, []);

  const selectedSource = useMemo(() => {
    return (
      roles.find((role) => role.id === selectedId) ??
      roles.find((role) => role.id === requestedRoleId) ??
      activeRole
    );
  }, [roles, selectedId, requestedRoleId, activeRole]);

  const draft = editedDraft ?? selectedSource;
  const profession = getProfessionMeta(draft.profession);
  const isDirty = editedDraft !== null;

  const filteredRoles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roles.filter((role) => {
      if (professionFilter !== "all" && role.profession !== professionFilter) {
        return false;
      }
      if (!q) return true;
      const meta = getProfessionMeta(role.profession);
      return (
        role.name.toLowerCase().includes(q) ||
        role.tagline.toLowerCase().includes(q) ||
        meta.label.toLowerCase().includes(q)
      );
    });
  }, [roles, searchQuery, professionFilter]);

  function mutateDraft(updater: (current: RoleConfig) => RoleConfig) {
    setEditedDraft((prev) => updater(cloneRole(prev ?? selectedSource)));
    setSaved(null);
    setConfirmDelete(false);
  }

  function setField<K extends keyof RoleConfig>(key: K, value: RoleConfig[K]) {
    mutateDraft((current) => ({ ...current, [key]: value }));
  }

  function updateCharacter(patch: Partial<RoleConfig["character"]>) {
    mutateDraft((current) => ({
      ...current,
      character: { ...current.character, ...patch },
    }));
  }

  function setPersonality(key: keyof Personality, value: number) {
    mutateDraft((current) => ({
      ...current,
      character: {
        ...current.character,
        personality: { ...current.character.personality, [key]: value },
      },
    }));
  }

  function resetPersonalityToProfession() {
    const defaults = getProfessionMeta(draft.profession).defaultPersonality;
    updateCharacter({ personality: { ...defaults } });
  }

  function selectRole(role: RoleConfig) {
    setSelectedId(role.id);
    setEditedDraft(null);
    setError(null);
    setSaved(null);
    setConfirmDelete(false);
    setPreviewStatus("آماده");
    setPreviewAnimId("idle");
  }

  function handleNewRole() {
    const fresh = createRoleDraft();
    setSelectedId(fresh.id);
    setEditedDraft(fresh);
    setError(null);
    setSaved(null);
    setConfirmDelete(false);
    setPreviewStatus("دستیار جدید");
    setPreviewAnimId("waving");
  }

  function handleProfessionChange(next: Profession) {
    const meta = getProfessionMeta(next);
    mutateDraft((current) => ({
      ...current,
      profession: next,
      systemPrompt: meta.defaultPrompt,
      greeting: meta.defaultGreeting,
      tagline: meta.defaultTagline,
      character: {
        ...current.character,
        outfit: meta.defaultOutfit,
        accessories: [...meta.defaultAccessories],
        personality: { ...meta.defaultPersonality },
      },
    }));
    setError(null);
  }

  function toggleAccessory(id: AccessoryId) {
    mutateDraft((current) => {
      const exists = current.character.accessories.includes(id);
      return {
        ...current,
        character: {
          ...current.character,
          accessories: exists
            ? current.character.accessories.filter((item) => item !== id)
            : [...current.character.accessories, id],
        },
      };
    });
  }

  function toggleAnimation(id: AnimationId) {
    mutateDraft((current) => {
      const exists = current.animations.includes(id);
      const next = exists
        ? current.animations.filter((item) => item !== id)
        : [...current.animations, id];
      if (next.length === 0) return current;
      return { ...current, animations: next };
    });
  }

  function setAllAnimations(mode: "all" | "reactions") {
    mutateDraft((current) => ({
      ...current,
      animations:
        mode === "all"
          ? ANIMATION_LIST.map((animation) => animation.id)
          : [
              "idle",
              "listening",
              "thinking",
              "happy",
              "sad",
              "surprised",
              "kiss_heart",
            ],
    }));
  }

  function validate(): RoleConfig | null {
    if (!draft.name.trim()) {
      setError("نام دستیار را وارد کن.");
      return null;
    }
    if (draft.systemPrompt.trim().length < 10) {
      setError("دستور سیستم باید حداقل ۱۰ کاراکتر باشد.");
      return null;
    }
    if (draft.animations.length === 0) {
      setError("حداقل یک انیمیشن مجاز انتخاب کن.");
      return null;
    }
    setError(null);
    return {
      ...cloneRole(draft),
      name: draft.name.trim().slice(0, 80),
      systemPrompt: draft.systemPrompt.trim(),
      greeting: draft.greeting.trim() || profession.defaultGreeting,
      tagline: draft.tagline.trim(),
    };
  }

  function handleSave(): RoleConfig | null {
    const next = validate();
    if (!next) return null;
    const stored = upsertRole(next);
    setSelectedId(stored.id);
    setEditedDraft(null);
    setSaved("تغییرات ذخیره شد ✓");
    setPreviewStatus("ذخیره شد");
    setPreviewAnimId("happy");
    previewRef.current?.play("happy", { force: true });
    mobilePreviewRef.current?.play("happy", { force: true });
    floatingMobilePreviewRef.current?.play("happy", { force: true });
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      setPreviewStatus("آماده");
      setPreviewAnimId("idle");
    }, 1600);
    return stored;
  }

  function handleUseInChat() {
    const next = validate();
    if (!next) return;
    const activated = saveAndActivateRole(next);
    setEditedDraft(null);
    navigateWithWave(`/?role=${encodeURIComponent(activated.id)}`);
  }

  function handleDeleteConfirmed() {
    if (roles.length <= 1) return;
    const remaining = roles.filter((role) => role.id !== draft.id);
    deleteRole(draft.id);
    setConfirmDelete(false);
    setEditedDraft(null);
    if (remaining[0]) {
      setSelectedId(remaining[0].id);
    }
  }

  function handleResetConfirmed() {
    resetPresets();
    setConfirmReset(false);
    setEditedDraft(null);
    if (PRESET_ROLES[0]) {
      setSelectedId(PRESET_ROLES[0].id);
    }
    setSaved("همه نقش‌ها به حالت پیش‌فرض بازنشانی شدند.");
  }

  function playPreview(id: AnimationId) {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (id === "dance") {
      playDanceCelebrationSound();
    }
    previewRef.current?.play(id, { force: true, intensity: 1 });
    mobilePreviewRef.current?.play(id, { force: true, intensity: 1 });
    floatingMobilePreviewRef.current?.play(id, { force: true, intensity: 1 });
    const label =
      ANIMATION_LIST.find((animation) => animation.id === id)?.label ?? "آماده";
    setPreviewStatus(label);
    setPreviewAnimId(id);
    idleTimer.current = setTimeout(() => {
      setPreviewStatus("آماده");
      setPreviewAnimId("idle");
    }, animationHoldMs(id));
  }

  const handlePreviewCelebrate = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    previewRef.current?.play("dance", { force: true, intensity: 1 });
    mobilePreviewRef.current?.play("dance", { force: true, intensity: 1 });
    floatingMobilePreviewRef.current?.play("dance", { force: true, intensity: 1 });
    setPreviewStatus("رقص و شادی 🎉");
    setPreviewAnimId("dance");
    idleTimer.current = setTimeout(() => {
      setPreviewStatus("آماده");
      setPreviewAnimId("idle");
    }, animationHoldMs("dance"));
  }, []);

  const composedPersonalityPreview = useMemo(
    () => buildPersonalityDirectives(draft.character.personality),
    [draft.character.personality],
  );

  const inputStyle = {
    backgroundColor: "var(--g-input-bg)",
    borderColor: "var(--g-border)",
    color: "var(--g-text)",
  };

  return (
    <div className="relative z-10 min-h-dvh pb-24 lg:pb-12">
      <AppHeader
        action={
          <button
            type="button"
            onClick={handleUseInChat}
            className="tg-btn min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition-transform duration-150 active:scale-[0.98] sm:px-4"
            style={{
              backgroundColor: "var(--g-cta-bg)",
              color: "var(--g-cta-text)",
              boxShadow: "0 8px 20px -6px var(--g-cta-glow)",
            }}
          >
            استفاده از دستیار در گفتگو
          </button>
        }
      />

      {/* Sticky Compact Mobile/Tablet Live Outfit Preview — outside backdrop-filter shell so position:fixed never breaks */}
      {topPreviewHidden && (
        <div
          role="region"
          aria-label="پیش‌نمایش ثابت لباس گوریل"
          className="fixed inset-x-2 top-[3.55rem] z-30 flex items-center gap-2.5 rounded-2xl border px-2.5 py-2 shadow-xl sm:inset-x-4 sm:top-[4.05rem] sm:gap-3 lg:hidden"
          style={{
            backgroundColor: "var(--g-mobile-bar-bg)",
            borderColor: "var(--g-border-strong)",
            boxShadow: "0 14px 30px -10px rgba(4, 24, 38, 0.42)",
          }}
        >
          <div
            className="mobile-rich-stage relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border sm:h-24 sm:w-24"
            style={{ borderColor: "var(--g-border-strong)" }}
          >
            <GorillaStage
              ref={floatingMobilePreviewRef}
              role={draft}
              onCelebrate={handlePreviewCelebrate}
              className="h-full w-full drop-shadow-[0_8px_14px_rgba(0,0,0,0.34)]"
            />
            {previewAnimId === "kiss_heart" && <FloatingHeartsOverlay />}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs font-extrabold sm:text-sm">
                {draft.name || "دستیار بدون نام"}
              </p>
              <LiveWaveform active={previewAnimId !== "idle"} />
            </div>

            <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold">
              <span
                className="h-3 w-3 shrink-0 rounded-full border border-black/20"
                style={{
                  backgroundColor:
                    OUTFIT_META[draft.character.outfit]?.swatch ?? "#35D6C8",
                }}
              />
              <span className="truncate" style={{ color: "var(--g-accent-ink)" }}>
                {OUTFIT_META[draft.character.outfit]?.label}
              </span>
              <span style={{ color: "var(--g-text-muted)" }}>·</span>
              <span className="truncate" style={{ color: "var(--g-text-muted)" }}>
                {previewStatus}
              </span>
            </div>

            <p
              className="mt-0.5 truncate text-[10px]"
              style={{ color: "var(--g-text-muted)" }}
            >
              {draft.character.accessories.length > 0
                ? draft.character.accessories
                    .map((id) => ACCESSORY_META[id]?.label)
                    .filter(Boolean)
                    .join(" · ")
                : "بدون اکسسوری · روی گوریل بزن تا برقصد!"}
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <TelegramReactionButton
              active={previewAnimId === "kiss_heart"}
              onClick={() => playPreview("kiss_heart")}
              title="بوس و قلب"
              ariaLabel="پیش‌نمایش بوس و قلب"
              accentBorder
              className="h-8 w-8 rounded-xl"
            >
              <HeartKissIcon className="h-4 w-4" />
            </TelegramReactionButton>
            <button
              type="button"
              onClick={handleUseInChat}
              className="tg-btn whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[10px] font-bold"
              style={{
                backgroundColor: "var(--g-cta-bg)",
                color: "var(--g-cta-text)",
              }}
            >
              استفاده
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1380px] px-2 py-2.5 sm:px-5 sm:py-4">
        <div
          className="rounded-3xl border p-2.5 sm:p-4"
          style={{
            backgroundColor: "rgba(255, 255, 255, 0.06)",
            borderColor: "var(--g-border)",
            boxShadow: "var(--g-shadow)",
          }}
        >
        {/* Top Title + Global Actions */}
        <div
          className="glass-soft mb-4 flex flex-col gap-3.5 rounded-2xl border p-3.5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4 sm:p-5"
          style={{
            backgroundColor: "var(--g-surface)",
            borderColor: "var(--g-border)",
          }}
        >
          <div>
            <h1 className="text-lg font-extrabold tracking-tight sm:text-2xl">
              استودیو و شخصی‌سازی دستیارها
            </h1>
            <p
              className="mt-1 max-w-2xl text-xs leading-6 sm:text-sm"
              style={{ color: "var(--g-text-muted)" }}
            >
              لباس‌های متنوع ({OUTFIT_LIST.length} مدل)، شخصیت درصدی، اکسسوری و
              دستور سیستم را تنظیم کن و مستقیم وارد گفتگو شو.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={handleNewRole}
              className="tg-btn min-h-[42px] whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold"
              style={{
                backgroundColor: "var(--g-cta-bg)",
                color: "var(--g-cta-text)",
              }}
            >
              + دستیار جدید
            </button>

            {confirmReset ? (
              <div
                className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 py-1.5 text-xs"
                style={{
                  borderColor: "var(--g-danger-border)",
                  backgroundColor: "var(--g-danger-bg)",
                }}
              >
                <span>بازنشانی؟</span>
                <button
                  type="button"
                  onClick={handleResetConfirmed}
                  className="font-bold underline"
                >
                  تأیید
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="opacity-75 hover:opacity-100"
                >
                  لغو
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="tg-btn min-h-[42px] whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold"
                style={{
                  borderColor: "var(--g-border)",
                  backgroundColor: "var(--g-surface-muted)",
                  color: "var(--g-text-secondary)",
                }}
              >
                بازنشانی پیش‌فرض‌ها
              </button>
            )}
          </div>
        </div>

        {/* Top Mobile/Tablet Preview Anchor */}

        {/* Large Mobile & Tablet Live Gorilla Preview Banner — rich opaque color, NO blur */}
        <div
          ref={topPreviewRef}
          className="mobile-rich-stage mb-4 flex flex-wrap items-center gap-3 rounded-2xl border p-3 text-white sm:gap-4 sm:p-4 lg:hidden"
          style={{
            borderColor: "var(--g-border-strong)",
          }}
        >
          <div className="relative h-32 w-32 shrink-0 min-[390px]:h-36 min-[390px]:w-36 sm:h-44 sm:w-44">
            <GorillaStage
              ref={mobilePreviewRef}
              role={draft}
              onCelebrate={handlePreviewCelebrate}
              className="h-full w-full drop-shadow-[0_12px_20px_rgba(0,0,0,0.34)]"
            />
            {previewAnimId === "kiss_heart" && <FloatingHeartsOverlay />}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-extrabold text-white min-[390px]:text-base">
                {draft.name || "دستیار بدون نام"}
              </p>
              <LiveWaveform active={previewAnimId !== "idle"} />
            </div>
            <p className="truncate text-xs text-cyan-100/90">
              {profession.label} · {OUTFIT_META[draft.character.outfit]?.label} ·{" "}
              {previewStatus}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <TelegramReactionButton
                active={previewAnimId === "kiss_heart"}
                onClick={() => playPreview("kiss_heart")}
                title="بوس و قلب"
                ariaLabel="پیش‌نمایش بوس و قلب"
                accentBorder
                className="h-9 w-9 rounded-xl"
              >
                <HeartKissIcon className="h-4 w-4" />
              </TelegramReactionButton>
              <TelegramReactionButton
                active={previewAnimId === "waving"}
                onClick={() => playPreview("waving")}
                title="سلام"
                ariaLabel="پیش‌نمایش سلام"
                className="h-9 w-9 rounded-xl"
              >
                <WaveHandIcon
                  active={previewAnimId === "waving"}
                  className="h-4 w-4"
                />
              </TelegramReactionButton>
              <button
                type="button"
                onClick={handleUseInChat}
                className="tg-btn min-h-[38px] whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold"
                style={{
                  backgroundColor: "var(--g-cta-bg)",
                  color: "var(--g-cta-text)",
                }}
              >
                استفاده در گفتگو
              </button>
            </div>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[270px_minmax(0,1fr)_326px]">
          {/* ---------------- Agent Discovery Sidebar ---------------- */}
          <aside
            aria-label="فهرست دستیارها"
            className="glass-soft h-fit rounded-2xl border p-3"
            style={{
              backgroundColor: "var(--g-surface)",
              borderColor: "var(--g-border)",
              boxShadow: "var(--g-shadow)",
            }}
          >
            <div className="mb-2.5 flex items-center justify-between px-1">
              <h2 className="text-xs font-extrabold">
                دستیارها ({roles.length})
              </h2>
              <OceanLink
                href="/"
                className="text-xs font-semibold hover:underline"
                style={{ color: "var(--g-accent-ink)" }}
              >
                صفحه گفتگو
              </OceanLink>
            </div>

            <div className="mb-2.5 space-y-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="جستجوی دستیار..."
                aria-label="جستجوی دستیار"
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-[#35D6C8]/35"
                style={inputStyle}
              />
              <select
                value={professionFilter}
                onChange={(event) => setProfessionFilter(event.target.value)}
                aria-label="فیلتر بر اساس حرفه"
                className="w-full cursor-pointer rounded-xl border px-3 py-2 text-xs font-medium outline-none"
                style={inputStyle}
              >
                <option value="all">همه حرفه‌ها</option>
                {PROFESSION_LIST.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.icon} {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="chat-scroll max-h-[340px] space-y-1.5 overflow-y-auto lg:max-h-[540px]">
              {filteredRoles.length === 0 ? (
                <p
                  className="py-6 text-center text-xs"
                  style={{ color: "var(--g-text-muted)" }}
                >
                  نتیجه‌ای پیدا نشد.
                </p>
              ) : (
                filteredRoles.map((role) => {
                  const selected = draft.id === role.id;
                  const isActiveChat = activeRole.id === role.id;
                  const meta = getProfessionMeta(role.profession);

                  return (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => selectRole(role)}
                      className="flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2.5 text-start transition"
                      style={{
                        borderColor: selected
                          ? "var(--g-border-strong)"
                          : "transparent",
                        backgroundColor: selected
                          ? "var(--g-accent-soft)"
                          : "transparent",
                      }}
                    >
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border text-sm"
                        style={{
                          borderColor: "var(--g-border)",
                          backgroundColor: "var(--g-surface-strong)",
                        }}
                        aria-hidden="true"
                      >
                        {meta.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold">
                          {role.name}
                        </span>
                        <span
                          className="mt-0.5 block truncate text-[11px]"
                          style={{ color: "var(--g-text-muted)" }}
                        >
                          {meta.label}
                          {isActiveChat ? " · فعال در گفتگو" : ""}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* ---------------- Customization Workbench ---------------- */}
          <section aria-label="تنظیمات دستیار" className="space-y-4">
            {/* 1. Identity */}
            <div
              className="glass-soft rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--g-surface)",
                borderColor: "var(--g-border)",
                boxShadow: "var(--g-shadow)",
              }}
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold sm:text-base">
                  ۰۱. هویت دستیار
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setUserCreatorOpen(true)}
                    className="tg-btn inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold"
                    style={{
                      backgroundColor: "var(--g-accent-soft)",
                      borderColor: "var(--g-border-strong)",
                      color: "var(--g-accent-ink)",
                    }}
                  >
                    <span>✨ ساخت گوریل با پرامپت</span>
                  </button>
                  <OceanLink
                    href={`/admin/character-studio?role=${encodeURIComponent(draft.id)}`}
                    className="tg-btn inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold"
                    style={{
                      backgroundColor: "var(--g-cta-bg)",
                      borderColor: "var(--g-cta-bg)",
                      color: "var(--g-cta-text)",
                    }}
                  >
                    <span>🎨 استودیوی کاراکتر (ادمین)</span>
                  </OceanLink>
                </div>
              </div>
              {draft.linkedCharacterId && (
                <div
                  className="mb-3 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--g-accent-soft)",
                    borderColor: "var(--g-border-strong)",
                    color: "var(--g-accent-ink)",
                  }}
                >
                  متصل به کاراکتر استودیو ({draft.characterCategory || "admin"} · {draft.linkedCharacterId}) — تغییرات ظاهر روی پرامپت و هوش دستیار اثر نمی‌گذارد.
                </div>
              )}

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label
                    className="mb-1.5 block text-xs font-semibold"
                    htmlFor="role-name"
                    style={{ color: "var(--g-text-secondary)" }}
                  >
                    نام دستیار
                  </label>
                  <input
                    id="role-name"
                    className="w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#35D6C8]/40"
                    style={inputStyle}
                    value={draft.name}
                    maxLength={80}
                    onChange={(event) => setField("name", event.target.value)}
                    placeholder="مثلاً دستیار پزشکی"
                  />
                </div>

                <div>
                  <label
                    className="mb-1.5 block text-xs font-semibold"
                    htmlFor="role-profession"
                    style={{ color: "var(--g-text-secondary)" }}
                  >
                    حرفه
                  </label>
                  <select
                    id="role-profession"
                    className="w-full cursor-pointer rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#35D6C8]/40"
                    style={inputStyle}
                    value={draft.profession}
                    onChange={(event) =>
                      handleProfessionChange(event.target.value as Profession)
                    }
                  >
                    {PROFESSION_LIST.map((meta) => (
                      <option key={meta.id} value={meta.id}>
                        {meta.icon} {meta.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    className="mb-1.5 block text-xs font-semibold"
                    htmlFor="role-tagline"
                    style={{ color: "var(--g-text-secondary)" }}
                  >
                    شعار کوتاه
                  </label>
                  <input
                    id="role-tagline"
                    className="w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#35D6C8]/40"
                    style={inputStyle}
                    value={draft.tagline}
                    maxLength={140}
                    onChange={(event) => setField("tagline", event.target.value)}
                    placeholder="مثلاً همراه سلامتی تو"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    className="mb-1.5 block text-xs font-semibold"
                    htmlFor="role-greeting"
                    style={{ color: "var(--g-text-secondary)" }}
                  >
                    پیام خوش‌آمد
                  </label>
                  <textarea
                    id="role-greeting"
                    className="min-h-[76px] w-full resize-y rounded-xl border px-3 py-2.5 text-sm leading-6 outline-none focus:ring-2 focus:ring-[#35D6C8]/40"
                    style={inputStyle}
                    value={draft.greeting}
                    maxLength={600}
                    onChange={(event) => setField("greeting", event.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* 2. Personality Sliders (6 percentage traits with animated icons) */}
            <div
              className="glass-soft rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--g-surface)",
                borderColor: "var(--g-border)",
                boxShadow: "var(--g-shadow)",
              }}
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold sm:text-base">
                    ۰۲. تنظیمات شخصیت (درصدهای رفتاری)
                  </h2>
                  <p
                    className="mt-0.5 text-xs"
                    style={{ color: "var(--g-text-muted)" }}
                  >
                    این درصدها مستقیماً لحن پاسخ‌های هوش مصنوعی و شدت واکنش
                    گوریل را تغییر می‌دهند.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetPersonalityToProfession}
                  className="whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition hover:opacity-80"
                  style={{
                    borderColor: "var(--g-border)",
                    backgroundColor: "var(--g-surface-muted)",
                    color: "var(--g-text-secondary)",
                  }}
                >
                  مقادیر پیش‌فرض حرفه
                </button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {PERSONALITY_TRAITS.map((trait) => {
                  const pctValue = Math.round(
                    draft.character.personality[trait.key] * 100,
                  );
                  return (
                    <div
                      key={trait.key}
                      className="border-b pb-3 sm:border-b-0 sm:pb-1"
                      style={{ borderColor: "var(--g-border)" }}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <label
                          className="flex items-center gap-1.5 text-xs font-bold"
                          htmlFor={`personality-${trait.key}`}
                        >
                          <TraitIcon trait={trait.key} className="h-4 w-4" />
                          <span>{trait.label}</span>
                        </label>
                        <span
                          className="text-xs font-extrabold tabular-nums"
                          style={{ color: "var(--g-accent-ink)" }}
                        >
                          {pctValue}%
                        </span>
                      </div>
                      <input
                        id={`personality-${trait.key}`}
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={pctValue}
                        onChange={(event) =>
                          setPersonality(
                            trait.key,
                            Number(event.target.value) / 100,
                          )
                        }
                        className="w-full cursor-pointer"
                      />
                      <p
                        className="mt-1 text-[11px] leading-5"
                        style={{ color: "var(--g-text-muted)" }}
                      >
                        {trait.hint}
                      </p>
                    </div>
                  );
                })}
              </div>

              <details
                className="mt-4 border-t pt-3"
                style={{ borderColor: "var(--g-border)" }}
              >
                <summary
                  className="cursor-pointer text-xs font-semibold"
                  style={{ color: "var(--g-text-secondary)" }}
                >
                  مشاهده اثر دقیق درصدها بر دستور هوش مصنوعی
                </summary>
                <pre
                  className="mt-2.5 whitespace-pre-wrap rounded-xl border p-3 text-[11px] leading-6"
                  style={{
                    borderColor: "var(--g-border)",
                    backgroundColor: "var(--g-surface-muted)",
                    color: "var(--g-text-secondary)",
                  }}
                >
                  {composedPersonalityPreview}
                </pre>
              </details>
            </div>

            {/* 3. System Prompt */}
            <div
              className="glass-soft rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--g-surface)",
                borderColor: "var(--g-border)",
                boxShadow: "var(--g-shadow)",
              }}
            >
              <h2 className="mb-3 text-sm font-extrabold sm:text-base">
                ۰۳. دستور سیستم (System Prompt)
              </h2>
              <label
                className="mb-1.5 block text-xs font-semibold"
                htmlFor="role-prompt"
                style={{ color: "var(--g-text-secondary)" }}
              >
                دستورالعمل پایه دستیار
              </label>
              <textarea
                id="role-prompt"
                className="min-h-[136px] w-full resize-y rounded-xl border px-3 py-2.5 text-sm leading-7 outline-none focus:ring-2 focus:ring-[#35D6C8]/40"
                style={inputStyle}
                value={draft.systemPrompt}
                maxLength={6000}
                onChange={(event) =>
                  setField("systemPrompt", event.target.value)
                }
              />
              <p
                className="mt-2 text-[11px] leading-5"
                style={{ color: "var(--g-text-muted)" }}
              >
                تنظیمات شخصیت بالا بدون جایگزینی دستور سیستم، به شکل خودکار با
                آن ترکیب و به OpenAI ارسال می‌شوند.
              </p>
            </div>

            {/* 4. Appearance (11 Outfits + 8 Accessories) */}
            <div
              className="glass-soft rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--g-surface)",
                borderColor: "var(--g-border)",
                boxShadow: "var(--g-shadow)",
              }}
            >
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold sm:text-base">
                  ۰۴. ظاهر و اکسسوری‌های گوریل
                </h2>
                <span
                  className="text-xs font-semibold tabular-nums"
                  style={{ color: "var(--g-text-muted)" }}
                >
                  {OUTFIT_LIST.length} مدل لباس
                </span>
              </div>

              <p
                className="mb-2 text-xs font-semibold"
                style={{ color: "var(--g-text-secondary)" }}
              >
                پوشش
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {OUTFIT_LIST.map((outfit) => {
                  const selected = draft.character.outfit === outfit.id;
                  return (
                    <button
                      key={outfit.id}
                      type="button"
                      onClick={() =>
                        updateCharacter({ outfit: outfit.id as OutfitId })
                      }
                      className="rounded-xl border p-3 text-start transition-transform duration-150 hover:-translate-y-0.5"
                      style={{
                        borderColor: selected
                          ? "var(--g-border-strong)"
                          : "var(--g-border)",
                        backgroundColor: selected
                          ? "var(--g-accent-soft)"
                          : "var(--g-surface-muted)",
                      }}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="h-4 w-4 shrink-0 rounded-full border border-black/20 shadow-inner"
                          style={{ backgroundColor: outfit.swatch }}
                        />
                        <span className="truncate text-xs font-bold">
                          {outfit.label}
                        </span>
                      </span>
                      <span
                        className="mt-1 block text-[11px] leading-4"
                        style={{ color: "var(--g-text-muted)" }}
                      >
                        {outfit.description}
                      </span>
                    </button>
                  );
                })}
              </div>

              <p
                className="mb-2 mt-5 text-xs font-semibold"
                style={{ color: "var(--g-text-secondary)" }}
              >
                اکسسوری‌ها
              </p>
              <div className="flex flex-wrap gap-2">
                {ACCESSORY_LIST.map((accessory) => {
                  const selected = draft.character.accessories.includes(
                    accessory.id,
                  );
                  return (
                    <button
                      key={accessory.id}
                      type="button"
                      title={accessory.description}
                      onClick={() => toggleAccessory(accessory.id)}
                      className="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition"
                      style={{
                        borderColor: selected
                          ? "var(--g-border-strong)"
                          : "var(--g-border)",
                        backgroundColor: selected
                          ? "var(--g-accent-soft)"
                          : "var(--g-surface-muted)",
                        color: selected
                          ? "var(--g-accent-ink)"
                          : "var(--g-text-secondary)",
                      }}
                    >
                      <span aria-hidden="true">{selected ? "✓" : "+"}</span>
                      {accessory.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 5. Allowed Animations */}
            <div
              className="glass-soft rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--g-surface)",
                borderColor: "var(--g-border)",
                boxShadow: "var(--g-shadow)",
              }}
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold sm:text-base">
                  ۰۵. انیمیشن‌های مجاز واکنش
                </h2>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAllAnimations("all")}
                    className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                    style={{
                      borderColor: "var(--g-border)",
                      backgroundColor: "var(--g-surface-muted)",
                    }}
                  >
                    همه
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllAnimations("reactions")}
                    className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                    style={{
                      borderColor: "var(--g-border)",
                      backgroundColor: "var(--g-surface-muted)",
                    }}
                  >
                    واکنش‌های اصلی
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ANIMATION_LIST.map((animation) => {
                  const selected = draft.animations.includes(animation.id);
                  return (
                    <button
                      key={animation.id}
                      type="button"
                      onClick={() => toggleAnimation(animation.id)}
                      title={animation.description}
                      className="rounded-xl border px-3 py-2 text-start transition"
                      style={{
                        borderColor: selected
                          ? "var(--g-border-strong)"
                          : "var(--g-border)",
                        backgroundColor: selected
                          ? "var(--g-accent-soft)"
                          : "var(--g-surface-muted)",
                        opacity: selected ? 1 : 0.65,
                      }}
                    >
                      <span className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold">
                          {animation.label}
                        </span>
                        <span
                          className="text-xs"
                          style={{ color: "var(--g-accent-ink)" }}
                        >
                          {selected ? "✓" : "○"}
                        </span>
                      </span>
                      <span
                        className="mt-0.5 block text-[11px] tabular-nums"
                        style={{ color: "var(--g-text-muted)" }}
                      >
                        {animationDurationLabel(animation.id)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Mobile/Tablet Animation Preview Tester inside Studio */}
              <details
                className="group mt-4 border-t pt-3 lg:hidden"
                style={{ borderColor: "var(--g-border)" }}
              >
                <summary
                  className="flex cursor-pointer list-none items-center justify-between text-xs font-bold"
                  style={{ color: "var(--g-accent-ink)" }}
                >
                  <span>پیش‌نمایش زنده انیمیشن‌ها ({ANIMATION_LIST.length})</span>
                  <span className="transition group-open:rotate-180">▾</span>
                </summary>
                <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {ANIMATION_LIST.map((animation) => (
                    <button
                      key={animation.id}
                      type="button"
                      onClick={() => playPreview(animation.id)}
                      className="truncate rounded-lg border px-2.5 py-2 text-[11px] font-semibold transition hover:opacity-85"
                      style={{
                        borderColor:
                          previewAnimId === animation.id
                            ? "var(--g-border-strong)"
                            : "var(--g-border)",
                        backgroundColor:
                          previewAnimId === animation.id
                            ? "var(--g-accent-soft)"
                            : "var(--g-surface-muted)",
                        color: "var(--g-text)",
                      }}
                    >
                      {animation.label}
                    </button>
                  ))}
                </div>
              </details>
            </div>

            {/* Action Bar */}
            <div
              className="glass-soft flex flex-col gap-3 rounded-2xl border p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:p-4"
              style={{
                backgroundColor: "var(--g-surface-strong)",
                borderColor: "var(--g-border)",
                boxShadow: "var(--g-shadow)",
              }}
            >
              <button
                type="button"
                onClick={handleUseInChat}
                className="tg-btn flex min-h-[44px] w-full items-center justify-center whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-extrabold sm:w-auto sm:px-5"
                style={{
                  backgroundColor: "var(--g-cta-bg)",
                  color: "var(--g-cta-text)",
                }}
              >
                ذخیره و استفاده در گفتگو
              </button>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                <button
                  type="button"
                  onClick={() => handleSave()}
                  className="tg-btn flex min-h-[42px] w-full items-center justify-center whitespace-nowrap rounded-xl border px-3.5 py-2.5 text-xs font-bold sm:w-auto sm:px-4"
                  style={{
                    borderColor: "var(--g-border-strong)",
                    backgroundColor: "var(--g-surface-soft)",
                    color: "var(--g-text)",
                  }}
                >
                  ذخیره تغییرات
                </button>

                {confirmDelete ? (
                  <div
                    className="col-span-2 flex min-h-[42px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs sm:col-span-1"
                    style={{
                      borderColor: "var(--g-danger-border)",
                      backgroundColor: "var(--g-danger-bg)",
                      color: "var(--g-danger-text)",
                    }}
                  >
                    <span className="truncate">حذف «{draft.name}»؟</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDeleteConfirmed}
                        className="font-extrabold underline"
                      >
                        حذف قطعی
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="opacity-75 hover:opacity-100"
                      >
                        انصراف
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    disabled={roles.length <= 1}
                    className="tg-btn flex min-h-[42px] w-full items-center justify-center whitespace-nowrap rounded-xl border px-3.5 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
                    style={{
                      borderColor: "var(--g-danger-border)",
                      backgroundColor: "var(--g-danger-bg)",
                      color: "var(--g-danger-text)",
                    }}
                  >
                    حذف دستیار
                  </button>
                )}
              </div>

              <div
                className="border-t pt-2.5 text-center text-xs font-semibold sm:ms-auto sm:border-t-0 sm:pt-0 sm:text-start"
                style={{ borderColor: "var(--g-border)" }}
              >
                {error ? (
                  <span style={{ color: "var(--g-danger-text)" }}>{error}</span>
                ) : saved ? (
                  <span style={{ color: "var(--g-accent-ink)" }}>{saved}</span>
                ) : isDirty ? (
                  <span style={{ color: "var(--g-text-muted)" }}>
                    تغییرات ذخیره‌نشده
                  </span>
                ) : (
                  <span style={{ color: "var(--g-text-muted)" }}>
                    ذخیره در مرورگر
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* ---------------- Sticky Desktop Preview ---------------- */}
          <aside className="hidden space-y-3 lg:sticky lg:top-20 lg:block lg:self-start">
            <div
              className="glass-soft rounded-2xl border p-3.5"
              style={{
                backgroundColor: "var(--g-surface)",
                borderColor: "var(--g-border)",
                boxShadow: "var(--g-shadow)",
              }}
            >
              <div
                className="tropical-stage relative overflow-hidden rounded-xl border"
                style={{ borderColor: "var(--g-border)" }}
              >
                <div className="flex items-center justify-between px-3 pt-2.5 text-[11px] font-bold">
                  <span style={{ color: "var(--g-accent-ink)" }}>
                    {previewStatus}
                  </span>
                  <LiveWaveform active={previewAnimId !== "idle"} />
                </div>
                <GorillaStage
                  ref={previewRef}
                  role={draft}
                  onCelebrate={handlePreviewCelebrate}
                  className="relative mx-auto max-w-[250px]"
                />
                {previewAnimId === "kiss_heart" && <FloatingHeartsOverlay />}
              </div>

              <div className="mt-3">
                <h2 className="truncate text-sm font-extrabold">
                  {draft.name || "بدون نام"}
                </h2>
                <p
                  className="mt-0.5 truncate text-xs"
                  style={{ color: "var(--g-text-muted)" }}
                >
                  {profession.label} ·{" "}
                  {OUTFIT_META[draft.character.outfit]?.label}
                </p>
                {draft.character.accessories.length > 0 && (
                  <p
                    className="mt-1 text-xs leading-5"
                    style={{ color: "var(--g-text-muted)" }}
                  >
                    {draft.character.accessories
                      .map((id) => ACCESSORY_META[id]?.label)
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>

              {/* Live Personality Bar Summary */}
              <div
                className="mt-3.5 grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-3"
                style={{ borderColor: "var(--g-border)" }}
              >
                {PERSONALITY_TRAITS.map((trait) => {
                  const value = Math.round(
                    draft.character.personality[trait.key] * 100,
                  );
                  const visual = TRAIT_VISUALS[trait.key];
                  return (
                    <div key={trait.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span
                          className="flex items-center gap-1"
                          style={{ color: "var(--g-text-muted)" }}
                        >
                          <TraitIcon trait={trait.key} className="h-3.5 w-3.5" />
                          <span>{trait.label}</span>
                        </span>
                        <span className="font-bold tabular-nums">{value}%</span>
                      </div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: "var(--g-surface-muted)" }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${value}%`,
                            background: visual.gradient,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <details
                className="group mt-3.5 border-t pt-3"
                style={{ borderColor: "var(--g-border)" }}
              >
                <summary
                  className="flex cursor-pointer list-none items-center justify-between text-xs font-bold"
                  style={{ color: "var(--g-text-secondary)" }}
                >
                  <span>پیش‌نمایش انیمیشن ({ANIMATION_LIST.length})</span>
                  <span className="transition group-open:rotate-180">▾</span>
                </summary>
                <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                  {ANIMATION_LIST.map((animation) => (
                    <button
                      key={animation.id}
                      type="button"
                      onClick={() => playPreview(animation.id)}
                      className="truncate rounded-lg border px-2 py-1.5 text-[11px] font-medium transition hover:opacity-85"
                      style={{
                        borderColor: "var(--g-border)",
                        backgroundColor: "var(--g-surface-muted)",
                        color: "var(--g-text-secondary)",
                      }}
                    >
                      {animation.label}
                    </button>
                  ))}
                </div>
              </details>
            </div>
          </aside>
        </div>
        </div>
      </main>

      {/* Mobile Bottom Dock — crisp opaque without blur when scrolling */}
      <nav
        aria-label="نوار پایین موبایل"
        className="glass-panel mobile-no-blur pb-safe fixed inset-x-0 bottom-0 z-40 border-t px-2 pt-1 md:hidden"
        style={{
          backgroundColor: "var(--g-header-bg)",
          borderColor: "var(--g-border)",
        }}
      >
        <div className="mx-auto grid max-w-md grid-cols-3 gap-1 text-[11px] font-bold">
          <OceanLink
            href="/"
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-2 py-1"
            style={{ color: "var(--g-text-muted)" }}
          >
            <ChatTabIcon className="h-4 w-4" />
            <span>گفتگو</span>
          </OceanLink>
          <OceanLink
            href="/room"
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-2 py-1"
            style={{ color: "var(--g-text-muted)" }}
          >
            <AgentRoomIcon className="h-4 w-4" />
            <span>ایجنت روم</span>
          </OceanLink>
          <button
            type="button"
            onClick={handleUseInChat}
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-2 py-1"
            style={{
              backgroundColor: "var(--g-accent-soft)",
              color: "var(--g-accent-ink)",
            }}
          >
            <CustomizeToolsIcon active className="h-4 w-4" />
            <span>شروع گفتگو</span>
          </button>
        </div>
      </nav>

      <UserCharacterCreatorModal
        open={userCreatorOpen}
        role={draft}
        onClose={() => setUserCreatorOpen(false)}
        onSaved={(summary) => {
          linkCharacterToRole(draft.id, summary.id, summary.category);
          setSaved(`کاراکتر سفارشی «${summary.name}» ساخته و به این دستیار متصل شد.`);
        }}
      />
    </div>
  );
}
