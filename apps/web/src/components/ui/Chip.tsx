import type { ReactNode } from 'react';
import { CloseIcon } from './Icons';

export type ChipTone =
  | 'neutral'
  | 'brand'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'soft';

export type ChipSize = 'sm' | 'md';

export interface ChipProps {
  tone?: ChipTone;
  size?: ChipSize;
  icon?: ReactNode;
  selected?: boolean;
  onClick?: () => void;
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
  title?: string;
  children: ReactNode;
}

const TONE_CLASSES: Record<ChipTone, string> = {
  neutral:
    'bg-[var(--color-surface)] text-[var(--color-text-muted)] border-[var(--color-border)]',
  brand:
    'bg-[var(--color-primary-strong)] text-[var(--color-on-primary)] border-transparent',
  accent:
    'bg-[var(--color-accent-tint)] text-[var(--color-primary-strong)] border-[var(--color-border-accent)]',
  success:
    'bg-[var(--color-success-bg)] text-[var(--color-success)] border-[var(--color-success-border)]',
  warning:
    'bg-[var(--color-warning-bg)] text-[var(--color-warning)] border-[var(--color-warning-border)]',
  danger:
    'bg-[var(--color-danger-bg)] text-[var(--color-danger)] border-[var(--color-danger-border)]',
  info:
    'bg-[var(--color-info-bg)] text-[var(--color-info)] border-[var(--color-info-border)]',
  soft:
    'bg-[var(--color-soft-bg)] text-[var(--color-soft)] border-[var(--color-soft-border)]',
};

const SIZE_CLASSES: Record<ChipSize, string> = {
  sm: 'px-2.5 py-0.5 text-xs gap-1.5',
  md: 'px-3 py-1 text-xs gap-1.5',
};

export function Chip({
  tone = 'neutral',
  size = 'sm',
  icon,
  selected = false,
  onClick,
  onDismiss,
  dismissLabel = 'Remove',
  className = '',
  title,
  children,
}: ChipProps) {
  const effectiveTone = selected ? 'brand' : tone;
  const sharedClass = [
    'inline-flex max-w-full min-w-0 items-center rounded-full border font-medium whitespace-nowrap transition-colors duration-150',
    TONE_CLASSES[effectiveTone],
    SIZE_CLASSES[size],
    onClick ? 'focus-ring pressable min-h-[24px] min-w-[24px] cursor-pointer hover:brightness-95' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected || undefined}
        title={title}
        className={sharedClass}
      >
        {icon && <span className="inline-flex shrink-0 items-center">{icon}</span>}
        <span className="min-w-0 truncate">{children}</span>
      </button>
    );
  }

  return (
    <span title={title} className={sharedClass}>
      {icon && <span className="inline-flex shrink-0 items-center">{icon}</span>}
      <span className="min-w-0 truncate">{children}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel}
          className="focus-ring pressable -mr-1 inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-black/10"
        >
          <CloseIcon size={12} />
        </button>
      )}
    </span>
  );
}
