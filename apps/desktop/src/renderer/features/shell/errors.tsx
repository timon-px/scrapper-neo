import type { StartupError } from '@scrapper/contracts';
import { CircleX, Copy, FolderOpen, RotateCcw, DatabaseBackup } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { notify } from '../../components/ui/toast';
import { call } from '../../lib/api';

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Per-route error boundary panel: Reload view and Copy details (PART 6 §7). */
export function RouteError({ error, reset }: { error: unknown; reset: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(0);
  const details =
    error instanceof Error
      ? `${error.name}: ${error.message}\n${error.stack ?? ''}`
      : String(error);
  return (
    <div role="alert" className="flex h-full items-center justify-center p-8">
      <Card padding="lg" className="flex w-full max-w-md flex-col items-center text-center">
        <CircleX className="size-8 text-danger" aria-hidden />
        <h1 className="mt-3 text-title text-fg">{t('routeError.title')}</h1>
        <p className="mt-1 text-body text-muted">{t('routeError.message')}</p>
        <div className="mt-5 flex gap-2">
          <Button
            icon={<Copy />}
            successFlash={copied}
            onClick={() => void copy(details).then((ok) => ok && setCopied(Date.now()))}
          >
            {t('common.copyDetails')}
          </Button>
          <Button variant="primary" icon={<RotateCcw />} onClick={reset}>
            {t('routeError.reload')}
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** PART 9 §6.9: full-window blocking error (database migration failure, engine start failure). */
export function StartupErrorScreen({ error }: { error: StartupError }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(0);
  const [busy, setBusy] = useState<'reset' | 'restart' | null>(null);
  const run = async (what: 'reset' | 'restart') => {
    setBusy(what);
    try {
      await call(what === 'reset' ? 'app.resetDatabase' : 'app.restart');
    } catch (e) {
      setBusy(null);
      notify.error(e instanceof Error ? e.message : t('startupError.failed'));
    }
  };
  return (
    <main className="flex h-full items-center justify-center bg-bg p-8">
      <Card
        padding="lg"
        role="alert"
        className="flex w-full max-w-[480px] flex-col items-center text-center"
      >
        <CircleX className="size-8 text-danger" aria-hidden />
        <h1 className="mt-3 text-title text-fg">{error.title}</h1>
        <p className="mt-1 text-body text-muted">{error.message}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button icon={<FolderOpen />} onClick={() => void call('app.openLogs')}>
            {t('startupError.openLogs')}
          </Button>
          <Button
            icon={<Copy />}
            successFlash={copied}
            onClick={() => void copy(error.details).then((ok) => ok && setCopied(Date.now()))}
          >
            {t('common.copyDetails')}
          </Button>
          {error.kind === 'database' ? (
            <Button
              variant="danger"
              icon={<DatabaseBackup />}
              loading={busy === 'reset'}
              onClick={() => void run('reset')}
            >
              {t('startupError.reset')}
            </Button>
          ) : null}
          <Button
            variant="primary"
            icon={<RotateCcw />}
            loading={busy === 'restart'}
            onClick={() => void run('restart')}
          >
            {t('startupError.restart')}
          </Button>
        </div>
        {error.kind === 'database' ? (
          <p className="mt-4 text-small text-muted">{t('startupError.backupNote')}</p>
        ) : null}
      </Card>
    </main>
  );
}
