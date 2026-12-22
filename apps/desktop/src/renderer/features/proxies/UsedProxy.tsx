import {
  proxyAddress,
  proxyLabel,
  type JobDTO,
  type ScrapeInput,
  type UsedProxy,
} from '@scrapper/contracts';
import { useSettings } from '../../lib/queries';
import { proxyOptionIcon } from '../../components/ui/flag';
import { Tooltip } from '../../components/ui/tooltip';
import { cn } from '../../lib/utils';
import { proxyPlace } from './ProxySelect';

/** Shown for a capture whose proxy was not recorded (older captures) and is no longer saved. */
const UNRECORDED: UsedProxy = { name: 'Saved proxy', protocol: 'http', host: '', port: 1 };
const UNRECORDED_TEXT =
  'This capture went through a saved proxy that has since been deleted; captures made before 2.0.5 did not record which.';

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
  if (!proxy) return 'Connected directly, without a proxy';
  if (proxy === UNRECORDED) return UNRECORDED_TEXT;
  return [`Through ${proxyLabel(proxy)}`, proxyAddress(proxy), proxyPlace(proxy)]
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
  if (!proxy && !direct) return null;
  return (
    <Tooltip content={usedProxyText(proxy)}>
      <span
        data-used-proxy
        className={cn('inline-flex min-w-0 items-center gap-1.5 align-bottom', className)}
      >
        {proxyOptionIcon(proxy ? (proxy.location?.country ?? '') : null)}
        <span className={compact ? 'sr-only' : 'truncate'}>
          <span className="sr-only">Proxy: </span>
          {proxy ? proxyLabel(proxy) : 'No proxy'}
        </span>
      </span>
    </Tooltip>
  );
}
