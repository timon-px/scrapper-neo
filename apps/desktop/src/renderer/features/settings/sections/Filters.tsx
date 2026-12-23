import type { FilterList, FilterRule } from '@scrapper/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Dialog } from '../../../components/ui/dialog';
import { Drawer } from '../../../components/ui/drawer';
import { IconButton } from '../../../components/ui/icon-button';
import { Field, Input } from '../../../components/ui/input';
import { Skeleton } from '../../../components/ui/misc';
import { ToggleSwitch } from '../../../components/ui/switch';
import { Tabs } from '../../../components/ui/tabs';
import { notify } from '../../../components/ui/toast';
import { ApiError, call } from '../../../lib/api';
import { TruncatedText } from '../../../components/ui/truncated-text';

export const INVALID_SELECTOR = 'Not a valid CSS selector';

const LISTS: ReadonlyArray<{ value: FilterList; label: string; noun: string; help: string }> = [
  {
    value: 'element_selector',
    label: 'Element selectors',
    noun: 'selector',
    help: 'Elements matching these CSS selectors are removed.',
  },
  {
    value: 'src_keyword',
    label: 'Script source keywords',
    noun: 'keyword',
    help: 'Scripts and frames whose address contains one of these are removed.',
  },
  {
    value: 'inline_keyword',
    label: 'Inline script keywords',
    noun: 'keyword',
    help: 'Inline scripts containing one of these (any letter case) are removed.',
  },
];

/** FLT-EDIT: selectors are tried on an empty document first (main checks again). */
export function selectorError(value: string): string | null {
  try {
    document.createDocumentFragment().querySelector(value);
    return null;
  } catch {
    return INVALID_SELECTOR;
  }
}

const filtersKey = (list: FilterList) => ['filters', list] as const;

export function FiltersSection() {
  const [list, setList] = useState<FilterList>('element_selector');
  return (
    <Tabs
      aria-label="Filter lists"
      value={list}
      onValueChange={setList}
      tabs={LISTS.map((l) => ({
        value: l.value,
        label: l.label,
        content: <RuleList list={l.value} />,
      }))}
    />
  );
}

