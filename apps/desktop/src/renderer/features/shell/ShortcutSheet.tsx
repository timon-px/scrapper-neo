import { Dialog } from '../../components/ui/dialog';
import { Kbd } from '../../components/ui/kbd';
import { IS_FULL } from '../../lib/edition';
import { SHORTCUTS } from '../../lib/shortcuts';
import { useUi } from '../../lib/store';

const ROWS: Array<[string, string, boolean?]> = [
  ['Command palette', SHORTCUTS.palette],
  ['New capture', SHORTCUTS.newCapture, true],
  ['New uniqueize', SHORTCUTS.newUniqueize],
  ['Open last output folder', SHORTCUTS.openLastFolder],
  ['Capture', SHORTCUTS.capture, true],
  ['Uniqueize', SHORTCUTS.uniqueize],
  ['History', SHORTCUTS.history],
  ['Settings', SHORTCUTS.settings],
  ['Toggle sidebar', SHORTCUTS.toggleSidebar],
  ['Keyboard shortcuts', SHORTCUTS.shortcuts],
];

/** The `?` shortcut sheet. */
export function ShortcutSheet() {
  const open = useUi((s) => s.shortcutsOpen);
  const setOpen = useUi((s) => s.setShortcutsOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Keyboard shortcuts" size="confirm">
      <dl className="flex flex-col">
        {ROWS.filter(([, , fullOnly]) => IS_FULL || !fullOnly).map(([label, keys]) => (
          <div
            key={label}
            className="flex h-9 items-center justify-between border-b border-border last:border-b-0"
          >
            <dt className="text-body text-fg">{label}</dt>
            <dd>
              <Kbd>{keys}</Kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
