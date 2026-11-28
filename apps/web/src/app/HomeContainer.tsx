import { useEffect, useState } from 'react';
import { PRIVACY_CLAIM, PRODUCT_NAME } from './branding';
import type { HomeContainerProps } from './containerSlots';
import {
  BrainIcon,
  Button,
  Card,
  Chip,
  CodeIcon,
  Composer,
  FileTextIcon,
  LinkIcon,
  PanelLeftIcon,
  SparklesIcon,
} from '../components/ui';

const STARTER_PROMPTS = [
  'Summarize my recent notes',
  'What keys or deadlines did I save this week?',
  'Compare my architecture notes',
];

export function HomeContainer({
  onNavigate,
  onDeviceAI,
  isOffline,
  initialAskQuery,
  onConsumeAskFragment,
  initialIntent,
  onConsumeIntent,
  streamSlot,
  chatHistorySlot,
  captureStreamSlot,
  composerSlot,
  onAskSubmit,
}: HomeContainerProps) {
  const [question, setQuestion] = useState('');
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [slotNotice, setSlotNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialAskQuery) {
      setQuestion(initialAskQuery);
      onConsumeAskFragment?.();
    }
  }, [initialAskQuery, onConsumeAskFragment]);

  useEffect(() => {
    if (initialIntent === 'capture') {
      setPlusMenuOpen(true);
      onConsumeIntent?.();
    } else if (initialIntent === 'ask') {
      onConsumeIntent?.();
    }
  }, [initialIntent, onConsumeIntent]);

  function handleDefaultSubmit() {
    const trimmed = question.trim();
    if (!trimmed) {
      return;
    }
    if (onAskSubmit) {
      onAskSubmit(trimmed);
      setQuestion('');
      return;
    }
    setSlotNotice(
      'Question ready ("' +
        trimmed +
        '"). The Ask conversation stream connects into this Home slot next.'
    );
    setQuestion('');
  }

  function handleCaptureOption(kindLabel: string) {
    setPlusMenuOpen(false);
    setSlotNotice(
      kindLabel + ' selected. Capture cards render inline in this Home stream in the next PR.'
    );
  }

  const plusMenuContent = (
    <div className="space-y-1">
      <p className="px-2.5 py-1 text-[11px] font-semibold tracking-wider text-[var(--color-text-muted)] uppercase">
        Add to memory
      </p>
      <button
        type="button"
        role="menuitem"
        onClick={() => handleCaptureOption('Paste note or code')}
        className="focus-ring flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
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
        onClick={() => handleCaptureOption('Upload PDF or text file')}
        className="focus-ring flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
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
        onClick={() => handleCaptureOption('Save a link')}
        className="focus-ring flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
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

  return (
    <div className="mx-auto flex h-full w-full max-w-5xl flex-col">
      {(chatHistorySlot || onDeviceAI.status === 'needs_download') && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {chatHistorySlot ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<PanelLeftIcon size={15} />}
              onClick={() => setHistoryOpen((prev) => !prev)}
            >
              {historyOpen ? 'Hide saved chats' : 'Saved chats'}
            </Button>
          ) : (
            <span />
          )}

          {onDeviceAI.status === 'needs_download' && (
            <Chip tone="warning" size="sm">
              Basic privacy active until on-device AI is enabled
            </Chip>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-4">
        {chatHistorySlot && historyOpen && (
          <aside className="w-64 shrink-0 overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
            {chatHistorySlot}
          </aside>
        )}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            data-slot="home-stream"
            className="min-h-0 flex-1 overflow-y-auto pr-1 pb-6"
          >
            {streamSlot ? (
              <div className="mx-auto max-w-3xl space-y-4">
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
                  Ask across your local notes on your device, or click{' '}
                  <span className="font-semibold text-[var(--color-primary-strong)]">+</span> to
                  capture a note, file, or link into {PRODUCT_NAME}.
                </p>

                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <Chip
                      key={prompt}
                      tone="neutral"
                      size="md"
                      icon={<SparklesIcon size={13} className="text-[var(--color-primary)]" />}
                      onClick={() => setQuestion(prompt)}
                    >
                      {prompt}
                    </Chip>
                  ))}
                </div>

                {captureStreamSlot && <div className="mt-6 w-full text-left">{captureStreamSlot}</div>}

                {slotNotice && (
                  <Card variant="featured" padding="sm" className="mt-6 w-full max-w-lg text-left">
                    <p className="text-xs text-[var(--color-text)]">{slotNotice}</p>
                  </Card>
                )}

                <Card variant="subtle" padding="md" className="mt-8 w-full max-w-lg text-left">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[var(--color-text)]">
                      Unified Home workspace
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<BrainIcon size={14} />}
                      onClick={() => onNavigate('brain')}
                    >
                      Open Brain
                    </Button>
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Answers from your notes and inline capture progress cards appear in this
                    stream. Cited sources jump straight to their node in Brain.
                  </p>
                </Card>
              </div>
            )}
          </div>

          <div className="mx-auto w-full max-w-3xl pt-2">
            {composerSlot ?? (
              <Composer
                inputId="ask-question-input"
                inputLabel="Ask Mnemosyne or add to memory"
                value={question}
                onChange={setQuestion}
                onSubmit={handleDefaultSubmit}
                placeholder="Write a question, or click + to save a note, file, or link..."
                submitLabel="Ask"
                plusLabel="Add to memory"
                plusMenuOpen={plusMenuOpen}
                onPlusMenuOpenChange={setPlusMenuOpen}
                plusMenuContent={plusMenuContent}
                actionChips={
                  <>
                    <Chip
                      tone="accent"
                      size="sm"
                      onClick={() => setPlusMenuOpen(true)}
                    >
                      + Capture
                    </Chip>
                    {isOffline && (
                      <Chip tone="warning" size="sm">
                        Offline (local answers still work)
                      </Chip>
                    )}
                  </>
                }
                footerNote={PRIVACY_CLAIM}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
