import { NextResponse } from "next/server";
import type {
  ChatErrorCode,
  ChatErrorResponse,
  ChatReply,
  ChatTurn,
  RoleConfig,
} from "@/lib/gorilai/types";
import {
  buildRoleSystemPrompt,
  toLocalRoleInfo,
  type LocalRoleInfo,
} from "@/lib/gorilai/chat/localEngine";
import {
  deriveCharacterMeta,
  isAffectionateMessage,
  isSexualProfanity,
  normalizeCharacterMeta,
  resolveAnimation,
} from "@/lib/gorilai/chat/emotion";
import {
  buildExtremeTraitReminder,
  computeOpenAITemperature,
  derivePersonalityIntensity,
} from "@/lib/gorilai/chat/personality";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const OPENAI_TIMEOUT_MS = 25_000;

interface OpenAIContent {
  reply?: unknown;
  character?: unknown;
}

class ChatApiError extends Error {
  readonly status: number;
  readonly code: ChatErrorCode;
  readonly logMessage: string;

  constructor(
    status: number,
    code: ChatErrorCode,
    message: string,
    logMessage: string,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.logMessage = logMessage;
  }
}

function sanitizeHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is ChatTurn =>
        !!item &&
        typeof item === "object" &&
        ((item as ChatTurn).role === "user" ||
          (item as ChatTurn).role === "assistant") &&
        typeof (item as ChatTurn).content === "string",
    )
    .slice(-10)
    .map((item) => ({
      role: item.role,
      content: item.content.slice(0, 2000),
    }));
}

