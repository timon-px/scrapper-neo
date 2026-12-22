import type { SecretKey } from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { Field, Input } from '../../components/ui/input';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { keys } from '../../lib/queries';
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
  const t = text.trim();
  if (!/^\d+$/.test(t)) return `Enter a whole number from ${min} to ${max}`;
  const n = Number(t);
  return n < min || n > max ? `Enter a whole number from ${min} to ${max}` : null;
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

/**
 * A secret stored encrypted in main: never shown, only "••••• Saved · Change / Remove"
 * (PART 9 §6.6 Experimental → token; saved proxies keep their passwords the same way).
 */
export function SecretField({
  label,
  secret,
  saved,
}: {
  label: string;
  secret: SecretKey;
  saved: boolean;
}) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  const store = async (next: string | null) => {
    setBusy(true);
    try {
      await call('settings.setSecret', { key: secret, value: next });
      await qc.invalidateQueries({ queryKey: keys.settings });
      setEditing(false);
      setValue('');
      notify.success(next === null ? `${label} removed` : `${label} saved`);
    } catch (e) {
      notify.error(
        e instanceof ApiError ? e.message : `The ${label.toLowerCase()} couldn't be saved.`,
      );
    } finally {
      setBusy(false);
    }
  };

  if (saved && !editing) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-body font-medium text-fg">{label}</span>
        <div className="flex items-center gap-2 text-body">
          <span aria-hidden className="font-mono text-muted">
            •••••
          </span>
          <span className="text-muted">Saved</span>
          <span aria-hidden className="text-subtle">
            ·
          </span>
          <Button
            variant="link"
            onClick={() => setEditing(true)}
            aria-label={`Change ${label.toLowerCase()}`}
          >
            Change
          </Button>
          <Button
            variant="link"
            className="text-danger"
            disabled={busy}
            onClick={() => void store(null)}
            aria-label={`Remove ${label.toLowerCase()}`}
          >
            Remove
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (value) void store(value);
      }}
    >
      <Field label={label} className="w-64">
        <Input
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </Field>
      <Button
        type="submit"
        disabled={!value}
        loading={busy}
        aria-label={`Save ${label.toLowerCase()}`}
      >
        Save
      </Button>
      {saved ? <Button onClick={() => setEditing(false)}>Cancel</Button> : null}
    </form>
  );
}
