import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';
import { Dialog } from '../../components/ui/dialog';
import { Kbd } from '../../components/ui/kbd';
import { SHORTCUTS } from '../../lib/shortcuts';
import { useUi } from '../../lib/store';

const ROWS: Array<[ParseKeys, string]> = [
  ['shortcuts.palette', SHORTCUTS.palette],
  ['shortcuts.newCapture', SHORTCUTS.newCapture],
  ['shortcuts.newUniqueize', SHORTCUTS.newUniqueize],
  ['shortcuts.openLastFolder', SHORTCUTS.openLastFolder],
  ['nav.capture', SHORTCUTS.capture],
  ['nav.uniqueize', SHORTCUTS.uniqueize],
  ['nav.history', SHORTCUTS.history],
  ['nav.settings', SHORTCUTS.settings],
  ['shortcuts.toggleSidebar', SHORTCUTS.toggleSidebar],
  ['shortcuts.title', SHORTCUTS.shortcuts],
];

/** The `?` shortcut sheet. */
export function ShortcutSheet() {
  const { t } = useTranslation();
  const open = useUi((s) => s.shortcutsOpen);
  const setOpen = useUi((s) => s.setShortcutsOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t('shortcuts.title')} size="confirm">
      <dl className="flex flex-col">
        {ROWS.map(([label, keys]) => (
          <div
            key={label}
            className="flex h-9 items-center justify-between border-b border-border last:border-b-0"
          >
            <dt className="text-body text-fg">{t(label)}</dt>
            <dd>
              <Kbd>{keys}</Kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
