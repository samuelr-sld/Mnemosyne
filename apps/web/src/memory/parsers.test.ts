import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseFile, parseLink, parseTextFile } from './parsers';

// Card P1-BE-03 acceptance: .md, .env and URL fixtures parse offline. fetch is made to throw, so any network use fails the test.
// Fake secrets are built at run time so scanners do not flag the repo (CLAUDE.md, Secrets and test data).
const FAKE_KEY = 'sk-' + 'test' + 'FAKE'.repeat(10);
const offline = () => vi.stubGlobal('fetch', () => Promise.reject(new Error('network is off')));
afterEach(() => vi.unstubAllGlobals());

describe('parseTextFile', () => {
  it('keeps a markdown file as written, with its name as the title', async () => {
    offline();
    const md = '# Plan\n\n- freeze Friday\n- migrate Sunday\n\n```sh\nnpm run build\n```\n';
    expect(await parseTextFile(new File([md], 'plan.md'))).toEqual({ text: md, title: 'plan.md' });
  });

  it('keeps a .env file byte for byte, so the Shield sees every assignment', async () => {
    offline();
    const env = `DATABASE_URL=postgres://juan:${'pw'.repeat(4)}@db.example.test:5432/app\nOPENAI_API_KEY=${FAKE_KEY}\n# comment\nPORT=3000`;
    const parsed = await parseTextFile(new File([env], '.env'));
    expect(parsed.text).toBe(env);
    expect(parsed.title).toBe('.env');
  });

  it('drops a UTF-8 byte order mark', async () => {
    expect((await parseTextFile(new File(['﻿hello'], 'a.txt'))).text).toBe('hello');
  });

  it('rejects a binary file with a text extension', async () => {
    await expect(parseTextFile(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0])], 'logo.txt'))).rejects.toThrow('not a plain-text file');
  });

  it('parseFile sends a text_file to the text parser', async () => {
    expect((await parseFile({ type: 'text_file', file: new File(['x=1'], 'a.env') })).text).toBe('x=1');
  });
});

describe('parseLink', () => {
  it('saves the URL, title and note without any network call', () => {
    offline();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    expect(parseLink({ type: 'link', url: 'https://example.test/post', title: 'A post', note: 'read before the demo' })).toEqual({
      text: 'https://example.test/post\nread before the demo',
      title: 'A post',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('uses the URL as the title, and only the URL as the text, when there is no title or note', () => {
    expect(parseLink({ type: 'link', url: 'https://example.test/x' })).toEqual({ text: 'https://example.test/x', title: 'https://example.test/x' });
  });
});
