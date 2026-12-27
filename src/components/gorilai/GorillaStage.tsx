"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import { buildPropObjectSpec, inferProceduralKind } from "@gurilai/character-assets";
import { GurilaiCharacter, useGurilaiCharacter } from "@gurilai/character-react";
import type {
  ArticulatedAssetSpec,
  AttachmentSocketId,
  FacialExpressionName,
  MotionActionVerb,
  SavedCharacterStatePayload,
} from "@gurilai/shared-types";
import type { AnimationId, RoleConfig } from "@/lib/gorilai/types";
import type { PlayOptions } from "@/lib/gorilai/character/controller";
import {
  buildStudioSnapshotFromRole,
  mapDemoAnimationToStudio,
} from "@/lib/gorilai/characters/engineAdapter";
import type { UnifiedCharacterRecord } from "@/lib/gorilai/characters/types";
import { useCelebration } from "./CelebrationRain";
import { playDanceCelebrationSound } from "@/lib/gorilai/audio/soundEngine";

export interface StudioReactionInput {
  emotion: FacialExpressionName;
  action: MotionActionVerb;
  intensity: number;
  contextObject?: string;
  proceduralKind?: string;
  objectDescription?: string;
  objectSocket?: AttachmentSocketId;
  objectPhysics?: "attached" | "ground";
  primaryColor?: string;
  secondaryColor?: string;
  statusLabel?: string;
  needsSynthesis?: boolean;
  articulatedAsset?: ArticulatedAssetSpec;
}

export type GorillaDockBehavior = "idle" | "typing" | "waiting";

export interface GorillaHandle {
  play: (id: AnimationId, options?: PlayOptions) => void;
  playStudioReaction?: (reaction: StudioReactionInput) => void;
  /** Switches between existing engine states for the mobile keyboard dock. */
  setDockBehavior?: (behavior: GorillaDockBehavior) => void;
}

interface GorillaStageProps {
  role: RoleConfig;
  className?: string;
  onAnimationChange?: (id: AnimationId) => void;
  onCelebrate?: () => void;
  /** Optional zoom factor inside the transparent PixiJS stage */
  zoom?: number;
}

// Module-level snapshot cache keyed by characterId so switching agents is instant
const snapshotCache = new Map<string, SavedCharacterStatePayload>();

const CONTEXT_PROP_PREFIX = "typing_ctx_";

const GROUND_PROP_KINDS = new Set([
  "car",
  "truck",
  "ambulance",
  "train",
  "bicycle",
  "motorcycle",
  "airplane",
  "helicopter",
  "boat",
  "rocket",
  "chair",
  "sofa",
  "throne",
  "desk",
  "table",
  "piano",
]);

const CONTINUOUS_REACTION_ACTIONS = new Set<MotionActionVerb>([
  "steer",
  "fly",
  "flap_wings",
  "swim",
  "type_laptop",
  "eat",
  "juggle_ball",
  "walk_in_place",
  "whistle",
]);

/**
 * Unified Gurilai Character Stage powered exclusively by the integrated
 * Gurilai Studio engine (46-bone GorillaRig + PixiJS v8 + IK + VFX).
 *
 * Always renders transparently (backgroundAlpha: 0, showScene: false) with no
 * rectangular background behind the character.
 */