function stripFences(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

function parseModelReply(
  rawContent: string,
  role: LocalRoleInfo,
  userMessage: string,
): ChatReply {
  const cleaned = stripFences(rawContent);
  if (!cleaned) {
    throw new ChatApiError(
      502,
      "INVALID_RESPONSE",
      "پاسخ دریافتی از سرویس هوش مصنوعی خالی بود. لطفاً دوباره تلاش کنید.",
      "OpenAI response content was empty after stripping markdown fences",
    );
  }

  let parsed: OpenAIContent | null = null;
  try {
    parsed = JSON.parse(cleaned) as OpenAIContent;
  } catch {
    parsed = null;
  }

  let reply = "";
  if (parsed && typeof parsed.reply === "string" && parsed.reply.trim()) {
    reply = parsed.reply.trim().slice(0, 4000);
  } else if (cleaned && !cleaned.startsWith("{")) {
    // Model returned plain text instead of JSON; accept non-empty prose safely.
    reply = cleaned.slice(0, 4000);
  }

  if (!reply) {
    throw new ChatApiError(
      502,
      "INVALID_RESPONSE",
      "ساختار پاسخ سرویس هوش مصنوعی معتبر نبود. لطفاً دوباره تلاش کنید.",
      "OpenAI JSON response lacked a non-empty reply field",
    );
  }

  let baseMeta = parsed?.character
    ? normalizeCharacterMeta(parsed.character, role.animations)
    : deriveCharacterMeta(userMessage, reply, {
        animations: role.animations,
        character: {
          base: "gorilla",
          outfit: "none",
          accessories: [],
          personality: role.personality,
        } as RoleConfig["character"],
      });

  if (isSexualProfanity(userMessage)) {
    baseMeta = {
      emotion: "offended",
      animation: "middle_finger",
      intensity: 1,
    };
  } else if (
    isAffectionateMessage(userMessage) &&
    role.animations.includes("kiss_heart") &&
    baseMeta.animation !== "dance"
  ) {
    baseMeta = {
      emotion: "affectionate",
      animation: resolveAnimation("kiss_heart", "affectionate", role.animations),
      intensity: Math.max(baseMeta.intensity, 0.85),
    };
  } else if (
    role.personality.humor >= 0.85 &&
    (baseMeta.emotion === "neutral" || baseMeta.emotion === "thinking")
  ) {
    const humorAnim = role.animations.includes("laughing")
      ? "laughing"
      : role.animations.includes("tongue_out")
        ? "tongue_out"
        : baseMeta.animation;
    const humorEmotion = humorAnim === "tongue_out" ? "playful" : "laughing";
    baseMeta = {
      emotion: humorEmotion,
      animation: resolveAnimation(humorAnim, humorEmotion, role.animations),
      intensity: Math.max(baseMeta.intensity, 0.85),
    };
  }

  const character = {
    ...baseMeta,
    intensity: derivePersonalityIntensity(
      baseMeta.intensity,
      role.personality,
      baseMeta.emotion,
    ),
  };

  return { reply, character };
}

function mapUpstreamStatusToError(status: number): ChatApiError {
  if (status === 401 || status === 403) {
    return new ChatApiError(
      502,
      "AUTH_ERROR",
      "احراز هویت سرویس هوش مصنوعی ناموفق بود. لطفاً اعتبار کلید API سرور را بررسی کنید.",
      `OpenAI authentication failed with upstream HTTP ${status}`,
    );
  }
  if (status === 429) {
    return new ChatApiError(
      429,
      "RATE_LIMIT",
      "تعداد درخواست‌ها به سرویس هوش مصنوعی بیش از حد مجاز است. چند لحظه صبر کنید و دوباره تلاش کنید.",
      "OpenAI API rate limit exceeded (HTTP 429)",
    );
  }
  if (status >= 500) {
    return new ChatApiError(
      502,
      "UPSTREAM_ERROR",
      "سرویس هوش مصنوعی موقتاً در دسترس نیست. لطفاً چند لحظه بعد دوباره تلاش کنید.",
      `OpenAI upstream server error (HTTP ${status})`,
    );
  }
  return new ChatApiError(
    502,
    "INVALID_RESPONSE",
    "درخواست توسط سرویس هوش مصنوعی رد شد. لطفاً دوباره تلاش کنید.",
    `OpenAI rejected request with HTTP ${status}`,
  );
}

function classifyThrownError(
  error: unknown,
  clientAborted: boolean,
): ChatApiError {
  if (error instanceof ChatApiError) return error;

  if (clientAborted) {
    return new ChatApiError(
      499,
      "CANCELLED",
      "درخواست توسط کاربر متوقف شد.",
      "Client aborted chat request",
    );
  }

  if (
    error instanceof DOMException &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  ) {
    return new ChatApiError(
      504,
      "TIMEOUT",
      "زمان انتظار برای پاسخ هوش مصنوعی به پایان رسید. لطفاً دوباره تلاش کنید.",
      `Upstream request timed out (${error.name})`,
    );
  }

  if (error instanceof Error && error.name === "TimeoutError") {
    return new ChatApiError(
      504,
      "TIMEOUT",
      "زمان انتظار برای پاسخ هوش مصنوعی به پایان رسید. لطفاً دوباره تلاش کنید.",
      "Upstream request timed out (TimeoutError)",
    );
  }

  const reason = error instanceof Error ? error.message : "Unknown network error";
  return new ChatApiError(
    503,
    "NETWORK_ERROR",
    "امکان اتصال به سرویس هوش مصنوعی وجود ندارد. لطفاً دوباره تلاش کنید.",
    `Network failure contacting OpenAI upstream: ${reason}`,
  );
}

function createUpstreamSignal(requestSignal: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(OPENAI_TIMEOUT_MS);
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([requestSignal, timeoutSignal]);
  }
  return timeoutSignal;
}

/**
 * Extract partial `"reply": "..."` string progress from an accumulating JSON
 * stream so the UI can stream tokens cleanly without exposing JSON syntax.
 */
