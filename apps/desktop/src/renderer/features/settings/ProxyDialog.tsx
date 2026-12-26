import {
  formatProxyString,
  parseProxyString,
  ProxyHost,
  type ProxyProtocol,
  type PublicProxy,
} from '@scrapper/contracts';
import { Copy } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog } from '../../components/ui/dialog';
import { IconButton } from '../../components/ui/icon-button';
import { Field, Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { issueText } from '../../lib/i18n';
import { rangeError } from './fields';
import { ProxyTestButton } from './ProxyTest';
import { useTranslation } from 'react-i18next';

export const PROTOCOL_OPTIONS: Array<{ value: ProxyProtocol; label: string }> = [
  { value: 'http', label: 'HTTP' },
  { value: 'https', label: 'HTTPS' },
  { value: 'socks5', label: 'SOCKS5' },
];

interface Form {
  source: string;
  name: string;
  protocol: ProxyProtocol;
  host: string;
  port: string;
  username: string;
  password: string;
  /** Editing: the saved password is removed on save. */
  removePassword: boolean;
}

const EMPTY: Form = {
  source: '',
  name: '',
  protocol: 'http',
  host: '',
  port: '',
  username: '',
  password: '',
  removePassword: false,
};

/**
 * The address fields as a proxy string, without the password (it stays in its masked field);
 * empty until the host and port are valid.
 */
function sourceOf(f: Pick<Form, 'protocol' | 'host' | 'port' | 'username'>): string {
  const host = ProxyHost.safeParse(f.host);
  if (!host.success || rangeError(f.port, 1, 65535)) return '';
  return formatProxyString({
    protocol: f.protocol,
    host: host.data,
    port: Number(f.port.trim()),
    username: f.username || undefined,
  });
}

function fromProxy(p: PublicProxy | null): Form {
  if (!p) return EMPTY;
  const f = {
    ...EMPTY,
    name: p.name,
    protocol: p.protocol,
    host: p.host,
    port: String(p.port),
    username: p.username ?? '',
  };
  return { ...f, source: sourceOf(f) };
}

type Errors = Partial<Record<'source' | 'host' | 'port' | 'form', string>>;

function validate(f: Form): Errors {
  const errors: Errors = {};
  const host = ProxyHost.safeParse(f.host);
  if (!host.success)
    errors.host = issueText(host.error.issues[0]?.message ?? 'Enter the proxy host');
  const port = rangeError(f.port, 1, 65535);
  if (port) errors.port = port;
  return errors;
}

/**
 * Add or edit a saved proxy. A pasted proxy string fills the fields; passwords go to main, which
 * encrypts them, and are never shown again.
 */
export function ProxyDialog({
  open,
  proxy,
  onClose,
}: {
  open: boolean;
  /** The proxy being edited; null adds one. */
  proxy: PublicProxy | null;
  onClose: (saved: PublicProxy | null) => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [shownFor, setShownFor] = useState<{ open: boolean; proxy: PublicProxy | null } | null>(
    null,
  );
  if (shownFor?.open !== open || shownFor.proxy !== proxy) {
    setShownFor({ open, proxy });
    setForm(fromProxy(proxy));
    setErrors({});
  }
  const editing = proxy !== null;
  const savedPassword = editing && proxy.hasPassword && !form.removePassword;

  const update = (patch: Partial<Form>, clear: Array<keyof Errors> = []) => {
    setForm((f) => {
      const next = { ...f, ...patch };
      // Editing the address fields rewrites the proxy string to match them.
      const address = ['protocol', 'host', 'port', 'username'] as const;
      if (patch.source === undefined && address.some((k) => k in patch)) {
        next.source = sourceOf(next);
      }
      return next;
    });
    if (
      patch.source === undefined &&
      ['protocol', 'host', 'port', 'username'].some((k) => k in patch)
    ) {
      clear = [...clear, 'source'];
    }
    if (clear.length) {
      setErrors((e) => {
        const next = { ...e };
        for (const k of [...clear, 'form' as const]) delete next[k];
        return next;
      });
    }
  };

  /** A recognised proxy string fills the fields; an unrecognised one is reported on blur. */
  const applySource = (text: string, report: boolean) => {
    if (!text.trim()) return update({ source: text }, ['source']);
    const r = parseProxyString(text);
    if (!r.ok) {
      update({ source: text });
      if (report) setErrors((e) => ({ ...e, source: issueText(r.message) }));
      return;
    }
    const p = r.proxy;
    update(
      {
        source: text,
        protocol: p.protocol,
        host: p.host,
        port: String(p.port),
        username: p.username ?? '',
        password: p.password ?? '',
        ...(p.password ? { removePassword: false } : {}),
      },
      ['source', 'host', 'port'],
    );
  };

  const draft = () => ({
    name: form.name.trim(),
    protocol: form.protocol,
    host: form.host.trim(),
    port: Number(form.port.trim()),
    ...(form.username ? { username: form.username } : {}),
    ...(form.password ? { password: form.password } : {}),
  });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const d = draft();
      const saved = editing
        ? await call('proxies.update', {
            id: proxy.id,
            name: d.name,
            protocol: d.protocol,
            host: d.host,
            port: d.port,
            username: form.username || null,
            ...(form.password
              ? { password: form.password }
              : form.removePassword || !form.username
                ? { password: null }
                : {}),
          })
        : await call('proxies.create', d);
      notify.success(editing ? t('proxyDialog.saved') : t('proxyDialog.added'), {
        description: saved.name || `${saved.host}:${saved.port}`,
      });
      onClose(saved);
    } catch (err) {
      if (err instanceof ApiError && err.issues.length) {
        const next: Errors = {};
        for (const i of err.issues) {
          const k = i.path[0];
          if (k === 'host' || k === 'port') next[k] = i.message;
        }
        setErrors({ ...next, ...(Object.keys(next).length ? {} : { form: err.message }) });
      } else {
        setErrors({
          form: err instanceof ApiError ? err.message : t('proxyDialog.saveFailed'),
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const testable = Object.keys(validate(form)).length === 0;

  /** Main builds the string, with the typed or saved password, and writes the clipboard. */
  const copy = async () => {
    try {
      const { withPassword } = await call('proxies.copy', {
        ...(editing ? { id: proxy.id } : {}),
        draft: draft(),
      });
      notify.success(t('proxyDialog.copied'), {
        description: withPassword
          ? t('proxyDialog.copiedWithPassword')
          : t('proxyDialog.copiedWithoutPassword'),
      });
    } catch (e) {
      notify.error(e instanceof ApiError ? e.message : t('proxyDialog.copyFailed'));
    }
  };

  // Always one line of help, so the dialog keeps its height while typing.
  const passwordHint = !form.username ? (
    editing && proxy.hasPassword ? (
      t('proxyDialog.passwordNoUser')
    ) : (
      t('proxyDialog.passwordNeedsUser')
    )
  ) : savedPassword ? (
    <>
      {t('proxyDialog.passwordSaved')}{' '}
      <Button variant="link" onClick={() => update({ removePassword: true })}>
        {t('proxyDialog.passwordRemove')}
      </Button>
    </>
  ) : editing && proxy.hasPassword && !form.password ? (
    <>
      {t('proxyDialog.passwordRemoved')}{' '}
      <Button variant="link" onClick={() => update({ removePassword: false })}>
        {t('proxyDialog.passwordKeep')}
      </Button>
    </>
  ) : (
    t('proxyDialog.passwordStored')
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose(null)}
      title={editing ? t('proxyDialog.editTitle') : t('settings.proxies.add')}
      size="form"
      footer={
        <>
          <div className="me-auto flex min-w-0 items-center">
            <ProxyTestButton
              disabled={!testable}
              run={() =>
                call('proxies.test', { ...(editing ? { id: proxy.id } : {}), draft: draft() })
              }
            />
          </div>
          <Button onClick={() => onClose(null)}>{t('common.cancel')}</Button>
          <Button type="submit" form="proxy-form" variant="primary" loading={saving}>
            {editing ? t('proxyDialog.save') : t('settings.proxies.add')}
          </Button>
        </>
      }
    >
      <form
        id="proxy-form"
        noValidate
        onSubmit={(e) => void save(e)}
        className="flex flex-col gap-4"
      >
        {errors.form ? (
          <p role="alert" className="text-small text-danger">
            {errors.form}
          </p>
        ) : null}
        <Field
          label={t('proxyDialog.string')}
          error={errors.source}
          description={t('proxyDialog.stringHint')}
        >
          <Input
            mono
            autoComplete="off"
            spellCheck={false}
            placeholder="user:pass@host:port"
            value={form.source}
            onChange={(e) => applySource(e.target.value, false)}
            onBlur={(e) => applySource(e.target.value, true)}
            className="[&_input]:pe-10"
            trailing={
              <IconButton
                label={t('proxyDialog.copy')}
                icon={<Copy />}
                size="sm"
                disabled={!testable}
                onClick={() => void copy()}
              />
            }
          />
        </Field>
        <Field label={t('proxyDialog.name')} description={t('proxyDialog.nameHint')}>
          <Input
            maxLength={60}
            autoComplete="off"
            value={form.name}
            onChange={(e) => update({ name: e.target.value })}
          />
        </Field>
        <div className="grid grid-cols-[140px_1fr_120px] gap-4">
          <Field label={t('proxyDialog.protocol')}>
            <Select<ProxyProtocol>
              value={form.protocol}
              onValueChange={(v) => update({ protocol: v })}
              options={PROTOCOL_OPTIONS}
            />
          </Field>
          <Field label={t('proxyDialog.host')} error={errors.host}>
            <Input
              mono
              autoComplete="off"
              spellCheck={false}
              placeholder="proxy.example.com"
              value={form.host}
              onChange={(e) => update({ host: e.target.value.trim() }, ['host'])}
            />
          </Field>
          <Field label={t('proxyDialog.port')} error={errors.port}>
            <Input
              inputMode="numeric"
              className="tabular"
              placeholder="8080"
              value={form.port}
              onChange={(e) => update({ port: e.target.value }, ['port'])}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('proxyDialog.username')}>
            <Input
              autoComplete="off"
              spellCheck={false}
              value={form.username}
              onChange={(e) => update({ username: e.target.value })}
            />
          </Field>
          <Field label={t('proxyDialog.password')} description={passwordHint}>
            <Input
              type="password"
              autoComplete="new-password"
              placeholder={savedPassword ? '•••••' : undefined}
              value={form.password}
              onChange={(e) => update({ password: e.target.value })}
            />
          </Field>
        </div>
      </form>
    </Dialog>
  );
}
