import {
  DEFAULT_UNIQUEIZE_OPTIONS,
  NEVER_RENAMED_EXTENSIONS,
  sameOptions,
  type UniqueizeAdvanced,
  type UniqueizeOptions,
} from '@scrapper/contracts';
import { ChevronRight, FileCode2, FolderTree, Shapes, TriangleAlert } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { Field, Input } from '../../components/ui/input';
import { Segmented } from '../../components/ui/segmented';
import { Switch } from '../../components/ui/switch';
import { i18n } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { Trans, useTranslation } from 'react-i18next';

/** What every run does, whatever the options (UNIQUEIZER_INTEGRATION_PROMPT §4–§5). */
const ALWAYS = [
  { id: 'marks', icon: <Shapes /> },
  { id: 'renames', icon: <FolderTree /> },
  { id: 'original', icon: <FileCode2 /> },
] as const;

/** File names in the step texts stay code: `<code>` in the catalogs. */
const CODE = {
  code: <code className="font-mono text-code whitespace-nowrap" />,
};

const parseList = (text: string): string[] =>
  text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

const LIST_LIMITS: Record<'excludedFolders' | 'renameFileExtensions' | 'keepFilenames', number> = {
  excludedFolders: 50,
  renameFileExtensions: 100,
  keepFilenames: 100,
};

/** Problems the server would reject, per Advanced field. */
export function advancedErrors(
  a: UniqueizeAdvanced,
): Partial<Record<keyof UniqueizeAdvanced, string>> {
  const errors: Partial<Record<keyof UniqueizeAdvanced, string>> = {};
  for (const key of Object.keys(LIST_LIMITS) as Array<keyof typeof LIST_LIMITS>) {
    if (a[key].length > LIST_LIMITS[key])
      errors[key] = i18n.t('changes.tooManyItems', { count: LIST_LIMITS[key] });
    else if (a[key].some((v) => v.length > 200)) errors[key] = i18n.t('changes.itemTooLong');
  }
  const never = a.renameFileExtensions
    .map((e) => e.toLowerCase().replace(/^\.+/, ''))
    .filter((e) => (NEVER_RENAMED_EXTENSIONS as readonly string[]).includes(e));
  if (never.length && !errors.renameFileExtensions) {
    errors.renameFileExtensions = i18n.t('changes.neverRenamed', {
      extensions: [...new Set(never)].join(', '),
    });
  }
  return errors;
}

/** The first problem with a set of options, or undefined when they can be saved or run. */
export const uniqueizeOptionsError = (o: UniqueizeOptions): string | undefined =>
  Object.values(advancedErrors(o.advanced))[0];

/**
 * A comma-separated list. The text is kept as typed (a trailing comma, spaces) and only
 * replaced when the list changes from outside, such as when a preset is applied.
 */
function ListField({
  label,
  description,
  value,
  onChange,
  error,
  disabled,
  placeholder,
  mono,
}: {
  label: string;
  description: ReactNode;
  value: readonly string[];
  onChange: (next: string[]) => void;
  error?: string | undefined;
  disabled: boolean;
  placeholder: string;
  mono?: boolean;
}) {
  const [text, setText] = useState(value.join(', '));
  if (!sameList(parseList(text), value)) setText(value.join(', '));
  return (
    <Field label={label} description={description} error={error}>
      <Input
        mono={mono}
        spellCheck={false}
        disabled={disabled}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseList(e.target.value));
        }}
      />
    </Field>
  );
}

/** The random-attribute chance as a whole percentage. */
function PercentField({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (next: number) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const shown = String(Math.round(value * 100));
  const [text, setText] = useState(shown);
  const parsed = /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : NaN;
  const error =
    Number.isInteger(parsed) && parsed <= 100
      ? undefined
      : t('validation.wholeNumber', { min: 0, max: 100 });
  if (!error && parsed !== Math.round(value * 100)) setText(shown);
  return (
    <Field label={t('changes.attrChance')} description={t('changes.attrChanceHint')} error={error}>
      <Input
        inputMode="numeric"
        className="max-w-28"
        disabled={disabled}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim();
          if (/^\d{1,3}$/.test(v) && Number(v) <= 100) onChange(Number(v) / 100);
        }}
        // An unusable entry goes back to the value in effect, so what is shown is what runs.
        onBlur={() => {
          if (error) setText(shown);
        }}
        trailing={<span className="pe-2 text-body text-muted">%</span>}
      />
    </Field>
  );
}

