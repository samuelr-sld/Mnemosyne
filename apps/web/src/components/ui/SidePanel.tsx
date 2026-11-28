import { useEffect, useRef, type ReactNode } from 'react';
import { CloseIcon } from './Icons';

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

  useEffect(() => {
    if (!open) {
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

  if (!open) {
    return null;
  }

  const borderEdge =
    side === 'right'
      ? 'lg:border-l border-[var(--color-border)]'
      : 'lg:border-r border-[var(--color-border)]';

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-[var(--color-scrim)] backdrop-blur-[1px] lg:hidden"
      />
      <aside
        aria-label={ariaLabel ?? title}
        className={[
          'fixed inset-y-0 z-40 flex w-full max-w-sm flex-col bg-[var(--color-surface)] shadow-[var(--shadow-elevated)]',
          'lg:static lg:z-auto lg:h-full lg:max-w-none lg:shrink-0 lg:shadow-none',
          side === 'right' ? 'right-0' : 'left-0',
          borderEdge,
          widthClassName,
        ].join(' ')}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4">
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
              className="focus-ring inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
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
