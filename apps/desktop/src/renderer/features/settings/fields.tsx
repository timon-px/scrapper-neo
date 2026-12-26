import { useState, type ReactNode } from 'react';
import { Field, Input } from '../../components/ui/input';
import { i18n } from '../../lib/i18n';
import { cn } from '../../lib/utils';

/** A titled group inside a settings section. */
export function SettingsGroup({
  title,
  description,
  children,
  className,
}: {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'flex flex-col gap-4 border-t border-border pt-5 first:border-t-0 first:pt-0',
        className,
      )}
      {...(title ? { 'aria-label': title } : {})}
    >
      {title ? (
        <div>
          <h3 className="text-body font-semibold text-fg">{title}</h3>
          {description ? <p className="text-small text-muted">{description}</p> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** The inline error for a whole number outside its range. */
export function rangeError(text: string, min: number, max: number): string | null {
  const value = text.trim();
  const error = () => i18n.t('validation.wholeNumber', { min, max });
  if (!/^\d+$/.test(value)) return error();
  const n = Number(value);
  return n < min || n > max ? error() : null;
}

/**
 * A whole-number field. `scale` converts the stored value to the shown one (ms → s: 1000).
 * Out-of-range text keeps the stored value and reports the error instead.
 */
export function NumberField({
  label,
  description,
  value,
  min,
  max,
  scale = 1,
  error,
  onChange,
  className,
}: {
  label: string;
  description?: ReactNode;
  value: number;
  min: number;
  max: number;
  scale?: number;
  error?: string | undefined;
  onChange: (value: number, error: string | null) => void;
  className?: string;
}) {
  const [text, setText] = useState(String(Math.round(value / scale)));
  return (
    <Field label={label} description={description} error={error} className={className}>
      <Input
        inputMode="numeric"
        className="tabular w-32"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const err = rangeError(e.target.value, min, max);
          onChange(err ? value : Number(e.target.value.trim()) * scale, err);
        }}
      />
    </Field>
  );
}
