import { useState, type FormEvent } from 'react';
import type { CaptureInput, CaptureProgress, MemoryItem } from '@hybrid/contracts';
import { useServices } from '../../app/services';

type CaptureMode = 'note' | 'code' | 'link' | 'text_file' | 'pdf';

export function CaptureView() {
  const { memory } = useServices();
  const [mode, setMode] = useState<CaptureMode>('note');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progressSteps, setProgressSteps] = useState<CaptureProgress[]>([]);
  const [savedItem, setSavedItem] = useState<MemoryItem | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setProgressSteps([]);
    setSavedItem(null);
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      let input: CaptureInput;
      if (mode === 'note' || mode === 'code') {
        input = { type: mode, title: title || undefined, text };
      } else if (mode === 'link') {
        input = { type: 'link', url, title: title || undefined, note: text || undefined };
      } else {
        if (!file) {
          throw new Error('Select a file before submitting.');
        }
        input = { type: mode, file };
      }

      const result = await memory.add(input, (progress) => {
        setProgressSteps((prev) => [...prev, progress]);
      });
      setSavedItem(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Capture failed.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="text-base font-semibold text-slate-100">Capture Memory</h2>
        <p className="mt-1 text-sm text-slate-400">
          Text, code, files, and links pass through the local Shield before storage. Links are saved
          with metadata only and never fetched.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-2">
            {(['note', 'code', 'link', 'text_file', 'pdf'] as CaptureMode[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setMode(item)}
                className={
                  mode === item
                    ? 'rounded-md bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-300 ring-1 ring-sky-500/50'
                    : 'rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800'
                }
              >
                {item}
              </button>
            ))}
          </div>

          {mode !== 'text_file' && mode !== 'pdf' && (
            <label className="block space-y-1 text-xs">
              <span className="text-slate-300">Title (optional)</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Local worker .env"
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </label>
          )}

          {mode === 'link' && (
            <label className="block space-y-1 text-xs">
              <span className="text-slate-300">URL</span>
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/docs"
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </label>
          )}

          {mode === 'text_file' || mode === 'pdf' ? (
            <label className="block space-y-1 text-xs">
              <span className="text-slate-300">
                Choose {mode === 'pdf' ? 'PDF' : 'plain-text'} file
              </span>
              <input
                type="file"
                accept={mode === 'pdf' ? '.pdf,application/pdf' : '.txt,.md,.env,.ts,.js,.json'}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-slate-300 file:mr-3 file:rounded file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-200"
              />
            </label>
          ) : (
            <label className="block space-y-1 text-xs">
              <span className="text-slate-300">
                {mode === 'link' ? 'Note (optional)' : 'Content'}
              </span>
              <textarea
                rows={4}
                required={mode !== 'link'}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste text or code to inspect local Shield stages..."
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {isSubmitting ? 'Running Shield stages...' : 'Run local capture'}
          </button>
        </form>
      </div>

      {progressSteps.length > 0 && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Capture Progress Events
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {progressSteps.map((step, i) => (
              <span
                key={i}
                className="rounded bg-slate-800 px-2.5 py-1 font-mono text-xs text-slate-200"
              >
                {step.stage}
                {step.done !== undefined && step.total !== undefined
                  ? ' (' + step.done + '/' + step.total + ')'
                  : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      {savedItem && (
        <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-4 text-xs text-emerald-200">
          <div className="font-semibold">
            Saved {savedItem.id} ({savedItem.title}) | protection: {savedItem.protection}
            {savedItem.injectionFlag ? ' | injectionFlag: true' : ''}
          </div>
          <pre className="whitespace-pre-wrap rounded border border-emerald-900/60 bg-slate-950/80 p-3 font-mono text-xs text-slate-200">
            {savedItem.sanitizedText}
          </pre>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200">
          <strong>Capture error:</strong> {errorMessage}
        </div>
      )}
    </div>
  );
}
