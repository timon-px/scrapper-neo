import {
  proxyAddress,
  proxyLabel,
  type JobDTO,
  type ScrapeInput,
  type UsedProxy,
} from '@scrapper/contracts';
import { i18n } from '../../lib/i18n';
import { useSettings } from '../../lib/queries';
import { proxyOptionIcon } from '../../components/ui/flag';
import { Tooltip } from '../../components/ui/tooltip';
import { cn } from '../../lib/utils';
import { proxyPlace } from './ProxySelect';
import { useTranslation } from 'react-i18next';

/** Shown for a capture whose proxy was not recorded (older captures) and is no longer saved. */
const UNRECORDED: UsedProxy = { name: 'Saved proxy', protocol: 'http', host: '', port: 1 };

/** A proxy's name, with the placeholder for an unrecorded one in the interface language. */
function nameOf(proxy: UsedProxy): string {
  return proxy === UNRECORDED ? i18n.t('usedProxy.unrecordedName') : proxyLabel(proxy);
}

/**
 * The proxy of a job: the one it recorded or, for a capture made before captures recorded it,
 * the saved proxy it names (if still saved). Undefined for a direct capture or another job.
 */
export function useJobProxy(job: JobDTO): UsedProxy | undefined {
  const settings = useSettings();
  if (job.proxy) return job.proxy;
  const id = job.type === 'scrape' ? (job.input as ScrapeInput).proxyId : undefined;
  if (!id) return undefined;
  return settings.data?.network.proxies.find((p) => p.id === id) ?? UNRECORDED;
}

/** "Through Office · http://host:port · Frankfurt, Germany", or how a direct capture connected. */
export function usedProxyText(proxy: UsedProxy | undefined): string {
  if (!proxy) return i18n.t('usedProxy.direct');
  if (proxy === UNRECORDED) return i18n.t('usedProxy.unrecorded');
  return [
    i18n.t('usedProxy.through', { name: nameOf(proxy) }),
    proxyAddress(proxy),
    proxyPlace(proxy),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The proxy a capture went through: its flag (a globe while its exit is unknown) and name, with
 * the address and the place on hover. `direct` also shows "No proxy" for a direct capture;
 * `compact` shows the icon alone (the name stays for screen readers).
 */
export function UsedProxyTag({
  proxy,
  direct = false,
  compact = false,
  className,
}: {
  proxy: UsedProxy | undefined;
  direct?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!proxy && !direct) return null;
  return (
    <Tooltip content={usedProxyText(proxy)}>
      <span
        data-used-proxy
        className={cn('inline-flex min-w-0 items-center gap-1.5 align-bottom', className)}
      >
        {proxyOptionIcon(proxy ? (proxy.location?.country ?? '') : null)}
        <span className={compact ? 'sr-only' : 'truncate'}>
          <span className="sr-only">{t('usedProxy.label')} </span>
          {proxy ? nameOf(proxy) : t('proxySelect.none')}
        </span>
      </span>
    </Tooltip>
  );
}

/** "Office · http://host:port · Frankfurt, Germany": a recorded proxy, for the copied summary. */
export function usedProxyDetails(proxy: UsedProxy): string {
  return [nameOf(proxy), proxyAddress(proxy), proxyPlace(proxy)].filter(Boolean).join(' · ');
}
