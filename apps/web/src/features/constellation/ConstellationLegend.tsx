import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  CodeIcon,
  FileTextIcon,
  GlobeIcon,
  Legend,
  LinkIcon,
  MOTION_DURATIONS,
  useAnimatedPresence,
  type LegendGroup,
} from '../../components/ui';
import {
  CONSTELLATION_GROUP_LABEL,
  CONSTELLATION_GROUP_ORDER,
  PRIVACY_RING_LABEL,
  TOPIC_COLOR_COUNT,
  type ConstellationNodeGroup,
  type TopicGroup,
  truncateNodeLabel,
} from './constellationHelpers';

const HIDE_DELAY_MS = 180;

const SOURCE_ICONS: Record<ConstellationNodeGroup, typeof CodeIcon> = {
  typed: CodeIcon,
  file: FileTextIcon,
  link: LinkIcon,
  extension: GlobeIcon,
};

export interface LegendPopoverStateInput {
  hovered: boolean;
  focused: boolean;
  tappedOpen: boolean;
  dismissedByEsc: boolean;
}

/** Pure visibility rule for the floating map legend popover. */
export function isLegendPopoverOpen({
  hovered,
  focused,
  tappedOpen,
  dismissedByEsc,
}: LegendPopoverStateInput): boolean {
  return (hovered || focused || tappedOpen) && !dismissedByEsc;
}

/** Ring-free privacy glyphs matching the canvas node glow and non-colour corner marks. */
function PrivacySample({ kind }: { kind: 'secret' | 'suggestion' | 'none' }) {
  if (kind === 'secret') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full"
        style={{ background: 'color-mix(in srgb, var(--color-danger) 20%, transparent)' }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <polygon points="6,0.5 11.5,6 6,11.5 0.5,6" fill="var(--color-danger)" />
          <circle cx="6" cy="6" r="1.9" fill="var(--color-bg)" />
        </svg>
      </span>
    );
  }
  if (kind === 'suggestion') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full"
        style={{ background: 'color-mix(in srgb, var(--color-soft) 20%, transparent)' }}
      >
        <span className="inline-flex h-3 w-3 items-center justify-center rounded-full bg-[var(--color-soft)] text-[9px] font-bold text-[var(--color-bg)]">
          ?
        </span>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-3 w-3 rounded-full bg-[var(--color-text-muted)]"
    />
  );
}

function Mark({ text, square = false }: { text: string; square?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={
        'inline-flex h-3.5 w-3.5 items-center justify-center text-[10px] font-bold ' +
        (square
          ? 'bg-[var(--color-danger)] text-[var(--color-bg)]'
          : 'rounded-full bg-[var(--color-text)] text-[var(--color-bg)]')
      }
    >
      {text}
    </span>
  );
}

export function ConstellationLegend({ groups }: { groups: readonly TopicGroup[] }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [tappedOpen, setTappedOpen] = useState(false);
  const [dismissedByEsc, setDismissedByEsc] = useState(false);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const popoverId = useId();

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  const isOpen = isLegendPopoverOpen({ hovered, focused, tappedOpen, dismissedByEsc });
  const presence = useAnimatedPresence(isOpen, MOTION_DURATIONS.exitFast);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        clearCloseTimer();
        setTappedOpen(false);
        setHovered(false);
        setFocused(false);
        setDismissedByEsc(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => window.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [clearCloseTimer, isOpen]);

  const legend: LegendGroup[] = [
    {
      title: 'Fill: topic (named after its most connected note)',
      items: groups.map((g) => ({
        id: 'topic-' + g.index,
        label: truncateNodeLabel(g.name, 32),
        swatchColor:
          g.index === TOPIC_COLOR_COUNT ? 'var(--color-text-muted)' : 'var(--color-cluster-' + (g.index + 1) + ')',
      })),
    },
    {
      title: 'Privacy',
      items: [
        { id: 'secret', label: PRIVACY_RING_LABEL.secret, icon: <PrivacySample kind="secret" /> },
        { id: 'suggestion', label: PRIVACY_RING_LABEL.suggestion, icon: <PrivacySample kind="suggestion" /> },
        { id: 'none', label: PRIVACY_RING_LABEL.none, icon: <PrivacySample kind="none" /> },
      ],
    },
    {
      title: 'Icon: source',
      items: CONSTELLATION_GROUP_ORDER.map((group) => {
        const Icon = SOURCE_ICONS[group];
        return { id: group, label: CONSTELLATION_GROUP_LABEL[group], icon: <Icon size={13} /> };
      }),
    },
    {
      title: 'Marks',
      items: [
        { id: 'cited', label: 'Gold glow: cited in last answer', swatchColor: 'var(--color-primary-strong)' },
        { id: 'selected', label: 'Larger node and tick: selected', icon: <Mark text={'\u2713'} /> },
        { id: 'basic', label: 'Basic privacy', icon: <Mark text="B" /> },
        { id: 'flagged', label: 'Flagged', icon: <Mark text="!" square /> },
      ],
    },
  ];

  return (
    <div
      ref={wrapperRef}
      className="relative inline-flex"
      onMouseEnter={() => {
        clearCloseTimer();
        setDismissedByEsc(false);
        setHovered(true);
      }}
      onMouseLeave={() => {
        clearCloseTimer();
        closeTimerRef.current = window.setTimeout(() => {
          setHovered(false);
        }, HIDE_DELAY_MS);
      }}
      onFocus={() => {
        clearCloseTimer();
        setDismissedByEsc(false);
        setFocused(true);
      }}
      onBlur={(e) => {
        if (!wrapperRef.current?.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
          setDismissedByEsc(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          clearCloseTimer();
          setDismissedByEsc(true);
          setHovered(false);
          setTappedOpen(false);
        }
      }}
    >
      {presence.mounted && (
        <div className="absolute bottom-full left-0 z-20 w-[290px] max-w-[calc(100vw-2rem)] pb-2">
          <div
            id={popoverId}
            className={[
              'max-h-[55dvh] overflow-y-auto origin-trigger-bottom-left',
              presence.state === 'exiting'
                ? 'animate-popover-exit pointer-events-none'
                : 'animate-popover',
            ].join(' ')}
          >
            <Legend groups={legend} collapsible={false} />
          </div>
        </div>
      )}

      <button
        type="button"
        aria-label="Map legend"
        aria-expanded={isOpen}
        aria-controls={popoverId}
        onClick={() => {
          if (tappedOpen) {
            setTappedOpen(false);
            setHovered(false);
            setFocused(false);
            setDismissedByEsc(false);
          } else {
            clearCloseTimer();
            setDismissedByEsc(false);
            setTappedOpen(true);
          }
        }}
        className="focus-ring pressable inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-elevated)]/95 text-[var(--color-text-muted)] shadow-[var(--shadow-card)] backdrop-blur-sm transition-colors hover:border-[var(--color-border-accent)] hover:text-[var(--color-text)]"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M9.2 9.1a3 3 0 0 1 5.8 1c0 2-3 2.6-3 4.2" />
          <path d="M12 17.5h.01" />
        </svg>
      </button>
    </div>
  );
}
