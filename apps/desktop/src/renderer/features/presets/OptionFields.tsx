import type { ScrapeOptions, UniqueizeOptions } from '@scrapper/contracts';
import { Field, Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import { i18n } from '../../lib/i18n';
import { ChangeFields } from '../uniqueize/ChangeFields';
import { useTranslation } from 'react-i18next';

export const DEFAULT_PLACEHOLDER = '{offer}';

export const placeholderError = (v: string): string | undefined =>
  v.length < 1 || v.length > 200 ? i18n.t('validation.placeholder') : undefined;

/** Capture options of a preset. `disabled` shows them read-only (the built-in preset). */
export function ScrapeOptionFields({
  options,
  onChange,
  disabled = false,
}: {
  options: ScrapeOptions;
  onChange: (next: ScrapeOptions) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const error = placeholderError(options.linkPlaceholder);
  const set = <K extends keyof ScrapeOptions>(key: K, value: ScrapeOptions[K]) =>
    onChange({ ...options, [key]: value });
  return (
    <div className="flex flex-col gap-4">
      <Switch
        checked={options.stripTrackers}
        disabled={disabled}
        onCheckedChange={(v) => set('stripTrackers', v)}
        label={t('options.stripTrackers')}
        description={t('options.stripTrackersHint')}
      />
      <div className="flex flex-col gap-2">
        <Switch
          checked={options.replaceLinks}
          disabled={disabled}
          onCheckedChange={(v) =>
            // A hidden field must not keep the preset unsavable.
            onChange({
              ...options,
              replaceLinks: v,
              ...(!v && error ? { linkPlaceholder: DEFAULT_PLACEHOLDER } : {}),
            })
          }
          label={t('options.replaceLinks')}
        />
        {options.replaceLinks ? (
          <Field label={t('options.linkPlaceholder')} hideLabel error={disabled ? null : error}>
            <Input
              mono
              className="max-w-60"
              disabled={disabled}
              value={options.linkPlaceholder}
              onChange={(e) => set('linkPlaceholder', e.target.value)}
            />
          </Field>
        ) : null}
      </div>
      <Switch
        checked={options.computedStyles}
        disabled={disabled}
        onCheckedChange={(v) => set('computedStyles', v)}
        label={t('options.computedStyles')}
        description={t('options.computedStylesHint')}
      />
    </div>
  );
}

/** Uniqueize options of a preset: what changes (an existing result is a setting, not a preset's). */
export function UniqueizeOptionFields({
  options,
  onChange,
  disabled = false,
}: {
  options: UniqueizeOptions;
  onChange: (next: UniqueizeOptions) => void;
  disabled?: boolean;
}) {
  return <ChangeFields columns={1} disabled={disabled} options={options} onChange={onChange} />;
}
