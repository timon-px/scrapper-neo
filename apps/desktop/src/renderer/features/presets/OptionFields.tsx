import type { ScrapeOptions, UniqueizeOptions } from '@scrapper/contracts';
import { Field, Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import { ChangeFields, CollisionField } from '../uniqueize/ChangeFields';

const PLACEHOLDER_ERROR = 'Enter a placeholder of 1 to 200 characters';
export const DEFAULT_PLACEHOLDER = '{offer}';

export const placeholderError = (v: string): string | undefined =>
  v.length < 1 || v.length > 200 ? PLACEHOLDER_ERROR : undefined;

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
  const error = placeholderError(options.linkPlaceholder);
  const set = <K extends keyof ScrapeOptions>(key: K, value: ScrapeOptions[K]) =>
    onChange({ ...options, [key]: value });
  return (
    <div className="flex flex-col gap-4">
      <Switch
        checked={options.stripTrackers}
        disabled={disabled}
        onCheckedChange={(v) => set('stripTrackers', v)}
        label="Strip trackers and SEO meta"
        description="Removes analytics, ad and social scripts and non-functional meta tags."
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
          label="Replace links with placeholder"
        />
        {options.replaceLinks ? (
          <Field label="Link placeholder" hideLabel error={disabled ? null : error}>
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
        label="Capture computed styles"
        description="Interactive captures only: inline every CSS rule the browser applied."
      />
    </div>
  );
}

/** Uniqueize options of a preset: what changes and what happens to an existing result. */
export function UniqueizeOptionFields({
  options,
  onChange,
  disabled = false,
}: {
  options: UniqueizeOptions;
  onChange: (next: UniqueizeOptions) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-6">
      <ChangeFields columns={1} disabled={disabled} options={options} onChange={onChange} />
      <CollisionField
        disabled={disabled}
        value={options.onCollision}
        onChange={(v) => onChange({ ...options, onCollision: v })}
      />
    </div>
  );
}
