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
import { callPreview, subscribePreview } from '../../lib/preview-api';
import { useApplyTheme, useResolvedTheme } from '../../lib/theme';
import { createOverlayHost } from '../capture-window/CaptureToolbar';
import { TruncatedText } from '../../components/ui/truncated-text';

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
  return (
    <LayerContext.Provider value={host}>
      <TooltipProvider>
        <PreviewToolbar />
      </TooltipProvider>
    </LayerContext.Provider>
  );
}

export function PreviewToolbar() {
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
      (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong.'),
    );

  const n = state?.blocked.length ?? 0;
  const pages = state?.pages ?? [];
  const current = pages.find((p) => p.ordinal === state?.ordinal);

  return (
    <main className="flex h-10 items-center gap-2 border-b border-border bg-surface px-2 text-body">
      <h1 className="sr-only">Offline preview</h1>
      <Badge tone="info" className="shrink-0">
        <WifiOff aria-hidden className="size-3" />
        Offline preview
      </Badge>
      <Popover
        label="Blocked remote requests"
        className="w-[440px]"
        onOpenChange={() => setCopied(false)}
        trigger={
          <Button size="sm" variant="ghost" icon={<ShieldOff />}>
            <span className="tabular">Remote requests blocked: {n}</span>
          </Button>
        }
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-body font-medium text-fg">Remote requests blocked</h2>
            <Button
              size="sm"
              variant="ghost"
              icon={<Copy />}
              disabled={n === 0}
              onClick={() => run(callPreview('preview.copyBlocked').then(() => setCopied(true)))}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          {n === 0 ? (
            <p className="text-small text-muted">This page has made no remote requests.</p>
          ) : (
            <ul
              aria-label="Blocked URLs"
              className="flex max-h-64 flex-col gap-1 overflow-y-auto font-mono text-code text-muted"
            >
              {state!.blocked.map((u) => (
                <li key={u} data-selectable className="break-all">
                  {u}
                </li>
              ))}
            </ul>
          )}
          <p className="text-small text-muted">
            The preview is offline: requests to the web are cancelled.
          </p>
        </div>
      </Popover>

      {pages.length > 1 ? (
        // A menu, not a select: a select closes when the strip stretches to show its list.
        <DropdownMenu
          align="start"
          trigger={
            <Button
              size="sm"
              aria-label={`Page: ${current?.name ?? ''}`}
              className="max-w-56 min-w-0 justify-between"
            >
              <span className="truncate font-mono text-code">{current?.name}</span>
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
        className="min-w-0 flex-1 text-right text-small text-danger"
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
        <span className="max-[720px]:sr-only">Open in default browser</span>
      </Button>
      <IconButton
        label="Reveal file"
        icon={<FolderSearch />}
        size="sm"
        onClick={() => run(callPreview('preview.reveal'))}
      />
    </main>
  );
}
