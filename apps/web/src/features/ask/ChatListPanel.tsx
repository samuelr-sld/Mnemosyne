import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Button, CloseIcon, PlusIcon } from '../../components/ui';
import {
  DEFAULT_ASK_LIMITS,
  formatChatUpdatedAt,
  sortChatSummariesNewestFirst,
  type SavedChatSummary,
} from './askHelpers';

export interface ChatListPanelProps {
  chats: readonly SavedChatSummary[];
  activeChatId: string | null;
  maxChatTurns?: number;
  isLoading?: boolean;
  disabled?: boolean;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
}

export function ChatListPanel({
  chats,
  activeChatId,
  maxChatTurns = DEFAULT_ASK_LIMITS.maxChatTurns,
  isLoading = false,
  disabled = false,
  onNewChat,
  onSelectChat,
  onDeleteChat,
}: ChatListPanelProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const itemButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const sortedChats = sortChatSummariesNewestFirst(chats);

  function handleListItemKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (sortedChats.length === 0) {
      return;
    }
    let nextIndex: number | null = null;
    if (e.key === 'ArrowDown') {
      nextIndex = (index + 1) % sortedChats.length;
    } else if (e.key === 'ArrowUp') {
      nextIndex = (index - 1 + sortedChats.length) % sortedChats.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = sortedChats.length - 1;
    }
    if (nextIndex !== null) {
      e.preventDefault();
      itemButtonRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <section
      aria-label="Saved chats"
      className="flex min-h-0 flex-1 flex-col tabular-nums"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-xs font-medium text-[var(--color-text-muted)]">Recents</span>
        <button
          type="button"
          disabled={disabled}
          aria-label="New chat"
          title="Start a new chat"
          onClick={() => {
            setConfirmDeleteId(null);
            onNewChat();
          }}
          className="focus-ring pressable inline-flex min-h-[26px] cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-2 py-0.5 text-xs font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <PlusIcon size={13} />
          <span>New chat</span>
        </button>
      </div>

      {isLoading && sortedChats.length === 0 ? (
        <p
          role="status"
          className="mt-2 px-1 py-1 text-xs text-[var(--color-text-muted)]"
        >
          Loading saved chats...
        </p>
      ) : sortedChats.length === 0 ? (
        <p className="mt-2 px-1 py-1 text-xs text-[var(--color-text-muted)]">
          No saved chats yet. Your first answer starts a local chat.
        </p>
      ) : (
        <nav aria-label="Saved chats list" className="mt-1.5 min-h-0 flex-1 overflow-y-auto">
          <ul className="space-y-0.5 pr-0.5">
            {sortedChats.map((chat, index) => {
              const isActive = chat.id === activeChatId;
              const isConfirmingDelete = confirmDeleteId === chat.id;
              const titleText = chat.title || 'Untitled chat';
              const metaSummary = `${titleText} (${formatChatUpdatedAt(chat.updatedAt)}, ${chat.turnCount}/${maxChatTurns} turns)`;

              return (
                <li
                  key={chat.id}
                  style={{ '--row-index': index } as CSSProperties}
                  className="stagger-row group rounded-[var(--radius-sm)]"
                >
                  <div
                    className={[
                      'flex items-center gap-1 rounded-[var(--radius-sm)] px-1 transition-colors',
                      isActive
                        ? 'bg-[var(--color-accent-tint)] text-[var(--color-text)]'
                        : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]',
                    ].join(' ')}
                  >
                    <button
                      type="button"
                      ref={(el) => {
                        itemButtonRefs.current[index] = el;
                      }}
                      disabled={disabled}
                      aria-current={isActive ? 'true' : undefined}
                      title={metaSummary}
                      onClick={() => {
                        setConfirmDeleteId(null);
                        onSelectChat(chat.id);
                      }}
                      onKeyDown={(e) => handleListItemKeyDown(e, index)}
                      className="focus-ring pressable min-h-[34px] min-w-0 flex-1 cursor-pointer rounded-[var(--radius-sm)] px-1.5 py-1 text-left disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span
                        className={
                          isActive
                            ? 'block truncate text-xs font-medium text-[var(--color-text)]'
                            : 'block truncate text-xs'
                        }
                      >
                        {titleText}
                      </span>
                    </button>

                    {!isConfirmingDelete && (
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={'Delete chat ' + titleText}
                        title={'Delete ' + titleText}
                        onClick={() => setConfirmDeleteId(chat.id)}
                        className="focus-ring pressable inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-text-muted)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover:bg-[var(--color-bg)] hover:text-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <CloseIcon size={13} />
                      </button>
                    )}
                  </div>

                  {isConfirmingDelete && (
                    <div
                      role="group"
                      aria-label={'Confirm delete ' + titleText}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setConfirmDeleteId(null);
                        }
                      }}
                      className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-2 text-xs"
                    >
                      <span className="text-[var(--color-danger)]">Delete this chat?</span>
                      <div className="flex gap-1.5">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={disabled}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDeleteChat(chat.id);
                          }}
                        >
                          Confirm delete
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={disabled}
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </section>
  );
}
