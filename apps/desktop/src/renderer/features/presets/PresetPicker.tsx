import { sameOptions, type JobType, type Preset } from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Check, ChevronDown, Lock, RotateCcw, Save, Settings2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { DropdownMenu, type MenuItem } from '../../components/ui/menu';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { keys } from '../../lib/queries';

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
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { preset, edited } = currentPreset(presets, presetId, options);

  const update = async (p: Preset) => {
    if (!options) return;
    try {
      const saved = await call('presets.update', { id: p.id, options });
      void qc.invalidateQueries({ queryKey: keys.presets(type) });
      onApply(saved);
      notify.success('Preset updated', { description: saved.name });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The preset couldn't be updated.");
    }
  };

  const items: Array<MenuItem | 'separator'> = [
    ...(presets ?? []).map((p) => ({
      label: p.name,
      icon: p.id === preset?.id ? <Check /> : p.builtIn ? <Lock /> : <span className="size-4" />,
      onSelect: () => onApply(p),
    })),
    'separator',
    ...(preset && edited
      ? [
          {
            label: `Revert to “${preset.name}”`,
            icon: <RotateCcw />,
            onSelect: () => onApply(preset),
          },
          ...(preset.builtIn
            ? []
            : [
                {
                  label: `Update “${preset.name}”`,
                  icon: <Save />,
                  onSelect: () => void update(preset),
                },
              ]),
        ]
      : []),
    { label: 'Save as preset…', icon: <span className="size-4" />, onSelect: onSaveAs },
    {
      label: 'Manage presets…',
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
          aria-label={`Preset: ${preset?.name ?? 'Custom'}${edited ? ', edited' : ''}`}
        >
          Preset: {preset?.name ?? 'Custom'}
          {edited ? <span className="font-normal text-muted"> · edited</span> : null}
          <ChevronDown aria-hidden />
        </Button>
      }
    />
  );
}
