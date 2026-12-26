import { MAX_SNAPSHOTS, type CaptureNotice, type CaptureState } from '@scrapper/contracts';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CircleCheck,
  Images,
  Lock,
  MoreHorizontal,
  RotateCw,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Badge, type Tone } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { IconButton } from '../../components/ui/icon-button';
import { Kbd } from '../../components/ui/kbd';
import { LayerContext, useLayerState, type LayerHost } from '../../components/ui/layer';
import { DropdownMenu, Popover } from '../../components/ui/menu';
import { Tooltip, TooltipProvider } from '../../components/ui/tooltip';
import { ApiError } from '../../lib/api';
import { callCapture, subscribeCapture, subscribeCaptureLanguage } from '../../lib/capture-api';
import { i18n, useToolbarLanguage } from '../../lib/i18n';
import { useApplyTheme, useResolvedTheme } from '../../lib/theme';
import { TruncatedText } from '../../components/ui/truncated-text';
import { Trans, useTranslation } from 'react-i18next';

const OVERLAY_RELEASE_MS = 150;
const NOTICE_MS = { success: 2500, info: 3500, error: 6000 } as const;
const FLASH_MS = 120;

/**
 * Stretches the toolbar view over the page while a tooltip, popover, menu or dialog is open, and
 * shrinks it back shortly after the last one closes (so switching layers does not flicker).
 */
export function createOverlayHost(
  setOverlay: (open: boolean) => void,
  releaseMs = OVERLAY_RELEASE_MS,
): LayerHost & { dispose(): void } {
  let count = 0;
  let shown = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    /** Cancels a pending release, so nothing is sent after the toolbar unmounts. */
    dispose() {
      clearTimeout(timer);
    },
    acquire() {
      count++;
      clearTimeout(timer);
      if (!shown) {
        shown = true;
        setOverlay(true);
      }
      let released = false;
      return () => {
        if (released) return;
        released = true;
        count--;
        if (count > 0) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (count === 0 && shown) {
            shown = false;
            setOverlay(false);
          }
        }, releaseMs);
      };
    },
  };
}

export function CaptureToolbarApp() {
  useApplyTheme(useResolvedTheme('system'));
  const host = useMemo(
    () =>
      createOverlayHost((open) => {
        void callCapture('capture.setOverlay', { open }).catch(() => undefined);
      }),
    [],
  );
  useEffect(() => () => host.dispose(), [host]);
  const ready = useToolbarLanguage(subscribeCaptureLanguage);
  if (!ready) return null;
  return (
    <LayerContext.Provider value={host}>
      <TooltipProvider>
        <CaptureToolbar />
      </TooltipProvider>
    </LayerContext.Provider>
  );
}

type DialogKind = 'close' | 'finish-empty' | 'discard' | null;

const STATUS: Record<CaptureState['status'], { tone: Tone; label: (n: number) => string }> = {
  loading: { tone: 'info', label: () => i18n.t('captureToolbar.status.loading') },
  ready: { tone: 'neutral', label: () => i18n.t('captureToolbar.status.ready') },
  captured: {
    tone: 'success',
    label: (n) => i18n.t('captureToolbar.status.captured', { count: n }),
  },
  changed: { tone: 'neutral', label: () => i18n.t('captureToolbar.status.changed') },
};

