import type { JobType, Preset, ScrapeOptions, UniqueizeOptions } from '@scrapper/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { Field, Input } from '../../components/ui/input';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { useTranslation } from 'react-i18next';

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
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError(t('presets.nameEmpty'));
    setSaving(true);
    try {
      const preset = await call('presets.create', { type, name: name.trim(), options });
      onSaved(preset);
      notify.success(t('presets.saved'), { description: preset.name });
      setName('');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('presets.saveFailed'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('presets.saveAs')} size="confirm">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <Field label={t('proxyDialog.name')} error={error}>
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
          <Button onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={saving}>
            {t('presets.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
