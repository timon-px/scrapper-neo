import { defaultUserAgent as chromeUserAgent, type ProxyProtocol } from '@scrapper/contracts';
import { CircleCheck, CircleX, PlugZap } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Field, Input, Textarea } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Switch } from '../../../components/ui/switch';
import { ApiError, call } from '../../../lib/api';
import { useSectionDraft } from '../draft';
import { NumberField, SecretField, SettingsGroup } from '../fields';
import { SectionSkeleton } from '../SectionSkeleton';

const MiB = 1024 * 1024;

/** The default User-Agent (R4): Chrome on Windows with this Electron's Chrome major version. */
export function defaultUserAgent(ua = navigator.userAgent): string {
  return chromeUserAgent(/Chrome\/(\d+)/.exec(ua)?.[1] ?? '140');
}

type TestResult = { ok: true; text: string } | { ok: false; text: string } | null;

export function NetworkSection() {
  const { draft, errors, set, flush, settings } = useSectionDraft('network');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult>(null);
  if (!draft) return <SectionSkeleton />;
  const proxy = draft.proxy;

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      // The test uses the saved settings: save pending edits first.
      if (!(await flush())) {
        setResult({ ok: false, text: 'Fix the highlighted fields first.' });
        return;
      }
      const r = await call('settings.testProxy');
      setResult({ ok: true, text: `Connected · ${r.latencyMs} ms` });
    } catch (e) {
      setResult({ ok: false, text: e instanceof ApiError ? e.message : 'The test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const num = (path: string) => (v: number, error: string | null) => set(path, v, { error });

  return (
    <div className="flex flex-col gap-5">
      <SettingsGroup>
        <Field
          label="User-Agent"
          error={errors.userAgent}
          description={
            <Button variant="link" onClick={() => set('userAgent', defaultUserAgent())}>
              Reset to default
            </Button>
          }
        >
          <Textarea
            rows={3}
            spellCheck={false}
            className="font-mono text-code"
            value={draft.userAgent}
            onChange={(e) => set('userAgent', e.target.value)}
          />
        </Field>
      </SettingsGroup>

      <SettingsGroup title="Requests">
        <div className="grid grid-cols-2 gap-4">
          <NumberField
            label="Request timeout (seconds)"
            value={draft.timeoutMs}
            scale={1000}
            min={5}
            max={120}
            error={errors.timeoutMs}
            onChange={num('timeoutMs')}
          />
          <NumberField
            label="Connection timeout (seconds)"
            value={draft.connectTimeoutMs}
            scale={1000}
            min={1}
            max={60}
            error={errors.connectTimeoutMs}
            onChange={num('connectTimeoutMs')}
          />
          <NumberField
            label="Retries"
            value={draft.retries}
            min={0}
            max={5}
            error={errors.retries}
            onChange={num('retries')}
          />
          <NumberField
            label="Downloads at the same time"
            value={draft.maxConcurrentDownloads}
            min={1}
            max={32}
            error={errors.maxConcurrentDownloads}
            onChange={num('maxConcurrentDownloads')}
          />
          <NumberField
            label="Downloads per host"
            value={draft.maxPerHost}
            min={1}
            max={16}
            error={errors.maxPerHost}
            onChange={num('maxPerHost')}
          />
        </div>
        <Switch
          checked={draft.sendReferer}
          onCheckedChange={(v) => set('sendReferer', v)}
          label="Send Referer"
          description="Tell servers which page an asset was requested from, like a browser does."
        />
      </SettingsGroup>

      <SettingsGroup title="Size limits">
        <div className="grid grid-cols-2 gap-4">
          <NumberField
            label="Page or stylesheet (MB)"
            value={draft.maxDocumentBytes}
            scale={MiB}
            min={1}
            max={1024}
            error={errors.maxDocumentBytes}
            onChange={num('maxDocumentBytes')}
          />
          <NumberField
            label="Other files (MB)"
            value={draft.maxAssetBytes}
            scale={MiB}
            min={1}
            max={4096}
            error={errors.maxAssetBytes}
            onChange={num('maxAssetBytes')}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup title="Proxy">
        <Switch
          checked={proxy.enabled}
          onCheckedChange={(v) => set('proxy.enabled', v)}
          label="Use a proxy"
          description="Every request of captures, the capture browser and the text-rewrite service goes through it."
        />
        <div className="grid grid-cols-[160px_1fr_120px] gap-4">
          <Field label="Protocol">
            <Select<ProxyProtocol>
              value={proxy.protocol}
              onValueChange={(v) => set('proxy.protocol', v)}
              options={[
                { value: 'http', label: 'HTTP' },
                { value: 'https', label: 'HTTPS' },
                { value: 'socks5', label: 'SOCKS5' },
              ]}
            />
          </Field>
          <Field label="Host" error={errors['proxy.host']}>
            <Input
              mono
              spellCheck={false}
              placeholder="proxy.example.com"
              value={proxy.host}
              onChange={(e) => set('proxy.host', e.target.value.trim())}
            />
          </Field>
          <NumberField
            label="Port"
            value={proxy.port}
            min={1}
            max={65535}
            error={errors['proxy.port']}
            onChange={num('proxy.port')}
          />
        </div>
        <Field label="Username" className="w-64">
          <Input
            autoComplete="off"
            spellCheck={false}
            value={proxy.username ?? ''}
            onChange={(e) => set('proxy.username', e.target.value || null)}
          />
        </Field>
        <SecretField
          label="Password"
          secret="proxyPassword"
          saved={settings?.network.proxy.hasPassword ?? false}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            icon={<PlugZap />}
            loading={testing}
            disabled={!proxy.host}
            onClick={() => void test()}
          >
            Test connection
          </Button>
          <span role="status" className="inline-flex items-center gap-1.5 text-body">
            {result ? (
              result.ok ? (
                <>
                  <CircleCheck aria-hidden className="size-4 text-success" />
                  <span className="tabular text-fg">{result.text}</span>
                </>
              ) : (
                <>
                  <CircleX aria-hidden className="size-4 text-danger" />
                  <span className="text-danger">{result.text}</span>
                </>
              )
            ) : null}
          </span>
        </div>
        <p className="text-small text-muted">
          The test opens https://example.com through the proxy and gives up after 10 seconds.
        </p>
      </SettingsGroup>
    </div>
  );
}
