import { useState, type ReactNode } from 'react';
import { MOTION_DURATIONS, useAnimatedPresence } from './motion';
import {
  ChevronDownIcon,
  FileTextIcon,
  GlobeIcon,
  InfoIcon,
  LinkIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from './Icons';

export interface LegendItem {
  id: string;
  label: string;
  swatchColor?: string;
  ringColor?: string;
  icon?: ReactNode;
  description?: string;
}

export interface LegendGroup {
  title: string;
  items: LegendItem[];
}

export interface LegendProps {
  groups: LegendGroup[];
  title?: string;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  className?: string;
  ariaLabel?: string;
}

export const DEFAULT_CONSTELLATION_LEGEND_GROUPS: LegendGroup[] = [
  {
    title: 'Privacy (ring + icon)',
    items: [
      {
        id: 'privacy-none',
        label: 'Nothing to review',
        ringColor: 'var(--color-ring-none)',
        icon: <ShieldCheckIcon size={13} className="text-[var(--color-success)]" />,
      },
      {
        id: 'privacy-suggestion',
        label: 'Possible private info',
        ringColor: 'var(--color-ring-suggestion)',
        icon: <InfoIcon size={13} className="text-[var(--color-soft)]" />,
      },
      {
        id: 'privacy-secret',
        label: 'Has secrets',
        ringColor: 'var(--color-ring-secret)',
        icon: <ShieldAlertIcon size={13} className="text-[var(--color-danger)]" />,
      },
      {
        id: 'privacy-flagged',
        label: 'Flagged',
        ringColor: 'var(--color-danger)',
        icon: <ShieldAlertIcon size={13} className="text-[var(--color-danger)]" />,
      },
    ],
  },
  {
    title: 'Source (badge)',
    items: [
      { id: 'src-note', label: 'Note / PDF', icon: <FileTextIcon size={13} /> },
      { id: 'src-link', label: 'Link', icon: <LinkIcon size={13} /> },
      { id: 'src-ext', label: 'Web clip', icon: <GlobeIcon size={13} /> },
    ],
  },
];

export function Legend({
  groups,
  title = 'Map legend',
  collapsible = false,
  defaultCollapsed = false,
  className = '',
  ariaLabel = 'Constellation legend',
}: LegendProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const bodyPresence = useAnimatedPresence(!collapsed, MOTION_DURATIONS.exitReveal);

  return (
    <section
      aria-label={ariaLabel}
      className={[
        'rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)]/95 p-3.5 shadow-[var(--shadow-card)] backdrop-blur-sm',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold tracking-wide text-[var(--color-text)] uppercase">
          {title}
        </h3>
        {collapsible && (
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
            className="focus-ring pressable inline-flex min-h-[24px] min-w-[24px] cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
          >
            <span>{collapsed ? 'Show' : 'Hide'}</span>
            <ChevronDownIcon
              size={14}
              className={
                collapsed
                  ? 'transition-transform duration-200 ease-[var(--ease-in-out)]'
                  : 'rotate-180 transition-transform duration-200 ease-[var(--ease-in-out)]'
              }
            />
          </button>
        )}
      </div>

      {bodyPresence.mounted && (
        <div
          className={[
            'mt-3 space-y-2.5 stagger-details',
            bodyPresence.state === 'exiting'
              ? 'animate-clip-exit pointer-events-none'
              : 'animate-clip-reveal',
          ].join(' ')}
        >
          {groups.map((group) => (
            <div key={group.title}>
              <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                {group.title}
              </p>
              <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1.5">
                {group.items.map((item) => (
                  <li
                    key={item.id}
                    title={item.description}
                    className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text)]"
                  >
                    {item.swatchColor && (
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: item.swatchColor }}
                      />
                    )}
                    {item.ringColor && !item.swatchColor && (
                      <span
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 rounded-full border-2 bg-transparent"
                        style={{ borderColor: item.ringColor }}
                      />
                    )}
                    {item.icon && (
                      <span className="inline-flex shrink-0 items-center text-[var(--color-text-muted)]">
                        {item.icon}
                      </span>
                    )}
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