function RuleList({ list }: { list: FilterList }) {
  const qc = useQueryClient();
  const info = LISTS.find((l) => l.value === list)!;
  const rules = useQuery({
    queryKey: filtersKey(list),
    queryFn: () => call('filters.list', { list }),
  });
  const [editing, setEditing] = useState<FilterRule | 'new' | null>(null);
  const [deleting, setDeleting] = useState<FilterRule | null>(null);
  const [resetting, setResetting] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: filtersKey(list) });

  const toggle = async (rule: FilterRule, enabled: boolean) => {
    qc.setQueryData<FilterRule[]>(filtersKey(list), (old) =>
      old?.map((r) => (r.id === rule.id ? { ...r, enabled } : r)),
    );
    try {
      await call('filters.update', { id: rule.id, enabled });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The rule couldn't be changed.");
    }
    void refresh();
  };

  const remove = async (rule: FilterRule) => {
    try {
      await call('filters.delete', { id: rule.id });
      notify.success('Rule deleted');
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The rule couldn't be deleted.");
    }
    setDeleting(null);
    void refresh();
  };

  const reset = async () => {
    try {
      await call('filters.resetDefaults', { list });
      notify.success(`${info.label} reset to defaults`);
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : "The list couldn't be reset.");
    }
    setResetting(false);
    void refresh();
  };

  return (
    <div className="flex flex-col gap-3 pt-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-small text-muted">{info.help}</p>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" icon={<RotateCcw />} variant="ghost" onClick={() => setResetting(true)}>
            Reset to defaults
          </Button>
          <Button size="sm" icon={<Plus />} onClick={() => setEditing('new')}>
            Add rule
          </Button>
        </div>
      </div>
      {rules.isPending ? (
        <div className="flex flex-col gap-1">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      ) : (
        <ul
          aria-label={info.label}
          className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface"
        >
          {(rules.data ?? []).map((r) => (
            <li key={r.id} className="flex min-h-11 items-center gap-3 px-3 py-1.5">
              <ToggleSwitch
                checked={r.enabled}
                onCheckedChange={(v) => void toggle(r, v)}
                aria-label={`Enabled: ${r.value}`}
              />
              <div className="min-w-0 flex-1">
                <TruncatedText
                  as="p"
                  data-selectable
                  className={`font-mono text-code ${r.enabled ? 'text-fg' : 'text-muted line-through'}`}
                >
                  {r.value}
                </TruncatedText>
                {r.note ? (
                  <TruncatedText as="p" className="text-small text-muted">
                    {r.note}
                  </TruncatedText>
                ) : null}
              </div>
              {r.builtin ? (
                <Badge tone="neutral">Built-in</Badge>
              ) : (
                <span className="flex shrink-0 items-center">
                  <IconButton
                    label={`Edit ${r.value}`}
                    icon={<Pencil />}
                    size="sm"
                    onClick={() => setEditing(r)}
                  />
                  <IconButton
                    label={`Delete ${r.value}`}
                    icon={<Trash2 />}
                    size="sm"
                    onClick={() => setDeleting(r)}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <RuleDrawer
        list={list}
        noun={info.noun}
        rule={editing}
        onClose={(changed) => {
          setEditing(null);
          if (changed) void refresh();
        }}
      />
      <Dialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this rule?"
        description={deleting?.value}
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Keep rule</Button>
            <Button variant="danger" onClick={() => deleting && void remove(deleting)}>
              Delete
            </Button>
          </>
        }
      />
      <Dialog
        open={resetting}
        onOpenChange={setResetting}
        title={`Reset ${info.label.toLowerCase()} to defaults?`}
        description="Your custom rules in this list are deleted and every built-in rule is turned back on."
        footer={
          <>
            <Button onClick={() => setResetting(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void reset()}>
              Reset
            </Button>
          </>
        }
      />
    </div>
  );
}

function RuleDrawer({
  list,
  noun,
  rule,
  onClose,
}: {
  list: FilterList;
  noun: string;
  rule: FilterRule | 'new' | null;
  onClose: (changed: boolean) => void;
}) {
  const open = rule !== null;
  const existing = rule && rule !== 'new' ? rule : null;
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [shownFor, setShownFor] = useState<FilterRule | 'new' | null>(null);
  if (rule !== shownFor) {
    setShownFor(rule);
    setValue(existing?.value ?? '');
    setNote(existing?.note ?? '');
    setError(null);
  }

  const check = (v: string): string | null => {
    if (!v.trim()) return `Enter a ${noun}`;
    return list === 'element_selector' ? selectorError(v.trim()) : null;
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const err = check(value);
    if (err) return setError(err);
    setSaving(true);
    try {
      if (existing) {
        await call('filters.update', {
          id: existing.id,
          value: value.trim(),
          note: note.trim() ? note.trim() : null,
        });
      } else {
        await call('filters.create', {
          list,
          value: value.trim(),
          ...(note.trim() ? { note: note.trim() } : {}),
        });
      }
      notify.success(existing ? 'Rule saved' : 'Rule added');
      onClose(true);
    } catch (err2) {
      setError(err2 instanceof ApiError ? err2.message : "The rule couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => !o && onClose(false)}
      title={existing ? 'Edit rule' : 'Add rule'}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" form="filter-rule" variant="primary" loading={saving}>
            {existing ? 'Save' : 'Add rule'}
          </Button>
        </>
      }
    >
      <form id="filter-rule" onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <Field label={list === 'element_selector' ? 'CSS selector' : 'Keyword'} error={error}>
          <Input
            mono
            spellCheck={false}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              // Selectors are validated live.
              setError(e.target.value.trim() ? check(e.target.value) : null);
            }}
          />
        </Field>
        <Field label="Note" description="Optional: why this rule exists.">
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Drawer>
  );
}
