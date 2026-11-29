import { useEffect, useState, type CSSProperties } from 'react';

export const MOTION_DURATIONS = {
  fast: 150,
  base: 200,
  slow: 250,
  exitFast: 120,
  exitBase: 160,
  exitSlow: 200,
  swap: 180,
  exitSwap: 144,
  reveal: 220,
  exitReveal: 176,
  rowStagger: 30,
  detailStagger: 40,
} as const;

export const VIEW_TRANSITION_NAMES = {
  pageMain: 'mn-page-main',
  pageTitle: 'mn-page-title',
  brainSurface: 'mn-brain-surface',
  themeMask: 'mn-theme-mask',
  memoryCard: (id: string) => 'mn-memory-' + sanitizeTransitionId(id),
} as const;

export type PopoverOrigin =
  | 'top left'
  | 'top right'
  | 'bottom left'
  | 'bottom right'
  | 'center';

export interface ViewTransitionOptions {
  types?: string[];
  skipIfReducedMotion?: boolean;
  direction?: 'enter' | 'exit';
}

interface ViewTransitionHandleLike {
  finished?: Promise<unknown>;
  skipTransition?: () => void;
}

let activeTransition: ViewTransitionHandleLike | null = null;

type StartViewTransitionFn = (
  arg:
    | (() => void | Promise<void>)
    | { update: () => void | Promise<void>; types?: string[] }
) => ViewTransitionHandleLike | undefined;

/** Return true when the user or OS has requested reduced motion. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Normalize an arbitrary string into a valid CSS custom-ident suffix for view-transition-name. */
export function sanitizeTransitionId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) {
    return 'item';
  }
  if (/^[0-9-]/.test(cleaned)) {
    return 'id-' + cleaned;
  }
  return cleaned;
}

/** Build inline CSSProperties assigning viewTransitionName when non-empty. */
export function viewTransitionName(name: string | null | undefined): CSSProperties {
  if (!name || !name.trim()) {
    return {};
  }
  return { viewTransitionName: name.trim() } as CSSProperties;
}

/**
 * Run a DOM state update inside document.startViewTransition when supported
 * and motion is enabled, falling back cleanly to running update directly.
 * Active transitions never block subsequent clicks or key presses.
 */
export async function runViewTransition(
  update: () => void | Promise<void>,
  options?: ViewTransitionOptions
): Promise<void> {
  const shouldSkipReduced = options?.skipIfReducedMotion ?? true;
  if (typeof document === 'undefined' || (shouldSkipReduced && prefersReducedMotion())) {
    await update();
    return;
  }

  const startFn = (document as unknown as { startViewTransition?: StartViewTransitionFn })
    .startViewTransition;
  if (typeof startFn !== 'function') {
    await update();
    return;
  }

  if (activeTransition) {
    try {
      activeTransition.skipTransition?.();
    } catch {
      // Ignore errors while superseding an in-flight transition.
    }
    activeTransition = null;
  }

  const docEl = document.documentElement;
  if (options?.direction === 'exit' && docEl?.dataset) {
    docEl.dataset.vtDirection = 'exit';
  }

  let transition: ViewTransitionHandleLike | undefined;
  let settled = false;
  let listenersAttached = false;

  const detachListeners = () => {
    if (
      !listenersAttached ||
      typeof window === 'undefined' ||
      typeof window.removeEventListener !== 'function'
    ) {
      return;
    }
    listenersAttached = false;
    window.removeEventListener('pointerdown', skipOnInput, { capture: true });
    window.removeEventListener('keydown', skipOnInput, { capture: true });
  };

  function skipOnInput() {
    try {
      transition?.skipTransition?.();
    } catch {
      // Ignore skipTransition failures from already-finished transitions.
    }
    detachListeners();
  }

  try {
    try {
      if (options?.types && options.types.length > 0) {
        try {
          transition = startFn.call(document, { update, types: options.types });
        } catch {
          transition = startFn.call(document, update);
        }
      } else {
        transition = startFn.call(document, update);
      }
    } catch {
      await update();
      return;
    }

    if (transition) {
      activeTransition = transition;
      queueMicrotask(() => {
        if (
          settled ||
          typeof window === 'undefined' ||
          typeof window.addEventListener !== 'function'
        ) {
          return;
        }
        window.addEventListener('pointerdown', skipOnInput, { capture: true });
        window.addEventListener('keydown', skipOnInput, { capture: true });
        listenersAttached = true;
      });

      if (transition.finished) {
        try {
          await transition.finished;
        } catch {
          // Skipped or superseded transitions are expected and non-fatal.
        }
      }
    }
  } finally {
    settled = true;
    detachListeners();
    if (transition && activeTransition === transition) {
      activeTransition = null;
    }
    if (options?.direction === 'exit' && docEl?.dataset?.vtDirection === 'exit') {
      delete docEl.dataset.vtDirection;
    }
  }
}