function message(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

export function CaptureToolbar() {
  const { t } = useTranslation();
  const [state, setState] = useState<CaptureState | null>(null);
  const [notice, setNotice] = useState<(CaptureNotice & { key: number }) | null>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [busy, setBusy] = useState<'snapshot' | 'finish' | 'discard' | null>(null);
  const [flash, setFlash] = useState(0);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const keepBrowsing = useRef<HTMLButtonElement>(null);

  const showNotice = (n: Omit<CaptureNotice, 'jobId'> & { jobId?: string }) =>
    setNotice({ jobId: n.jobId ?? state?.jobId ?? '', ...n, key: Date.now() });

  useEffect(() => {
    let alive = true;
    void callCapture('capture.getState')
      .then((s) => alive && setState(s))
      .catch(() => undefined);
    const offs = [
      subscribeCapture('capture.state', (s) => setState(s)),
      subscribeCapture('capture.notice', (n) => {
        setNotice({ ...n, key: Date.now() });
        if (n.captured) setFlash((f) => f + 1);
      }),
      subscribeCapture('capture.closeRequested', () => setDialog('close')),
    ];
    return () => {
      alive = false;
      for (const off of offs) off();
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS[notice.tone]);
    return () => clearTimeout(timer);
  }, [notice]);

  const count = state?.snapshots.length ?? 0;
  const atLimit = count >= MAX_SNAPSHOTS;

  const snapshot = async () => {
    setBusy('snapshot');
    try {
      await callCapture('capture.snapshot');
    } catch {
      // The main process already sent a notice with the reason.
    } finally {
      setBusy(null);
    }
  };

  const finish = async () => {
    setBusy('finish');
    try {
      await callCapture('capture.finish');
    } catch (e) {
      showNotice({ tone: 'error', message: message(e, t('captureToolbar.finishFailed')) });
    } finally {
      setBusy(null);
      setDialog(null);
    }
  };

  const discard = async () => {
    setBusy('discard');
    try {
      await callCapture('capture.discard');
    } catch (e) {
      showNotice({ tone: 'error', message: message(e, t('job.discardFailed')) });
    } finally {
      setBusy(null);
      setDialog(null);
    }
  };

  const requestFinish = () => {
    if (count === 0) setDialog('finish-empty');
    else void finish();
  };

  const status = state ? STATUS[state.status] : null;

  return (
    <main className="relative h-full">
      <h1 className="sr-only">{t('captureToolbar.window')}</h1>
      <div
        className="relative flex h-12 items-center gap-1 border-b border-border bg-surface px-2"
        role="toolbar"
        aria-label={t('nav.capture')}
      >
        <IconButton
          label={t('captureToolbar.back')}
          icon={<ArrowLeft />}
          tooltipSide="bottom"
          disabled={!state?.canGoBack}
          onClick={() => void callCapture('capture.back')}
        />
        <IconButton
          label={t('captureToolbar.forward')}
          icon={<ArrowRight />}
          tooltipSide="bottom"
          disabled={!state?.canGoForward}
          onClick={() => void callCapture('capture.forward')}
        />
        {state?.loading ? (
          <IconButton
            label={t('captureToolbar.stop')}
            icon={<X />}
            tooltipSide="bottom"
            onClick={() => void callCapture('capture.stop')}
          />
        ) : (
          <IconButton
            label={t('captureToolbar.reload')}
            icon={<RotateCw />}
            tooltipSide="bottom"
            onClick={() => void callCapture('capture.reload')}
          />
        )}

        <AddressField
          url={state?.url ?? ''}
          onError={(m) => showNotice({ tone: 'error', message: m })}
        />

        <div className="flex min-w-0 shrink items-center" role="status" aria-live="polite">
          {notice ? (
            <Badge
              key={notice.key}
              tone={
                notice.tone === 'error' ? 'danger' : notice.tone === 'success' ? 'success' : 'info'
              }
              className="max-w-[360px] animate-pop-in"
            >
              <TruncatedText side="bottom">{notice.message}</TruncatedText>
            </Badge>
          ) : status ? (
            <Badge tone={status.tone} pulse={state?.status === 'loading'} className="max-w-[260px]">
              <TruncatedText side="bottom">{status.label(count)}</TruncatedText>
            </Badge>
          ) : null}
        </div>

        <Popover
          label={t('job.snapshotsLabel')}
          align="end"
          open={snapshotsOpen}
          onOpenChange={setSnapshotsOpen}
          className="w-[372px]"
          trigger={
            <Button variant="ghost" icon={<Images />}>
              <span className="max-[1100px]:sr-only">{t('job.snapshotsLabel')}</span>
              {/* Keeps "Snapshots 3" as the name wherever layout adds no space. */}{' '}
              <span className="tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-3 px-1.5 text-caption">
                {count}
              </span>
            </Button>
          }
        >
          <SnapshotList
            state={state}
            onRemove={(index) =>
              void callCapture('capture.removeSnapshot', { index }).catch((e: unknown) =>
                showNotice({
                  tone: 'error',
                  message: message(e, t('captureToolbar.removeFailed')),
                }),
              )
            }
          />
        </Popover>

        {atLimit ? (
          <Tooltip content={t('captureToolbar.limit', { count: MAX_SNAPSHOTS })} side="bottom">
            {/* aria-disabled keeps the button focusable so the tooltip can explain why. */}
            <Button
              variant="primary"
              icon={<Camera />}
              shortcut="Mod+B"
              aria-disabled
              className="cursor-not-allowed opacity-40"
            >
              {t('captureToolbar.capture')}
            </Button>
          </Tooltip>
        ) : (
          <Button
            variant="primary"
            icon={<Camera />}
            shortcut="Mod+B"
            loading={busy === 'snapshot'}
            disabled={!state || busy === 'finish'}
            onClick={() => void snapshot()}
          >
            {t('captureToolbar.capture')}
          </Button>
        )}

        <Button
          icon={<CircleCheck />}
          className="max-[900px]:hidden"
          loading={busy === 'finish'}
          disabled={!state || busy !== null}
          onClick={requestFinish}
        >
          {t('captureToolbar.finish')}
        </Button>
        <IconButton
          label={t('captureToolbar.finish')}
          icon={<CircleCheck />}
          variant="secondary"
          tooltipSide="bottom"
          className="min-[901px]:hidden"
          disabled={!state || busy !== null}
          onClick={requestFinish}
        />

        <DropdownMenu
          items={[
            {
              label: t('captureToolbar.discard'),
              icon: <Trash2 />,
              danger: true,
              onSelect: () => setDialog('discard'),
            },
          ]}
          trigger={
            <IconButton
              label={t('job.moreActions')}
              icon={<MoreHorizontal />}
              tooltipSide="bottom"
            />
          }
        />

        {state?.loading ? (
          <div
            className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden"
            role="progressbar"
            aria-label={t('captureToolbar.loadingPage')}
          >
            <div className="absolute inset-y-0 start-0 w-[30%] animate-indeterminate bg-accent motion-reduce:w-full motion-reduce:opacity-60" />
          </div>
        ) : null}
      </div>

      {flash > 0 ? <Flash key={flash} /> : null}

      <Dialog
        open={dialog === 'close'}
        onOpenChange={(o) => !o && setDialog(null)}
        initialFocus={keepBrowsing}
        title={
          count > 0 ? t('captureToolbar.processTitle', { count }) : t('captureToolbar.emptyTitle')
        }
        description={count > 0 ? t('captureToolbar.processHint') : t('captureToolbar.emptyHint')}
        footer={
          <>
            <Button ref={keepBrowsing} onClick={() => setDialog(null)}>
              {t('captureToolbar.keepBrowsing')}
            </Button>
            <Button loading={busy === 'discard'} onClick={() => void discard()}>
              {t('job.discard')}
            </Button>
            <Button variant="primary" loading={busy === 'finish'} onClick={() => void finish()}>
              {count > 0 ? t('captureToolbar.process') : t('captureToolbar.captureProcess')}
            </Button>
          </>
        }
      />

      <Dialog
        open={dialog === 'finish-empty'}
        onOpenChange={(o) => !o && setDialog(null)}
        initialFocus={keepBrowsing}
        title={t('captureToolbar.emptyTitle')}
        description={t('captureToolbar.emptyHint')}
        footer={
          <>
            <Button ref={keepBrowsing} onClick={() => setDialog(null)}>
              {t('captureToolbar.keepBrowsing')}
            </Button>
            <Button variant="primary" loading={busy === 'finish'} onClick={() => void finish()}>
              {t('captureToolbar.captureProcess')}
            </Button>
          </>
        }
      />

      <Dialog
        open={dialog === 'discard'}
        onOpenChange={(o) => !o && setDialog(null)}
        initialFocus={keepBrowsing}
        title={t('job.discardTitle')}
        description={
          count > 0 ? t('job.discardHint', { count }) : t('captureToolbar.discardEmptyHint')
        }
        footer={
          <>
            <Button ref={keepBrowsing} onClick={() => setDialog(null)}>
              {t('captureToolbar.keepBrowsing')}
            </Button>
            <Button variant="danger" loading={busy === 'discard'} onClick={() => void discard()}>
              {t('job.discard')}
            </Button>
          </>
        }
      />
    </main>
  );
}

/** CAP-2: an editable address bar; Enter navigates (SCR-IN-1 normalisation happens in main). */
function AddressField({ url, onError }: { url: string; onError: (message: string) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const secure = url.startsWith('https://');
  const go = async () => {
    if (draft === null) return;
    const target = draft.trim();
    if (!target) return setDraft(null);
    try {
      await callCapture('capture.navigate', { url: target });
      setDraft(null);
    } catch (e) {
      onError(message(e, t('captureToolbar.navigateFailed')));
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void go();
    } else if (e.key === 'Escape') {
      setDraft(null);
      e.currentTarget.blur();
    }
  };
  return (
    <div className="mx-1 flex h-8 min-w-[120px] flex-1 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2 focus-within:border-accent">
      {url ? (
        secure ? (
          <Lock aria-hidden className="size-3.5 shrink-0 text-muted" />
        ) : (
          <Tooltip content={t('captureToolbar.notSecureHint')} side="bottom">
            <TriangleAlert
              aria-label={t('captureToolbar.notSecure')}
              className="size-3.5 shrink-0 text-warning"
            />
          </Tooltip>
        )
      ) : null}
      <input
        aria-label={t('captureToolbar.address')}
        spellCheck={false}
        className="h-full min-w-0 flex-1 bg-transparent font-mono text-code text-fg outline-none"
        value={draft ?? url}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => setDraft(null)}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}

function SnapshotList({
  state,
  onRemove,
}: {
  state: CaptureState | null;
  onRemove: (index: number) => void;
}) {
  const { t } = useTranslation();
  const snapshots = state?.snapshots ?? [];
  if (snapshots.length === 0) {
    return (
      <p className="px-2 py-3 text-small text-muted">
        <Trans
          i18nKey="captureToolbar.emptyList"
          components={{ b: <span className="font-medium text-fg" />, kbd: <Kbd>Mod+B</Kbd> }}
        />
      </p>
    );
  }
  return (
    <ul
      className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto"
      aria-label={t('job.snapshotsLabel')}
    >
      {snapshots.map((s) => (
        <li key={`${s.index}-${s.url}`} className="group relative flex flex-col gap-1">
          <div className="relative h-[100px] w-[160px] overflow-hidden rounded-md border border-border bg-surface-2">
            {s.thumbnailDataUrl ? (
              <img
                src={s.thumbnailDataUrl}
                alt=""
                className="size-full object-cover object-top"
                draggable={false}
              />
            ) : null}
            <span className="tabular absolute start-1 top-1 rounded-sm bg-fg/80 px-1.5 text-caption text-bg">
              {s.index + 1}
            </span>
            <IconButton
              label={t('captureToolbar.removeSnapshot', { number: s.index + 1 })}
              icon={<Trash2 />}
              size="sm"
              variant="secondary"
              className="absolute end-1 top-1"
              onClick={() => onRemove(s.index)}
            />
          </div>
          <TruncatedText as="p" className="w-[160px] text-small text-fg">
            {s.title || t('job.untitled')}
          </TruncatedText>
          <TruncatedText as="p" className="w-[160px] font-mono text-caption text-muted">
            {s.url}
          </TruncatedText>
        </li>
      ))}
    </ul>
  );
}

/** CAP UI §4: a white 120 ms flash over the page view after a capture (skipped with reduced motion). */
function Flash() {
  const [on, setOn] = useState(
    () => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  // Holding a layer keeps the toolbar view stretched over the page while the flash shows.
  useLayerState(on);
  useEffect(() => {
    const t = setTimeout(() => setOn(false), FLASH_MS);
    return () => clearTimeout(t);
  }, []);
  if (!on) return null;
  return (
    <div
      aria-hidden
      data-testid="capture-flash"
      className="pointer-events-none fixed inset-x-0 top-12 bottom-0 animate-fade-out bg-white"
    />
  );
}
