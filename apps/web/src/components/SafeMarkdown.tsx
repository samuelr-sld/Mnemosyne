import { Fragment } from 'react';
import {
  parseSafeMarkdown,
  type MarkdownInlineToken,
  type MarkdownTextRun,
  type UnknownPlaceholderRange,
} from './safeMarkdownHelpers';

export interface SafeMarkdownProps {
  text: string;
  unknownPlaceholders?: readonly UnknownPlaceholderRange[];
  className?: string;
}

function renderRuns(runs: readonly MarkdownTextRun[]) {
  return runs.map((run, idx) =>
    run.unknownPlaceholder ? (
      <mark
        key={idx}
        title="Unknown placeholder: absent from local entity registry (G5)"
        className="mx-0.5 inline-flex items-baseline gap-1 rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-1 py-0.5 font-mono text-xs text-[var(--color-warning)]"
      >
        {run.text}
        <span className="font-sans text-xs font-semibold uppercase text-[var(--color-warning)]">
          unknown
        </span>
      </mark>
    ) : (
      <Fragment key={idx}>{run.text}</Fragment>
    )
  );
}

function renderTokens(tokens: readonly MarkdownInlineToken[]) {
  return tokens.map((token, idx) => {
    const content = renderRuns(token.runs);
    switch (token.kind) {
      case 'bold':
        return (
          <strong key={idx} className="font-semibold text-[var(--color-text)]">
            {content}
          </strong>
        );
      case 'italic':
        return (
          <em key={idx} className="italic">
            {content}
          </em>
        );
      case 'code':
        return (
          <code
            key={idx}
            className="rounded-[var(--radius-sm)] bg-[var(--color-surface-hover)] px-1 py-0.5 font-mono text-xs text-[var(--color-text)]"
          >
            {content}
          </code>
        );
      default:
        return <Fragment key={idx}>{content}</Fragment>;
    }
  });
}

export function SafeMarkdown({
  text,
  unknownPlaceholders = [],
  className = 'space-y-2 text-sm text-[var(--color-text)]',
}: SafeMarkdownProps) {
  const blocks = parseSafeMarkdown(text, unknownPlaceholders);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className={className}>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading':
            return (
              <p key={idx} className="font-semibold text-[var(--color-text)]">
                {renderTokens(block.tokens)}
              </p>
            );
          case 'ul':
            return (
              <ul key={idx} className="list-disc space-y-1 pl-5">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx}>{renderTokens(item)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={idx} className="list-decimal space-y-1 pl-5">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx}>{renderTokens(item)}</li>
                ))}
              </ol>
            );
          default:
            return (
              <p key={idx} className="whitespace-pre-wrap">
                {block.lines.map((lineTokens, lineIdx) => (
                  <Fragment key={lineIdx}>
                    {lineIdx > 0 && <br />}
                    {renderTokens(lineTokens)}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}
