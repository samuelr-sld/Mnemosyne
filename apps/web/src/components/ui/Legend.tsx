import { useState, type ReactNode } from 'react';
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
    title: 'Topics (fill)',
    items: [
      { id: 'cluster-1', label: 'Architecture', swatchColor: 'var(--color-cluster-1)' },
      { id: 'cluster-2', label: 'Operations', swatchColor: 'var(--color-cluster-2)' },
      { id: 'cluster-3', label: 'Research', swatchColor: 'var(--color-cluster-3)' },
      { id: 'cluster-4', label: 'Product', swatchColor: 'var(--color-cluster-4)' },
      { id: 'cluster-5', label: 'General', swatchColor: 'var(--color-cluster-5)' },
    ],
  },
  {
    title: 'Privacy (ring + icon)',
    items: [
      {
        id: 'privacy-safe',
        label: 'Private / safe',
        ringColor: 'var(--color-success)',
        icon: <ShieldCheckIcon size={13} className="text-[var(--color-success)]" />,
      },
      {
        id: 'privacy-review',
        label: 'Possible private info',
        ringColor: 'var(--color-soft)',
        icon: <InfoIcon size={13} className="text-[var(--color-soft)]" />,
      },
      {
        id: 'privacy-flagged',
        label: 'Has secrets or flagged',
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
            className="focus-ring inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
          >
            <span>{collapsed ? 'Show' : 'Hide'}</span>
            <ChevronDownIcon
              size={14}
              className={collapsed ? 'transition-transform' : 'rotate-180 transition-transform'}
            />
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="mt-3 space-y-2.5">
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
