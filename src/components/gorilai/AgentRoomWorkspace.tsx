"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  AnimationId,
  CharacterMeta,
  ChatErrorCode,
  ChatTurn,
  RoleConfig,
} from "@/lib/gorilai/types";
import { useRoles } from "@/lib/gorilai/roles/store";
import { getProfessionMeta } from "@/lib/gorilai/roles/presets";
import { OUTFIT_META } from "@/lib/gorilai/character/outfits";
import { ACCESSORY_META } from "@/lib/gorilai/character/accessories";
import {
  animationHoldMs,
  EMOTION_EMOJI,
  EMOTION_LABEL,
  isAffectionateMessage,
  isSexualProfanity,
  normalizeCharacterMeta,
} from "@/lib/gorilai/chat/emotion";
import { derivePersonalityIntensity } from "@/lib/gorilai/chat/personality";
import { playDanceCelebrationSound } from "@/lib/gorilai/audio/soundEngine";
import { AppHeader } from "./AppHeader";
import { GorillaStage, type GorillaHandle } from "./GorillaStage";
import { OceanLink } from "./OceanWaveTransition";
import {
  AgentRoomIcon,
  ChatTabIcon,
  CustomizeToolsIcon,
  ExploreCompassIcon,
  FloatingHeartsOverlay,
  HeartKissIcon,
  LiveWaveform,
  SendPaperPlaneIcon,
  SuggestionIcon,
  TelegramReactionButton,
} from "./AnimatedIcons";

const ROOM_STORAGE_KEY = "gorilai.roomAgents.v1";

type RoomAgentState =
  | "idle"
  | "listening"
  | "thinking"
  | "eating"
  | "affectionate"
  | "offended"
  | "responding"
  | "happy"
  | "sad"
  | "angry"
  | "laughing"
  | "surprised"
  | "waving"
  | "playful"
  | "error";

const ROOM_STATE_LABEL: Record<RoomAgentState, string> = {
  idle: "آماده هم‌فکری",
  listening: "در حال گوش دادن...",
  thinking: "در حال فکر کردن...",
  eating: "در حال موز خوردن و آماده کردن پاسخ...",
  affectionate: "بوس و قلب مهربان 😘",
  offended: "اخم و واکنش تند 😠",
  responding: "در حال پاسخ‌گویی...",
  happy: "خوشحال",
  sad: "همدل و دلجو",
  angry: "جدی و معترض",
  laughing: "خندان",
  surprised: "شگفت‌زده",
  waving: "سلام‌کنان",
  playful: "شوخ‌طبع",
  error: "خطا در پاسخ",
};

const ROOM_STATE_ICON: Record<RoomAgentState, string> = {
  idle: "🌴",
  listening: "👂",
  thinking: "🤔",
  eating: "🍌",
  affectionate: "😘",
  offended: "😠",
  responding: "💬",
  happy: "😄",
  sad: "🥺",
  angry: "😠",
  laughing: "😂",
  surprised: "😲",
  waving: "👋",
  playful: "😜",
  error: "⚠️",
};

interface AgentStatusRuntime {
  state: RoomAgentState;
  anim: AnimationId;
  customLabel: string | null;
}

interface RoomMessage {
  id: string;
  sender: "user" | "assistant";
  content: string;
  roleId?: string;
  roleName?: string;
  professionIcon?: string;
  professionLabel?: string;
  outfitSwatch?: string;
  emotionEmoji?: string;
  status?: "streaming" | "done" | "error";
  errorCode?: ChatErrorCode;
  promptForRetry?: string;
}

const ROOM_STARTERS = [
  "هر کدام از دیدگاه تخصصی خودتان به من یک پیشنهاد کاربردی بدهید.",
  "چطور می‌توانم کارهای روزانه و سلامت ذهن و بدنم را بهتر مدیریت کنم؟",
  "بین نظم کاری، خلاقیت و آرامش روزانه چطور تعادل برقرار کنم؟",
];

let roomMsgSeq = 0;
function nextRoomId(prefix = "rm"): string {
  roomMsgSeq += 1;
  return `${prefix}-${Date.now()}-${roomMsgSeq}`;
}

