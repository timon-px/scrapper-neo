import { CircleCheck, CircleX, PlugZap } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { ApiError } from '../../lib/api';

type TestResult = { ok: boolean; text: string } | null;

/** "Test connection" and its result: "Connected · 123 ms" or the reason it failed. */
export function ProxyTestButton({
  run,
  disabled,
  label = 'Test connection',
  size,
}: {
  run: () => Promise<{ latencyMs: number }>;
  disabled?: boolean;
  /** The accessible name, when the visible text is not enough (list rows). */
  label?: string;
  size?: 'sm';
}) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult>(null);
  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const r = await run();
      setResult({ ok: true, text: `Connected · ${r.latencyMs} ms` });
    } catch (e) {
      setResult({ ok: false, text: e instanceof ApiError ? e.message : 'The test failed.' });
    } finally {
      setTesting(false);
    }
  };
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Button
        icon={<PlugZap />}
        loading={testing}
        disabled={disabled}
        onClick={() => void test()}
        {...(size ? { size } : {})}
        {...(label !== 'Test connection' ? { 'aria-label': label } : {})}
      >
        {size ? 'Test' : 'Test connection'}
      </Button>
      <span role="status" className="inline-flex min-w-0 items-center gap-1.5 text-body">
        {result ? (
          result.ok ? (
            <>
              <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
              <span className="tabular truncate text-fg">{result.text}</span>
            </>
          ) : (
            <>
              <CircleX aria-hidden className="size-4 shrink-0 text-danger" />
              <span className="truncate text-danger" title={result.text}>
                {result.text}
              </span>
            </>
          )
        ) : null}
      </span>
    </div>
  );
}
