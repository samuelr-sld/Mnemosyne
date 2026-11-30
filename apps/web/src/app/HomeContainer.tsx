import { useCallback, useEffect, useState } from 'react';
import { PRIVACY_CLAIM, PRODUCT_NAME } from './branding';
import type { HomeContainerProps } from './containerSlots';
import { getPlainPrivacyStatusCopy } from './onDeviceAI';
import {
  Chip,
  CodeIcon,
  Composer,
  FileTextIcon,
  LinkIcon,
  SparklesIcon,
  staggerStyle,
} from '../components/ui';

const STARTER_PROMPTS = [
  'Summarize my recent notes',
  'What keys or deadlines did I save this week?',
  'Compare my architecture notes',
];

export function HomeContainer({
  onDeviceAI,
  isOffline,
  initialAskQuery,
  onConsumeAskFragment,
  initialIntent,
  onConsumeIntent,
  streamSlot,
  captureStreamSlot,
  composerProps,
  onAskSubmit,
}: HomeContainerProps) {
  const [question, setQuestion] = useState('');
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  const externalOnChange = composerProps?.onChange;
  const externalValue = composerProps?.value;
  const externalOnSubmit = composerProps?.onSubmit;
  const externalPlusOpen = composerProps?.plusMenuOpen;
  const externalOnPlusOpenChange = composerProps?.onPlusMenuOpenChange;

  const resolvedValue = externalValue !== undefined ? externalValue : question;
  const resolvedPlusOpen = externalPlusOpen !== undefined ? externalPlusOpen : plusMenuOpen;

  const handleQuestionChange = useCallback(
    (next: string) => {
      if (externalOnChange) {
        externalOnChange(next);
      } else {
        setQuestion(next);
      }
    },
    [externalOnChange]
  );

  const handlePlusOpenChange = useCallback(
    (open: boolean) => {
      if (externalOnPlusOpenChange) {
        externalOnPlusOpenChange(open);
      } else {
        setPlusMenuOpen(open);
      }
    },
    [externalOnPlusOpenChange]
  );

  useEffect(() => {
    if (initialAskQuery && (externalOnChange || !streamSlot)) {
      handleQuestionChange(initialAskQuery);
      onConsumeAskFragment?.();
    }
  }, [externalOnChange, handleQuestionChange, initialAskQuery, onConsumeAskFragment, streamSlot]);

  useEffect(() => {
    if (initialIntent === 'capture') {
      handlePlusOpenChange(true);
      onConsumeIntent?.();
    } else if (initialIntent === 'ask') {
      onConsumeIntent?.();
    }
  }, [handlePlusOpenChange, initialIntent, onConsumeIntent]);

  function handleDefaultSubmit() {
    if (externalOnSubmit) {
      externalOnSubmit();
      return;
    }
    const trimmed = resolvedValue.trim();
    if (!trimmed) {
      return;
    }
    if (onAskSubmit) {
      onAskSubmit(trimmed);
      handleQuestionChange('');
    }
  }

  const defaultPlusMenuContent = (
    <div className="space-y-1">
      <p className="px-2.5 py-1 text-[11px] font-semibold tracking-wider text-[var(--color-text-muted)] uppercase">
        Add to memory
      </p>
      <button
        type="button"
        role="menuitem"
        onClick={() => handlePlusOpenChange(false)}
        className="focus-ring pressable flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
      >
        <CodeIcon size={16} className="shrink-0 text-[var(--color-primary-strong)]" />
        <div>
          <div className="font-medium">Paste note or code</div>
          <div className="text-[11px] text-[var(--color-text-muted)]">
            Private info is scrubbed on your device
          </div>
        </div>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => handlePlusOpenChange(false)}
        className="focus-ring pressable flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
      >
        <FileTextIcon size={16} className="shrink-0 text-[var(--color-primary-strong)]" />
        <div>
          <div className="font-medium">Upload PDF or text file</div>
          <div className="text-[11px] text-[var(--color-text-muted)]">
            Parsed locally without network requests
          </div>
        </div>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => handlePlusOpenChange(false)}
        className="focus-ring pressable flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
      >
        <LinkIcon size={16} className="shrink-0 text-[var(--color-primary-strong)]" />
        <div>
          <div className="font-medium">Save a link</div>
          <div className="text-[11px] text-[var(--color-text-muted)]">
            Stored with title and note, never fetched
          </div>
        </div>
      </button>
    </div>
  );

  const mergedActionChips =
    composerProps?.actionChips || isOffline ? (
      <>
        {composerProps?.actionChips}
        {isOffline && (
          <Chip tone="warning" size="sm">
            Offline (local answers still work)
          </Chip>
        )}
      </>
    ) : undefined;

  const plainStatus = getPlainPrivacyStatusCopy(onDeviceAI.status, onDeviceAI.downloadFraction);
  const statusDotClass =
    plainStatus.tone === 'success'
      ? 'bg-[var(--color-success)]'
      : plainStatus.tone === 'warning'
        ? 'bg-[var(--color-warning)]'
        : 'bg-[var(--color-text-muted)]';

  const defaultFooterNote = (
    <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 leading-relaxed tabular-nums">
      <span role="status" className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`} />
        <span>
          {plainStatus.label}
          {plainStatus.progressLabel ? ` (${plainStatus.progressLabel})` : ''}
        </span>
      </span>
      {plainStatus.showEnableAction && (
        <>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            disabled={onDeviceAI.isEnabling}
            onClick={() => void onDeviceAI.enableLocal()}
            className="focus-ring cursor-pointer font-medium text-[var(--color-primary-strong)] underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          >
            {onDeviceAI.isEnabling ? 'Enabling...' : 'Enable private AI'}
          </button>
        </>
      )}
      <span aria-hidden="true">·</span>
      <span>{PRIVACY_CLAIM}</span>
    </div>
  );

  return (
    <div data-full-bleed="true" className="flex h-full w-full flex-col">
      {onDeviceAI.status === 'needs_download' && (
        <div className="px-4 pt-4 sm:px-6">
          <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-end gap-2">
            <Chip tone="warning" size="sm">
              Basic privacy active until on-device AI is enabled
            </Chip>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div data-slot="home-stream" className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-6 sm:px-6">
            {streamSlot ? (
              <div className="mx-auto w-full max-w-3xl space-y-4">
                {captureStreamSlot}
                {streamSlot}
              </div>
            ) : (
              <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center py-8 text-center">
                <img
                  src="/brand/mnemosyne-logo.png"
                  alt=""
                  aria-hidden="true"
                  className="mb-4 h-16 w-auto object-contain"
                />
                <h2 className="font-serif-display text-3xl font-semibold tracking-tight text-[var(--color-text)] sm:text-4xl">
                  Ready to remember or ask?
                </h2>
                <p className="mt-2 max-w-lg text-sm text-[var(--color-text-muted)]">
                  Ask across your notes, or click{' '}
                  <span className="font-semibold text-[var(--color-primary-strong)]">+</span> to
                  capture a note, file, or link into {PRODUCT_NAME}.
                </p>

                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {STARTER_PROMPTS.map((prompt, index) => (
                    <div key={prompt} className="stagger-row" style={staggerStyle(index, 'row')}>
                      <Chip
                        tone="neutral"
                        size="md"
                        icon={<SparklesIcon size={13} className="text-[var(--color-primary)]" />}
                        onClick={() => handleQuestionChange(prompt)}
                      >
                        {prompt}
                      </Chip>
                    </div>
                  ))}
                </div>

                {captureStreamSlot && (
                  <div className="mt-6 w-full text-left">{captureStreamSlot}</div>
                )}
              </div>
            )}
          </div>

          <div className="px-4 pt-2 pb-4 sm:px-6">
            <div className="mx-auto w-full max-w-3xl">
              <Composer
                {...composerProps}
                inputId={composerProps?.inputId ?? 'ask-question-input'}
                inputLabel={composerProps?.inputLabel ?? 'Ask Mnemosyne or add to memory'}
                value={resolvedValue}
                onChange={handleQuestionChange}
                onSubmit={handleDefaultSubmit}
                placeholder={
                  composerProps?.placeholder ??
                  'Write a question, or click + to save a note, file, or link...'
                }
                submitLabel={composerProps?.submitLabel ?? 'Ask'}
                plusLabel={composerProps?.plusLabel ?? 'Add to memory'}
                plusMenuOpen={resolvedPlusOpen}
                onPlusMenuOpenChange={handlePlusOpenChange}
                plusMenuContent={composerProps?.plusMenuContent ?? defaultPlusMenuContent}
                actionChips={mergedActionChips}
                footerNote={composerProps?.footerNote ?? defaultFooterNote}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
