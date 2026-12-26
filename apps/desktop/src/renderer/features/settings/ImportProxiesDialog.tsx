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
import { issueText } from '../../lib/i18n';
import { useTranslation } from 'react-i18next';

const FORMAT_KEY = {
  lines: 'importProxies.formats.lines',
  'csv-url': 'importProxies.formats.csvUrl',
  'csv-fields': 'importProxies.formats.csvFields',
} as const satisfies Record<ProxyImportFormat, string>;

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
  const { t } = useTranslation();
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
      if (!value.trim()) return setError(t('importProxies.clipboardEmpty'));
      load(value);
    } catch {
      setError(t('importProxies.clipboardFailed'));
    }
  };

  const openFile = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_CHARS) {
      return setError(t('importProxies.fileTooLarge'));
    }
    try {
      load(await file.text());
    } catch {
      setError(t('importProxies.fileFailed'));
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
      notify.success(t('importProxies.imported', { count: created.length }));
      onClose(created);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('importProxies.importFailed'));
    } finally {
      setSaving(false);
    }
  };

  const summary = [
    t('importProxies.found', { count }),
    result.duplicates.length
      ? t('importProxies.duplicates', { count: result.duplicates.length })
      : '',
    result.skipped.length ? t('importProxies.skipped', { count: result.skipped.length }) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose(null)}
      title={t('importProxies.title')}
      description={t('importProxies.description')}
      size="form"
      footer={
        <>
          <Button onClick={() => onClose(null)}>{t('common.cancel')}</Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={!count || tooMany}
            onClick={() => void save()}
          >
            {count ? t('importProxies.importCount', { count }) : t('settings.about.importButton')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Button icon={<ClipboardPaste />} onClick={() => void pasteClipboard()}>
            {t('importProxies.paste')}
          </Button>
          <Button icon={<FileUp />} onClick={() => fileRef.current?.click()}>
            {t('importProxies.openFile')}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className="hidden"
            aria-label={t('importProxies.file')}
            tabIndex={-1}
            onChange={(e) => void openFile(e.target.files?.[0])}
          />
        </div>
        <Field
          label={t('importProxies.proxies')}
          error={error ?? (result.error ? issueText(result.error) : null)}
        >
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
          <div
            className="flex flex-col gap-3"
            aria-label={t('importProxies.preview')}
            role="region"
          >
            <p className="text-small text-muted">
              {result.ignoredColumns.length
                ? t('importProxies.recognisedIgnored', {
                    format: t(FORMAT_KEY[result.format]),
                    columns: result.ignoredColumns.join(', '),
                  })
                : t('importProxies.recognised', { format: t(FORMAT_KEY[result.format]) })}
            </p>
            <p role="status" className="text-body font-medium text-fg">
              {summary}
            </p>
            {tooMany ? (
              <p className="text-small text-danger">
                {room > 0
                  ? t('importProxies.room', { count: room, max: MAX_SAVED_PROXIES })
                  : t('importProxies.full', { max: MAX_SAVED_PROXIES })}
              </p>
            ) : null}
            {count ? (
              <ul
                aria-label={t('importProxies.toImport')}
                className="flex max-h-48 flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border bg-surface"
              >
                {result.proxies.map((p) => (
                  <li key={p.line} className="flex items-center gap-3 px-3 py-1.5 text-body">
                    <span className="w-14 shrink-0 text-small text-muted tabular">
                      {t('importProxies.line', { line: p.line })}
                    </span>
                    <TruncatedText className="min-w-0 flex-1 text-fg">
                      {p.name ? `${proxyLabel(p)} · ` : ''}
                      <span className="font-mono text-code">
                        {p.protocol}://{p.host}:{p.port}
                      </span>
                      {p.username ? <span className="text-muted"> · {p.username}</span> : null}
                    </TruncatedText>
                    {p.password ? (
                      <KeyRound
                        aria-label={t('importProxies.withPassword')}
                        className="size-4 text-muted"
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {result.skipped.length ? (
              <details className="text-small text-muted">
                <summary>{t('importProxies.skippedLines')}</summary>
                <ul className="mt-1 flex flex-col gap-0.5">
                  {result.skipped.map((s) => (
                    <li key={s.line}>
                      {t('importProxies.lineReason', { line: s.line, reason: issueText(s.reason) })}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {result.duplicates.length ? (
              <p className="text-small text-muted">
                {t('importProxies.alreadySaved', {
                  count: result.duplicates.length,
                  lines: result.duplicates.join(', '),
                })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
