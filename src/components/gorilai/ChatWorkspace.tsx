"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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
import { getAnimation } from "@/lib/gorilai/animation/registry";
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
import { playDanceCelebrationSound } from "@/lib/gorilai/audio/soundEngine";
import {
  derivePersonalityIntensity,
  PERSONALITY_TRAITS,
} from "@/lib/gorilai/chat/personality";
import { AppHeader } from "./AppHeader";
import { GorillaStage, type GorillaHandle } from "./GorillaStage";
import { OceanLink, useOceanWave } from "./OceanWaveTransition";
import { useTypingReaction } from "@/hooks/useTypingReaction";
import {
  useMobileKeyboard,
  useTypingActivity,
} from "@/hooks/useMobileKeyboard";
import {
  ActivityRingsVisual,
  AgentRoomIcon,
  BananaIcon,
  ChatTabIcon,
  CustomizeToolsIcon,
  DanceSparkIcon,
  EcgWaveformVisual,
  ExploreCompassIcon,
  FloatingHeartsOverlay,
  HeartKissIcon,
  LiveWaveform,
  SendPaperPlaneIcon,
  SuggestionIcon,
  TRAIT_VISUALS,
  TelegramReactionButton,
  TraitIcon,
  WaveHandIcon,
} from "./AnimatedIcons";

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

interface ChatErrorState {
  message: string;
  code: ChatErrorCode;
  retryPrompt: string;
}

type CharacterState =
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

const STATE_LABEL: Record<CharacterState, string> = {
  idle: "آماده گفتگو",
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
  error: "خطا در ارتباط با هوش مصنوعی",
};

