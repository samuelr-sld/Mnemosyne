import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { IconSwap } from './IconSwap';
import { CloseIcon, PlusIcon, SendIcon } from './Icons';
import {
  getTriggerTransformOrigin,
  MOTION_DURATIONS,
  triggerOriginStyle,
  useAnimatedPresence,
} from './motion';

export interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  inputId?: string;
  inputLabel?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  disabled?: boolean;
  disabledReason?: string;
  submitDisabled?: boolean;
  isSubmitting?: boolean;
  submitLabel?: string;
  plusLabel?: string;
  plusMenuOpen?: boolean;
  onPlusMenuOpenChange?: (open: boolean) => void;
  plusMenuContent?: ReactNode;
  topRow?: ReactNode;
  actionChips?: ReactNode;
  footerNote?: ReactNode;
  replacedBy?: ReactNode;
  maxRows?: number;
  className?: string;
}

export function shouldSubmitComposerKey(event: {
  key: string;
  shiftKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  if (event.key !== 'Enter' || event.shiftKey) {
    return false;
  }
  if (event.isComposing || event.keyCode === 229) {
    return false;
  }
  return true;
}

export function Composer({
  value,
  onChange,
  onSubmit,
  placeholder = 'Write a question or click + to add to your memory...',
  inputId,
  inputLabel = 'Ask Mnemosyne',
  inputRef,
  disabled = false,
  disabledReason,
  submitDisabled = false,
  isSubmitting = false,
  submitLabel = 'Ask',
  plusLabel = 'Add to memory',
  plusMenuOpen = false,
  onPlusMenuOpenChange,
  plusMenuContent,
  topRow,
  actionChips,
  footerNote,
  replacedBy,
  maxRows = 6,
  className = '',
}: ComposerProps) {
  const fallbackId = useId();
  const resolvedInputId = inputId ?? fallbackId;
  const plusContainerRef = useRef<HTMLDivElement | null>(null);
  const plusTriggerRef = useRef<HTMLButtonElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);
  const internalTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const menuPresence = useAnimatedPresence(
    Boolean(plusMenuOpen && plusMenuContent),
    MOTION_DURATIONS.exitFast
  );

  useLayoutEffect(() => {
    if (!plusMenuOpen || !plusMenuContent || !plusTriggerRef.current || !plusMenuRef.current) {
      return;
    }
    const origin = getTriggerTransformOrigin(
      plusTriggerRef.current,
      plusMenuRef.current,
      'bottom left'
    );
    plusMenuRef.current.style.transformOrigin = origin;
    plusMenuRef.current.style.setProperty('--mn-origin', origin);
  }, [plusMenuOpen, plusMenuContent]);

  function setTextareaRef(node: HTMLTextAreaElement | null) {
    internalTextareaRef.current = node;
    if (typeof inputRef === 'function') {
      inputRef(node);
    } else if (inputRef && 'current' in inputRef) {
      (inputRef as { current: HTMLTextAreaElement | null }).current = node;
    }
  }

  useEffect(() => {
    const el = internalTextareaRef.current;
    if (!el) {
      return;
    }
    el.style.height = 'auto';
    const maxHeightPx = maxRows * 24 + 16;
    el.style.height = `${Math.min(el.scrollHeight, maxHeightPx)}px`;
  }, [maxRows, value]);

  useEffect(() => {
    if (!plusMenuOpen || !onPlusMenuOpenChange) {
      return undefined;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (
        plusContainerRef.current &&
        event.target instanceof Node &&
        !plusContainerRef.current.contains(event.target)
      ) {
        onPlusMenuOpenChange(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        onPlusMenuOpenChange(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onPlusMenuOpenChange, plusMenuOpen]);

  const canSubmit = !disabled && !submitDisabled && !isSubmitting && value.trim().length > 0;

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      shouldSubmitComposerKey({
        key: event.key,
        shiftKey: event.shiftKey,
        isComposing: event.nativeEvent.isComposing,
        keyCode: event.nativeEvent.keyCode,
      })
    ) {
      event.preventDefault();
      if (canSubmit) {
        onSubmit();
      }
    }
  }

  if (replacedBy) {
    return (
      <div className={['w-full', className].filter(Boolean).join(' ')}>
        <div className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 shadow-[var(--shadow-elevated)]">
          {topRow && (
            <div className="has-[>.sr-only:first-child]:has-[>span:empty:last-child]:contents mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-1 pb-2 text-xs text-[var(--color-text-muted)]">
              {topRow}
            </div>
          )}
          {replacedBy}
        </div>
        {footerNote && (
          <div className="mt-2 px-2 text-center text-xs text-[var(--color-text-muted)]">
            {footerNote}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={['w-full', className].filter(Boolean).join(' ')}>
      <div className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-3 shadow-[var(--shadow-elevated)] transition-colors focus-within:border-[var(--color-focus-soft)]">
        {topRow && (
          <div className="has-[>.sr-only:first-child]:has-[>span:empty:last-child]:contents mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-1 pb-2 text-xs text-[var(--color-text-muted)]">
            {topRow}
          </div>
        )}
        <label htmlFor={resolvedInputId} className="sr-only">
          {inputLabel}
        </label>
        <textarea
          ref={setTextareaRef}
          id={resolvedInputId}
          rows={2}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full resize-none border-0 bg-transparent px-2 py-1.5 text-sm leading-6 text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        />
        {disabled && disabledReason && (
          <p className="px-2 pt-1 text-xs text-[var(--color-warning)]">{disabledReason}</p>
        )}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {onPlusMenuOpenChange && (
              <div ref={plusContainerRef} className="relative">
                <button
                  ref={plusTriggerRef}
                  type="button"
                  aria-label={plusLabel}
                  aria-expanded={plusMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => onPlusMenuOpenChange(!plusMenuOpen)}
                  className={[
                    'focus-ring pressable inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border',
                    plusMenuOpen
                      ? 'border-[var(--color-border-accent)] bg-[var(--color-accent-tint)] text-[var(--color-primary-strong)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-hover)]',
                  ].join(' ')}
                >
                  <IconSwap iconKey={plusMenuOpen ? 'close' : 'plus'}>
                    {plusMenuOpen ? <CloseIcon size={18} /> : <PlusIcon size={18} />}
                  </IconSwap>
                </button>

                {menuPresence.mounted && plusMenuContent && (
                  <div
                    ref={plusMenuRef}
                    role="menu"
                    aria-label={plusLabel}
                    style={triggerOriginStyle('bottom left')}
                    className={[
                      'absolute bottom-full left-0 z-30 mb-2 w-72 max-w-[calc(100vw-2rem)] rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-2 shadow-[var(--shadow-elevated)]',
                      menuPresence.state === 'exiting'
                        ? 'animate-popover-exit pointer-events-none'
                        : 'animate-popover',
                    ].join(' ')}
                  >
                    {plusMenuContent}
                  </div>
                )}
              </div>
            )}

            {actionChips && <div className="flex flex-wrap items-center gap-1.5">{actionChips}</div>}
          </div>

          <button
            type="button"
            disabled={!canSubmit}
            aria-label={submitLabel}
            onClick={onSubmit}
            className="focus-ring pressable inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--color-primary-strong)] px-3.5 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-strong-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span>{isSubmitting ? 'Thinking...' : submitLabel}</span>
            <SendIcon size={15} />
          </button>
        </div>
      </div>

      {footerNote && (
        <div className="mt-2 px-2 text-center text-xs text-[var(--color-text-muted)]">
          {footerNote}
        </div>
      )}
    </div>
  );
}
