import type { PreviewState } from '@scrapper/contracts';
import { ChevronDown, Copy, ExternalLink, FolderSearch, ShieldOff, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { IconButton } from '../../components/ui/icon-button';
import { LayerContext } from '../../components/ui/layer';
import { DropdownMenu, Popover } from '../../components/ui/menu';
import { TooltipProvider } from '../../components/ui/tooltip';
import { ApiError } from '../../lib/api';
import { useToolbarLanguage } from '../../lib/i18n';
import { callPreview, subscribePreview, subscribePreviewLanguage } from '../../lib/preview-api';
import { useApplyTheme, useResolvedTheme } from '../../lib/theme';
import { createOverlayHost } from '../capture-window/CaptureToolbar';
import { TruncatedText } from '../../components/ui/truncated-text';
import { useTranslation } from 'react-i18next';

/** The preview window's top strip (PART 9 §6.7). */
export function PreviewToolbarApp() {
  useApplyTheme(useResolvedTheme('system'));
  const host = useMemo(
    () =>
      createOverlayHost((open) => {
        void callPreview('preview.setOverlay', { open }).catch(() => undefined);
      }),
    [],
  );
  useEffect(() => () => host.dispose(), [host]);
  const ready = useToolbarLanguage(subscribePreviewLanguage);
  if (!ready) return null;
  return (
    <LayerContext.Provider value={host}>
      <TooltipProvider>
        <PreviewToolbar />
      </TooltipProvider>
    </LayerContext.Provider>
  );
}

export function PreviewToolbar() {
  const { t } = useTranslation();
  const [state, setState] = useState<PreviewState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const off = subscribePreview(setState);
    void callPreview('preview.getState')
      .then(setState)
      .catch(() => undefined);
    return off;
  }, []);

  const run = (p: Promise<unknown>) =>
    void p.then(
      () => setError(null),
      (e: unknown) => setError(e instanceof ApiError ? e.message : t('preview.failed')),
    );

  const n = state?.blocked.length ?? 0;
  const pages = state?.pages ?? [];
  const current = pages.find((p) => p.ordinal === state?.ordinal);

  return (
    <main className="flex h-10 items-center gap-2 border-b border-border bg-surface px-2 text-body">
      <h1 className="sr-only">{t('preview.title')}</h1>
      <Badge tone="info" className="shrink-0">
        <WifiOff aria-hidden className="size-3" />
        {t('preview.title')}
      </Badge>
      <Popover
        label={t('preview.blockedLabel')}
        className="w-[440px]"
        onOpenChange={() => setCopied(false)}
        trigger={
          <Button size="sm" variant="ghost" icon={<ShieldOff />}>
            <span className="tabular">{t('preview.blockedCount', { count: n })}</span>
          </Button>
        }
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-body font-medium text-fg">{t('preview.blocked')}</h2>
            <Button
              size="sm"
              variant="ghost"
              icon={<Copy />}
              disabled={n === 0}
              onClick={() => run(callPreview('preview.copyBlocked').then(() => setCopied(true)))}
            >
              {copied ? t('preview.copied') : t('preview.copy')}
            </Button>
          </div>
          {n === 0 ? (
            <p className="text-small text-muted">{t('preview.noRequests')}</p>
          ) : (
            <ul
              aria-label={t('preview.blockedUrls')}
              className="flex max-h-64 flex-col gap-1 overflow-y-auto font-mono text-code text-muted"
            >
              {state!.blocked.map((u) => (
                <li key={u} data-selectable className="break-all">
                  {u}
                </li>
              ))}
            </ul>
          )}
          <p className="text-small text-muted">{t('preview.offlineHint')}</p>
        </div>
      </Popover>

      {pages.length > 1 ? (
        // A menu, not a select: a select closes when the strip stretches to show its list.
        <DropdownMenu
          align="start"
          trigger={
            <Button
              size="sm"
              aria-label={t('preview.page', { name: current?.name ?? '' })}
              className="max-w-56 min-w-0 justify-between"
            >
              <TruncatedText className="font-mono text-code">{current?.name}</TruncatedText>
              <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" />
            </Button>
          }
          items={pages.map((p) => ({
            label: p.name,
            checked: p.ordinal === state!.ordinal,
            radio: true,
            onSelect: () => run(callPreview('preview.showPage', { ordinal: p.ordinal })),
          }))}
        />
      ) : pages.length === 1 ? (
        <TruncatedText className="font-mono text-code text-muted" side="bottom">
          {pages[0]!.name}
        </TruncatedText>
      ) : null}

      <TruncatedText
        as="div"
        className="min-w-0 flex-1 text-end text-small text-danger"
        role="status"
        side="bottom"
      >
        {error}
      </TruncatedText>
      <Button
        size="sm"
        variant="ghost"
        icon={<ExternalLink />}
        onClick={() => run(callPreview('preview.openInBrowser'))}
      >
        <span className="max-[720px]:sr-only">{t('preview.openInBrowser')}</span>
      </Button>
      <IconButton
        label={t('preview.reveal')}
        icon={<FolderSearch />}
        size="sm"
        onClick={() => run(callPreview('preview.reveal'))}
      />
    </main>
  );
}
