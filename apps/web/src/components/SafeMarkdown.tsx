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
        className="mx-0.5 inline-flex items-baseline gap-1 rounded border border-amber-400/60 bg-amber-500/20 px-1 py-0.5 font-mono text-xs text-amber-200"
      >
        {run.text}
        <span className="font-sans text-[10px] font-semibold uppercase text-amber-300">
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
          <strong key={idx} className="font-semibold text-slate-50">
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
            className="rounded bg-slate-800 px-1 py-0.5 font-mono text-xs text-slate-100"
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
  className = 'space-y-2 text-sm text-slate-100',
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
              <p key={idx} className="font-semibold text-slate-50">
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
