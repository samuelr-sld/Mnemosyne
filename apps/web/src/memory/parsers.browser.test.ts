import { afterEach, describe, expect, it, vi } from 'vitest';
import { HybridDb } from './db';
import { createMemoryService } from './memoryService';
import { parseFile, parsePdf } from './parsers';

// Real Chrome (pnpm test:browser): the real pdf.js worker, loaded from the local asset Vite bundles. fetch is made to throw, so a
// parser that reached for the network would fail. The PDFs are built here, so no binary fixture is committed.
const FAKE_KEY = 'sk-' + 'test' + 'FAKE'.repeat(10);
afterEach(() => vi.unstubAllGlobals());

// A minimal valid PDF: one Helvetica line per `Tj`, pages given as arrays of lines. A page with no lines has no text at all.
function makePdf(pages: string[][]): File {
  const esc = (s: string) => s.replace(/[\\()]/g, '\\$&');
  const objs: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pages.forEach((lines, i) => {
    const stream = lines.length ? `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET` : '';
    objs[pageIds[i]] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`;
    objs[pageIds[i] + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new File([out], 'fixture.pdf', { type: 'application/pdf' });
}
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

describe('parsePdf (real pdf.js worker, offline)', () => {
  it('extracts the text of every page in order, with the file name as the title', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('network is off')));
    const parsed = await parsePdf(makePdf([['Sprint planning notes', 'Freeze the release on Friday.'], ['Page two: migrate on Sunday night (after the freeze).']]));
    expect(parsed.title).toBe('fixture.pdf');
    expect(flat(parsed.text)).toBe('Sprint planning notes Freeze the release on Friday. Page two: migrate on Sunday night (after the freeze).');
    expect(parsed.text.indexOf('Friday')).toBeLessThan(parsed.text.indexOf('Sunday'));
  });

  it('skips an empty page but keeps the others', async () => {
    const parsed = await parsePdf(makePdf([['first'], [], ['third']]));
    expect(flat(parsed.text)).toBe('first third');
  });

  it('rejects a PDF with no extractable text, naming the cause', async () => {
    await expect(parsePdf(makePdf([[]]))).rejects.toThrow('no extractable text');
  });

  it('rejects a file that is not a PDF', async () => {
    await expect(parsePdf(new File(['this is just text'], 'notes.pdf'))).rejects.toThrow('not a valid PDF');
  });

  it('parseFile sends a pdf to the PDF parser', async () => {
    expect(flat((await parseFile({ type: 'pdf', file: makePdf([['via parseFile']]) })).text)).toBe('via parseFile');
  });
});

describe('PDF and .env capture through the real MemoryService and the Shield', () => {
  const db = new HybridDb(`test-${crypto.randomUUID()}`);
  const nano = async (): Promise<string> => {
    throw new Error('no model'); // rules_only is enough here
  };
  const memory = createMemoryService({ db, nano });

  it('stores a PDF as a pdf memory whose secret is redacted from the sanitized copy', async () => {
    const m = await memory.add({ type: 'pdf', file: makePdf([[`Deploy notes. Key: ${FAKE_KEY}`]]) });
    expect(m.type).toBe('pdf');
    expect(m.title).toBe('fixture.pdf');
    expect(m.rawText).toContain(FAKE_KEY);
    expect(m.sanitizedText).not.toContain(FAKE_KEY);
  });

  it('stores a .env file as a text_file memory whose secret is redacted from the sanitized copy', async () => {
    const m = await memory.add({ type: 'text_file', file: new File([`OPENAI_API_KEY=${FAKE_KEY}\nPORT=3000`], '.env') });
    expect(m.type).toBe('text_file');
    expect(m.rawText).toContain(FAKE_KEY);
    expect(m.sanitizedText).not.toContain(FAKE_KEY);
    expect(m.sanitizedText).toContain('PORT=3000');
  });

  it('saves a link without fetching it', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const m = await memory.add({ type: 'link', url: 'https://example.test/post', note: 'for the demo' });
    expect(m.type).toBe('link');
    expect(m.rawText).toBe('https://example.test/post\nfor the demo');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