function Advanced({
  advanced,
  onChange,
  disabled,
}: {
  advanced: UniqueizeAdvanced;
  onChange: (next: UniqueizeAdvanced) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const regionId = useId();
  const errors = advancedErrors(advanced);
  const isDefault = sameOptions(advanced, DEFAULT_UNIQUEIZE_OPTIONS.advanced);
  const invalid = Object.keys(errors).length > 0;
  const set = <K extends keyof UniqueizeAdvanced>(key: K, value: UniqueizeAdvanced[K]) =>
    onChange({ ...advanced, [key]: value });
  return (
    <section
      className="flex flex-col gap-4 border-t border-border pt-4"
      aria-label={t('changes.advanced')}
    >
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          aria-expanded={open || invalid}
          aria-controls={regionId}
          onClick={() => setOpen((v) => !v)}
          className="-mx-1 inline-flex items-center gap-1.5 rounded-sm px-1 text-body font-medium text-fg focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              'size-4 text-muted transition-transform duration-[120ms] rtl:-scale-x-100',
              (open || invalid) && 'rotate-90 rtl:-rotate-90',
            )}
          />
          {t('changes.advanced')}
          <span className="text-small font-normal text-muted">
            · {isDefault ? t('changes.defaults') : t('changes.changed')}
          </span>
        </button>
        {!isDefault && !disabled && (open || invalid) ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onChange(structuredClone(DEFAULT_UNIQUEIZE_OPTIONS.advanced))}
          >
            {t('settings.filters.reset')}
          </Button>
        ) : null}
      </div>
      {open || invalid ? (
        <div id={regionId} className="grid grid-cols-1 gap-x-8 gap-y-5 min-[1000px]:grid-cols-2">
          <ListField
            label={t('changes.excluded')}
            description={t('changes.excludedHint')}
            placeholder="send"
            mono
            value={advanced.excludedFolders}
            onChange={(v) => set('excludedFolders', v)}
            error={errors.excludedFolders}
            disabled={disabled}
          />
          <PercentField
            value={advanced.randomAttrProbability}
            onChange={(v) => set('randomAttrProbability', v)}
            disabled={disabled}
          />
          <ListField
            label={t('changes.renameTypes')}
            description={t('changes.renameTypesHint')}
            placeholder="png, jpg, woff2"
            mono
            value={advanced.renameFileExtensions}
            onChange={(v) => set('renameFileExtensions', v)}
            error={errors.renameFileExtensions}
            disabled={disabled}
          />
          <ListField
            label={t('changes.keepNames')}
            description={t('changes.keepNamesHint')}
            placeholder="favicon.ico"
            mono
            value={advanced.keepFilenames}
            onChange={(v) => set('keepFilenames', v)}
            error={errors.keepFilenames}
            disabled={disabled}
          />
        </div>
      ) : null}
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4" aria-label={title}>
      <h3 className="text-caption tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

/**
 * What a uniqueize job changes: the fixed steps, the two optional page changes and the
 * Advanced settings (the Uniqueize screen and the preset editor).
 */
export function ChangeFields({
  options,
  onChange,
  columns = 2,
  disabled = false,
}: {
  options: UniqueizeOptions;
  onChange: (next: UniqueizeOptions) => void;
  columns?: 1 | 2;
  /** Read-only (the built-in preset). */
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const setTransform = (key: keyof UniqueizeOptions['transforms'], value: boolean) =>
    onChange({ ...options, transforms: { ...options.transforms, [key]: value } });
  return (
    <div className="flex flex-col gap-6">
      <div
        className={cn(
          'grid grid-cols-1 gap-x-8 gap-y-6',
          columns === 2 && 'min-[1000px]:grid-cols-2',
        )}
      >
        <Group title={t('changes.everyRun')}>
          <ul className="flex flex-col gap-3">
            {ALWAYS.map((item) => (
              <li key={item.id} className="flex gap-3">
                <span
                  aria-hidden
                  className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted [&_svg]:size-3.5"
                >
                  {item.icon}
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-body font-medium text-fg">
                    {t(`changes.always.${item.id}.title`)}
                  </span>
                  <span className="text-small text-muted">
                    <Trans i18nKey={`changes.always.${item.id}.text`} components={CODE} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Group>
        <Group title={t('changes.optional')}>
          <Switch
            checked={options.transforms.colorJitter}
            disabled={disabled}
            onCheckedChange={(v) => setTransform('colorJitter', v)}
            label={t('changes.colour')}
            description={t('changes.colourHint')}
          />
          <Switch
            checked={options.transforms.homoglyphs}
            disabled={disabled}
            onCheckedChange={(v) => setTransform('homoglyphs', v)}
            label={t('changes.homoglyphs')}
            description={
              // The icon carries the warning colour; the text stays at body contrast (4.37:1 for
              // --warning on the window background is below AA).
              <span className="inline-flex gap-1.5 text-fg">
                <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
                <span>{t('changes.homoglyphsHint')}</span>
              </span>
            }
          />
        </Group>
      </div>
      <Advanced
        advanced={options.advanced}
        disabled={disabled}
        onChange={(advanced) => onChange({ ...options, advanced })}
      />
    </div>
  );
}

type Collision = UniqueizeOptions['onCollision'];

/** What happens when `<name>-unique` already exists in the output folder. */
export function CollisionField({
  value,
  onChange,
  disabled,
}: {
  value: Collision;
  onChange: (v: Collision) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-body font-medium text-fg">{t('changes.collision')}</span>
      <Segmented<Collision>
        aria-label={t('changes.collision')}
        className="self-start"
        disabled={disabled}
        value={value}
        onValueChange={onChange}
        options={[
          { value: 'overwrite', label: t('changes.replace') },
          { value: 'suffix', label: t('changes.addNumber') },
        ]}
      />
    </div>
  );
}
