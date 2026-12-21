import type { JobType, Preset, ScrapeOptions, UniqueizeOptions } from '@scrapper/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Field, Input } from '../../components/ui/input';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';

/** PRE: "Save as preset…" captures the current options (not the URL, files or folder). */
export function SavePresetDialog({
  type,
  open,
  onOpenChange,
  options,
  onSaved,
}: {
  type: JobType;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: ScrapeOptions | UniqueizeOptions;
  onSaved: (p: Preset) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Enter a name for the preset.');
    setSaving(true);
    try {
      const preset = await call('presets.create', { type, name: name.trim(), options });
      onSaved(preset);
      notify.success('Preset saved', { description: preset.name });
      setName('');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The preset couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Save as preset" size="confirm">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <Field label="Name" error={error}>
          <Input
            value={name}
            maxLength={60}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={saving}>
            Save preset
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
