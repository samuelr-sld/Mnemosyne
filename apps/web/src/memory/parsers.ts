import type { CaptureInput } from '@hybrid/contracts';

// Parsers (card P1-BE-03, spec 4.1 and 4.2, D9). Everything runs on the device: no parser fetches anything (invariant 7), and a
// link is saved as URL, title and note without being opened (a hosted page cannot fetch other sites, CORS).

export interface Parsed {
  text: string;
  title?: string;
}

type FileInput = Extract<CaptureInput, { type: 'pdf' | 'text_file' }>;
type LinkInput = Extract<CaptureInput, { type: 'link' }>;

export function parseLink({ url, title, note }: LinkInput): Parsed {
  // No URL as a stand-in title: ingest takes the first line of the sanitized text, which is the URL with secrets redacted.
  return { text: [url, note].filter(Boolean).join('\n'), title };
}

// .txt, .md, .env, .json, .ts and so on. File.text() decodes UTF-8 and drops a byte order mark.
export async function parseTextFile(file: File): Promise<Parsed> {
  const text = await file.text();
  // A NUL never appears in text; it means the extension lied and this is a binary file.
  if (text.includes('\0')) throw new Error(`${file.name} is not a plain-text file.`);
  return { text, title: file.name };
}

// The pdf.js worker is bundled as a local asset by Vite's ?url import, so nothing is fetched from a CDN. Both imports are
// dynamic: pdf.js is large and is only needed when a PDF is dropped.
// shortcut: no page or size cap, and no OCR. A long PDF is read page by page and a scanned one is rejected below; upgrade if
// either shows up in the demo.
export async function parsePdf(file: File): Promise<Parsed> {
  const [pdfjs, { default: workerSrc }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      const text = items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('');
      if (text.trim()) pages.push(text.trim());
    }
    if (!pages.length) throw new Error(`${file.name} has no extractable text (scanned image PDFs are not supported).`);
    return { text: pages.join('\n\n'), title: file.name };
  } catch (e) {
    const name = (e as { name?: string }).name;
    if (name === 'PasswordException') throw new Error(`${file.name} is password protected.`, { cause: e });
    if (name === 'InvalidPDFException') throw new Error(`${file.name} is not a valid PDF.`, { cause: e });
    throw e;
  } finally {
    await task.destroy(); // ends the worker and aborts anything pending
  }
}

export function parseFile(input: FileInput): Promise<Parsed> {
  return input.type === 'pdf' ? parsePdf(input.file) : parseTextFile(input.file);
}