function extractPartialJsonReply(buffer: string): string | null {
  const keyMatch = /"reply"\s*:\s*"/.exec(buffer);
  if (!keyMatch) return null;
  let i = keyMatch.index + keyMatch[0].length;
  let out = "";
  while (i < buffer.length) {
    const ch = buffer[i];
    if (ch === '"') return out;
    if (ch === "\\") {
      if (i + 1 >= buffer.length) break;
      const next = buffer[i + 1];
      if (next === "n") out += "\n";
      else if (next === "t") out += "\t";
      else if (next === "r") out += "\r";
      else if (next === '"' || next === "\\" || next === "/") out += next;
      else if (next === "u" && i + 5 < buffer.length) {
        const codePoint = Number.parseInt(buffer.slice(i + 2, i + 6), 16);
        if (!Number.isNaN(codePoint)) out += String.fromCharCode(codePoint);
        i += 4;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

async function fetchOpenAI(
  apiKey: string,
  role: LocalRoleInfo,
  message: string,
  history: ChatTurn[],
  stream: boolean,
  requestSignal: AbortSignal,
): Promise<Response> {
  const baseUrl = (
    process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"
  ).replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

  const extremeReminder = buildExtremeTraitReminder(role.personality);
  const messagesPayload: { role: "system" | "user" | "assistant"; content: string }[] = [
    { role: "system", content: buildRoleSystemPrompt(role) },
    ...history,
    ...(extremeReminder
      ? [{ role: "system" as const, content: extremeReminder }]
      : []),
    { role: "user", content: message },
  ];

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: computeOpenAITemperature(role.personality),
      stream,
      response_format: { type: "json_object" },
      messages: messagesPayload,
    }),
    signal: createUpstreamSignal(requestSignal),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(
      `[gorilai/chat] OpenAI HTTP ${response.status}: ${detail.slice(0, 300)}`,
    );
    throw mapUpstreamStatusToError(response.status);
  }

  return response;
}

async function callOpenAIJson(
  apiKey: string,
  role: LocalRoleInfo,
  message: string,
  history: ChatTurn[],
  requestSignal: AbortSignal,
): Promise<ChatReply> {
  const response = await fetchOpenAI(
    apiKey,
    role,
    message,
    history,
    false,
    requestSignal,
  );

  let payload: { choices?: { message?: { content?: string } }[] };
  try {
    payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
  } catch {
    throw new ChatApiError(
      502,
      "INVALID_RESPONSE",
      "پاسخ دریافتی از سرویس هوش مصنوعی قابل خواندن نبود. لطفاً دوباره تلاش کنید.",
      "Failed to parse OpenAI JSON response body",
    );
  }

  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ChatApiError(
      502,
      "INVALID_RESPONSE",
      "سرویس هوش مصنوعی پاسخی برنگرداند. لطفاً دوباره تلاش کنید.",
      "OpenAI choices[0].message.content was empty",
    );
  }

  return parseModelReply(content, role, message);
}

