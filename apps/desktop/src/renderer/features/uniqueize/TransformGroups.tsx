import type { TransformFlags } from '@scrapper/contracts';
import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Field, Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';

interface TransformItem {
  key: keyof TransformFlags;
  label: string;
  description?: ReactNode;
}

export const GROUPS: ReadonlyArray<{ title: string; items: readonly TransformItem[] }> = [
  {
    title: 'Structure',
    items: [
      { key: 'dataAttr', label: 'Random data attribute' },
      { key: 'classSalt', label: 'Salted class names' },
      { key: 'hiddenDivs', label: 'Hidden filler blocks' },
      { key: 'consoleMarker', label: 'Console marker script' },
    ],
  },
  {
    title: 'Assets',
    items: [{ key: 'cacheBust', label: 'Cache-busting version on CSS/JS links' }],
  },
  { title: 'Style', items: [{ key: 'colorJitter', label: 'Colour micro-shift in inline styles' }] },
  {
    title: 'Content',
    items: [
      { key: 'ogMeta', label: 'Randomise OpenGraph meta' },
      {
        key: 'imgAlt',
        label: 'Randomise image alt text',
        description: 'Replaces alt text with random digits. Hurts accessibility and image search.',
      },
      {
        key: 'homoglyphs',
        label: 'Look-alike characters (Latin ↔ Cyrillic)',
        description: (
          // The icon carries the warning colour; the text stays at body contrast (4.37:1 for
          // --warning on the window background is below AA).
          <span className="inline-flex gap-1.5 text-fg">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
            <span>
              Text looks the same but uses mixed alphabets. Screen readers, search engines and
              copy-paste are affected. Running it twice restores the original text.
            </span>
          </span>
        ),
      },
    ],
  },
];

function TransformGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4" aria-label={title}>
      <h3 className="text-caption tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** UNQ transform switches in PART 9 §6.4 groups (the Uniqueize screen, defaults and presets). */
export function TransformGroups({
  transforms,
  linkPlaceholder,
  textRewriteAvailable,
  onTransform,
  onPlaceholder,
  placeholderError,
  columns = 2,
  disabled = false,
}: {
  transforms: TransformFlags;
  linkPlaceholder: string;
  textRewriteAvailable: boolean;
  onTransform: (key: keyof TransformFlags, value: boolean) => void;
  onPlaceholder: (value: string) => void;
  placeholderError?: string | undefined;
  columns?: 1 | 2;
  /** Read-only (the built-in preset). */
  disabled?: boolean;
}) {
  return (
    <div
      className={
        columns === 2
          ? 'grid grid-cols-1 gap-x-8 gap-y-6 min-[1000px]:grid-cols-2'
          : 'grid grid-cols-1 gap-y-6'
      }
    >
      {GROUPS.map((g) => (
        <TransformGroup key={g.title} title={g.title}>
          {g.items.map((item) => (
            <Switch
              key={item.key}
              checked={transforms[item.key]}
              disabled={disabled}
              onCheckedChange={(v) => onTransform(item.key, v)}
              label={item.label}
              description={item.description}
            />
          ))}
        </TransformGroup>
      ))}
      <TransformGroup title="Links">
        <Switch
          checked={transforms.replaceLinks}
          disabled={disabled}
          onCheckedChange={(v) => {
            onTransform('replaceLinks', v);
            // A hidden field must not keep the form unsavable.
            if (!v && placeholderError) onPlaceholder('{offer}');
          }}
          label="Replace links with placeholder"
        />
        {transforms.replaceLinks ? (
          <Field label="Placeholder" hideLabel error={placeholderError}>
            <Input
              mono
              className="max-w-60"
              disabled={disabled}
              value={linkPlaceholder}
              onChange={(e) => onPlaceholder(e.target.value)}
            />
          </Field>
        ) : null}
      </TransformGroup>
      {textRewriteAvailable ? (
        <TransformGroup title="Experimental">
          <Switch
            checked={transforms.textRewrite}
            disabled={disabled}
            onCheckedChange={(v) => onTransform('textRewrite', v)}
            label="Rewrite text with external service"
            description="Sends the page text to the endpoint set in Settings → Experimental."
          />
        </TransformGroup>
      ) : null}
    </div>
  );
}
