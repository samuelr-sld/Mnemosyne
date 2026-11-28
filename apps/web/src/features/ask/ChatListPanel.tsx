import { useRef, useState, type KeyboardEvent } from 'react';
import { DEFAULT_ASK_LIMITS, formatChatUpdatedAt, type SavedChatSummary } from './askHelpers';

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
  const [isMobileExpanded, setIsMobileExpanded] = useState(false);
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
      className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Saved chats</h2>
          <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
            {chats.length}
          </span>
        </div>

        <button
          type="button"
          aria-expanded={isMobileExpanded}
          aria-controls="saved-chats-panel-body"
          onClick={() => setIsMobileExpanded((prev) => !prev)}
          className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 lg:hidden"
        >
          {isMobileExpanded ? 'Hide list' : 'Show list'}
        </button>
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setConfirmDeleteId(null);
          onNewChat();
        }}
        className="w-full rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
      >
        New chat
      </button>

      <div
        id="saved-chats-panel-body"
        className={isMobileExpanded ? 'block space-y-2' : 'hidden space-y-2 lg:block'}
      >
        <p className="text-[11px] text-slate-400">Stored locally in IndexedDB only.</p>

        {isLoading && chats.length === 0 ? (
          <p
            role="status"
            className="rounded border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400"
          >
            Loading saved chats...
          </p>
        ) : chats.length === 0 ? (
          <p className="rounded border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400">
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
                        ? 'rounded-md border border-sky-500/60 bg-sky-500/15 p-2'
                        : 'rounded-md border border-slate-800 bg-slate-950/70 p-2'
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        ref={(el) => {
                          itemButtonRefs.current[index] = el;
                        }}
                        type="button"
                        disabled={disabled}
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setIsMobileExpanded(false);
                          onSelectChat(chat.id);
                        }}
                        onKeyDown={(e) => handleListItemKeyDown(e, index)}
                        className="min-w-0 flex-1 text-left focus:outline-none focus:ring-2 focus:ring-sky-500/60"
                      >
                        <div className="truncate text-xs font-medium text-slate-100">
                          {chat.title || 'Untitled chat'}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-400">
                          <span>{formatChatUpdatedAt(chat.updatedAt)}</span>
                          <span>|</span>
                          <span>
                            {chat.turnCount}/{maxChatTurns}
                          </span>
                        </div>
                      </button>

                      {!isConfirmingDelete && (
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label={'Delete chat ' + (chat.title || 'Untitled chat')}
                          onClick={() => setConfirmDeleteId(chat.id)}
                          className="shrink-0 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 hover:border-rose-500/50 hover:text-rose-200 disabled:opacity-40"
                        >
                          Delete
                        </button>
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
                        className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-rose-500/40 bg-rose-950/30 p-2 text-[11px]"
                      >
                        <span className="text-rose-200">Delete this chat?</span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteChat(chat.id);
                            }}
                            className="rounded bg-rose-500 px-2 py-0.5 font-semibold text-slate-950 hover:bg-rose-400 disabled:opacity-40"
                          >
                            Confirm delete
                          </button>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-200 hover:bg-slate-700"
                          >
                            Cancel
                          </button>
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