export const GorillaStage = forwardRef<GorillaHandle, GorillaStageProps>(
  function GorillaStage(
    { role, className, onAnimationChange, onCelebrate, zoom = 1 },
    ref,
  ) {
    const callbackRef = useRef(onAnimationChange);
    callbackRef.current = onAnimationChange;
    const celebrateRef = useRef(onCelebrate);
    celebrateRef.current = onCelebrate;

    const { triggerCelebration } = useCelebration();

    const controller = useGurilaiCharacter({
      characterId: role.linkedCharacterId || `role-${role.id}`,
      role: role.profession,
      appearance: { expression: "happy" },
      showScene: false,
      syncTelemetry: false,
    });

    // Apply zoom smoothly without remounting PixiJS
    useEffect(() => {
      controller.setZoom(zoom);
    }, [zoom, controller]);

    // Load linked Studio character snapshot (NEVER regenerate) or build baseline from RoleConfig
    const lastLoadedKeyRef = useRef<string>("");
    useEffect(() => {
      const roleSignature = `${role.id}:${role.linkedCharacterId ?? ""}:${role.updatedAt}:${role.character.outfit}:${role.character.accessories.join(",")}`;
      if (lastLoadedKeyRef.current === roleSignature) return;
      lastLoadedKeyRef.current = roleSignature;

      let cancelled = false;

      const applyBaseline = () => {
        const baseline = buildStudioSnapshotFromRole(role);
        controller.restoreCharacterSnapshot(baseline);
      };

      if (!role.linkedCharacterId) {
        applyBaseline();
        return;
      }

      const cached = snapshotCache.get(role.linkedCharacterId);
      if (cached) {
        controller.restoreCharacterSnapshot(cached);
        return;
      }

      void fetch(`/api/characters/${encodeURIComponent(role.linkedCharacterId)}`, {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { character?: UnifiedCharacterRecord } | null) => {
          if (cancelled) return;
          if (data?.character?.character) {
            snapshotCache.set(role.linkedCharacterId!, data.character.character);
            controller.restoreCharacterSnapshot(data.character.character);
          } else {
            applyBaseline();
          }
        })
        .catch(() => {
          if (!cancelled) applyBaseline();
        });

      return () => {
        cancelled = true;
      };
    }, [role, controller]);

    // Clear temporary typing context props when switching back to idle
    const clearTypingContextProps = () => {
      const objs = controller.core.getState().objects;
      for (const obj of objs) {
        if (obj.id.startsWith(CONTEXT_PROP_PREFIX)) {
          controller.removeObject(obj.id);
        }
      }
    };

    useImperativeHandle(
      ref,
      () => ({
        play: (id, options) => {
          clearTypingContextProps();
          const mapped = mapDemoAnimationToStudio(id);
          controller.setExpression(mapped.expression);
          controller.playAnimation(mapped.action, {
            durationMs: mapped.durationMs,
            loop: mapped.loop,
            intensity: options?.intensity ?? 1,
            expression: mapped.expression,
          });
          callbackRef.current?.(id);
        },
        setDockBehavior: (behavior) => {
          clearTypingContextProps();
          if (behavior === "typing") {
            // Existing engine action: leans over the keyboard and taps fingers,
            // with a focused "looking down" expression.
            controller.setExpression("focused");
            controller.playAnimation("type_laptop", {
              loop: true,
              intensity: 0.9,
              expression: "focused",
            });
            callbackRef.current?.("listening");
            return;
          }
          // "waiting" and "idle" use the existing natural idle (breathing, sway).
          controller.setExpression("happy");
          controller.playAnimation("idle", {
            loop: true,
            intensity: 1,
            expression: "happy",
          });
          callbackRef.current?.("idle");
        },
        playStudioReaction: (reaction) => {
          clearTypingContextProps();
          const rawObj = (reaction.contextObject ?? "").trim();
          if (rawObj && rawObj.toLowerCase() !== "none") {
            const resolvedKind =
              reaction.proceduralKind || inferProceduralKind(rawObj);
            const isGround =
              reaction.objectPhysics === "ground" ||
              reaction.objectSocket === "ground_front" ||
              GROUND_PROP_KINDS.has(resolvedKind);
            const socket: AttachmentSocketId =
              reaction.objectSocket ?? (isGround ? "ground_front" : "right_hand_grip");
            const physicsMode: "attached" | "ground" = isGround ? "ground" : "attached";
            const defaultPrimary =
              resolvedKind === "car"
                ? "#0EA5B7"
                : resolvedKind === "airplane"
                  ? "#2563EB"
                  : undefined;

            // Attach immediately for built-in procedural kinds OR once synthesized articulatedAsset arrives
            if (!reaction.needsSynthesis || reaction.articulatedAsset) {
              controller.addObject(
                buildPropObjectSpec({
                  id: `${CONTEXT_PROP_PREFIX}${resolvedKind}`,
                  name: rawObj,
                  description:
                    reaction.objectDescription || `Temporary typing reaction prop: ${rawObj}`,
                  socket,
                  physicsMode,
                  proceduralKind: resolvedKind,
                  primaryColor: reaction.primaryColor ?? defaultPrimary,
                  secondaryColor: reaction.secondaryColor,
                  articulatedAsset: reaction.articulatedAsset,
                }),
              );
            }
          }
          controller.setExpression(reaction.emotion);
          controller.playAnimation(reaction.action, {
            durationMs: 4200,
            loop:
              reaction.emotion === "crying" ||
              CONTINUOUS_REACTION_ACTIONS.has(reaction.action),
            intensity: Math.max(0.3, Math.min(1, reaction.intensity)),
            expression: reaction.emotion,
          });
        },
      }),
      [controller], // eslint-disable-line react-hooks/exhaustive-deps
    );

    const handleTriggerDanceAndRain = () => {
      clearTypingContextProps();
      controller.setExpression("happy");
      controller.playAnimation("dance", {
        durationMs: 3400,
        loop: false,
        intensity: 1,
        expression: "happy",
      });
      callbackRef.current?.("dance");
      playDanceCelebrationSound();
      triggerCelebration();
      celebrateRef.current?.();
    };

    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={`شخصیت پیکسلی ${role.name} — برای رقص و باران استوایی کلیک کنید`}
        title={`${role.name} — کلیک کنید تا گوریل برقصد!`}
        onClick={handleTriggerDanceAndRain}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handleTriggerDanceAndRain();
          }
        }}
        className={`relative aspect-square w-full cursor-pointer select-none overflow-visible bg-transparent transition-transform duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#35D6C8] ${className ?? ""}`}
      >
        <GurilaiCharacter
          controller={controller}
          transparentOnly
          syncTelemetry={false}
          className="h-full w-full overflow-visible bg-transparent"
        />
      </div>
    );
  },
);
