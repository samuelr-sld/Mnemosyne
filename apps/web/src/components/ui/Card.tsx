import type { HTMLAttributes, ReactNode } from 'react';

export type CardVariant = 'default' | 'elevated' | 'featured' | 'subtle';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  variant?: CardVariant;
  padding?: CardPadding;
  interactive?: boolean;
  as?: 'div' | 'section' | 'article' | 'li';
  children: ReactNode;
}

const VARIANT_CLASSES: Record<CardVariant, string> = {
  default:
    'bg-[var(--color-surface)] border border-[var(--color-border)] shadow-[var(--shadow-card)]',
  elevated:
    'bg-[var(--color-surface-elevated)] border border-[var(--color-border)] shadow-[var(--shadow-elevated)]',
  featured:
    'bg-[var(--color-surface-elevated)] border border-[var(--color-border-accent)] shadow-[var(--shadow-card)]',
  subtle:
    'bg-[var(--color-bg)] border border-[var(--color-border)]',
};

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-3.5',
  md: 'p-5',
  lg: 'p-6',
};

export function Card({
  variant = 'default',
  padding = 'md',
  interactive = false,
  as: Tag = 'div',
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <Tag
      className={[
        'rounded-[var(--radius-lg)] transition-colors duration-150',
        VARIANT_CLASSES[variant],
        PADDING_CLASSES[padding],
        interactive
          ? 'cursor-pointer hover:border-[var(--color-border-accent)] hover:bg-[var(--color-surface-elevated)]'
          : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </Tag>
  );
}