function MultiAgentPickerModal({
  open,
  roles,
  selectedIds,
  onToggle,
  onSelectDefaultPair,
  onClose,
}: {
  open: boolean;
  roles: RoleConfig[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  onSelectDefaultPair: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter((role) => {
      const meta = getProfessionMeta(role.profession);
      return (
        role.name.toLowerCase().includes(q) ||
        role.tagline.toLowerCase().includes(q) ||
        meta.label.toLowerCase().includes(q)
      );
    });
  }, [roles, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="انتخاب چند دستیار برای ایجنت روم"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2.5 backdrop-blur-md sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bubble-in glass-panel flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl sm:rounded-3xl"
        style={{
          backgroundColor: "var(--g-surface-strong)",
          borderColor: "var(--g-border-strong)",
          color: "var(--g-text)",
        }}
      >
        <div
          className="flex items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5 sm:py-4"
          style={{ borderColor: "var(--g-border)" }}
        >
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold sm:text-base">
              انتخاب دستیارهای ایجنت روم ({selectedIds.length} انتخاب‌شده)
            </h2>
            <p
              className="mt-0.5 text-[11px] leading-5 sm:text-xs"
              style={{ color: "var(--g-text-muted)" }}
            >
              می‌توانی هم از دستیارهای پیش‌فرض و هم از دستیارهایی که خودت ساخته‌ای چند نفر را هم‌زمان انتخاب کنی.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن انتخابگر دستیارها"
            className="tg-btn grid h-10 w-10 shrink-0 place-items-center rounded-xl border text-sm"
            style={{
              borderColor: "var(--g-border)",
              backgroundColor: "var(--g-surface-muted)",
            }}
          >
            ✕
          </button>
        </div>

        <div
          className="flex flex-col gap-2 border-b px-4 py-2.5 sm:flex-row sm:items-center sm:px-5 sm:py-3"
          style={{ borderColor: "var(--g-border)" }}
        >
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="جستجو بر اساس نام، حرفه یا توضیح..."
            aria-label="جستجوی دستیار در اتاق"
            className="min-h-[42px] w-full flex-1 rounded-xl border px-3.5 py-2 text-sm outline-none transition focus:ring-2 focus:ring-[#35D6C8]/40"
            style={{
              backgroundColor: "var(--g-input-bg)",
              borderColor: "var(--g-border)",
              color: "var(--g-text)",
            }}
          />
          <button
            type="button"
            onClick={onSelectDefaultPair}
            className="tg-btn min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold"
            style={{
              borderColor: "var(--g-border)",
              backgroundColor: "var(--g-surface-muted)",
              color: "var(--g-text-secondary)",
            }}
          >
            انتخاب ۲ دستیار اول
          </button>
        </div>

        <div className="chat-scroll flex-1 space-y-2.5 overflow-y-auto p-3.5 sm:p-5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-semibold">
                دستیاری با این عبارت پیدا نشد.
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="tg-btn mt-3 min-h-[40px] rounded-xl px-4 py-2 text-xs font-bold"
                style={{
                  backgroundColor: "var(--g-accent-soft)",
                  color: "var(--g-accent-ink)",
                }}
              >
                نمایش همه دستیارها
              </button>
            </div>
          ) : (
            filtered.map((role) => {
              const meta = getProfessionMeta(role.profession);
              const outfit = OUTFIT_META[role.character.outfit];
              const isSelected = selectedIds.includes(role.id);
              const isOnlyOneLeft = isSelected && selectedIds.length <= 1;

              return (
                <button
                  key={role.id}
                  type="button"
                  disabled={isOnlyOneLeft}
                  onClick={() => onToggle(role.id)}
                  aria-pressed={isSelected}
                  className="tg-btn flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-start transition disabled:cursor-not-allowed"
                  style={{
                    borderColor: isSelected
                      ? "var(--g-border-strong)"
                      : "var(--g-border)",
                    backgroundColor: isSelected
                      ? "var(--g-accent-soft)"
                      : "var(--g-surface-muted)",
                  }}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border text-lg"
                      style={{
                        borderColor: "var(--g-border)",
                        backgroundColor: "var(--g-surface-strong)",
                      }}
                      aria-hidden="true"
                    >
                      {meta.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold leading-6">
                          {role.name}
                        </span>
                        <span
                          className="text-[11px] font-semibold"
                          style={{
                            color: role.isPreset
                              ? "var(--g-text-muted)"
                              : "var(--g-accent-ink)",
                          }}
                        >
                          · {role.isPreset ? "پیش‌فرض" : "ساخته‌شده"}
                        </span>
                      </div>
                      <p
                        className="mt-0.5 line-clamp-2 text-xs leading-5 sm:line-clamp-1"
                        style={{ color: "var(--g-text-muted)" }}
                      >
                        {meta.label} · {outfit?.label}
                        {role.tagline ? ` · ${role.tagline}` : ""}
                      </p>
                    </div>
                  </div>

                  <span
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border text-xs font-extrabold"
                    style={{
                      borderColor: isSelected
                        ? "var(--g-border-strong)"
                        : "var(--g-border)",
                      backgroundColor: isSelected
                        ? "var(--g-cta-bg)"
                        : "var(--g-surface-strong)",
                      color: isSelected
                        ? "var(--g-cta-text)"
                        : "var(--g-text-muted)",
                    }}
                  >
                    {isSelected ? "✓" : "+"}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div
          className="flex items-center justify-between gap-3 border-t px-4 py-3 sm:px-5"
          style={{ borderColor: "var(--g-border)" }}
        >
          <OceanLink
            href="/admin"
            className="text-xs font-bold hover:underline"
            style={{ color: "var(--g-accent-ink)" }}
          >
            + ساخت یا ویرایش دستیار در استودیو
          </OceanLink>
          <button
            type="button"
            onClick={onClose}
            className="tg-btn min-h-[42px] rounded-xl px-5 py-2 text-xs font-extrabold"
            style={{
              backgroundColor: "var(--g-cta-bg)",
              color: "var(--g-cta-text)",
            }}
          >
            تأیید و ورود به اتاق
          </button>
        </div>
      </div>
    </div>
  );
}

const EMPTY_ROOM_IDS: string[] = [];
const roomListeners = new Set<() => void>();
let cachedRoomRaw: string | null = null;
let cachedRoomParsed: string[] = EMPTY_ROOM_IDS;

function readStoredRoomIds(): string[] {
  if (typeof window === "undefined") return EMPTY_ROOM_IDS;
  try {
    const raw = window.localStorage.getItem(ROOM_STORAGE_KEY);
    if (raw === cachedRoomRaw) return cachedRoomParsed;
    cachedRoomRaw = raw;
    if (!raw) {
      cachedRoomParsed = EMPTY_ROOM_IDS;
      return cachedRoomParsed;
    }
    const parsed = JSON.parse(raw) as unknown;
    cachedRoomParsed = Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : EMPTY_ROOM_IDS;
    return cachedRoomParsed;
  } catch {
    return EMPTY_ROOM_IDS;
  }
}

function getServerRoomIds(): string[] {
  return EMPTY_ROOM_IDS;
}

function subscribeRoomIds(listener: () => void): () => void {
  roomListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === ROOM_STORAGE_KEY) {
      cachedRoomRaw = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    roomListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function writeStoredRoomIds(ids: string[]) {
  try {
    const raw = JSON.stringify(ids);
    cachedRoomRaw = raw;
    cachedRoomParsed = ids;
    window.localStorage.setItem(ROOM_STORAGE_KEY, raw);
  } catch {
    // ignore storage errors
  }
  for (const listener of roomListeners) {
    listener();
  }
}

export function AgentRoomWorkspace() {
  const { roles } = useRoles();

  const storedIds = useSyncExternalStore(
    subscribeRoomIds,
    readStoredRoomIds,
    getServerRoomIds,
  );

  const [pickerOpen, setPickerOpen] = useState(false);
  const [targetRoleId, setTargetRoleId] = useState<"all" | string>("all");

  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [agentStatuses, setAgentStatuses] = useState<
    Record<string, AgentStatusRuntime>
  >({});

  const stageRefs = useRef<Record<string, GorillaHandle | null>>({});
  const pinnedStageRefs = useRef<Record<string, GorillaHandle | null>>({});
  const topStageRef = useRef<HTMLElement>(null);
  const [stageScrolledPast, setStageScrolledPast] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  const abortMapRef = useRef<Record<string, AbortController>>({});
  const idleTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const eatTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const el = topStageRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStageScrolledPast(!entry.isIntersecting);
      },
      { threshold: 0.08, rootMargin: "-58px 0px 0px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const aborts = abortMapRef.current;
    const idleTimers = idleTimersRef.current;
    const eatTimers = eatTimersRef.current;
    return () => {
      mountedRef.current = false;
      Object.values(aborts).forEach((c) => c.abort());
      Object.values(idleTimers).forEach(clearTimeout);
      Object.values(eatTimers).forEach(clearTimeout);
    };
  }, []);

  const validSelectedIds = useMemo(() => {
    const filtered = storedIds.filter((id) => roles.some((r) => r.id === id));
    if (filtered.length > 0) return filtered;
    return roles.slice(0, Math.min(2, roles.length)).map((r) => r.id);
  }, [storedIds, roles]);

  const selectedRoles = useMemo(
    () =>
      validSelectedIds
        .map((id) => roles.find((r) => r.id === id))
        .filter((r): r is RoleConfig => Boolean(r)),
    [validSelectedIds, roles],
  );

  const effectiveTarget = useMemo(() => {
    if (targetRoleId === "all") return "all";
    return selectedRoles.some((r) => r.id === targetRoleId)
      ? targetRoleId
      : "all";
  }, [targetRoleId, selectedRoles]);

  const targetedRoles = useMemo(() => {
    if (effectiveTarget === "all") return selectedRoles;
    return selectedRoles.filter((r) => r.id === effectiveTarget);
  }, [effectiveTarget, selectedRoles]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, busy]);

  const setAgentVisual = useCallback(
    (
      roleId: string,
      anim: AnimationId,
      state: RoomAgentState,
      customLabel: string | null = null,
      intensity = 1,
    ) => {
      stageRefs.current[roleId]?.play(anim, { force: true, intensity });
      pinnedStageRefs.current[roleId]?.play(anim, { force: true, intensity });
      setAgentStatuses((prev) => ({
        ...prev,
        [roleId]: { state, anim, customLabel },
      }));
    },
    [],
  );

  const scheduleAgentIdle = useCallback(
    (roleId: string, ms: number) => {
      if (idleTimersRef.current[roleId]) {
        clearTimeout(idleTimersRef.current[roleId]);
      }
      idleTimersRef.current[roleId] = setTimeout(() => {
        if (!mountedRef.current) return;
        setAgentVisual(roleId, "idle", "idle", null, 1);
      }, ms);
    },
    [setAgentVisual],
  );

  const toggleRoleInRoom = useCallback(
    (id: string) => {
      const current = validSelectedIds;
      if (current.includes(id)) {
        if (current.length <= 1) return;
        writeStoredRoomIds(current.filter((item) => item !== id));
      } else {
        writeStoredRoomIds([...current, id]);
      }
    },
    [validSelectedIds],
  );

  const selectDefaultPair = useCallback(() => {
    writeStoredRoomIds(
      roles.slice(0, Math.min(2, roles.length)).map((r) => r.id),
    );
  }, [roles]);

  const handleGorillaCelebrate = useCallback(
    (roleId: string) => {
      if (idleTimersRef.current[roleId]) clearTimeout(idleTimersRef.current[roleId]);
      setAgentVisual(
        roleId,
        "dance",
        "happy",
        "شادی و رقص استوایی! 🍌🥥⭐💗",
        1,
      );
      scheduleAgentIdle(roleId, 3200);
    },
    [scheduleAgentIdle, setAgentVisual],
  );

  const handleQuickKissAll = useCallback(() => {
    if (busy) return;
    selectedRoles.forEach((role) => {
      if (idleTimersRef.current[role.id]) clearTimeout(idleTimersRef.current[role.id]);
      setAgentVisual(role.id, "kiss_heart", "affectionate", "بوس و قلب 😘", 1);
      scheduleAgentIdle(role.id, animationHoldMs("kiss_heart"));
    });
  }, [busy, scheduleAgentIdle, selectedRoles, setAgentVisual]);

  const handleQuickDanceAll = useCallback(() => {
    if (busy) return;
    playDanceCelebrationSound();
    selectedRoles.forEach((role) => {
      if (idleTimersRef.current[role.id]) clearTimeout(idleTimersRef.current[role.id]);
      setAgentVisual(role.id, "dance", "happy", "رقص و شادی 🎉", 1);
      scheduleAgentIdle(role.id, 3400);
    });
  }, [busy, scheduleAgentIdle, selectedRoles, setAgentVisual]);

  const handleResetRoom = useCallback(() => {
    Object.values(abortMapRef.current).forEach((c) => c.abort());
    abortMapRef.current = {};
    Object.values(eatTimersRef.current).forEach(clearTimeout);
    eatTimersRef.current = {};
    setBusy(false);
    setMessages([]);
    setInput("");
    selectedRoles.forEach((role) => {
      setAgentVisual(role.id, "waving", "waving", "آماده هم‌فکری", 1);
      scheduleAgentIdle(role.id, 1500);
    });
  }, [scheduleAgentIdle, selectedRoles, setAgentVisual]);

  const handleStopAll = useCallback(() => {
    Object.values(abortMapRef.current).forEach((c) => c.abort());
    abortMapRef.current = {};
    Object.values(eatTimersRef.current).forEach(clearTimeout);
    eatTimersRef.current = {};
    setBusy(false);
    selectedRoles.forEach((role) => {
      setAgentVisual(role.id, "idle", "idle", null, 1);
    });
  }, [selectedRoles, setAgentVisual]);

  const querySingleAgent = useCallback(
    async (
      role: RoleConfig,
      promptText: string,
      historySnapshot: ChatTurn[],
      placeholderId: string,
      coAgents: RoleConfig[],
    ) => {
      const prof = getProfessionMeta(role.profession);
      const userSentAffection = isAffectionateMessage(promptText);
      const userSentProfanity = isSexualProfanity(promptText);

      if (idleTimersRef.current[role.id]) clearTimeout(idleTimersRef.current[role.id]);
      if (eatTimersRef.current[role.id]) clearTimeout(eatTimersRef.current[role.id]);

      if (userSentProfanity) {
        setAgentVisual(role.id, "middle_finger", "offended", "اخم و واکنش تند 😠", 1);
      } else if (userSentAffection) {
        setAgentVisual(role.id, "kiss_heart", "affectionate", "بوس و قلب مهربان 😘", 0.95);
      } else {
        setAgentVisual(role.id, "listening", "listening", null, 0.85);
      }

      const controller = new AbortController();
      abortMapRef.current[role.id] = controller;

      eatTimersRef.current[role.id] = setTimeout(
        () => {
          if (!mountedRef.current || controller.signal.aborted || userSentProfanity) {
            return;
          }
          setAgentVisual(role.id, "eating_banana", "eating", null, 1);
        },
        userSentAffection ? 900 : 180,
      );

      const otherNames = coAgents
        .filter((item) => item.id !== role.id)
        .map((item) => item.name)
        .join("، ");

      const roomAwareRole: RoleConfig = otherNames
        ? {
            ...role,
            systemPrompt: `${role.systemPrompt}\n\n[زمینه ایجنت روم: تو اکنون در یک گفتگوی گروهی چنددستیاره همراه با ${otherNames} حضور داری. لطفاً از زاویه دید و شخصیت خاص خودت به پرسش کاربر پاسخ روشن، کاربردی و متمایز بده.]`,
          }
        : role;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role: roomAwareRole,
            message: promptText,
            history: historySnapshot,
            stream: true,
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          let errBody: { error?: string; code?: ChatErrorCode } = {};
          try {
            errBody = (await response.json()) as {
              error?: string;
              code?: ChatErrorCode;
            };
          } catch {
            // Non-JSON upstream error
          }
          const err = new Error(
            errBody.error ||
              "امکان دریافت پاسخ از سرویس هوش مصنوعی وجود ندارد.",
          ) as Error & { code?: ChatErrorCode };
          err.code = errBody.code ?? "UPSTREAM_ERROR";
          throw err;
        }

        const contentType = response.headers.get("content-type") ?? "";
        let finalReply = "";
        let finalMetaRaw: CharacterMeta | undefined;

        if (contentType.includes("text/event-stream") && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let receivedDone = false;

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!mountedRef.current) return;

            buffer += decoder.decode(value, { stream: true });
            const chunks = buffer.split("\n\n");
            buffer = chunks.pop() ?? "";

            for (const block of chunks) {
              const line = block.split("\n").find((l) => l.startsWith("data:"));
              if (!line) continue;
              const jsonText = line.slice(5).trim();
              if (!jsonText) continue;

              let event: {
                type?: string;
                text?: string;
                reply?: string;
                character?: CharacterMeta;
                error?: string;
                code?: ChatErrorCode;
              };
              try {
                event = JSON.parse(jsonText);
              } catch {
                continue;
              }

              if (event.type === "error") {
                const err = new Error(
                  event.error || "دریافت پاسخ با خطا متوقف شد.",
                ) as Error & { code?: ChatErrorCode };
                err.code = event.code ?? "STREAM_INTERRUPTED";
                throw err;
              }

              if (event.type === "partial" && typeof event.text === "string") {
                const partialText = event.text;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === placeholderId ? { ...m, content: partialText } : m,
                  ),
                );
              }

              if (event.type === "done") {
                receivedDone = true;
                finalReply =
                  typeof event.reply === "string" ? event.reply.trim() : "";
                finalMetaRaw = event.character;
              }
            }
          }

          if (!receivedDone || !finalReply) {
            const err = new Error("ارتباط پیش از تکمیل پاسخ قطع شد.") as Error & {
              code?: ChatErrorCode;
            };
            err.code = "STREAM_INTERRUPTED";
            throw err;
          }
        } else {
          const data = (await response.json()) as {
            reply?: unknown;
            character?: unknown;
          };
          if (typeof data.reply !== "string" || !data.reply.trim()) {
            const err = new Error("پاسخ دریافتی معتبر نبود.") as Error & {
              code?: ChatErrorCode;
            };
            err.code = "INVALID_RESPONSE";
            throw err;
          }
          finalReply = data.reply.trim();
          finalMetaRaw = data.character as CharacterMeta | undefined;
        }

        if (!mountedRef.current) return;
        clearTimeout(eatTimersRef.current[role.id]);

        let normalized = normalizeCharacterMeta(finalMetaRaw, role.animations);
        if (userSentProfanity) {
          normalized = {
            emotion: "offended",
            animation: "middle_finger",
            intensity: 1,
          };
        } else if (
          userSentAffection &&
          role.animations.includes("kiss_heart") &&
          normalized.animation !== "dance"
        ) {
          normalized = {
            emotion: "affectionate",
            animation: "kiss_heart",
            intensity: Math.max(normalized.intensity, 0.9),
          };
        }

        const calibrated = derivePersonalityIntensity(
          normalized.intensity,
          role.character.personality,
          normalized.emotion,
        );

        const nextState =
          normalized.emotion === "eating"
            ? "happy"
            : (normalized.emotion as RoomAgentState);

        setAgentVisual(
          role.id,
          normalized.animation,
          nextState,
          `${EMOTION_EMOJI[normalized.emotion]} ${EMOTION_LABEL[normalized.emotion]}`,
          calibrated,
        );
        scheduleAgentIdle(role.id, animationHoldMs(normalized.animation));

        setMessages((prev) =>
          prev.map((m) =>
            m.id === placeholderId
              ? {
                  ...m,
                  content: finalReply,
                  status: "done",
                  emotionEmoji: EMOTION_EMOJI[normalized.emotion],
                  professionIcon: prof.icon,
                  professionLabel: prof.label,
                }
              : m,
          ),
        );
      } catch (error) {
        clearTimeout(eatTimersRef.current[role.id]);
        if (!mountedRef.current) return;

        if (controller.signal.aborted) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === placeholderId && m.status === "streaming"
                ? {
                    ...m,
                    content: m.content || "تولید پاسخ متوقف شد.",
                    status: "done",
                  }
                : m,
            ),
          );
          setAgentVisual(role.id, "idle", "idle", null, 1);
          return;
        }

        const code: ChatErrorCode =
          error && typeof error === "object" && "code" in error
            ? ((error as { code?: ChatErrorCode }).code ?? "NETWORK_ERROR")
            : "NETWORK_ERROR";
        const msg =
          error instanceof Error && error.message
            ? error.message
            : "خطا در برقراری ارتباط با سرویس هوش مصنوعی.";

        console.error(
          `[gorilai/room] Agent "${role.id}" request failed [${code}]: ${msg}`,
        );

        if (userSentProfanity) {
          setAgentVisual(
            role.id,
            "middle_finger",
            "offended",
            "اخم و واکنش تند 😠",
            1,
          );
        } else {
          setAgentVisual(role.id, "sad", "error", "خطا در دریافت پاسخ", 0.85);
        }
        scheduleAgentIdle(role.id, 2600);

        setMessages((prev) =>
          prev.map((m) =>
            m.id === placeholderId
              ? {
                  ...m,
                  content: msg,
                  status: "error",
                  errorCode: code,
                  promptForRetry: promptText,
                }
              : m,
          ),
        );
      } finally {
        delete abortMapRef.current[role.id];
      }
    },
    [scheduleAgentIdle, setAgentVisual],
  );

  const handleSend = useCallback(
    async (forced?: string) => {
      const text = (forced ?? input).trim();
      if (!text || busy || targetedRoles.length === 0) return;

      const historySnapshot: ChatTurn[] = messages
        .filter((m) => m.status !== "error" && m.content.trim())
        .slice(-10)
        .map((m) => ({
          role: m.sender,
          content:
            m.sender === "assistant" && m.roleName
              ? `[${m.roleName}]: ${m.content}`
              : m.content,
        }));

      setBusy(true);
      if (forced === undefined) {
        setInput("");
      }

      const userMsg: RoomMessage = {
        id: nextRoomId("usr"),
        sender: "user",
        content: text,
      };

      const placeholders: RoomMessage[] = targetedRoles.map((role) => {
        const meta = getProfessionMeta(role.profession);
        const outfit = OUTFIT_META[role.character.outfit];
        return {
          id: nextRoomId(`ast-${role.id}`),
          sender: "assistant",
          roleId: role.id,
          roleName: role.name,
          professionIcon: meta.icon,
          professionLabel: meta.label,
          outfitSwatch: outfit?.swatch ?? "#35D6C8",
          content: "",
          status: "streaming",
          promptForRetry: text,
        };
      });

      setMessages((prev) => [...prev, userMsg, ...placeholders]);

      try {
        await Promise.allSettled(
          targetedRoles.map((role, index) =>
            querySingleAgent(
              role,
              text,
              historySnapshot,
              placeholders[index].id,
              selectedRoles,
            ),
          ),
        );
      } finally {
        if (mountedRef.current) {
          setBusy(false);
        }
      }
    },
    [busy, input, messages, querySingleAgent, selectedRoles, targetedRoles],
  );

  const handleRetryCard = useCallback(
    async (msg: RoomMessage) => {
      if (busy || !msg.roleId || !msg.promptForRetry) return;
      const role = selectedRoles.find((r) => r.id === msg.roleId);
      if (!role) return;

      const historySnapshot: ChatTurn[] = messages
        .filter((m) => m.id !== msg.id && m.status !== "error" && m.content.trim())
        .slice(-10)
        .map((m) => ({
          role: m.sender,
          content:
            m.sender === "assistant" && m.roleName
              ? `[${m.roleName}]: ${m.content}`
              : m.content,
        }));

      setBusy(true);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id ? { ...m, content: "", status: "streaming" } : m,
        ),
      );
      try {
        await querySingleAgent(
          role,
          msg.promptForRetry,
          historySnapshot,
          msg.id,
          selectedRoles,
        );
      } finally {
        if (mountedRef.current) {
          setBusy(false);
        }
      }
    },
    [busy, messages, querySingleAgent, selectedRoles],
  );

  const stageGridClass =
    selectedRoles.length === 1
      ? "grid grid-cols-1 max-w-[240px] w-full mx-auto gap-2.5"
      : selectedRoles.length === 2
        ? "grid grid-cols-2 gap-2 sm:gap-3 md:max-w-2xl md:mx-auto w-full"
        : selectedRoles.length === 3
          ? "grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5"
          : "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 sm:gap-2.5";

  const pinnedGridClass =
    selectedRoles.length === 1
      ? "grid grid-cols-1 max-w-[260px] mx-auto gap-1.5"
      : selectedRoles.length === 2
        ? "grid grid-cols-2 gap-1.5 sm:gap-2"
        : selectedRoles.length === 3
          ? "grid grid-cols-3 gap-1 sm:gap-2"
          : "flex snap-x snap-mandatory gap-1.5 overflow-x-auto pb-0.5";

  const isCompactPinned = selectedRoles.length === 3;

  const isCompactMulti = selectedRoles.length >= 3;

  return (
    <div className="relative z-10 min-h-dvh pb-24 md:flex md:h-dvh md:flex-col md:overflow-hidden md:pb-0">
      <AppHeader
        action={
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="tg-btn min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold"
            style={{
              backgroundColor: "var(--g-cta-bg)",
              color: "var(--g-cta-text)",
              boxShadow: "0 8px 20px -6px var(--g-cta-glow)",
            }}
          >
            انتخاب دستیارهای اتاق ({selectedRoles.length})
          </button>
        }
      />

      {/* Sticky Pinned Gorillas Strip when user scrolls past the top stage (mobile & short screens) */}
      {stageScrolledPast && (
        <div
          role="region"
          aria-label="نوار ثابت گوریل‌های فعال اتاق"
          className="glass-panel mobile-no-blur fixed inset-x-2 top-[3.35rem] z-30 rounded-2xl border p-1.5 shadow-xl sm:inset-x-4 sm:top-[3.85rem] sm:p-2"
          style={{
            backgroundColor: "var(--g-header-bg)",
            borderColor: "var(--g-border-strong)",
            boxShadow: "0 14px 30px -10px rgba(4, 24, 38, 0.45)",
          }}
        >
          <div className={pinnedGridClass}>
            {selectedRoles.map((role) => {
              const outfit = OUTFIT_META[role.character.outfit];
              const runtime = agentStatuses[role.id] ?? {
                state: "idle" as RoomAgentState,
                anim: "idle" as AnimationId,
                customLabel: null,
              };
              const isTargeted =
                effectiveTarget === "all" || effectiveTarget === role.id;
              const isBusyAnim =
                runtime.state === "listening" ||
                runtime.state === "thinking" ||
                runtime.state === "eating" ||
                runtime.state === "responding";
              const showHearts =
                runtime.state === "affectionate" ||
                runtime.anim === "kiss_heart";

              return (
                <div
                  key={`pinned-${role.id}`}
                  className={`tropical-stage relative flex overflow-hidden rounded-xl border px-1.5 py-1 transition ${
                    isCompactPinned
                      ? "min-w-0 flex-col items-center gap-0.5 text-center sm:flex-row sm:items-center sm:gap-1.5 sm:text-start"
                      : "items-center gap-1.5"
                  } ${
                    selectedRoles.length >= 4
                      ? "min-w-[142px] shrink-0 snap-start"
                      : "min-w-0"
                  }`}
                  style={{
                    borderColor: isTargeted
                      ? "var(--g-border-strong)"
                      : "var(--g-border)",
                    opacity: isTargeted ? 1 : 0.62,
                  }}
                >
                  <div
                    className={`relative shrink-0 ${
                      isCompactPinned
                        ? "h-[50px] w-[50px] min-[390px]:h-[56px] min-[390px]:w-[56px] sm:h-[68px] sm:w-[68px]"
                        : "h-[60px] w-[60px] min-[390px]:h-[68px] min-[390px]:w-[68px] sm:h-[74px] sm:w-[74px]"
                    }`}
                  >
                    <GorillaStage
                      ref={(instance) => {
                        pinnedStageRefs.current[role.id] = instance;
                      }}
                      role={role}
                      onCelebrate={() => handleGorillaCelebrate(role.id)}
                      className="h-full w-full drop-shadow-[0_6px_12px_rgba(0,0,0,0.28)]"
                    />
                    {showHearts && <FloatingHeartsOverlay />}
                  </div>

                  <div className="min-w-0 w-full flex-1 space-y-0.5">
                    <div
                      className={`flex items-center gap-1 ${
                        isCompactPinned ? "justify-center sm:justify-start" : ""
                      }`}
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full border border-black/20"
                        style={{ backgroundColor: outfit?.swatch ?? "#35D6C8" }}
                        aria-hidden="true"
                      />
                      <span className="truncate text-[10px] font-extrabold min-[390px]:text-[11px]">
                        {role.name}
                      </span>
                    </div>
                    <p
                      className="truncate text-[9px] font-bold min-[390px]:text-[10px]"
                      style={{
                        color:
                          runtime.state === "error" ||
                          runtime.state === "offended"
                            ? "var(--g-danger-text)"
                            : "var(--g-accent-ink)",
                      }}
                    >
                      {ROOM_STATE_ICON[runtime.state]}{" "}
                      {runtime.customLabel ?? ROOM_STATE_LABEL[runtime.state]}
                    </p>
                    <div
                      className={
                        isCompactPinned ? "hidden sm:block" : "block"
                      }
                    >
                      <LiveWaveform
                        active={isBusyAnim || runtime.anim !== "idle"}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1380px] px-2 py-2 sm:px-5 sm:py-3 md:min-h-0 md:flex-1 md:overflow-hidden">
        <div
          className="flex flex-col gap-2.5 rounded-3xl border p-2.5 sm:gap-3 sm:p-4 md:h-full md:min-h-0 md:overflow-hidden"
          style={{
            backgroundColor: "rgba(255, 255, 255, 0.06)",
            borderColor: "var(--g-border)",
            boxShadow: "var(--g-shadow)",
          }}
        >
          {/* Room Header & Controls */}
          <div
            className="glass-soft flex shrink-0 flex-col gap-2.5 rounded-2xl border p-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4 sm:py-3"
            style={{
              backgroundColor: "var(--g-surface)",
              borderColor: "var(--g-border)",
            }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <AgentRoomIcon active className="h-5 w-5 shrink-0" />
                <h1 className="truncate text-base font-extrabold sm:text-lg">
                  ایجنت روم · گفتگوی هم‌زمان چند گوریل
                </h1>
              </div>
              <p
                className="mt-0.5 text-[11px] leading-5 sm:text-xs"
                style={{ color: "var(--g-text-muted)" }}
              >
                {selectedRoles.length} دستیار انتخاب شده‌اند — هر سؤال را از همه‌ی آن‌ها بپرس و واکنش زنده هر گوریل را همان بالا ببین.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <TelegramReactionButton
                disabled={busy}
                onClick={handleQuickKissAll}
                title="بوس و قلب به همه"
                ariaLabel="ارسال بوس و قلب به همه گوریل‌ها"
                accentBorder
                className="h-10 w-10 rounded-xl"
              >
                <HeartKissIcon className="h-4.5 w-4.5" />
              </TelegramReactionButton>

              <button
                type="button"
                disabled={busy}
                onClick={handleQuickDanceAll}
                className="tg-btn min-h-[40px] whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-45"
                style={{
                  borderColor: "var(--g-border)",
                  backgroundColor: "var(--g-surface-muted)",
                  color: "var(--g-text-secondary)",
                }}
              >
                رقص دسته جمعی 🎵
              </button>

              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="tg-btn min-h-[40px] whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-extrabold"
                style={{
                  backgroundColor: "var(--g-cta-bg)",
                  color: "var(--g-cta-text)",
                }}
              >
                + انتخاب / تغییر دستیارها ({selectedRoles.length})
              </button>

              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetRoom}
                  className="tg-btn min-h-[40px] whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{
                    borderColor: "var(--g-border)",
                    backgroundColor: "var(--g-surface-muted)",
                    color: "var(--g-text-secondary)",
                  }}
                >
                  پاک کردن گفتگو
                </button>
              )}
            </div>
          </div>

          {selectedRoles.length === 1 && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs"
              style={{
                borderColor: "var(--g-border-strong)",
                backgroundColor: "var(--g-accent-soft)",
                color: "var(--g-accent-ink)",
              }}
            >
              <span className="font-semibold">
                اکنون فقط ۱ دستیار در اتاق است؛ برای گفتگوی چنددستیاره یک یا چند دستیار دیگر اضافه کن.
              </span>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="tg-btn min-h-[36px] whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-extrabold"
                style={{
                  backgroundColor: "var(--g-cta-bg)",
                  color: "var(--g-cta-text)",
                }}
              >
                افزودن دستیار
              </button>
            </div>
          )}

          {/* TOP LIVE MULTI-GORILLA STAGE */}
          <section
            ref={topStageRef}
            aria-label="گوریل‌های زنده ایجنت روم"
            className={`${stageGridClass} md:shrink-0`}
          >
            {selectedRoles.map((role) => {
              const meta = getProfessionMeta(role.profession);
              const outfit = OUTFIT_META[role.character.outfit];
              const runtime = agentStatuses[role.id] ?? {
                state: "idle" as RoomAgentState,
                anim: "idle" as AnimationId,
                customLabel: null,
              };
              const statusText =
                runtime.customLabel ?? ROOM_STATE_LABEL[runtime.state];
              const isTargeted =
                effectiveTarget === "all" || effectiveTarget === role.id;
              const isBusyAnim =
                runtime.state === "listening" ||
                runtime.state === "thinking" ||
                runtime.state === "eating" ||
                runtime.state === "responding";
              const showHearts =
                runtime.state === "affectionate" ||
                runtime.anim === "kiss_heart";

              return (
                <div
                  key={role.id}
                  className="tropical-stage glass-soft relative flex flex-col justify-between overflow-hidden rounded-2xl border p-2 transition sm:p-2.5"
                  style={{
                    borderColor: isTargeted
                      ? "var(--g-border-strong)"
                      : "var(--g-border)",
                    opacity: isTargeted ? 1 : 0.62,
                  }}
                >
                  {/* Card Top Bar */}
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/20"
                        style={{ backgroundColor: outfit?.swatch ?? "#35D6C8" }}
                        aria-hidden="true"
                      />
                      <span className="truncate text-xs font-extrabold sm:text-sm">
                        {role.name}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <LiveWaveform
                        active={isBusyAnim || runtime.anim !== "idle"}
                      />
                      {selectedRoles.length > 1 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => toggleRoleInRoom(role.id)}
                          aria-label={`حذف ${role.name} از اتاق`}
                          title={`حذف ${role.name} از اتاق`}
                          className="grid h-6 w-6 place-items-center rounded-lg border text-[11px] opacity-75 transition hover:opacity-100 disabled:opacity-30"
                          style={{
                            borderColor: "var(--g-border)",
                            backgroundColor: "var(--g-surface-muted)",
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Live Gorilla Canvas wearing its custom Outfit + Accessories */}
                  <div className="relative mx-auto my-0.5 flex items-center justify-center">
                    <div
                      className={`relative ${
                        isCompactMulti
                          ? "h-[98px] w-[98px] min-[390px]:h-[110px] min-[390px]:w-[110px] md:h-[96px] md:w-[96px] lg:h-[110px] lg:w-[110px]"
                          : "h-[116px] w-[116px] min-[390px]:h-[130px] min-[390px]:w-[130px] md:h-[112px] md:w-[112px] lg:h-[126px] lg:w-[126px]"
                      }`}
                    >
                      <GorillaStage
                        ref={(instance) => {
                          stageRefs.current[role.id] = instance;
                        }}
                        role={role}
                        onCelebrate={() => handleGorillaCelebrate(role.id)}
                        className="h-full w-full drop-shadow-[0_10px_18px_rgba(0,0,0,0.28)]"
                      />
                      {showHearts && <FloatingHeartsOverlay />}
                    </div>
                  </div>

                  {/* Card Footer: Outfit & Live Emotion Status */}
                  <div className="space-y-0.5 text-center">
                    <p
                      className="truncate text-[10px] font-bold sm:text-[11px]"
                      style={{
                        color:
                          runtime.state === "error" ||
                          runtime.state === "offended"
                            ? "var(--g-danger-text)"
                            : "var(--g-accent-ink)",
                      }}
                    >
                      {ROOM_STATE_ICON[runtime.state]} {statusText}
                    </p>
                    <p
                      className="truncate text-[10px]"
                      style={{ color: "var(--g-text-muted)" }}
                    >
                      {meta.label} · {outfit?.label}
                      {role.character.accessories.length > 0
                        ? ` · ${role.character.accessories
                            .slice(0, 2)
                            .map((id) => ACCESSORY_META[id]?.label)
                            .filter(Boolean)
                            .join("، ")}`
                        : ""}
                    </p>
                  </div>
                </div>
              );
            })}
          </section>

          {/* ROOM CONVERSATION FEED + COMPOSER */}
          <section
            aria-label="گفتگوی گروهی با دستیارها"
            className="glass-soft flex flex-col overflow-hidden rounded-2xl border md:min-h-0 md:flex-1"
            style={{
              backgroundColor: "var(--g-surface)",
              borderColor: "var(--g-border)",
            }}
          >
            {/* Target Audience Strip (Ask All or Focus One) */}
            <div
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 sm:px-4"
              style={{ borderColor: "var(--g-border)" }}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="text-[11px] font-bold"
                  style={{ color: "var(--g-text-muted)" }}
                >
                  پاسخ‌دهندگان:
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTargetRoleId("all")}
                  className="tg-btn min-h-[34px] whitespace-nowrap rounded-xl border px-3 py-1 text-[11px] font-bold"
                  style={{
                    borderColor:
                      effectiveTarget === "all"
                        ? "var(--g-border-strong)"
                        : "var(--g-border)",
                    backgroundColor:
                      effectiveTarget === "all"
                        ? "var(--g-accent-soft)"
                        : "var(--g-surface-muted)",
                    color:
                      effectiveTarget === "all"
                        ? "var(--g-accent-ink)"
                        : "var(--g-text-secondary)",
                  }}
                >
                  همه ({selectedRoles.length})
                </button>
                {selectedRoles.map((role) => {
                  const selected = effectiveTarget === role.id;
                  return (
                    <button
                      key={role.id}
                      type="button"
                      disabled={busy}
                      onClick={() => setTargetRoleId(role.id)}
                      className="tg-btn min-h-[34px] max-w-[145px] truncate whitespace-nowrap rounded-xl border px-2.5 py-1 text-[11px] font-semibold"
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
                      فقط {role.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Messages Scroll Window */}
            <div
              ref={scrollRef}
              className="chat-scroll min-h-[240px] space-y-3.5 p-3 sm:p-5 md:min-h-0 md:flex-1 md:overflow-y-auto"
            >
              {messages.length === 0 ? (
                <div className="space-y-4 py-2">
                  <div
                    className="rounded-2xl border p-3.5 text-center sm:p-4"
                    style={{
                      borderColor: "var(--g-border)",
                      backgroundColor: "var(--g-surface-soft)",
                    }}
                  >
                    <p className="text-xs font-extrabold sm:text-sm">
                      سؤالت را بنویس تا هر{" "}
                      {targetedRoles.length === 1
                        ? targetedRoles[0].name
                        : `${targetedRoles.length} دستیار انتخاب‌شده`}{" "}
                      هم‌زمان با استایل و شخصیت خودشان پاسخ دهند!
                    </p>
                    <p
                      className="mt-1 text-[11px]"
                      style={{ color: "var(--g-text-muted)" }}
                    >
                      می‌توانی دستیارهای ساخته‌شده در استودیو یا دستیارهای پیش‌فرض را کنار هم بگذاری و نظر هر دو را مقایسه کنی.
                    </p>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {ROOM_STARTERS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSend(prompt)}
                        className="tg-btn glass-soft group flex items-center gap-2.5 rounded-2xl border p-3 text-start sm:flex-col sm:justify-center sm:p-4 sm:text-center"
                        style={{
                          borderColor: "var(--g-border)",
                          backgroundColor: "var(--g-surface-soft)",
                          color: "var(--g-text)",
                        }}
                      >
                        <SuggestionIcon text={prompt} />
                        <span className="line-clamp-3 text-xs font-semibold leading-5">
                          {prompt}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.sender === "user";
                  if (isUser) {
                    return (
                      <div key={msg.id} className="bubble-in flex justify-end">
                        <div
                          className="max-w-[86%] rounded-2xl rounded-be-sm px-4 py-2.5 text-xs font-medium leading-6 shadow-sm sm:max-w-[74%] sm:text-[13.5px] sm:leading-7"
                          style={{
                            background: "var(--g-user-bubble-bg)",
                            color: "var(--g-user-bubble-text)",
                          }}
                        >
                          <p className="whitespace-pre-wrap break-words">
                            {msg.content}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const isError = msg.status === "error";
                  const isStreaming = msg.status === "streaming";
                  return (
                    <div
                      key={msg.id}
                      className="bubble-in flex items-start gap-2.5"
                    >
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border text-sm shadow-sm sm:h-9 sm:w-9"
                        style={{
                          borderColor: isError
                            ? "var(--g-danger-border)"
                            : "var(--g-border-strong)",
                          backgroundColor: isError
                            ? "var(--g-danger-bg)"
                            : "var(--g-surface-strong)",
                        }}
                        aria-hidden="true"
                      >
                        {msg.professionIcon ?? "🦍"}
                      </span>

                      <div
                        className="glass-soft min-w-0 max-w-[88%] flex-1 rounded-2xl rounded-bs-sm border px-3.5 py-2.5 shadow-sm sm:max-w-[82%] sm:px-4 sm:py-3"
                        style={{
                          backgroundColor: isError
                            ? "var(--g-danger-bg)"
                            : "var(--g-assistant-bubble)",
                          borderColor: isError
                            ? "var(--g-danger-border)"
                            : "var(--g-border)",
                          color: isError
                            ? "var(--g-danger-text)"
                            : "var(--g-text)",
                        }}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/20"
                              style={{
                                backgroundColor: msg.outfitSwatch ?? "#35D6C8",
                              }}
                              aria-hidden="true"
                            />
                            <span
                              className="truncate font-extrabold"
                              style={{
                                color: isError
                                  ? "var(--g-danger-text)"
                                  : "var(--g-accent-ink)",
                              }}
                            >
                              {msg.roleName}
                            </span>
                            {msg.professionLabel && (
                              <span
                                className="hidden truncate sm:inline"
                                style={{ color: "var(--g-text-muted)" }}
                              >
                                · {msg.professionLabel}
                              </span>
                            )}
                          </div>
                          {msg.emotionEmoji && (
                            <span aria-hidden="true">{msg.emotionEmoji}</span>
                          )}
                        </div>

                        {isStreaming && !msg.content ? (
                          <div className="flex items-center gap-2 py-1 text-xs">
                            <span
                              className="spinner h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent"
                              aria-hidden="true"
                            />
                            <span style={{ color: "var(--g-text-secondary)" }}>
                              در حال آماده‌سازی پاسخ...
                            </span>
                          </div>
                        ) : (
                          <p
                            className={`whitespace-pre-wrap break-words text-xs leading-6 sm:text-[13.5px] sm:leading-7 ${
                              isStreaming ? "typing-caret" : ""
                            }`}
                          >
                            {msg.content}
                          </p>
                        )}

                        {isError && msg.promptForRetry && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRetryCard(msg)}
                            className="tg-btn mt-2.5 min-h-[36px] rounded-xl px-3 py-1.5 text-[11px] font-bold disabled:opacity-45"
                            style={{
                              backgroundColor: "var(--g-cta-bg)",
                              color: "var(--g-cta-text)",
                            }}
                          >
                            تلاش مجدد برای {msg.roleName}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Room Input Composer */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleSend();
              }}
              className="shrink-0 border-t p-2.5 sm:p-3.5"
              style={{ borderColor: "var(--g-border)" }}
            >
              <div
                className="glass-soft flex items-center gap-1.5 rounded-2xl border p-1.5"
                style={{
                  backgroundColor: "var(--g-input-bg)",
                  borderColor: "var(--g-border-strong)",
                }}
              >
                <input
                  type="text"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder={
                    effectiveTarget === "all"
                      ? `سؤال از ${selectedRoles.length} دستیار در اتاق...`
                      : `پیام به ${targetedRoles[0]?.name ?? "دستیار"}...`
                  }
                  maxLength={3000}
                  aria-label="متن سؤال برای ایجنت روم"
                  className="min-h-[42px] min-w-0 flex-1 bg-transparent px-2.5 py-2 text-[13px] outline-none placeholder:opacity-65 sm:text-sm"
                  style={{ color: "var(--g-text)" }}
                />

                {busy ? (
                  <button
                    type="button"
                    onClick={handleStopAll}
                    className="tg-btn min-h-[42px] shrink-0 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-bold"
                    style={{
                      backgroundColor: "var(--g-danger-bg)",
                      borderColor: "var(--g-danger-border)",
                      color: "var(--g-danger-text)",
                    }}
                  >
                    توقف همه
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    className="tg-btn group flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-4 text-xs font-bold disabled:opacity-45"
                    style={{
                      backgroundColor: "var(--g-cta-bg)",
                      color: "var(--g-cta-text)",
                      boxShadow: input.trim()
                        ? "0 6px 16px -4px var(--g-cta-glow)"
                        : "none",
                    }}
                  >
                    <SendPaperPlaneIcon className="h-4 w-4" />
                    <span>ارسال</span>
                  </button>
                )}
              </div>
            </form>
          </section>
        </div>
      </main>

      {/* Mobile Bottom Dock — crisp opaque without blur when scrolling */}
      <nav
        aria-label="ناوبری موبایل ایجنت روم"
        className="glass-panel mobile-no-blur pb-safe fixed inset-x-0 bottom-0 z-40 border-t px-2 pt-1 md:hidden"
        style={{
          backgroundColor: "var(--g-header-bg)",
          borderColor: "var(--g-border)",
        }}
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1 text-[10px] font-bold min-[390px]:text-[11px]">
          <OceanLink
            href="/"
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1"
            style={{ color: "var(--g-text-secondary)" }}
          >
            <ChatTabIcon className="h-4 w-4" />
            <span>گفتگو</span>
          </OceanLink>

          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1"
            style={{
              backgroundColor: "var(--g-accent-soft)",
              color: "var(--g-accent-ink)",
            }}
          >
            <AgentRoomIcon active className="h-4 w-4" />
            <span>ایجنت روم</span>
          </button>

          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1"
            style={{ color: "var(--g-text-secondary)" }}
          >
            <ExploreCompassIcon className="h-4 w-4" />
            <span>انتخاب ({selectedRoles.length})</span>
          </button>

          <OceanLink
            href="/admin"
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1"
            style={{ color: "var(--g-text-secondary)" }}
          >
            <CustomizeToolsIcon className="h-4 w-4" />
            <span>شخصی‌سازی</span>
          </OceanLink>
        </div>
      </nav>

      <MultiAgentPickerModal
        open={pickerOpen}
        roles={roles}
        selectedIds={validSelectedIds}
        onToggle={toggleRoleInRoom}
        onSelectDefaultPair={selectDefaultPair}
        onClose={() => setPickerOpen(false)}
      />
    </div>
  );
}
