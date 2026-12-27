"use client";

import { useCallback, useEffect, useState } from "react";

export interface MobileKeyboardState {
  isKeyboardOpen: boolean;
  /** Height of the virtual keyboard in px (0 when closed). */
  keyboardHeight: number;
  /** Same value as keyboardHeight, exposed under the spec name. */
  keyboardOffset: number;
  viewportHeight: number;
  offsetTop: number;
}

/**
 * Tracks real mobile virtual keyboard state using VisualViewport + focus events.
 * Works reliably on both iOS Safari/Chrome (where window.innerHeight stays fixed
 * and visualViewport.offsetTop may shift) and Android Chrome (where innerHeight
 * and visualViewport.height shrink together).
 */
export function useMobileKeyboard(): MobileKeyboardState {
  const [state, setState] = useState<MobileKeyboardState>({
    isKeyboardOpen: false,
    keyboardHeight: 0,
    keyboardOffset: 0,
    viewportHeight: 0,
    offsetTop: 0,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;
    let baselineHeight = Math.max(window.innerHeight, vv ? vv.height : 0);
    let lastWidth = vv ? vv.width : window.innerWidth;
    const timers: number[] = [];

    const isInputFocused = () => {
      const el = document.activeElement;
      return (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLElement && el.isContentEditable)
      );
    };

    const update = () => {
      const currentHeight = vv ? vv.height : window.innerHeight;
      const currentWidth = vv ? vv.width : window.innerWidth;
      const layoutHeight = window.innerHeight;
      const offsetTop = vv ? vv.offsetTop : 0;
      const focused = isInputFocused();

      // Re-calibrate baseline only on orientation/width change, viewport expansion,
      // or when no text input is focused and layout/visual heights match.
      if (Math.abs(currentWidth - lastWidth) > 40) {
        lastWidth = currentWidth;
        baselineHeight = Math.max(layoutHeight, currentHeight);
      } else if (currentHeight > baselineHeight) {
        baselineHeight = Math.max(layoutHeight, currentHeight);
      } else if (!focused && Math.abs(layoutHeight - currentHeight) < 20) {
        baselineHeight = Math.max(layoutHeight, currentHeight);
      }

      // Keyboard shrinkage from baseline (never subtract offsetTop — on iOS Safari
      // offsetTop is positive when the viewport pans, not negative keyboard size).
      const keyboardDelta = Math.max(0, baselineHeight - currentHeight);
      // Scope the dock behavior to mobile viewports (max-width 767px).
      const isNarrowViewport = currentWidth < 768;
      const isKeyboardOpen =
        isNarrowViewport &&
        (keyboardDelta > 95 || (focused && keyboardDelta > 45));
      const keyboardHeight = isKeyboardOpen ? Math.round(keyboardDelta) : 0;

      setState((prev) =>
        prev.isKeyboardOpen === isKeyboardOpen &&
        prev.keyboardHeight === keyboardHeight &&
        prev.viewportHeight === Math.round(currentHeight) &&
        prev.offsetTop === Math.round(offsetTop)
          ? prev
          : {
              isKeyboardOpen,
              keyboardHeight,
              keyboardOffset: keyboardHeight,
              viewportHeight: Math.round(currentHeight),
              offsetTop: Math.round(offsetTop),
            },
      );
    };

    const scheduleDelayedUpdates = () => {
      update();
      for (const delay of [60, 180, 360]) {
        timers.push(window.setTimeout(update, delay));
      }
    };

    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("focusin", scheduleDelayedUpdates);
    window.addEventListener("focusout", scheduleDelayedUpdates);

    return () => {
      for (const id of timers) window.clearTimeout(id);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("focusin", scheduleDelayedUpdates);
      window.removeEventListener("focusout", scheduleDelayedUpdates);
    };
  }, []);

  return state;
}

export interface TypingActivityState {
  isTyping: boolean;
  /** Call from onKeyDown for edits that do not fire onChange (e.g. Backspace on empty). */
  markTyping: () => void;
}

/**
 * Debounced typing detector (800–1200ms window; default 1000ms).
 * `isTyping` turns true as soon as the user edits the text and turns false
 * again after `delayMs` of no input, so the gorilla can switch from the
 * "typing" state to the "waiting" state when the user pauses.
 */
export function useTypingActivity(
  value: string,
  delayMs = 1000,
): TypingActivityState {
  const [isTyping, setIsTyping] = useState(false);
  const [trackedValue, setTrackedValue] = useState(value);
  const [keyPulse, setKeyPulse] = useState(0);
  const [trackedPulse, setTrackedPulse] = useState(0);

  // Enter the typing state as soon as the text changes (derived during render).
  if (value !== trackedValue) {
    setTrackedValue(value);
    // Sending a message clears the input; that is not typing.
    if (value.length > 0 && !isTyping) setIsTyping(true);
  }
  if (keyPulse !== trackedPulse) {
    setTrackedPulse(keyPulse);
    if (!isTyping) setIsTyping(true);
  }

  const markTyping = useCallback(() => setKeyPulse((n) => n + 1), []);

  // Leave the typing state after `delayMs` without any further input.
  useEffect(() => {
    if (!isTyping) return;
    const timer = setTimeout(() => setIsTyping(false), delayMs);
    return () => clearTimeout(timer);
  }, [isTyping, value, keyPulse, delayMs]);

  return { isTyping, markTyping };
}