function createOpenAIStreamResponse(
  upstream: Response,
  role: LocalRoleInfo,
  message: string,
  requestSignal: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const sseEvent = (data: unknown) =>
    encoder.encode(`data: ${JSON.stringify(data)}\n\n`);

  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      const body = upstream.body;
      if (!body) {
        controller.enqueue(
          sseEvent({
            type: "error",
            code: "INVALID_RESPONSE",
            error: "جریان پاسخ از سرویس هوش مصنوعی در دسترس نبود.",
          }),
        );
        controller.close();
        return;
      }

      const reader = body.getReader();
      let sseBuffer = "";
      let contentBuffer = "";
      let lastPartial = "";
      let sawDone = false;

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split("\n");
          sseBuffer = lines.pop() ?? "";

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") {
              sawDone = true;
              continue;
            }

            let parsedChunk: {
              choices?: { delta?: { content?: string } }[];
              error?: { message?: string };
            };
            try {
              parsedChunk = JSON.parse(payload);
            } catch {
              continue;
            }

            if (parsedChunk.error) {
              throw new ChatApiError(
                502,
                "STREAM_INTERRUPTED",
                "ارتباط در میانه‌ی تولید پاسخ قطع شد. لطفاً دوباره تلاش کنید.",
                `OpenAI stream chunk reported error: ${parsedChunk.error.message ?? "unknown"}`,
              );
            }

            const delta = parsedChunk.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta.length > 0) {
              contentBuffer += delta;
              const partial = extractPartialJsonReply(contentBuffer);
              if (partial && partial !== lastPartial) {
                lastPartial = partial;
                controller.enqueue(sseEvent({ type: "partial", text: partial }));
              }
            }
          }
        }

        if (!sawDone) {
          throw new ChatApiError(
            502,
            "STREAM_INTERRUPTED",
            "جریان دریافت پاسخ پیش از تکمیل قطع شد. لطفاً دوباره تلاش کنید.",
            "OpenAI SSE stream closed before receiving [DONE] marker",
          );
        }

        const result = parseModelReply(contentBuffer, role, message);
        controller.enqueue(
          sseEvent({
            type: "done",
            reply: result.reply,
            character: result.character,
          }),
        );
      } catch (error) {
        if (!requestSignal.aborted) {
          const classified = classifyThrownError(error, false);
          console.error(
            `[gorilai/chat] Stream error [${classified.code}]: ${classified.logMessage}`,
          );
          controller.enqueue(
            sseEvent({
              type: "error",
              code: classified.code,
              error: classified.message,
            }),
          );
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
        controller.close();
      }
    },
  });

  return new Response(readable, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "x-gorilai-source": "openai-stream",
    },
  });
}

function errorJson(err: ChatApiError): NextResponse<ChatErrorResponse> {
  return NextResponse.json(
    { error: err.message, code: err.code },
    { status: err.status },
  );
}

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch (error) {
    console.error("[gorilai/chat] Invalid JSON payload received in POST /api/chat", error);
    return errorJson(
      new ChatApiError(
        400,
        "BAD_REQUEST",
        "بدنه‌ی درخواست معتبر نیست.",
        "Invalid JSON request body",
      ),
    );
  }

  const body =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const message =
    typeof body.message === "string" ? body.message.trim().slice(0, 3000) : "";

  if (!message) {
    console.warn("[gorilai/chat] Empty user message received in POST /api/chat");
    return errorJson(
      new ChatApiError(
        400,
        "BAD_REQUEST",
        "پیام نمی‌تواند خالی باشد.",
        "Empty user message",
      ),
    );
  }

  const role = toLocalRoleInfo(body.role);
  const history = sanitizeHistory(body.history);
  const wantStream = body.stream === true;
  const apiKey = process.env.OPENAI_API_KEY?.trim();

  if (!apiKey) {
    console.error("[gorilai/chat] OPENAI_API_KEY is not configured");
    return errorJson(
      new ChatApiError(
        503,
        "SERVICE_UNAVAILABLE",
        "اتصال به سرویس هوش مصنوعی برقرار نیست (پیکربندی کلید API در سرور انجام نشده است). لطفاً بعداً دوباره تلاش کنید.",
        "Missing OPENAI_API_KEY environment variable",
      ),
    );
  }

  try {
    if (wantStream) {
      const upstream = await fetchOpenAI(
        apiKey,
        role,
        message,
        history,
        true,
        request.signal,
      );
      return createOpenAIStreamResponse(
        upstream,
        role,
        message,
        request.signal,
      );
    }

    const remote = await callOpenAIJson(
      apiKey,
      role,
      message,
      history,
      request.signal,
    );
    return NextResponse.json(remote, {
      headers: { "x-gorilai-source": "openai" },
    });
  } catch (error) {
    const classified = classifyThrownError(error, request.signal.aborted);
    console.error(
      `[gorilai/chat] Request failed [${classified.code}] (HTTP ${classified.status}): ${classified.logMessage}`,
    );
    return errorJson(classified);
  }
}