/**
 * Compute transform-origin in px relative to a floating popover/menu so it enters
 * from and exits toward its trigger element.
 */
export function getTriggerTransformOrigin(
  triggerEl: Element | null,
  floatingEl: Element | null,
  fallback: PopoverOrigin = 'top right'
): string {
  if (!triggerEl || !floatingEl) {
    return fallback;
  }

  const floatingRect = floatingEl.getBoundingClientRect();
  if (floatingRect.width <= 0 || floatingRect.height <= 0) {
    return fallback;
  }

  const triggerRect = triggerEl.getBoundingClientRect();
  const triggerCenterX = triggerRect.left + triggerRect.width / 2;
  const triggerCenterY = triggerRect.top + triggerRect.height / 2;

  const relX = Math.max(0, Math.min(floatingRect.width, triggerCenterX - floatingRect.left));
  const relY = Math.max(0, Math.min(floatingRect.height, triggerCenterY - floatingRect.top));
  return `${Math.round(relX)}px ${Math.round(relY)}px`;
}

/** Return CSSProperties setting both transformOrigin and the --mn-origin custom property. */
export function triggerOriginStyle(origin: string): CSSProperties {
  return {
    transformOrigin: origin,
    '--mn-origin': origin,
  } as CSSProperties;
}

/** Return CSSProperties assigning --row-index or --detail-index for stagger utilities. */
export function staggerStyle(index: number, kind: 'row' | 'detail' = 'row'): CSSProperties {
  const clamped = Math.max(0, Math.min(8, Math.floor(index)));
  if (kind === 'detail') {
    return { '--detail-index': clamped } as CSSProperties;
  }
  return { '--row-index': clamped } as CSSProperties;
}

/**
 * Compute damped rubber-band displacement when dragging or panning past bounds.
 * Asymptotically approaches +/-maxPx and returns 0 when overscrollPx is 0.
 */
export function rubberBandOffset(
  overscrollPx: number,
  maxPx = 44,
  resistance = 0.35
): number {
  if (!Number.isFinite(overscrollPx) || overscrollPx === 0 || maxPx <= 0 || resistance <= 0) {
    return 0;
  }
  const abs = Math.abs(overscrollPx);
  const damped = (1 - 1 / (1 + (abs * resistance) / maxPx)) * maxPx;
  return overscrollPx < 0 ? -damped : damped;
}

/**
 * Keep a closing popover, menu, or panel mounted for exitMs so exit animations
 * can finish without delaying open/close actions or interactive callbacks.
 */
export function useAnimatedPresence(
  open: boolean,
  exitMs: number = MOTION_DURATIONS.exitFast
): { mounted: boolean; state: 'entering' | 'exiting' } {
  const [prevOpen, setPrevOpen] = useState(open);
  const [exiting, setExiting] = useState(false);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setExiting(false);
    } else if (!prefersReducedMotion() && exitMs > 0) {
      setExiting(true);
    } else {
      setExiting(false);
    }
  }

  useEffect(() => {
    if (!exiting) {
      return;
    }
    const timer = window.setTimeout(() => {
      setExiting(false);
    }, exitMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [exiting, exitMs]);

  if (open) {
    return { mounted: true, state: 'entering' };
  }
  if (exiting) {
    return { mounted: true, state: 'exiting' };
  }
  return { mounted: false, state: 'exiting' };
}
