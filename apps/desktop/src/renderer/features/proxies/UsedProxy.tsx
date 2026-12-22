import { proxyAddress, proxyLabel, type UsedProxy } from '@scrapper/contracts';
import { proxyOptionIcon } from '../../components/ui/flag';
import { Tooltip } from '../../components/ui/tooltip';
import { cn } from '../../lib/utils';
import { proxyPlace } from './ProxySelect';

/** "Through Office · http://host:port · Frankfurt, Germany", or how a direct capture connected. */
export function usedProxyText(proxy: UsedProxy | undefined): string {
  if (!proxy) return 'Connected directly, without a proxy';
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
