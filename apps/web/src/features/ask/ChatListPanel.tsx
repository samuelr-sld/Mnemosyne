import { useRef, useState, type KeyboardEvent } from 'react';
import { DEFAULT_ASK_LIMITS, formatChatUpdatedAt, type SavedChatSummary } from './askHelpers';
import { Button } from '../../components/ui';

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

  function handleListItemKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (chats.length === 0) {
      return;
    }
    let nextIndex: number | null = null;
    if (e.key === 'ArrowDown') {
      nextIndex = (index + 1) % chats.length;
    } else if (e.key === 'ArrowUp') {
      nextIndex = (index - 1 + chats.length) % chats.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = chats.length - 1;
    }
    if (nextIndex !== null) {
      e.preventDefault();
      itemButtonRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <aside
      aria-label="Saved chats"
      className="space-y-3"
    >
      <Button variant="secondary" size="sm"
        disabled={disabled}
        onClick={() => {
          setConfirmDeleteId(null);
          onNewChat();
        }} className="w-full"
      >
        New chat
      </Button>

      <div className="space-y-2">
        <p className="text-xs text-[var(--color-text-muted)]">{chats.length} saved on this device only.</p>

        {isLoading && chats.length === 0 ? (
          <p
            role="status"
            className="rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-xs text-[var(--color-text-muted)]"
          >
            Loading saved chats...
          </p>
        ) : chats.length === 0 ? (
          <p className="rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-xs text-[var(--color-text-muted)]">
            No saved chats yet. Your first answer starts a local chat.
          </p>
        ) : (
          <nav aria-label="Saved chats list">
            <ul className="max-h-[55vh] space-y-1.5 overflow-y-auto pr-0.5">
              {chats.map((chat, index) => {
                const isActive = chat.id === activeChatId;
                const isConfirmingDelete = confirmDeleteId === chat.id;

                return (
                  <li
                    key={chat.id}
                    className={
                      isActive
                        ? 'rounded-[var(--radius-sm)] border border-[var(--color-border-accent)] bg-[var(--color-accent-tint)] p-2'
                        : 'rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-2'
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        ref={(el) => {
                          itemButtonRefs.current[index] = el;
                        }}
                        disabled={disabled}
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onSelectChat(chat.id);
                        }}
                        onKeyDown={(e) => handleListItemKeyDown(e, index)}
                        className="focus-ring min-h-[40px] min-w-0 flex-1 cursor-pointer rounded-[var(--radius-sm)] text-left disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <div className="truncate text-xs font-medium text-[var(--color-text)]">
                          {chat.title || 'Untitled chat'}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-xs text-[var(--color-text-muted)]">
                          <span>{formatChatUpdatedAt(chat.updatedAt)}</span>
                          <span>|</span>
                          <span>
                            {chat.turnCount}/{maxChatTurns}
                          </span>
                        </div>
                      </button>

                      {!isConfirmingDelete && (
                        <Button variant="danger" size="sm"
                          disabled={disabled}
                          aria-label={'Delete chat ' + (chat.title || 'Untitled chat')}
                          onClick={() => setConfirmDeleteId(chat.id)} className="shrink-0"
                        >
                          Delete
                        </Button>
                      )}
                    </div>

                    {isConfirmingDelete && (
                      <div
                        role="group"
                        aria-label={'Confirm delete ' + (chat.title || 'Untitled chat')}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setConfirmDeleteId(null);
                          }
                        }}
                        className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-2 text-xs"
                      >
                        <span className="text-[var(--color-danger)]">Delete this chat?</span>
                        <div className="flex gap-1.5">
                          <Button variant="primary" size="sm"
                            disabled={disabled}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteChat(chat.id);
                            }}
                          >
                            Confirm delete
                          </Button>
                          <Button variant="secondary" size="sm"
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
      </div>
    </aside>
  );
}