const STATE_ICON: Record<CharacterState, string> = {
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

const ENGLISH_ERROR_LOG: Record<ChatErrorCode, string> = {
  BAD_REQUEST: "Invalid request payload sent to chat API",
  AUTH_ERROR: "OpenAI API authentication failed on server",
  RATE_LIMIT: "OpenAI API rate limit exceeded",
  TIMEOUT: "OpenAI API request timed out",
  SERVICE_UNAVAILABLE: "AI service is unavailable or API key is missing on server",
  UPSTREAM_ERROR: "Upstream AI endpoint returned an error status",
  INVALID_RESPONSE: "AI response payload was empty or malformed",
  STREAM_INTERRUPTED: "SSE response stream interrupted before completion",
  NETWORK_ERROR: "Network failure while communicating with /api/chat",
  CANCELLED: "Chat request aborted by client",
};

let messageCounter = 0;
function uid(): string {
  messageCounter += 1;
  return `msg-${Date.now()}-${messageCounter}`;
}

function getFriendlyNetworkError(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "امکان ارتباط با سرویس هوش مصنوعی وجود ندارد. لطفاً دوباره تلاش کنید.";
}

function AgentDiscoveryModal({
  open,
  roles,
  activeRoleId,
  onSelect,
  onClose,
}: {
  open: boolean;
  roles: RoleConfig[];
  activeRoleId: string;
  onSelect: (id: string) => void;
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
      const prof = getProfessionMeta(role.profession).label.toLowerCase();
      return (
        role.name.toLowerCase().includes(q) ||
        role.tagline.toLowerCase().includes(q) ||
        prof.includes(q)
      );
    });
  }, [roles, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="انتخاب دستیار هوشمند"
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
              انتخاب دستیار هوشمند
            </h2>
            <p
              className="mt-0.5 text-[11px] leading-5 sm:text-xs"
              style={{ color: "var(--g-text-muted)" }}
            >
              هر دستیار لباس، شخصیت و انیمیشن‌های مخصوص به خود را دارد.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره انتخاب دستیار"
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
          className="border-b px-4 py-2.5 sm:px-5 sm:py-3"
          style={{ borderColor: "var(--g-border)" }}
        >
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="جستجو بر اساس نام، حرفه یا توضیح..."
            aria-label="جستجوی دستیار"
            className="min-h-[42px] w-full rounded-xl border px-3.5 py-2 text-sm outline-none transition focus:ring-2 focus:ring-[#35D6C8]/40"
            style={{
              backgroundColor: "var(--g-input-bg)",
              borderColor: "var(--g-border)",
              color: "var(--g-text)",
            }}
          />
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
              const isSelected = role.id === activeRoleId;
              return (
                <div
                  key={role.id}
                  className="flex flex-col gap-3 rounded-2xl border p-3.5 transition sm:flex-row sm:items-center sm:justify-between"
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
                        <h3 className="text-sm font-bold leading-6">
                          {role.name}
                        </h3>
                        {isSelected && (
                          <span
                            className="rounded-md px-1.5 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: "var(--g-surface-strong)",
                              color: "var(--g-accent-ink)",
                            }}
                          >
                            فعال
                          </span>
                        )}
                      </div>
                      <p
                        className="mt-0.5 line-clamp-2 text-xs leading-5 sm:line-clamp-1"
                        style={{ color: "var(--g-text-muted)" }}
                      >
                        {meta.label} · {OUTFIT_META[role.character.outfit]?.label}
                        {role.tagline || meta.defaultTagline
                          ? ` · ${role.tagline || meta.defaultTagline}`
                          : ""}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center">
                    <OceanLink
                      href={`/admin?role=${encodeURIComponent(role.id)}`}
                      className="tg-btn flex min-h-[42px] items-center justify-center whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold"
                      style={{
                        borderColor: "var(--g-border)",
                        backgroundColor: "var(--g-surface-strong)",
                        color: "var(--g-text-secondary)",
                      }}
                    >
                      شخصی‌سازی
                    </OceanLink>
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(role.id);
                        onClose();
                      }}
                      className="tg-btn flex min-h-[42px] items-center justify-center whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold"
                      style={{
                        backgroundColor: isSelected
                          ? "var(--g-surface-strong)"
                          : "var(--g-cta-bg)",
                        color: isSelected
                          ? "var(--g-text)"
                          : "var(--g-cta-text)",
                      }}
                    >
                      {isSelected ? "انتخاب‌شده" : "شروع گفتگو"}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function PersonalityBarsGrid({
  role,
  compact = false,
}: {
  role: RoleConfig;
  compact?: boolean;
}) {
  return (
    <div className={`grid grid-cols-2 ${compact ? "gap-x-3 gap-y-2" : "gap-x-3.5 gap-y-2.5"}`}>
      {PERSONALITY_TRAITS.map((trait) => {
        const value = Math.round(role.character.personality[trait.key] * 100);
        const visual = TRAIT_VISUALS[trait.key];
        return (
          <div key={trait.key} className="group space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span
                className="flex items-center gap-1 truncate"
                style={{ color: "var(--g-text-secondary)" }}
              >
                <TraitIcon trait={trait.key} className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-semibold">{trait.label}</span>
              </span>
              <span
                className="font-extrabold tabular-nums"
                style={{ color: "var(--g-text)" }}
              >
                {value}%
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--g-surface-muted)" }}
            >
              <div
                className="h-full rounded-full transition-all duration-500"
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
  );
}

function ChatSession({
  activeRole,
  roles,
  onSelectRole,
  onOpenDiscovery,
}: {
  activeRole: RoleConfig;
  roles: RoleConfig[];
  onSelectRole: (id: string) => void;
  onOpenDiscovery: () => void;
}) {
  const profession = getProfessionMeta(activeRole.profession);

  const [messages, setMessages] = useState<UiMessage[]>(() => [
    {
      id: `greeting-${activeRole.id}`,
      role: "assistant",
      content: activeRole.greeting,
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [charState, setCharState] = useState<CharacterState>("idle");
  const [playingAnim, setPlayingAnim] = useState<AnimationId>("idle");
  const [customStatus, setCustomStatus] = useState<string | null>(null);
  const [chatError, setChatError] = useState<ChatErrorState | null>(null);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  const [mobileTraitsExpanded, setMobileTraitsExpanded] = useState(false);
  const [mobileGorillaPos, setMobileGorillaPos] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const stageRef = useRef<GorillaHandle>(null);
  const mobileStageRef = useRef<GorillaHandle>(null);
  const desktopScrollRef = useRef<HTMLDivElement>(null);
  const mobileScrollRef = useRef<HTMLDivElement>(null);
  const mobileRootRef = useRef<HTMLDivElement>(null);
  const mobileGorillaSlotRef = useRef<HTMLDivElement>(null);
  const mobileGorillaRef = useRef<HTMLDivElement>(null);
  const mobileComposerRef = useRef<HTMLDivElement>(null);
  const prevGorillaModeRef = useRef<"idle" | "typing" | "waiting">("idle");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mountedRef = useRef(true);
  const sessionRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eatingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const playOnStages = useCallback(
    (id: AnimationId, options?: { force?: boolean; intensity?: number }) => {
      setPlayingAnim(id);
      stageRef.current?.play(id, options);
      mobileStageRef.current?.play(id, options);
    },
    [],
  );

  const keyboard = useMobileKeyboard();
  // Debounced typing flag (1000ms): true while the user edits, false on pause.
  const typing = useTypingActivity(input, 1000);
  const gorillaDockMode: "idle" | "typing" | "waiting" = !keyboard.isKeyboardOpen
    ? "idle"
    : typing.isTyping
      ? "typing"
      : "waiting";

  const typingReaction = useTypingReaction({
    text: input,
    disabled: busy,
    onReaction: (reaction) => {
      if (busy) return;
      stageRef.current?.playStudioReaction?.(reaction);
      mobileStageRef.current?.playStudioReaction?.(reaction);
      if (reaction.statusLabel) {
        setCustomStatus(reaction.statusLabel);
        if (reaction.emotion === "crying" || reaction.emotion === "sad") {
          setCharState("listening");
        }
      } else if (reaction.emotion === "crying" || reaction.emotion === "sad") {
        setCharState("listening");
        setCustomStatus("درک احساس غم... 😢");
      } else if (reaction.action === "fly" || reaction.action === "flap_wings") {
        setCustomStatus("در حال پرواز! ✈️");
      } else if (reaction.action === "eat") {
        setCustomStatus("به به! چه خوشمزه! 🍕");
      } else if (reaction.action === "steer") {
        setCustomStatus("در حال رانندگی 🚗");
      } else if (reaction.action === "dance" || reaction.action === "cheer") {
        setCustomStatus("هیجان و شادی! 🎉");
      } else if (reaction.emotion === "laughing") {
        setCustomStatus("خنده و شوخی 😄");
      } else if (reaction.action === "juggle_ball") {
        setCustomStatus("در حال بازی! ⚽");
      } else if (reaction.action === "type_laptop") {
        setCustomStatus("در حال کدنویسی 💻");
      } else if (reaction.action === "swim") {
        setCustomStatus("در حال شنا 🏊");
      } else if (reaction.action === "blow_kiss") {
        setCustomStatus("بوس و عشق! 😘");
      } else if (reaction.action === "wave") {
        setCustomStatus("سلام! 👋");
      }
    },
    onIdle: () => {
      if (busy) return;
      playOnStages("idle", { force: true });
      setCharState("idle");
      setCustomStatus(null);
    },
  });

  const clearTimers = useCallback(() => {
    if (statusTimer.current) {
      clearTimeout(statusTimer.current);
      statusTimer.current = null;
    }
    if (eatingTimer.current) {
      clearTimeout(eatingTimer.current);
      eatingTimer.current = null;
    }
  }, []);

  const scheduleIdle = useCallback(
    (ms: number) => {
      if (statusTimer.current) {
        clearTimeout(statusTimer.current);
      }
      statusTimer.current = setTimeout(() => {
        if (!mountedRef.current) return;
        playOnStages("idle", { force: true });
        setCharState("idle");
        setCustomStatus(null);
      }, ms);
    },
    [playOnStages],
  );

  const playTestAnimation = useCallback(
    (id: AnimationId) => {
      if (busy) return;
      clearTimers();
      if (id === "dance") {
        playDanceCelebrationSound();
      }
      playOnStages(id, { force: true, intensity: 1 });
      setCharState(
        id === "kiss_heart"
          ? "affectionate"
          : id === "middle_finger"
            ? "offended"
            : id === "waving"
              ? "waving"
              : id === "eating_banana"
                ? "eating"
                : "responding",
      );
      setCustomStatus(getAnimation(id).label);
      if (!getAnimation(id).loop) {
        scheduleIdle(animationHoldMs(id));
      } else {
        scheduleIdle(3600);
      }
    },
    [busy, clearTimers, playOnStages, scheduleIdle],
  );

  const handleGorillaCelebrate = useCallback(() => {
    clearTimers();
    playOnStages("dance", { force: true, intensity: 1 });
    setCharState("happy");
    setCustomStatus("شادی و رقص استوایی! 🍌🥥⭐💗");
    scheduleIdle(3200);
  }, [clearTimers, playOnStages, scheduleIdle]);

  useEffect(() => {
    mountedRef.current = true;
    const waveTimer = setTimeout(() => {
      if (mountedRef.current) {
        playOnStages("waving", { force: true });
        setCharState("waving");
        scheduleIdle(animationHoldMs("waving"));
      }
    }, 240);

    return () => {
      mountedRef.current = false;
      clearTimeout(waveTimer);
      clearTimers();
      abortRef.current?.abort();
    };
  }, [clearTimers, playOnStages, scheduleIdle]);

  useEffect(() => {
    desktopScrollRef.current?.scrollTo({
      top: desktopScrollRef.current.scrollHeight,
      behavior: "smooth",
    });
    mobileScrollRef.current?.scrollTo({
      top: mobileScrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, busy, chatError]);

  const resetChat = () => {
    sessionRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    clearTimers();
    setBusy(false);
    setChatError(null);
    setCancelNotice(null);
    setInput("");
    setMessages([
      { id: uid(), role: "assistant", content: activeRole.greeting },
    ]);
    playOnStages("waving", { force: true });
    setCharState("waving");
    setCustomStatus(null);
    scheduleIdle(1500);
  };

  const handleCancel = useCallback(() => {
    if (!busy) return;
    abortRef.current?.abort();
  }, [busy]);

  const handleSend = useCallback(
    async (forced?: string) => {
      const text = (forced ?? input).trim();
      if (!text || busy) return;

      const session = sessionRef.current;
      const history: ChatTurn[] = messages.slice(-10).map((message) => ({
        role: message.role,
        content: message.content,
      }));
      const userSentAffection = isAffectionateMessage(text);
      const userSentProfanity = isSexualProfanity(text);

      clearTimers();
      const hadLiveTypingProp = typingReaction.reset();
      setChatError(null);
      setCancelNotice(null);
      setBusy(true);
      if (!hadLiveTypingProp) {
        setCustomStatus(null);
      }
      if (forced === undefined) {
        setInput("");
      }

      setMessages((prev) => [...prev, { id: uid(), role: "user", content: text }]);

      if (userSentProfanity) {
        playOnStages("middle_finger", { force: true, intensity: 1 });
        setCharState("offended");
        setCustomStatus("اخم و واکنش تند 😠");
      } else if (userSentAffection) {
        playOnStages("kiss_heart", { force: true, intensity: 0.95 });
        setCharState("affectionate");
      } else if (!hadLiveTypingProp) {
        playOnStages("listening", { force: true, intensity: 0.85 });
        setCharState("listening");
      }

      const controller = new AbortController();
      abortRef.current = controller;

      eatingTimer.current = setTimeout(
        () => {
          if (
            !mountedRef.current ||
            session !== sessionRef.current ||
            controller.signal.aborted ||
            userSentProfanity
          ) {
            return;
          }
          playOnStages("eating_banana", { force: true, intensity: 1 });
          setCharState("eating");
        },
        hadLiveTypingProp ? 2400 : userSentAffection ? 900 : 140,
      );

      let assistantId: string | null = null;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role: activeRole,
            message: text,
            history,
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
          const code = errBody.code ?? "UPSTREAM_ERROR";
          const err = new Error(
            errBody.error ||
              "امکان ارتباط با سرویس هوش مصنوعی وجود ندارد. لطفاً دوباره تلاش کنید.",
          ) as Error & { code?: ChatErrorCode; httpStatus?: number };
          err.code = code;
          err.httpStatus = response.status;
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
            if (!mountedRef.current || session !== sessionRef.current) return;

            buffer += decoder.decode(value, { stream: true });
            const chunks = buffer.split("\n\n");
            buffer = chunks.pop() ?? "";

            for (const block of chunks) {
              const line = block
                .split("\n")
                .find((l) => l.startsWith("data:"));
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
                  event.error ||
                    "دریافت پاسخ از سرویس هوش مصنوعی با خطا متوقف شد.",
                ) as Error & { code?: ChatErrorCode };
                err.code = event.code ?? "STREAM_INTERRUPTED";
                throw err;
              }

              if (event.type === "partial" && typeof event.text === "string") {
                if (!assistantId) {
                  assistantId = uid();
                  const newId = assistantId;
                  setMessages((prev) => [
                    ...prev,
                    { id: newId, role: "assistant", content: event.text ?? "" },
                  ]);
                } else {
                  const currentId = assistantId;
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === currentId
                        ? { ...m, content: event.text ?? "" }
                        : m,
                    ),
                  );
                }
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
            const err = new Error(
              "ارتباط در میانه‌ی دریافت پاسخ قطع شد. لطفاً دوباره تلاش کنید.",
            ) as Error & { code?: ChatErrorCode };
            err.code = "STREAM_INTERRUPTED";
            throw err;
          }
        } else {
          const data = (await response.json()) as {
            reply?: unknown;
            character?: unknown;
          };
          if (typeof data.reply !== "string" || !data.reply.trim()) {
            const err = new Error(
              "پاسخ دریافتی از سرویس هوش مصنوعی معتبر نبود. لطفاً دوباره تلاش کنید.",
            ) as Error & { code?: ChatErrorCode };
            err.code = "INVALID_RESPONSE";
            throw err;
          }
          finalReply = data.reply.trim();
          finalMetaRaw = data.character as CharacterMeta | undefined;
        }

        if (!mountedRef.current || session !== sessionRef.current) return;
        clearTimers();

        if (!assistantId) {
          const newId = uid();
          assistantId = newId;
          setMessages((prev) => [
            ...prev,
            { id: newId, role: "assistant", content: finalReply },
          ]);
        } else {
          const currentId = assistantId;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === currentId ? { ...m, content: finalReply } : m,
            ),
          );
        }

        let normalized = normalizeCharacterMeta(
          finalMetaRaw,
          activeRole.animations,
        );
        if (userSentProfanity) {
          normalized = {
            emotion: "offended",
            animation: "middle_finger",
            intensity: 1,
          };
        } else if (
          userSentAffection &&
          activeRole.animations.includes("kiss_heart") &&
          normalized.animation !== "dance"
        ) {
          normalized = {
            emotion: "affectionate",
            animation: "kiss_heart",
            intensity: Math.max(normalized.intensity, 0.9),
          };
        }

        const calibratedIntensity = derivePersonalityIntensity(
          normalized.intensity,
          activeRole.character.personality,
          normalized.emotion,
        );

        playOnStages(normalized.animation, {
          force: true,
          intensity: calibratedIntensity,
        });
        setCharState(
          normalized.emotion === "eating"
            ? "happy"
            : (normalized.emotion as CharacterState),
        );
        setCustomStatus(
          `${EMOTION_EMOJI[normalized.emotion]} ${EMOTION_LABEL[normalized.emotion]}`,
        );

        scheduleIdle(animationHoldMs(normalized.animation));
      } catch (error) {
        clearTimers();
        if (!mountedRef.current || session !== sessionRef.current) return;

        if (assistantId) {
          const incompleteId = assistantId;
          setMessages((prev) => prev.filter((m) => m.id !== incompleteId));
        }

        if (controller.signal.aborted) {
          playOnStages("idle", { force: true });
          setCharState("idle");
          setCustomStatus(null);
          setCancelNotice("تولید پاسخ متوقف شد.");
          setInput((current) => (current.trim() ? current : text));
          return;
        }

        const code: ChatErrorCode =
          error && typeof error === "object" && "code" in error
            ? ((error as { code?: ChatErrorCode }).code ?? "NETWORK_ERROR")
            : "NETWORK_ERROR";
        const httpStatus =
          error && typeof error === "object" && "httpStatus" in error
            ? (error as { httpStatus?: number }).httpStatus
            : undefined;

        console.error(
          `[gorilai/chat] Request failed [${code}]${httpStatus ? ` (HTTP ${httpStatus})` : ""}: ${ENGLISH_ERROR_LOG[code] ?? "Unexpected chat failure"}`,
        );

        if (userSentProfanity) {
          playOnStages("middle_finger", { force: true, intensity: 1 });
          setCharState("offended");
          setCustomStatus("اخم و واکنش تند 😠");
        } else {
          playOnStages("sad", { force: true, intensity: 0.85 });
          setCharState("error");
          setCustomStatus(null);
        }

        setChatError({
          message: getFriendlyNetworkError(error),
          code,
          retryPrompt: text,
        });
        scheduleIdle(2800);
      } finally {
        clearTimeout(eatingTimer.current ?? undefined);
        eatingTimer.current = null;
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (mountedRef.current && session === sessionRef.current) {
          setBusy(false);
        }
      }
    },
    [
      activeRole,
      busy,
      clearTimers,
      input,
      messages,
      playOnStages,
      scheduleIdle,
    ],
  );

  const lastMessage = messages[messages.length - 1];
  const lastAssistantMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "assistant") return messages[i];
    }
    return messages[0];
  }, [messages]);

  const accessoryLabels = useMemo(
    () =>
      activeRole.character.accessories
        .map((id) => ACCESSORY_META[id]?.label)
        .filter((label): label is string => Boolean(label)),
    [activeRole.character.accessories],
  );

  const topTraits = useMemo(() => {
    return [...PERSONALITY_TRAITS]
      .sort(
        (a, b) =>
          activeRole.character.personality[b.key] -
          activeRole.character.personality[a.key],
      )
      .slice(0, 2);
  }, [activeRole.character.personality]);

  const showSuggestions = messages.length <= 1 && !busy && !chatError;
  const activeStatusText = customStatus ?? STATE_LABEL[charState];
  const showHeartsOverlay =
    charState === "affectionate" || playingAnim === "kiss_heart";
  const mobileDockStatusText =
    gorillaDockMode === "typing"
      ? "در حال تایپ..."
      : "گوریلای منتظر موز... 🍌";

  // Keyboard-open: smoothly bring the latest message back into view.
  useEffect(() => {
    if (!keyboard.isKeyboardOpen) return;
    const timer = window.setTimeout(() => {
      const scroller = mobileScrollRef.current;
      if (!scroller) return;
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [keyboard.isKeyboardOpen]);

  // Trigger the gorilla's docked behavioral states using existing engine states:
  // typing -> type_laptop (looking down at the keyboard), waiting -> natural idle,
  // keyboard closed -> back to idle. Never interrupts an active reply reaction.
  useEffect(() => {
    const prev = prevGorillaModeRef.current;
    prevGorillaModeRef.current = gorillaDockMode;
    if (busy) return;
    if (gorillaDockMode === "idle" && prev === "idle") return;
    mobileStageRef.current?.setDockBehavior?.(gorillaDockMode);
  }, [busy, gorillaDockMode]);

  // Position the single Gorilla layer: in the top header slot while the keyboard is
  // closed, and just above the composer while the keyboard is open. Only transform
  // changes, so the move stays GPU-friendly.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const root = mobileRootRef.current;
    if (!root) return;
    let raf = 0;

    const measure = () => {
      const rootRect = root.getBoundingClientRect();
      const gorillaEl = mobileGorillaRef.current;
      const size = gorillaEl?.offsetWidth || 84;
      let next: { x: number; y: number } | null = null;

      if (keyboard.isKeyboardOpen) {
        const composer = mobileComposerRef.current;
        if (composer) {
          const rect = composer.getBoundingClientRect();
          next = {
            x: Math.max(4, Math.round(rect.right - rootRect.left - size - 6)),
            y: Math.max(0, Math.round(rect.top - rootRect.top - size + 10)),
          };
        }
      } else {
        const slot = mobileGorillaSlotRef.current;
        if (slot) {
          const rect = slot.getBoundingClientRect();
          next = {
            x: Math.round(rect.left - rootRect.left),
            y: Math.round(rect.top - rootRect.top),
          };
        }
      }

      if (!next) return;
      setMobileGorillaPos((prev) =>
        prev && prev.x === next.x && prev.y === next.y ? prev : next,
      );
    };

    const scheduleMeasure = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(measure);
    };

    scheduleMeasure();
    const t1 = window.setTimeout(measure, 120);
    const t2 = window.setTimeout(measure, 380);
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(scheduleMeasure)
        : null;
    observer?.observe(root);
    if (mobileComposerRef.current) observer?.observe(mobileComposerRef.current);
    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("orientationchange", scheduleMeasure);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("orientationchange", scheduleMeasure);
    };
  }, [
    keyboard.isKeyboardOpen,
    keyboard.viewportHeight,
    keyboard.offsetTop,
    mobileTraitsExpanded,
    showSuggestions,
    chatError,
    busy,
  ]);

  return (
    <>
      <main className="mx-auto flex min-h-0 w-full max-w-[1380px] flex-1 flex-col overflow-hidden px-2 py-1.5 sm:px-5 md:block md:flex-none md:overflow-visible md:py-3.5 md:pb-4">
        {/* Frosted Outer Shell allowing blurred tropical beach behind & around */}
        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl border p-2 sm:p-3 md:block md:flex-none md:overflow-visible md:p-3.5"
          style={{
            backgroundColor: "rgba(255, 255, 255, 0.06)",
            borderColor: "var(--g-border)",
            boxShadow: "var(--g-shadow)",
          }}
        >
          {/* ================================================================
              MOBILE LAYOUT (< md): Viewport-locked Flex Shell with Internal
              Scroll + Floating Transparent Gorilla above Bottom-Right Composer
              (desktop md+ layout completely untouched)
             ================================================================ */}
          <div
            ref={mobileRootRef}
            className="relative flex min-h-0 flex-1 flex-col gap-2 md:hidden"
          >
          {/* Segmented Top Switch (گفتگو / دستیارها / شخصی‌سازی) — hidden while the keyboard is open so the header collapses */}
          {!keyboard.isKeyboardOpen && (
          <div
            className="glass-soft grid grid-cols-3 gap-1 rounded-2xl border p-1"
            style={{
              backgroundColor: "var(--g-surface-soft)",
              borderColor: "var(--g-border)",
            }}
          >
            <button
              type="button"
              onClick={resetChat}
              className="tg-btn min-h-[38px] rounded-xl py-1.5 text-xs font-extrabold"
              style={{
                backgroundColor: "var(--g-accent-soft)",
                color: "var(--g-text)",
              }}
            >
              گفتگو
            </button>
            <button
              type="button"
              onClick={onOpenDiscovery}
              className="tg-btn min-h-[38px] rounded-xl py-1.5 text-xs font-semibold"
              style={{ color: "var(--g-text-secondary)" }}
            >
              دستیارها
            </button>
            <OceanLink
              href={`/admin?role=${encodeURIComponent(activeRole.id)}`}
              className="tg-btn flex min-h-[38px] items-center justify-center rounded-xl py-1.5 text-xs font-semibold"
              style={{ color: "var(--g-text-secondary)" }}
            >
              شخصی‌سازی
            </OceanLink>
          </div>
          )}

          {/* Mobile Top Header Card: compact full-body gorilla slot when the keyboard
              is closed; collapses to a compact status bar while the keyboard is open */}
          <section
            aria-label="وضعیت زنده دستیار"
            className="glass-soft flex items-center justify-between gap-2 rounded-2xl border shadow-sm transition-all duration-200"
            style={{
              backgroundColor: "var(--g-assistant-bubble)",
              borderColor: "var(--g-border)",
              color: "var(--g-text)",
              paddingInline: keyboard.isKeyboardOpen ? 12 : 10,
              paddingBlock: keyboard.isKeyboardOpen ? 6 : 6,
            }}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold">
                <span
                  className="truncate"
                  style={{ color: "var(--g-accent-ink)" }}
                >
                  {activeRole.name}
                </span>
                <span aria-hidden="true">
                  {keyboard.isKeyboardOpen
                    ? gorillaDockMode === "typing"
                      ? "⌨️"
                      : "🍌"
                    : STATE_ICON[charState]}
                </span>
              </div>
              <p
                className={`truncate font-bold leading-4 ${
                  keyboard.isKeyboardOpen ? "text-[10px]" : "text-[10.5px]"
                }`}
                style={{
                  color:
                    charState === "error" || charState === "offended"
                      ? "var(--g-danger-text)"
                      : "var(--g-text-secondary)",
                }}
              >
                {keyboard.isKeyboardOpen && !busy
                  ? mobileDockStatusText
                  : activeStatusText}
              </p>
            </div>

            {/* Compact live waveform in the keyboard-open bar */}
            {keyboard.isKeyboardOpen && (
              <div className="w-[64px] shrink-0">
                <EcgWaveformVisual
                  active={busy || typing.isTyping || playingAnim !== "idle"}
                />
              </div>
            )}

            {!keyboard.isKeyboardOpen && (
              <ActivityRingsVisual
                empathy={activeRole.character.personality.empathy}
                friendliness={activeRole.character.personality.friendliness}
                creativity={activeRole.character.personality.creativity}
              />
            )}

            {/* Reserved slot for the full-body gorilla at the end of the closed-keyboard header */}
            <div
              ref={mobileGorillaSlotRef}
              aria-hidden="true"
              className={`shrink-0 transition-[width,height] duration-300 ${
                keyboard.isKeyboardOpen
                  ? "h-0 w-0"
                  : "h-[84px] w-[84px] min-[390px]:h-[94px] min-[390px]:w-[94px]"
              }`}
            />
          </section>

          {/* Mobile Middle Scrollable Content (internal scroll only) */}
          {showSuggestions ? (
            <div
              ref={mobileScrollRef}
              className={`chat-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto ${
                keyboard.isKeyboardOpen ? "pb-28" : "pb-4"
              }`}
            >
              {/* 3 Starter Suggestion Cards */}
              <div className="grid grid-cols-3 gap-2">
                {profession.suggestions.slice(0, 3).map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    disabled={busy}
                    onClick={() => handleSend(suggestion)}
                    className="tg-btn glass-soft group flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-2.5 text-center disabled:opacity-40"
                    style={{
                      borderColor: "var(--g-border)",
                      backgroundColor: "var(--g-surface)",
                      color: "var(--g-text)",
                    }}
                  >
                    <SuggestionIcon text={suggestion} />
                    <span className="line-clamp-3 text-[11px] font-semibold leading-4">
                      {suggestion}
                    </span>
                  </button>
                ))}
              </div>

              {/* 6-Trait Personality Card */}
              <section
                aria-label="شاخص‌های شخصیت دستیار"
                className="glass-soft rounded-2xl border p-3"
                style={{
                  backgroundColor: "var(--g-surface)",
                  borderColor: "var(--g-border)",
                }}
              >
                <PersonalityBarsGrid role={activeRole} compact />
              </section>
            </div>
          ) : (
            <section
              aria-label="پیام‌های گفتگو"
              className="glass-soft flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border"
              style={{
                backgroundColor: "var(--g-surface)",
                borderColor: "var(--g-border)",
              }}
            >
              <div
                className="flex shrink-0 items-center justify-between border-b px-3 py-2 text-[11px]"
                style={{ borderColor: "var(--g-border)" }}
              >
                <button
                  type="button"
                  onClick={() => setMobileTraitsExpanded((v) => !v)}
                  className="font-bold"
                  style={{ color: "var(--g-accent-ink)" }}
                >
                  {mobileTraitsExpanded ? "بستن شخصیت ▴" : "شخصیت و پوشش ▾"}
                </button>
                <button
                  type="button"
                  onClick={resetChat}
                  className="font-semibold"
                  style={{ color: "var(--g-text-secondary)" }}
                >
                  گفتگوی جدید
                </button>
              </div>

              {mobileTraitsExpanded && (
                <div
                  className="shrink-0 border-b p-3"
                  style={{ borderColor: "var(--g-border)" }}
                >
                  <PersonalityBarsGrid role={activeRole} compact />
                </div>
              )}

              <div
                ref={mobileScrollRef}
                className={`chat-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-3 ${
                  keyboard.isKeyboardOpen ? "pb-28" : "pb-3"
                }`}
              >
                {messages.map((message) => {
                  const isUser = message.role === "user";
                  const isStreaming =
                    busy &&
                    message.id === lastMessage?.id &&
                    message.role === "assistant";
                  return (
                    <div
                      key={message.id}
                      className={`bubble-in flex ${
                        isUser ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-6 shadow-sm ${
                          isUser
                            ? "rounded-be-sm font-medium"
                            : "glass-soft rounded-bs-sm border"
                        }`}
                        style={
                          isUser
                            ? {
                                background: "var(--g-user-bubble-bg)",
                                color: "var(--g-user-bubble-text)",
                              }
                            : {
                                backgroundColor: "var(--g-assistant-bubble)",
                                borderColor: "var(--g-border)",
                                color: "var(--g-text)",
                              }
                        }
                      >
                        <p
                          className={`whitespace-pre-wrap break-words ${
                            isStreaming ? "typing-caret" : ""
                          }`}
                        >
                          {message.content}
                        </p>
                      </div>
                    </div>
                  );
                })}

                {busy && lastMessage?.role === "user" && (
                  <div className="bubble-in flex items-center gap-2 text-xs">
                    <span className="spinner h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent" />
                    <span style={{ color: "var(--g-text-secondary)" }}>
                      در حال دریافت پاسخ...
                    </span>
                  </div>
                )}

                {chatError && (
                  <div
                    role="alert"
                    className="bubble-in rounded-xl border p-3 text-xs"
                    style={{
                      backgroundColor: "var(--g-danger-bg)",
                      borderColor: "var(--g-danger-border)",
                      color: "var(--g-danger-text)",
                    }}
                  >
                    <p className="font-bold">{chatError.message}</p>
                    <button
                      type="button"
                      onClick={() => handleSend(chatError.retryPrompt)}
                      className="mt-2 rounded-lg px-3 py-1.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: "var(--g-cta-bg)",
                        color: "var(--g-cta-text)",
                      }}
                    >
                      تلاش مجدد
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Mobile Bottom Composer Dock (always inside viewport, right above the mobile nav or keyboard) */}
          <div ref={mobileComposerRef} className="relative z-30 shrink-0 pt-1">
            {/* Mobile Frosted Composer Bar */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleSend();
              }}
              className="glass-soft relative z-20 flex items-center gap-1.5 rounded-2xl border p-1.5 shadow-lg backdrop-blur-xl"
              style={{
                backgroundColor: "var(--g-input-bg)",
                borderColor: "var(--g-border-strong)",
              }}
            >
              <input
                type="text"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key.length === 1 ||
                    event.key === "Backspace" ||
                    event.key === "Delete"
                  ) {
                    typing.markTyping();
                  }
                }}
                placeholder={`پیامی برای ${activeRole.name} بنویس...`}
                maxLength={3000}
                aria-label="متن پیام"
                className="min-h-[42px] min-w-0 flex-1 bg-transparent px-2.5 py-2 text-[16px] leading-5 outline-none placeholder:text-[13px] placeholder:opacity-65"
                style={{ color: "var(--g-text)" }}
              />
              {busy ? (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="tg-btn min-h-[42px] shrink-0 rounded-xl border px-3.5 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: "var(--g-danger-bg)",
                    borderColor: "var(--g-danger-border)",
                    color: "var(--g-danger-text)",
                  }}
                >
                  توقف
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="tg-btn group flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-45"
                  style={{
                    backgroundColor: "var(--g-cta-bg)",
                    color: "var(--g-cta-text)",
                    boxShadow: input.trim()
                      ? "0 6px 16px -4px var(--g-cta-glow)"
                      : "none",
                  }}
                >
                  <SendPaperPlaneIcon className="h-3.5 w-3.5" />
                  <span>ارسال</span>
                </button>
              )}
            </form>
          </div>

          {/* Single animated Gorilla layer. GPU transform moves it between the top
              header slot (keyboard closed) and the dock just above the composer
              (keyboard open). pointer-events stay off while docked over the chat so
              message scrolling is never blocked. */}
          <div
            ref={mobileGorillaRef}
            aria-label="نمایش زنده شخصیت گوریل"
            className={`absolute left-0 top-0 z-40 h-[84px] w-[84px] will-change-transform transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] min-[390px]:h-[94px] min-[390px]:w-[94px] ${
              keyboard.isKeyboardOpen
                ? "pointer-events-none"
                : "pointer-events-auto"
            } ${mobileGorillaPos ? "opacity-100" : "opacity-0"}`}
            style={{
              transform: mobileGorillaPos
                ? `translate3d(${mobileGorillaPos.x}px, ${mobileGorillaPos.y}px, 0)`
                : "translate3d(0, 0, 0)",
              transition: mobileGorillaPos ? undefined : "none",
            }}
          >
            <GorillaStage
              ref={mobileStageRef}
              role={activeRole}
              onCelebrate={handleGorillaCelebrate}
              zoom={1.08}
              className="h-full w-full bg-transparent drop-shadow-[0_10px_18px_rgba(0,0,0,0.28)]"
            />
            {showHeartsOverlay && <FloatingHeartsOverlay />}
          </div>
        </div>

        {/* ================================================================
            TABLET & LAPTOP LAYOUT (md+):
            RIGHT Column: Chat Workspace + Suggestion Cards + Visual Strip + Composer
            LEFT Column: Big Gorilla Stage + 4 Reaction Buttons + 6 Personality Bars + Action Buttons
           ================================================================ */}
        <div className="hidden md:grid md:h-[calc(100dvh-6.3rem)] md:grid-cols-[minmax(0,1fr)_326px] md:gap-4 lg:grid-cols-[minmax(0,1fr)_366px] xl:grid-cols-[minmax(0,1fr)_390px]">
          {/* ---------------- Main Chat Panel (RIGHT in RTL) ---------------- */}
          <section
            aria-label="گفتگو با دستیار"
            className="glass-soft flex min-h-0 flex-col overflow-hidden rounded-2xl border"
            style={{
              backgroundColor: "var(--g-surface)",
              borderColor: "var(--g-border)",
            }}
          >
            {/* Chat Header */}
            <header
              className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5"
              style={{ borderColor: "var(--g-border)" }}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="tg-btn anim-float grid h-10 w-10 shrink-0 place-items-center rounded-xl border text-lg"
                  style={{
                    borderColor: "var(--g-border-strong)",
                    backgroundColor: "var(--g-surface-soft)",
                  }}
                  aria-hidden="true"
                >
                  {profession.icon}
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-sm font-extrabold sm:text-base">
                    {activeRole.name}
                  </h1>
                  <p
                    className="truncate text-xs"
                    style={{ color: "var(--g-text-muted)" }}
                  >
                    {profession.label}
                    {activeRole.tagline ? ` · ${activeRole.tagline}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div className="relative">
                  <select
                    value={activeRole.id}
                    onChange={(event) => onSelectRole(event.target.value)}
                    aria-label="انتخاب سریع دستیار"
                    className="max-w-[175px] cursor-pointer appearance-none rounded-xl border py-2 pe-7 ps-3 text-xs font-semibold outline-none transition"
                    style={{
                      backgroundColor: "var(--g-input-bg)",
                      borderColor: "var(--g-border)",
                      color: "var(--g-text)",
                    }}
                  >
                    {roles.map((role) => (
                      <option key={role.id} value={role.id}>
                        {getProfessionMeta(role.profession).icon} {role.name}
                      </option>
                    ))}
                  </select>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-[10px]"
                    style={{ color: "var(--g-text-muted)" }}
                  >
                    ▾
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onOpenDiscovery}
                  className="tg-btn whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{
                    borderColor: "var(--g-border)",
                    backgroundColor: "var(--g-surface-muted)",
                    color: "var(--g-text-secondary)",
                  }}
                >
                  کاوش دستیارها
                </button>

                <button
                  type="button"
                  onClick={resetChat}
                  className="tg-btn whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{
                    borderColor: "var(--g-border)",
                    backgroundColor: "var(--g-surface-muted)",
                    color: "var(--g-text-secondary)",
                  }}
                >
                  گفتگوی جدید
                </button>
              </div>
            </header>

            {/* Messages Scroll Area */}
            <div
              ref={desktopScrollRef}
              className="chat-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4"
            >
              {messages.map((message) => {
                const isUser = message.role === "user";
                const isStreaming =
                  busy &&
                  message.id === lastMessage?.id &&
                  message.role === "assistant";

                return (
                  <div
                    key={message.id}
                    className={`bubble-in flex items-end gap-2.5 ${
                      isUser ? "justify-end" : "justify-start"
                    }`}
                  >
                    {!isUser && (
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border text-sm shadow-sm"
                        style={{
                          borderColor: "var(--g-border)",
                          backgroundColor: "var(--g-surface-soft)",
                        }}
                        aria-hidden="true"
                      >
                        🦍
                      </span>
                    )}

                    <div
                      className={`max-w-[78%] rounded-2xl px-4 py-3 text-[13.5px] leading-7 shadow-sm ${
                        isUser
                          ? "rounded-be-sm font-medium"
                          : "glass-soft rounded-bs-sm border"
                      }`}
                      style={
                        isUser
                          ? {
                              background: "var(--g-user-bubble-bg)",
                              color: "var(--g-user-bubble-text)",
                            }
                          : {
                              backgroundColor: "var(--g-assistant-bubble)",
                              borderColor: "var(--g-border)",
                              color: "var(--g-text)",
                            }
                      }
                    >
                      <p
                        className={`whitespace-pre-wrap break-words ${
                          isStreaming ? "typing-caret" : ""
                        }`}
                      >
                        {message.content}
                      </p>
                    </div>
                  </div>
                );
              })}

              {busy && lastMessage?.role === "user" && (
                <div className="bubble-in flex items-center gap-2.5">
                  <span
                    className="anim-float grid h-8 w-8 shrink-0 place-items-center rounded-xl border text-sm"
                    style={{
                      borderColor: "var(--g-border-strong)",
                      backgroundColor: "var(--g-accent-soft)",
                    }}
                    aria-hidden="true"
                  >
                    {charState === "affectionate" ? "😘" : "🍌"}
                  </span>
                  <div
                    className="glass-soft flex items-center gap-2.5 rounded-2xl rounded-bs-sm border px-4 py-3 text-xs font-medium"
                    style={{
                      backgroundColor: "var(--g-assistant-bubble)",
                      borderColor: "var(--g-border)",
                      color: "var(--g-text-secondary)",
                    }}
                  >
                    <span
                      className="spinner h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent"
                      aria-hidden="true"
                    />
                    <span>در حال دریافت پاسخ از هوش مصنوعی...</span>
                  </div>
                </div>
              )}

              {chatError && (
                <div
                  role="alert"
                  className="bubble-in glass-soft rounded-2xl border p-4"
                  style={{
                    backgroundColor: "var(--g-danger-bg)",
                    borderColor: "var(--g-danger-border)",
                    color: "var(--g-danger-text)",
                  }}
                >
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 text-base" aria-hidden="true">
                      ⚠️
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold">
                        خطا در دریافت پاسخ هوش مصنوعی
                      </p>
                      <p className="mt-1 text-xs leading-6">{chatError.message}</p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSend(chatError.retryPrompt)}
                          className="tg-btn rounded-xl px-3.5 py-2 text-xs font-bold"
                          style={{
                            backgroundColor: "var(--g-cta-bg)",
                            color: "var(--g-cta-text)",
                          }}
                        >
                          تلاش مجدد
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInput(chatError.retryPrompt);
                            setChatError(null);
                            inputRef.current?.focus();
                          }}
                          className="tg-btn rounded-xl border px-3 py-2 text-xs font-semibold"
                          style={{
                            borderColor: "var(--g-danger-border)",
                          }}
                        >
                          بازگردانی متن به کادر پیام
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {cancelNotice && !chatError && (
                <div
                  role="status"
                  className="bubble-in flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                  style={{
                    borderColor: "var(--g-border)",
                    backgroundColor: "var(--g-surface-muted)",
                    color: "var(--g-text-secondary)",
                  }}
                >
                  <span>{cancelNotice}</span>
                  <button
                    type="button"
                    onClick={() => setCancelNotice(null)}
                    className="text-xs font-semibold hover:underline"
                  >
                    بستن
                  </button>
                </div>
              )}

              {/* 3-Card Interactive Suggestion Prompts */}
              {showSuggestions && (
                <div className="pt-1">
                  <p
                    className="mb-2.5 text-xs font-bold"
                    style={{ color: "var(--g-text-muted)" }}
                  >
                    پیشنهادهای شروع گفتگو:
                  </p>
                  <div className="grid grid-cols-3 gap-3">
                    {profession.suggestions.slice(0, 3).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        disabled={busy}
                        onClick={() => handleSend(suggestion)}
                        className="tg-btn glass-soft group flex flex-col items-center justify-center gap-2.5 rounded-2xl border p-4 text-center disabled:opacity-40"
                        style={{
                          borderColor: "var(--g-border)",
                          backgroundColor: "var(--g-surface-soft)",
                          color: "var(--g-text)",
                        }}
                      >
                        <SuggestionIcon text={suggestion} />
                        <span className="line-clamp-3 text-xs font-semibold leading-5">
                          {suggestion}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Laptop 3-Card Live Personality & Waveform Strip (matching laptop mockup) */}
              {showSuggestions && (
                <div className="hidden grid-cols-3 gap-3 pt-1 xl:grid">
                  <div
                    className="glass-soft rounded-2xl border p-3.5"
                    style={{
                      backgroundColor: "var(--g-surface-soft)",
                      borderColor: "var(--g-border)",
                    }}
                  >
                    <p
                      className="mb-2 text-[11px] font-bold"
                      style={{ color: "var(--g-text-muted)" }}
                    >
                      ویژگی‌های شاخص
                    </p>
                    <div className="space-y-2">
                      {topTraits.map((trait) => {
                        const pct = Math.round(
                          activeRole.character.personality[trait.key] * 100,
                        );
                        return (
                          <div key={trait.key} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="flex items-center gap-1 font-semibold">
                                <TraitIcon trait={trait.key} className="h-3.5 w-3.5" />
                                <span>{trait.label}</span>
                              </span>
                              <span className="font-extrabold tabular-nums">
                                {pct}%
                              </span>
                            </div>
                            <div
                              className="h-1.5 overflow-hidden rounded-full"
                              style={{ backgroundColor: "var(--g-surface-muted)" }}
                            >
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${pct}%`,
                                  background: TRAIT_VISUALS[trait.key].gradient,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className="glass-soft flex flex-col justify-between rounded-2xl border p-3.5"
                    style={{
                      backgroundColor: "var(--g-surface-soft)",
                      borderColor: "var(--g-border)",
                    }}
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span style={{ color: "var(--g-text-muted)" }}>
                        پالس واکنش زنده
                      </span>
                      <LiveWaveform active={busy || playingAnim !== "idle"} />
                    </div>
                    <EcgWaveformVisual active={busy || playingAnim !== "idle"} />
                    <span
                      className="truncate text-[11px] font-semibold"
                      style={{ color: "var(--g-accent-ink)" }}
                    >
                      {activeStatusText}
                    </span>
                  </div>

                  <div
                    className="glass-soft flex items-center justify-between gap-2 rounded-2xl border p-3.5"
                    style={{
                      backgroundColor: "var(--g-surface-soft)",
                      borderColor: "var(--g-border)",
                    }}
                  >
                    <div>
                      <p
                        className="text-[11px] font-bold"
                        style={{ color: "var(--g-text-muted)" }}
                      >
                        توازن شخصیت
                      </p>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => playTestAnimation("kiss_heart")}
                        className="tg-btn mt-2 inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold"
                        style={{
                          borderColor: "var(--g-border-strong)",
                          backgroundColor: "var(--g-accent-soft)",
                          color: "var(--g-accent-ink)",
                        }}
                      >
                        <HeartKissIcon className="h-3.5 w-3.5" />
                        <span>بوس و قلب</span>
                      </button>
                    </div>
                    <ActivityRingsVisual
                      empathy={activeRole.character.personality.empathy}
                      friendliness={activeRole.character.personality.friendliness}
                      creativity={activeRole.character.personality.creativity}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Input Composer */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleSend();
              }}
              className="shrink-0 border-t px-4 py-3"
              style={{ borderColor: "var(--g-border)" }}
            >
              <div
                className="glass-soft flex items-end gap-2 rounded-2xl border p-1.5 transition focus-within:ring-2 focus-within:ring-[#35D6C8]/40"
                style={{
                  backgroundColor: "var(--g-input-bg)",
                  borderColor: "var(--g-border)",
                }}
              >
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={`پیامی برای ${activeRole.name} بنویس...`}
                  maxLength={3000}
                  aria-label="متن پیام"
                  className="max-h-32 min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-sm leading-6 outline-none placeholder:opacity-60"
                  style={{ color: "var(--g-text)" }}
                />

                {busy ? (
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="tg-btn flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-4 text-xs font-bold"
                    style={{
                      backgroundColor: "var(--g-danger-bg)",
                      borderColor: "var(--g-danger-border)",
                      color: "var(--g-danger-text)",
                    }}
                  >
                    توقف
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    className="tg-btn group flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-4 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-45"
                    style={{
                      backgroundColor: "var(--g-cta-bg)",
                      color: "var(--g-cta-text)",
                      boxShadow: input.trim()
                        ? "0 8px 18px -6px var(--g-cta-glow)"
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

          {/* ---------------- Desktop / Tablet Character Sidebar (LEFT in RTL) ---------------- */}
          <aside className="chat-scroll flex min-h-0 flex-col gap-3 overflow-y-auto">
            <div
              className="glass-soft flex flex-1 flex-col rounded-2xl border p-3.5"
              style={{
                backgroundColor: "var(--g-surface)",
                borderColor: "var(--g-border)",
              }}
            >
              {/* Transparent Interactive Stage (no rectangular fill behind character) */}
              <div className="relative overflow-visible rounded-2xl">
                <div className="flex items-center justify-between gap-2 px-3 pt-2.5">
                  <span
                    className="flex items-center gap-1.5 truncate text-[11px] font-bold"
                    style={{
                      color:
                        charState === "error"
                          ? "var(--g-danger-text)"
                          : "var(--g-accent-ink)",
                    }}
                  >
                    <span aria-hidden="true">{STATE_ICON[charState]}</span>
                    <span className="truncate">{activeStatusText}</span>
                  </span>
                  <LiveWaveform active={busy || playingAnim !== "idle"} />
                </div>

                {/* Transparent Bottom-Right Studio Gorilla (no box background behind sprite) */}
                <div className="relative px-2 pb-2 pt-2 bg-transparent">
                  <GorillaStage
                    ref={stageRef}
                    role={activeRole}
                    onCelebrate={handleGorillaCelebrate}
                    className="relative mx-auto max-w-[248px] lg:max-w-[270px] bg-transparent drop-shadow-[0_14px_24px_rgba(0,0,0,0.28)]"
                  />
                  {showHeartsOverlay && <FloatingHeartsOverlay />}

                  {/* Start Edge Reaction Buttons */}
                  <div className="pointer-events-none absolute inset-y-4 start-2.5 flex flex-col justify-between">
                    <TelegramReactionButton
                      disabled={busy}
                      active={playingAnim === "kiss_heart"}
                      onClick={() => playTestAnimation("kiss_heart")}
                      title="بوس و قلب"
                      ariaLabel="اجرای انیمیشن بوس و قلب"
                      accentBorder
                      className="pointer-events-auto h-9 w-9"
                    >
                      <HeartKissIcon className="h-4.5 w-4.5" />
                    </TelegramReactionButton>

                    <TelegramReactionButton
                      disabled={busy}
                      active={playingAnim === "dance"}
                      onClick={() => playTestAnimation("dance")}
                      title="رقص"
                      ariaLabel="اجرای انیمیشن رقص"
                      className="pointer-events-auto h-9 w-9"
                    >
                      <DanceSparkIcon
                        active={playingAnim === "dance"}
                        className="h-4.5 w-4.5"
                      />
                    </TelegramReactionButton>
                  </div>

                  {/* End Edge Reaction Buttons */}
                  <div className="pointer-events-none absolute inset-y-4 end-2.5 flex flex-col justify-between">
                    <TelegramReactionButton
                      disabled={busy}
                      active={playingAnim === "waving"}
                      onClick={() => playTestAnimation("waving")}
                      title="سلام"
                      ariaLabel="اجرای انیمیشن سلام"
                      className="pointer-events-auto h-9 w-9"
                    >
                      <WaveHandIcon
                        active={playingAnim === "waving"}
                        className="h-4.5 w-4.5"
                      />
                    </TelegramReactionButton>

                    <TelegramReactionButton
                      disabled={busy}
                      active={playingAnim === "eating_banana"}
                      onClick={() => playTestAnimation("eating_banana")}
                      title="موز خوردن"
                      ariaLabel="اجرای انیمیشن موز خوردن"
                      className="pointer-events-auto h-9 w-9"
                    >
                      <BananaIcon className="h-4.5 w-4.5" />
                    </TelegramReactionButton>
                  </div>
                </div>
              </div>

              {/* Agent Meta */}
              <div className="mt-3">
                <h2 className="truncate text-sm font-extrabold">
                  {activeRole.name}
                </h2>
                <p
                  className="mt-0.5 truncate text-xs"
                  style={{ color: "var(--g-text-muted)" }}
                >
                  {profession.label} ·{" "}
                  {OUTFIT_META[activeRole.character.outfit]?.label}
                </p>
                {accessoryLabels.length > 0 && (
                  <p
                    className="mt-1 truncate text-[11px]"
                    style={{ color: "var(--g-text-muted)" }}
                  >
                    اکسسوری‌ها: {accessoryLabels.join("، ")}
                  </p>
                )}
              </div>

              {/* 6 Personality Progress Bars matching mockup design */}
              <div
                className="mt-3 border-t pt-3"
                style={{ borderColor: "var(--g-border)" }}
              >
                <PersonalityBarsGrid role={activeRole} />
              </div>

              {/* Action Button linking to Studio & Animation Previews */}
              <div
                className="mt-3.5 border-t pt-3"
                style={{ borderColor: "var(--g-border)" }}
              >
                <OceanLink
                  href={`/admin?role=${encodeURIComponent(activeRole.id)}`}
                  className="tg-btn flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2.5 text-xs font-bold"
                  style={{
                    borderColor: "var(--g-border-strong)",
                    backgroundColor: "var(--g-accent-soft)",
                    color: "var(--g-accent-ink)",
                  }}
                >
                  <CustomizeToolsIcon className="h-4 w-4" />
                  <span>شخصی‌سازی دستیار و پیش‌نمایش انیمیشن‌ها</span>
                </OceanLink>
              </div>
            </div>
          </aside>
        </div>
        </div>
      </main>

      {/* Mobile Bottom Navigation Dock — sits cleanly in flex flow below composer (never overlaps input) */}
      <nav
        aria-label="ناوبری موبایل"
        className={`glass-panel mobile-no-blur pb-safe z-40 shrink-0 border-t px-2 pt-1.5 md:hidden ${
          keyboard.isKeyboardOpen ? "hidden" : ""
        }`}
        style={{
          backgroundColor: "var(--g-header-bg)",
          borderColor: "var(--g-border)",
        }}
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1 text-[10px] font-bold min-[390px]:text-[11px]">
          <button
            type="button"
            onClick={() => mobileScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1"
            style={{
              backgroundColor: "var(--g-accent-soft)",
              color: "var(--g-accent-ink)",
            }}
          >
            <ChatTabIcon active className="h-4 w-4" />
            <span>گفتگو</span>
          </button>

          <OceanLink
            href="/room"
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1"
            style={{ color: "var(--g-text-secondary)" }}
          >
            <AgentRoomIcon className="h-4 w-4" />
            <span>ایجنت روم</span>
          </OceanLink>

          <button
            type="button"
            onClick={onOpenDiscovery}
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1"
            style={{ color: "var(--g-text-secondary)" }}
          >
            <ExploreCompassIcon className="h-4 w-4" />
            <span>دستیارها</span>
          </button>

          <OceanLink
            href={`/admin?role=${encodeURIComponent(activeRole.id)}`}
            className="tg-btn group flex min-h-[44px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1"
            style={{ color: "var(--g-text-secondary)" }}
          >
            <CustomizeToolsIcon className="h-4 w-4" />
            <span>شخصی‌سازی</span>
          </OceanLink>
        </div>
      </nav>
    </>
  );
}

export function ChatWorkspace({
  requestedRoleId,
}: {
  requestedRoleId?: string;
}) {
  const { triggerWave } = useOceanWave();
  const { roles, activeRole, setActiveRole } = useRoles();
  const [discoveryOpen, setDiscoveryOpen] = useState(false);
  const keyboard = useMobileKeyboard();

  const effectiveRole = useMemo(() => {
    if (requestedRoleId) {
      const matched = roles.find((role) => role.id === requestedRoleId);
      if (matched) return matched;
    }
    return activeRole;
  }, [requestedRoleId, roles, activeRole]);

  const handleSelectRole = useCallback(
    (id: string) => {
      if (id === effectiveRole.id) return;
      triggerWave(() => {
        setActiveRole(id);
        if (typeof window !== "undefined" && window.location.search.includes("role=")) {
          window.history.replaceState(null, "", `/?role=${encodeURIComponent(id)}`);
        }
      });
    },
    [effectiveRole.id, setActiveRole, triggerWave],
  );

  return (
    <div
      className="relative z-10 flex h-dvh flex-col overflow-hidden max-md:fixed max-md:inset-x-0 max-md:top-[var(--mobile-vv-top,0px)] max-md:h-[var(--mobile-vvh,100dvh)] md:block md:h-auto md:min-h-dvh md:overflow-visible"
      style={
        keyboard.isKeyboardOpen && keyboard.viewportHeight > 0
          ? ({
              "--mobile-vvh": `${keyboard.viewportHeight}px`,
              "--mobile-vv-top": `${keyboard.offsetTop}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <AppHeader
        action={
          <OceanLink
            href={`/admin?role=${encodeURIComponent(effectiveRole.id)}`}
            className="tg-btn shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#35D6C8]"
            style={{
              backgroundColor: "var(--g-cta-bg)",
              color: "var(--g-cta-text)",
              boxShadow: "0 8px 20px -6px var(--g-cta-glow)",
            }}
          >
            شخصی‌سازی دستیار
          </OceanLink>
        }
      />

      <ChatSession
        key={effectiveRole.id}
        activeRole={effectiveRole}
        roles={roles}
        onSelectRole={handleSelectRole}
        onOpenDiscovery={() => setDiscoveryOpen(true)}
      />

      <AgentDiscoveryModal
        open={discoveryOpen}
        roles={roles}
        activeRoleId={effectiveRole.id}
        onSelect={handleSelectRole}
        onClose={() => setDiscoveryOpen(false)}
      />
    </div>
  );
}
