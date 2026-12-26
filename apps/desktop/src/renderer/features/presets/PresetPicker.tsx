import { sameOptions, type JobType, type Preset } from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Check, ChevronDown, Lock, RotateCcw, Save, Settings2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { DropdownMenu, type MenuItem } from '../../components/ui/menu';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { keys } from '../../lib/queries';
import { presetName } from './PresetList';
import { useTranslation } from 'react-i18next';

/**
 * What a preset decides. "If the result already exists" is a setting (Settings → Uniqueize), so
 * it never makes a preset look edited; older presets may still carry it.
 */
function presetPart(options: Preset['options'] | null): unknown {
  if (!options || !('onCollision' in options)) return options;
  const { onCollision: _setting, ...rest } = options;
  return rest;
}

/**
 * The preset a screen's options came from: the chosen one, or (after a re-run) whichever preset
 * has exactly these options. `edited` once an option differs from it.
 */
export function currentPreset(
  presets: readonly Preset[] | undefined,
  presetId: string | undefined,
  options: Preset['options'] | null,
): { preset: Preset | undefined; edited: boolean } {
  const chosen = presets?.find((p) => p.id === presetId);
  const mine = presetPart(options);
  if (chosen) return { preset: chosen, edited: !sameOptions(presetPart(chosen.options), mine) };
  const match = presets?.find((p) => sameOptions(presetPart(p.options), mine));
  return { preset: match, edited: false };
}

/**
 * "Preset: X" on the Capture and Uniqueize screens. Lists the built-in Default and the custom
 * presets; once an option changes it says "edited" and offers Revert (and Update for a custom
 * preset), so going back is always one click.
 */
export function PresetPicker({
  type,
  presets,
  presetId,
  options,
  onApply,
  onSaveAs,
}: {
  type: JobType;
  presets: readonly Preset[] | undefined;
  presetId: string | undefined;
  options: Preset['options'] | null;
  onApply: (p: Preset) => void;
  onSaveAs: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { preset, edited } = currentPreset(presets, presetId, options);

  const update = async (p: Preset) => {
    if (!options) return;
    try {
      const saved = await call('presets.update', { id: p.id, options });
      void qc.invalidateQueries({ queryKey: keys.presets(type) });
      onApply(saved);
      notify.success(t('presets.updated'), { description: saved.name });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('presets.updateFailed'));
    }
  };

  const items: Array<MenuItem | 'separator'> = [
    ...(presets ?? []).map((p) => ({
      label: presetName(p),
      icon: p.id === preset?.id ? <Check /> : p.builtIn ? <Lock /> : <span className="size-4" />,
      onSelect: () => onApply(p),
    })),
    'separator',
    ...(preset && edited
      ? [
          {
            label: t('presets.revert', { name: presetName(preset) }),
            icon: <RotateCcw />,
            onSelect: () => onApply(preset),
          },
          ...(preset.builtIn
            ? []
            : [
                {
                  label: t('presets.update', { name: preset.name }),
                  icon: <Save />,
                  onSelect: () => void update(preset),
                },
              ]),
        ]
      : []),
    { label: t('presets.saveAsMenu'), icon: <span className="size-4" />, onSelect: onSaveAs },
    {
      label: t('presets.manage'),
      icon: <Settings2 />,
      onSelect: () =>
        void navigate({
          to: '/settings/$section',
          params: { section: type === 'scrape' ? 'capture' : 'uniqueize' },
        }),
    },
  ];

  return (
    <DropdownMenu
      items={items}
      trigger={
        <Button
          size="sm"
          variant="ghost"
          aria-label={
            edited
              ? t('presets.pickerEdited', {
                  name: preset ? presetName(preset) : t('presets.custom'),
                })
              : t('presets.picker', { name: preset ? presetName(preset) : t('presets.custom') })
          }
        >
          {t('presets.picker', { name: preset ? presetName(preset) : t('presets.custom') })}
          {edited ? <span className="font-normal text-muted"> · {t('presets.edited')}</span> : null}
          <ChevronDown aria-hidden />
        </Button>
      }
    />
  );
}
