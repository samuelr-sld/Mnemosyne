import type { MemoryType } from '@hybrid/contracts';
import { viewTransitionName } from './motion';
import {
  ArrowRightIcon,
  CodeIcon,
  FileTextIcon,
  GlobeIcon,
  LinkIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
} from './Icons';

export interface SourceCardProps {
  title: string;
  snippet: string;
  sourceLabel: string;
  sourceType?: MemoryType;
  protection?: 'full' | 'rules_only';
  flagged?: boolean;
  eyebrow?: string;
  transitionName?: string;
  onClick?: () => void;
  className?: string;
}

export function formatSourceTypeLabel(sourceType?: MemoryType): string {
  switch (sourceType) {
    case 'code':
      return 'Code';
    case 'pdf':
      return 'PDF';
    case 'text_file':
      return 'Text file';
    case 'link':
      return 'Link';
    case 'web_page':
      return 'Web page';
    case 'selection':
      return 'Selection';
    case 'note':
    default:
      return 'Note';
  }
}

function renderSourceIcon(sourceType?: MemoryType) {
  switch (sourceType) {
    case 'code':
      return <CodeIcon size={14} />;
    case 'link':
      return <LinkIcon size={14} />;
    case 'web_page':
    case 'selection':
      return <GlobeIcon size={14} />;
    default:
      return <FileTextIcon size={14} />;
  }
}

export function SourceCard({
  title,
  snippet,
  sourceLabel,
  sourceType,
  protection,
  flagged = false,
  eyebrow = 'FROM SECOND BRAIN',
  transitionName,
  onClick,
  className = '',
}: SourceCardProps) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wider text-[var(--color-primary-strong)] uppercase">
          {eyebrow}
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
          {flagged ? (
            <span className="inline-flex items-center gap-1 text-[var(--color-danger)]">
              <ShieldAlertIcon size={13} />
              <span>Flagged</span>
            </span>
          ) : protection === 'full' ? (
            <span className="inline-flex items-center gap-1 text-[var(--color-success)]">
              <ShieldCheckIcon size={13} />
              <span>Private</span>
            </span>
          ) : protection === 'rules_only' ? (
            <span className="inline-flex items-center gap-1 text-[var(--color-warning)]">
              <ShieldIcon size={13} />
              <span>Basic privacy</span>
            </span>
          ) : null}
          {onClick && (
            <ArrowRightIcon
              size={14}
              className="text-[var(--color-primary-strong)] transition-transform group-hover:translate-x-0.5"
            />
          )}
        </span>
      </div>

      <p className="mt-1.5 text-sm font-semibold text-[var(--color-text)]">{title}</p>
      <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-[var(--color-text-muted)]">
        {snippet}
      </p>

      <div className="mt-2.5 flex items-center gap-1.5 border-t border-[var(--color-border)] pt-2 text-[11px] font-medium text-[var(--color-text-muted)]">
        <span className="inline-flex shrink-0 items-center text-[var(--color-primary)]">
          {renderSourceIcon(sourceType)}
        </span>
        <span className="shrink-0 font-semibold text-[var(--color-text)]">SRC:</span>
        <span className="min-w-0 truncate">{sourceLabel}</span>
        {sourceType && (
          <span className="ml-auto shrink-0 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 text-[10px]">
            {formatSourceTypeLabel(sourceType)}
          </span>
        )}
      </div>
    </>
  );

  const baseClass = [
    'group w-full rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 text-left transition-colors duration-150',
    onClick
      ? 'focus-ring pressable cursor-pointer hover:border-[var(--color-border-accent)] hover:bg-[var(--color-surface-elevated)]'
      : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const rootStyle = viewTransitionName(transitionName);

  if (onClick) {
    return (
      <button type="button" onClick={onClick} style={rootStyle} className={baseClass}>
        {content}
      </button>
    );
  }

  return (
    <div style={rootStyle} className={baseClass}>
      {content}
    </div>
  );
}
