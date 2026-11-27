import { describe, expect, it } from 'vitest';
import { parseSafeMarkdown } from './safeMarkdownHelpers';

describe('parseSafeMarkdown', () => {
  it('parses bold, italic, inline code, headings, and lists without raw HTML', () => {
    const input = [
      '### Summary',
      '',
      'Retry budget is **3 attempts** using `ONLY_ON_DEVICE` mode and *exponential* backoff.',
      '',
      '- First item with **bold**',
      '- Second item with `code`',
      '',
      '1. Step one',
      '2. Step two',
    ].join('\n');

    const blocks = parseSafeMarkdown(input);
    expect(blocks).toEqual([
      {
        type: 'heading',
        tokens: [{ kind: 'text', runs: [{ text: 'Summary', unknownPlaceholder: null }] }],
      },
      {
        type: 'paragraph',
        lines: [
          [
            { kind: 'text', runs: [{ text: 'Retry budget is ', unknownPlaceholder: null }] },
            { kind: 'bold', runs: [{ text: '3 attempts', unknownPlaceholder: null }] },
            { kind: 'text', runs: [{ text: ' using ', unknownPlaceholder: null }] },
            { kind: 'code', runs: [{ text: 'ONLY_ON_DEVICE', unknownPlaceholder: null }] },
            { kind: 'text', runs: [{ text: ' mode and ', unknownPlaceholder: null }] },
            { kind: 'italic', runs: [{ text: 'exponential', unknownPlaceholder: null }] },
            { kind: 'text', runs: [{ text: ' backoff.', unknownPlaceholder: null }] },
          ],
        ],
      },
      {
        type: 'ul',
        items: [
          [
            { kind: 'text', runs: [{ text: 'First item with ', unknownPlaceholder: null }] },
            { kind: 'bold', runs: [{ text: 'bold', unknownPlaceholder: null }] },
          ],
          [
            { kind: 'text', runs: [{ text: 'Second item with ', unknownPlaceholder: null }] },
            { kind: 'code', runs: [{ text: 'code', unknownPlaceholder: null }] },
          ],
        ],
      },
      {
        type: 'ol',
        items: [
          [{ kind: 'text', runs: [{ text: 'Step one', unknownPlaceholder: null }] }],
          [{ kind: 'text', runs: [{ text: 'Step two', unknownPlaceholder: null }] }],
        ],
      },
    ]);
  });

  it('strips unmatched ** tokens and leaves raw HTML tags as literal plain text', () => {
    const input = 'Broken **bold and <script>alert(1)</script> plus <img src=x onerror=alert(1)>';
    const blocks = parseSafeMarkdown(input);
    expect(blocks).toEqual([
      {
        type: 'paragraph',
        lines: [
          [
            {
              kind: 'text',
              runs: [
                {
                  text: 'Broken bold and <script>alert(1)</script> plus <img src=x onerror=alert(1)>',
                  unknownPlaceholder: null,
                },
              ],
            },
          ],
        ],
      },
    ]);
    const serialized = JSON.stringify(blocks);
    expect(serialized).not.toContain('**');
  });

  it('preserves G5 unknownPlaceholders inside paragraphs, bold spans, and list items', () => {
    const text = 'Owner is **[PERSON_99]**\n- Backup: [EMAIL_99]';
    const personStart = text.indexOf('[PERSON_99]');
    const emailStart = text.indexOf('[EMAIL_99]');
    const markers = [
      {
        placeholder: '[PERSON_99]',
        start: personStart,
        end: personStart + '[PERSON_99]'.length,
      },
      {
        placeholder: '[EMAIL_99]',
        start: emailStart,
        end: emailStart + '[EMAIL_99]'.length,
      },
    ];

    const blocks = parseSafeMarkdown(text, markers);
    expect(blocks).toEqual([
      {
        type: 'paragraph',
        lines: [
          [
            { kind: 'text', runs: [{ text: 'Owner is ', unknownPlaceholder: null }] },
            {
              kind: 'bold',
              runs: [{ text: '[PERSON_99]', unknownPlaceholder: markers[0] }],
            },
          ],
        ],
      },
      {
        type: 'ul',
        items: [
          [
            {
              kind: 'text',
              runs: [
                { text: 'Backup: ', unknownPlaceholder: null },
                { text: '[EMAIL_99]', unknownPlaceholder: markers[1] },
              ],
            },
          ],
        ],
      },
    ]);
  });
});
