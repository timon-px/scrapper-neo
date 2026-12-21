import { CircleX, Send, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Field, Input } from '../../../components/ui/input';
import { Switch } from '../../../components/ui/switch';
import { ApiError, call } from '../../../lib/api';
import { useSectionDraft } from '../draft';
import { NumberField, SecretField, SettingsGroup } from '../fields';
import { SectionSkeleton } from '../SectionSkeleton';

export const ENDPOINT_ERROR = 'Enter an https address (http is allowed only for localhost)';

/** INT-TR: https, or http for localhost only. Empty is allowed while the feature is off. */
export function endpointError(value: string, enabled: boolean): string | null {
  const v = value.trim();
  if (!v) return enabled ? ENDPOINT_ERROR : null;
  try {
    const u = new URL(v);
    if (u.protocol === 'https:') return null;
    if (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
      return null;
  } catch {
    /* not a URL */
  }
  return ENDPOINT_ERROR;
}

type TestResult =
  { ok: true; pairs: Array<{ sample: string; text: string }> } | { ok: false; text: string } | null;

export function ExperimentalSection() {
  const { draft, errors, set, flush, settings } = useSectionDraft('experimental');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult>(null);
  if (!draft) return <SectionSkeleton />;
  const tr = draft.textRewrite;

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      if (!(await flush())) {
        setResult({ ok: false, text: 'Fix the highlighted fields first.' });
        return;
      }
      const r = await call('settings.testTextRewrite');
      setResult({
        ok: true,
        pairs: r.samples.map((sample, i) => ({ sample, text: r.texts[i] ?? '' })),
      });
    } catch (e) {
      setResult({ ok: false, text: e instanceof ApiError ? e.message : 'The request failed.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div
        role="note"
        className="flex gap-2.5 rounded-md border border-warning/40 bg-warning-soft px-3 py-2.5 text-body text-fg"
      >
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <p>
          Text rewrite sends the visible text of every page you uniqueize to a third-party server.
          Only use a service you trust with that content.
        </p>
      </div>
      <SettingsGroup title="Text rewrite">
        <Switch
          checked={tr.enabled}
          onCheckedChange={(v) => {
            set('textRewrite.enabled', v);
            // An endpoint becomes required once the feature is on.
            set('textRewrite.endpoint', tr.endpoint, { error: endpointError(tr.endpoint, v) });
          }}
          label="Rewrite text with an external service"
          description="Adds the option to the Uniqueize screen's Experimental group."
        />
        <Field label="Endpoint" error={errors['textRewrite.endpoint']}>
          <Input
            mono
            spellCheck={false}
            placeholder="https://rewrite.example.com/api"
            value={tr.endpoint}
            onChange={(e) =>
              set('textRewrite.endpoint', e.target.value, {
                error: endpointError(e.target.value, tr.enabled),
              })
            }
          />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Language" error={errors['textRewrite.lang']}>
            <Input
              className="w-32"
              value={tr.lang}
              onChange={(e) =>
                set('textRewrite.lang', e.target.value, {
                  error:
                    e.target.value.trim().length < 1 || e.target.value.length > 20
                      ? 'Enter a language code such as en'
                      : null,
                })
              }
            />
          </Field>
          <NumberField
            label="Timeout (seconds)"
            value={tr.timeoutMs}
            scale={1000}
            min={1}
            max={600}
            error={errors['textRewrite.timeoutMs']}
            onChange={(v, error) => set('textRewrite.timeoutMs', v, { error })}
          />
        </div>
        <Field label="Auth header name" description="Optional, for example Authorization.">
          <Input
            className="w-64"
            spellCheck={false}
            value={tr.authHeaderName ?? ''}
            onChange={(e) => set('textRewrite.authHeaderName', e.target.value || null)}
          />
        </Field>
        <SecretField
          label="Token"
          secret="textRewriteToken"
          saved={settings?.experimental.textRewrite.hasToken ?? false}
        />
        <div className="flex flex-col gap-2">
          <Button
            className="self-start"
            icon={<Send />}
            loading={testing}
            disabled={!tr.endpoint.trim()}
            onClick={() => void test()}
          >
            Send test request
          </Button>
          <div role="status">
            {result?.ok ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md border border-border bg-surface-2 p-3 text-small">
                {result.pairs.map((p) => (
                  <div key={p.sample} className="contents">
                    <dt className="text-muted">{p.sample}</dt>
                    <dd className="text-fg">{p.text}</dd>
                  </div>
                ))}
              </dl>
            ) : result ? (
              <p className="inline-flex items-center gap-1.5 text-body text-danger">
                <CircleX aria-hidden className="size-4" />
                {result.text}
              </p>
            ) : null}
          </div>
        </div>
      </SettingsGroup>
    </div>
  );
}
