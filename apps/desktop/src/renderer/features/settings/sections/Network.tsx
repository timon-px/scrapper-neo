import { defaultUserAgent as chromeUserAgent } from '@scrapper/contracts';
import { Button } from '../../../components/ui/button';
import { Field, Textarea } from '../../../components/ui/input';
import { Switch } from '../../../components/ui/switch';
import { useSectionDraft } from '../draft';
import { NumberField, SettingsGroup } from '../fields';
import { SectionSkeleton } from '../SectionSkeleton';
import { useTranslation } from 'react-i18next';

const MiB = 1024 * 1024;

/** The default User-Agent (R4): Chrome on Windows with this Electron's Chrome major version. */
export function defaultUserAgent(ua = navigator.userAgent): string {
  return chromeUserAgent(/Chrome\/(\d+)/.exec(ua)?.[1] ?? '140');
}

export function NetworkSection() {
  const { t } = useTranslation();
  const { draft, errors, set } = useSectionDraft('network');
  if (!draft) return <SectionSkeleton />;

  const num = (path: string) => (v: number, error: string | null) => set(path, v, { error });

  return (
    <div className="flex flex-col gap-5">
      <SettingsGroup>
        <Field
          label={t('settings.network.userAgent')}
          error={errors.userAgent}
          description={
            <Button variant="link" onClick={() => set('userAgent', defaultUserAgent())}>
              {t('settings.network.resetDefault')}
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

      <SettingsGroup title={t('settings.network.requests')}>
        <div className="grid grid-cols-2 gap-4">
          <NumberField
            label={t('settings.network.timeout')}
            value={draft.timeoutMs}
            scale={1000}
            min={5}
            max={120}
            error={errors.timeoutMs}
            onChange={num('timeoutMs')}
          />
          <NumberField
            label={t('settings.network.connectTimeout')}
            value={draft.connectTimeoutMs}
            scale={1000}
            min={1}
            max={60}
            error={errors.connectTimeoutMs}
            onChange={num('connectTimeoutMs')}
          />
          <NumberField
            label={t('settings.network.retries')}
            value={draft.retries}
            min={0}
            max={5}
            error={errors.retries}
            onChange={num('retries')}
          />
          <NumberField
            label={t('settings.network.downloads')}
            value={draft.maxConcurrentDownloads}
            min={1}
            max={32}
            error={errors.maxConcurrentDownloads}
            onChange={num('maxConcurrentDownloads')}
          />
          <NumberField
            label={t('settings.network.perHost')}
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
          label={t('settings.network.sendReferer')}
          description={t('settings.network.sendRefererHint')}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.network.limits')}>
        <div className="grid grid-cols-2 gap-4">
          <NumberField
            label={t('settings.network.maxDocument')}
            value={draft.maxDocumentBytes}
            scale={MiB}
            min={1}
            max={1024}
            error={errors.maxDocumentBytes}
            onChange={num('maxDocumentBytes')}
          />
          <NumberField
            label={t('settings.network.maxAsset')}
            value={draft.maxAssetBytes}
            scale={MiB}
            min={1}
            max={4096}
            error={errors.maxAssetBytes}
            onChange={num('maxAssetBytes')}
          />
        </div>
      </SettingsGroup>
    </div>
  );
}
