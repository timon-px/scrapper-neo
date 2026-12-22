import { CircleCheck, CircleX, PlugZap } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { notify } from '../../components/ui/toast';
import { Tooltip } from '../../components/ui/tooltip';
import { ApiError } from '../../lib/api';
import { formatRelative } from '../../lib/format';
import { cn } from '../../lib/utils';

/** The outcome of a proxy test or of the automatic check after saving. */
export type ProxyCheck =
  { state: 'ok'; latencyMs: number; at: number } | { state: 'failed'; message: string; at: number };

/** The sentence a check stands for: shown on hover, copied on click. */
export function checkText(check: ProxyCheck): string {
  return check.state === 'ok'
    ? `Connected through the proxy in ${check.latencyMs} ms.`
    : `The test failed: ${check.message}`;
}

/** Runs a test and turns its outcome (or error) into a `ProxyCheck`. */
export async function runCheck(run: () => Promise<{ latencyMs: number }>): Promise<ProxyCheck> {
  try {
    const r = await run();
    return { state: 'ok', latencyMs: r.latencyMs, at: Date.now() };
  } catch (e) {
    return {
      state: 'failed',
      message: e instanceof ApiError ? e.message : 'The test failed.',
      at: Date.now(),
    };
  }
}

/**
 * A test result as an icon (and the latency when it connected), always the same width so nothing
 * beside it moves. The full result is in the tooltip; a click copies it, with `copyPrefix` (the
 * proxy's name in list rows) in front.
 */
export function ProxyCheckResult({
  check,
  copyPrefix,
  className,
}: {
  check: ProxyCheck | null;
  copyPrefix?: string;
  className?: string;
}) {
  const cell = cn('flex w-[72px] shrink-0 items-center', className);
  if (!check) return <span role="status" className={cell} />;
  const text = checkText(check);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyPrefix ? `${copyPrefix}: ${text}` : text);
      notify.success('Test result copied');
    } catch {
      notify.error("The clipboard couldn't be written.");
    }
  };
  return (
    <span role="status" className={cell}>
      <Tooltip
        content={
          <>
            {text}
            <span className="block opacity-70">
              Checked {formatRelative(check.at)} · Click to copy
            </span>
          </>
        }
      >
        <button
          type="button"
          aria-label={`${text} Copy the test result`}
          onClick={() => void copy()}
          className="-mx-1 inline-flex h-7 items-center gap-1.5 rounded-sm px-1 text-small hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
        >
          {check.state === 'ok' ? (
            <>
              <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
              <span className="tabular-nums text-fg">{check.latencyMs} ms</span>
            </>
          ) : (
            <CircleX aria-hidden className="size-4 shrink-0 text-danger" />
          )}
        </button>
      </Tooltip>
    </span>
  );
}

/** "Test connection" and its result, for the proxy dialog. */
export function ProxyTestButton({
  run,
  disabled,
}: {
  run: () => Promise<{ latencyMs: number }>;
  disabled?: boolean;
}) {
  const [testing, setTesting] = useState(false);
  const [check, setCheck] = useState<ProxyCheck | null>(null);
  const test = async () => {
    setTesting(true);
    setCheck(null);
    setCheck(await runCheck(run));
    setTesting(false);
  };
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Button icon={<PlugZap />} loading={testing} disabled={disabled} onClick={() => void test()}>
        Test connection
      </Button>
      <ProxyCheckResult check={check} />
    </div>
  );
}
