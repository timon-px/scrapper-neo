import {
  MAX_IMPORT_CHARS,
  MAX_SAVED_PROXIES,
  parseProxyList,
  proxyLabel,
  type ProxyImportFormat,
  type PublicProxy,
} from '@scrapper/contracts';
import { ClipboardPaste, FileUp, KeyRound } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Field, Textarea } from '../../components/ui/input';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { TruncatedText } from '../../components/ui/truncated-text';

const FORMAT_LABEL: Record<ProxyImportFormat, string> = {
  lines: 'Proxy strings, one per line',
  'csv-url': 'Table with a proxy column (CSV, e.g. Octo Browser)',
  'csv-fields': 'Table with host and port columns',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Bulk import: paste a list, read the clipboard or open a CSV/TXT file. The text is parsed here
 * for the preview (only formats that are certain); main validates and saves all or none.
 */
export function ImportProxiesDialog({
  open,
  saved,
  onClose,
}: {
  open: boolean;
  saved: PublicProxy[];
  /** The created proxies; null when cancelled. */
  onClose: (created: PublicProxy[] | null) => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const fileRef = useRef<HTMLInputElement>(null);
  // The pasted text holds passwords: it is dropped whenever the dialog closes.
  if (wasOpen !== open) {
    setWasOpen(open);
    setText('');
    setError(null);
  }

  const result = useMemo(() => parseProxyList(text, saved), [text, saved]);
  const room = MAX_SAVED_PROXIES - saved.length;
  const count = result.proxies.length;
  const tooMany = count > room;

  const load = (value: string) => {
    setError(null);
    setText(value);
  };

  const pasteClipboard = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) return setError('The clipboard has no text.');
      load(value);
    } catch {
      setError("The clipboard couldn't be read.");
    }
  };

  const openFile = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_CHARS) {
      return setError('This file is too large to be a proxy list (over 1 MB).');
    }
    try {
      load(await file.text());
    } catch {
      setError("The file couldn't be read.");
    }
  };

  const save = async () => {
    if (!count || tooMany) return;
    setSaving(true);
    try {
      const { created } = await call('proxies.import', {
        proxies: result.proxies.map((p) => ({
          name: p.name,
          protocol: p.protocol,
          host: p.host,
          port: p.port,
          ...(p.username ? { username: p.username } : {}),
          ...(p.password ? { password: p.password } : {}),
        })),
      });
      notify.success(`${plural(created.length, 'proxy', 'proxies')} imported`);
      onClose(created);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The proxies couldn't be imported.");
    } finally {
      setSaving(false);
    }
  };

  const summary = [
    plural(count, 'proxy', 'proxies') + ' found',
    result.duplicates.length ? plural(result.duplicates.length, 'duplicate') + ' left out' : '',
    result.skipped.length ? plural(result.skipped.length, 'line') + ' skipped' : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose(null)}
      title="Import proxies"
      description="Paste proxies one per line, or a CSV export such as Octo Browser's (name, proxy_url, change_ip_url). Only proxies Scrapper can read for certain are imported; nothing is opened or fetched."
      size="form"
      footer={
        <>
          <Button onClick={() => onClose(null)}>Cancel</Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={!count || tooMany}
            onClick={() => void save()}
          >
            {count ? `Import ${plural(count, 'proxy', 'proxies')}` : 'Import'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Button icon={<ClipboardPaste />} onClick={() => void pasteClipboard()}>
            Paste from clipboard
          </Button>
          <Button icon={<FileUp />} onClick={() => fileRef.current?.click()}>
            Open file…
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className="hidden"
            aria-label="Proxy list file"
            tabIndex={-1}
            onChange={(e) => void openFile(e.target.files?.[0])}
          />
        </div>
        <Field label="Proxies" error={error ?? result.error}>
          <Textarea
            rows={7}
            spellCheck={false}
            autoComplete="off"
            className="font-mono text-code"
            placeholder={'socks5://user:pass@host:1080\nhost:port:user:pass\n…'}
            value={text}
            onChange={(e) => load(e.target.value)}
          />
        </Field>

        {result.format && !result.error ? (
          <div className="flex flex-col gap-3" aria-label="Import preview" role="region">
            <p className="text-small text-muted">
              Recognised: {FORMAT_LABEL[result.format]}
              {result.ignoredColumns.length
                ? `. Ignored columns: ${result.ignoredColumns.join(', ')}`
                : ''}
              .
            </p>
            <p role="status" className="text-body font-medium text-fg">
              {summary}
            </p>
            {tooMany ? (
              <p className="text-small text-danger">
                {room > 0
                  ? `Only ${plural(room, 'more proxy', 'more proxies')} fit (up to ${MAX_SAVED_PROXIES}). Remove some lines.`
                  : `The list is full (${MAX_SAVED_PROXIES} proxies). Delete some first.`}
              </p>
            ) : null}
            {count ? (
              <ul
                aria-label="Proxies to import"
                className="flex max-h-48 flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border bg-surface"
              >
                {result.proxies.map((p) => (
                  <li key={p.line} className="flex items-center gap-3 px-3 py-1.5 text-body">
                    <span className="w-14 shrink-0 text-small text-muted tabular">
                      Line {p.line}
                    </span>
                    <TruncatedText className="min-w-0 flex-1 text-fg">
                      {p.name ? `${proxyLabel(p)} · ` : ''}
                      <span className="font-mono text-code">
                        {p.protocol}://{p.host}:{p.port}
                      </span>
                      {p.username ? <span className="text-muted"> · {p.username}</span> : null}
                    </TruncatedText>
                    {p.password ? (
                      <KeyRound aria-label="With password" className="size-4 text-muted" />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {result.skipped.length ? (
              <details className="text-small text-muted">
                <summary>Skipped lines</summary>
                <ul className="mt-1 flex flex-col gap-0.5">
                  {result.skipped.map((s) => (
                    <li key={s.line}>
                      Line {s.line}: {s.reason}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {result.duplicates.length ? (
              <p className="text-small text-muted">
                Already saved or listed twice: {result.duplicates.length === 1 ? 'line' : 'lines'}{' '}
                {result.duplicates.join(', ')}.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
