import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { CloseIcon } from './Icons';
import {
  MOTION_DURATIONS,
  prefersReducedMotion,
  rubberBandOffset,
  useAnimatedPresence,
} from './motion';

export function computeSidePanelDragOffset(
  deltaX: number,
  side: 'left' | 'right',
  maxRubberBandPx = 36
): { offsetPx: number; shouldDismiss: boolean } {
  const DISMISS_THRESHOLD_PX = 96;
  if (!Number.isFinite(deltaX) || deltaX === 0) {
    return { offsetPx: 0, shouldDismiss: false };
  }
  if (side === 'right') {
    if (deltaX > 0) {
      return { offsetPx: deltaX, shouldDismiss: deltaX >= DISMISS_THRESHOLD_PX };
    }
    return {
      offsetPx: rubberBandOffset(deltaX, maxRubberBandPx, 0.35),
      shouldDismiss: false,
    };
  }
  if (deltaX < 0) {
    return { offsetPx: deltaX, shouldDismiss: deltaX <= -DISMISS_THRESHOLD_PX };
  }
  return {
    offsetPx: rubberBandOffset(deltaX, maxRubberBandPx, 0.35),
    shouldDismiss: false,
  };
}

export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  side?: 'right' | 'left';
  widthClassName?: string;
  headerActions?: ReactNode;
  footer?: ReactNode;
  ariaLabel?: string;
  children: ReactNode;
}

export function SidePanel({
  open,
  onClose,
  title,
  subtitle,
  side = 'right',
  widthClassName = 'lg:w-[360px]',
  headerActions,
  footer,
  ariaLabel,
  children,
}: SidePanelProps) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const presence = useAnimatedPresence(open, MOTION_DURATIONS.exitSlow);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setIsDragging(false);
      setDragOffsetPx(0);
    }
  }

  useEffect(() => {
    if (!open) {
      dragStartXRef.current = null;
      activePointerIdRef.current = null;
      return undefined;
    }
    headingRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, open]);

  if (!presence.mounted) {
    return null;
  }

  const isExiting = presence.state === 'exiting';
  const borderEdge =
    side === 'right'
      ? 'lg:border-l border-[var(--color-border)]'
      : 'lg:border-r border-[var(--color-border)]';
  const panelAnimationClass =
    side === 'left'
      ? isExiting
        ? 'animate-panel-exit-left pointer-events-none'
        : 'animate-panel-enter-left'
      : isExiting
        ? 'animate-panel-exit pointer-events-none'
        : 'animate-panel-enter';

  function handleHeaderPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!open || prefersReducedMotion() || event.button !== 0) {
      return;
    }
    const target = event.target as Element | null;
    if (target?.closest('button, a, input, select, textarea, [role="button"]')) {
      return;
    }
    dragStartXRef.current = event.clientX;
    activePointerIdRef.current = event.pointerId;
    setIsDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handleHeaderPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (
      !isDragging ||
      dragStartXRef.current === null ||
      activePointerIdRef.current !== event.pointerId
    ) {
      return;
    }
    const { offsetPx } = computeSidePanelDragOffset(event.clientX - dragStartXRef.current, side);
    setDragOffsetPx(offsetPx);
  }

  function handleHeaderPointerEnd(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }
    const startX = dragStartXRef.current;
    dragStartXRef.current = null;
    activePointerIdRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setIsDragging(false);

    if (!cancelled && startX !== null) {
      const { shouldDismiss } = computeSidePanelDragOffset(event.clientX - startX, side);
      if (shouldDismiss) {
        setDragOffsetPx(0);
        onClose();
        return;
      }
    }
    setDragOffsetPx(0);
  }

  const dragStyle: CSSProperties | undefined =
    dragOffsetPx !== 0 ? { transform: `translateX(${dragOffsetPx}px)` } : undefined;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={[
          'fixed inset-0 z-30 bg-[var(--color-scrim)] backdrop-blur-[1px] lg:hidden',
          isExiting ? 'animate-crossfade-exit pointer-events-none' : 'animate-crossfade-enter',
        ].join(' ')}
      />
      <aside
        aria-label={ariaLabel ?? title}
        style={dragStyle}
        className={[
          'fixed inset-y-0 z-40 flex w-full max-w-sm flex-col bg-[var(--color-surface)] shadow-[var(--shadow-elevated)]',
          'lg:static lg:z-auto lg:h-full lg:max-w-none lg:shrink-0 lg:shadow-none',
          side === 'right' ? 'right-0' : 'left-0',
          borderEdge,
          panelAnimationClass,
          isDragging ? 'dragging' : 'rubber-band-return',
          widthClassName,
        ].join(' ')}
      >
        <div
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={(e) => handleHeaderPointerEnd(e, false)}
          onPointerCancel={(e) => handleHeaderPointerEnd(e, true)}
          className="flex touch-pan-y items-start justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4 select-none"
        >
          <div className="min-w-0">
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="focus-ring font-serif-display truncate rounded-[var(--radius-sm)] text-base font-semibold text-[var(--color-text)]"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-[var(--color-text-muted)]">{subtitle}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${title}`}
              className="focus-ring pressable inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="border-t border-[var(--color-border)] bg-[var(--color-surface-elevated)]/60 px-5 py-3">
            {footer}
          </div>
        )}
      </aside>
    </>
  );
}
