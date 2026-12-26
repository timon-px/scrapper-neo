import { proxyAddress, proxyLabel, type PublicProxy } from '@scrapper/contracts';
import { Command as C } from 'cmdk';
import { Check, ChevronDown, Plus, Search } from 'lucide-react';
import { Popover as P } from 'radix-ui';
import { useId, useState, type ReactNode } from 'react';
import { countryName, proxyOptionIcon } from '../../components/ui/flag';
import { useLayerState } from '../../components/ui/layer';
import { cn } from '../../lib/utils';
import { TruncatedText } from '../../components/ui/truncated-text';
import { useTranslation } from 'react-i18next';

/** The value of "No proxy" in a proxy picker. */
export const NO_PROXY = 'none';

/** "Frankfurt am Main, Hesse, Germany" without repeats; empty when the exit is unknown. */
export function proxyPlace(p: Pick<PublicProxy, 'location'>): string {
  const l = p.location;
  if (!l) return '';
  return [l.city, l.region, countryName(l.country)]
    .filter((v, i, all): v is string => Boolean(v) && all.indexOf(v) === i)
    .join(', ');
}

/**
 * Whether a proxy matches a search: every word of the query must appear in its name, address,
 * protocol, username, country code or name, region, city or exit IP (case ignored).
 */
export function proxyMatches(p: PublicProxy, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [
    proxyLabel(p),
    proxyAddress(p),
    p.username,
    p.location?.country,
    proxyPlace(p),
    p.location?.ip,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return words.every((w) => haystack.includes(w));
}

export interface ProxySelectProps {
  value: string;
  onValueChange: (value: string) => void;
  proxies: readonly PublicProxy[];
  id?: string;
  className?: string;
  'aria-describedby'?: string;
  /** Opens Settings → Proxies; offered in the list while no proxy is saved. */
  onManage?: () => void;
}

/**
 * A proxy picker with search: an input-like trigger (flag and name) that opens a list of "No
 * proxy" and the saved proxies, each with its address and where it exits, filtered as you type.
 */
export function ProxySelect({
  value,
  onValueChange,
  proxies,
  id,
  className,
  onManage,
  ...aria
}: ProxySelectProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const listId = useId();
  useLayerState(open);
  const selected = proxies.find((p) => p.id === value);
  const shown = proxies.filter((p) => proxyMatches(p, query));
  const noneWords =
    `no proxy direct ${t('proxySelect.none')} ${t('proxySelect.direct')}`.toLowerCase();
  const showNone = !query.trim() || noneWords.includes(query.trim().toLowerCase());
  const choose = (v: string) => {
    onValueChange(v);
    setOpen(false);
  };
  return (
    <P.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <P.Trigger asChild>
        <button
          type="button"
          id={id}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          className={cn(
            'inline-flex h-8 w-full items-center justify-between gap-2 rounded-md border border-border-strong bg-surface px-2.5 text-body text-fg',
            'hover:border-subtle focus-visible:border-accent',
            className,
          )}
          {...aria}
        >
          <span className="flex min-w-0 items-center gap-2">
            {proxyOptionIcon(selected ? selected.location?.country : null)}
            <TruncatedText>{selected ? proxyLabel(selected) : t('proxySelect.none')}</TruncatedText>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted" aria-hidden />
        </button>
      </P.Trigger>
      <P.Portal>
        <P.Content
          id={listId}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={cn(
            'z-50 w-[max(var(--radix-popover-trigger-width),320px)] overflow-hidden rounded-md border border-border bg-surface shadow-e2',
            'data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out',
          )}
        >
          <C label={t('importProxies.proxies')} shouldFilter={false} loop value={value}>
            {/* Nothing to search until a proxy is saved. */}
            <div
              className={cn(
                'flex h-10 items-center gap-2 border-b border-border px-3',
                proxies.length === 0 && 'sr-only',
              )}
            >
              <Search className="size-4 shrink-0 text-subtle" aria-hidden />
              <C.Input
                value={query}
                onValueChange={setQuery}
                placeholder={t('settings.proxies.searchPlaceholder')}
                aria-label={t('proxySelect.search')}
                className="h-full min-w-0 flex-1 bg-transparent text-body text-fg outline-none placeholder:text-subtle focus-visible:shadow-none"
              />
            </div>
            <C.List className="max-h-72 overflow-y-auto p-1">
              {showNone ? (
                <Option
                  value={NO_PROXY}
                  selected={value === NO_PROXY}
                  icon={proxyOptionIcon(null)}
                  title={t('proxySelect.none')}
                  detail={t('proxySelect.direct')}
                  onSelect={choose}
                />
              ) : null}
              {shown.map((p) => (
                <Option
                  key={p.id}
                  value={p.id}
                  selected={p.id === value}
                  icon={proxyOptionIcon(p.location?.country)}
                  title={proxyLabel(p)}
                  detail={[proxyAddress(p), proxyPlace(p)].filter(Boolean).join(' · ')}
                  code={p.location?.country}
                  onSelect={choose}
                />
              ))}
              {proxies.length === 0 && onManage ? (
                <Option
                  value="manage-proxies"
                  selected={false}
                  icon={<Plus aria-hidden className="size-4 shrink-0 text-muted" />}
                  title={t('proxySelect.add')}
                  detail={t('proxySelect.addHint')}
                  code=""
                  onSelect={() => {
                    setOpen(false);
                    onManage();
                  }}
                />
              ) : null}
              {!showNone && shown.length === 0 ? (
                <p className="px-3 py-6 text-center text-body text-muted">
                  {t('proxySelect.noMatch', { query: query.trim() })}
                </p>
              ) : null}
            </C.List>
          </C>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

function Option({
  value,
  selected,
  icon,
  title,
  detail,
  code,
  onSelect,
}: {
  value: string;
  selected: boolean;
  icon: ReactNode;
  title: string;
  detail: string;
  code?: string;
  onSelect: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <C.Item
      value={value}
      onSelect={() => onSelect(value)}
      data-chosen={selected || undefined}
      className={cn(
        'flex min-h-11 cursor-default items-center gap-2.5 rounded-md px-2 py-1.5 text-body text-fg',
        // The keyboard/pointer highlight is neutral; the chosen proxy is tinted with the accent.
        'data-[selected=true]:bg-surface-2',
        selected && 'bg-accent-soft data-[selected=true]:bg-accent-soft',
      )}
    >
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <TruncatedText className={cn(selected && 'font-medium text-accent')} tooltip={title}>
          {title}
          {selected ? <span className="sr-only"> {t('proxySelect.selected')}</span> : null}
        </TruncatedText>
        <TruncatedText className="text-small text-muted">{detail}</TruncatedText>
      </span>
      {/* Country code, or a dash when where it exits is unknown; empty for "No proxy". */}
      <span
        className={cn(
          'w-6 shrink-0 text-end text-small tabular-nums',
          code ? 'font-medium text-muted' : 'text-subtle',
        )}
      >
        {code ?? (value === NO_PROXY ? null : <span aria-hidden>—</span>)}
      </span>
      <Check
        aria-hidden
        className={cn('size-4 shrink-0 text-accent', selected ? 'opacity-100' : 'opacity-0')}
      />
    </C.Item>
  );
}
