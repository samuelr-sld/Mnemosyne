import { useState, type ReactNode } from 'react';
import { ChevronRightIcon } from './Icons';

export interface DetailsProps {
  summary?: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  badge?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Details({
  summary = 'Details',
  defaultOpen = false,
  open,
  onOpenChange,
  badge,
  className = '',
  children,
}: DetailsProps) {
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const resolvedOpen = open !== undefined ? open : localOpen;

  return (
    <details
      open={resolvedOpen}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (open === undefined) {
          setLocalOpen(next);
        }
        if (onOpenChange) {
          onOpenChange(next);
        }
      }}
      className={[
        'group rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]/70',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <summary className="focus-ring pressable flex cursor-pointer list-none items-center justify-between gap-2 rounded-[var(--radius-md)] px-3 py-2 text-xs font-medium text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text)] [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1.5">
          <ChevronRightIcon
            size={14}
            className="shrink-0 transition-transform duration-150 group-open:rotate-90"
          />
          <span>{summary}</span>
        </span>
        {badge && <span className="shrink-0">{badge}</span>}
      </summary>
      <div
        key={resolvedOpen ? 'open' : 'closed'}
        className="animate-clip-reveal stagger-details border-t border-[var(--color-border)] px-3 py-2.5 text-xs text-[var(--color-text-muted)]"
      >
        {children}
      </div>
    </details>
  );
}
