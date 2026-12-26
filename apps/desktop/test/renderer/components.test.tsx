import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { Badge, StatusPill } from '../../src/renderer/components/ui/badge';
import { Button } from '../../src/renderer/components/ui/button';
import { Card, CardHeader } from '../../src/renderer/components/ui/card';
import { Checkbox } from '../../src/renderer/components/ui/checkbox';
import { Dialog } from '../../src/renderer/components/ui/dialog';
import { Field, Input } from '../../src/renderer/components/ui/input';
import { formatShortcut, Kbd } from '../../src/renderer/components/ui/kbd';
import { EmptyState, PageHeader, Skeleton } from '../../src/renderer/components/ui/misc';
import { Progress, StageStepper } from '../../src/renderer/components/ui/progress';
import { Segmented } from '../../src/renderer/components/ui/segmented';
import { Switch } from '../../src/renderer/components/ui/switch';
import { pageCount, pageItems, pageOf } from '../../src/renderer/components/ui/pagination';
import { PathText, Td, Tr } from '../../src/renderer/components/ui/table';
import { proxyMatches } from '../../src/renderer/features/proxies/ProxySelect';
import { TooltipProvider } from '../../src/renderer/components/ui/tooltip';
import { TruncatedText } from '../../src/renderer/components/ui/truncated-text';
import {
  formatBytes,
  formatDuration,
  formatRelative,
  truncateMiddle,
} from '../../src/renderer/lib/format';
import { matches } from '../../src/renderer/lib/shortcuts';

/** axe-core in jsdom; colour contrast needs real layout and is covered by tokens.test and E2E. */
async function expectNoAxeViolations(container: Element) {
  const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

beforeEach(() => {
  window.api = {
    platform: 'win32',
    invoke: vi.fn(),
    on: () => () => undefined,
    pathForFile: () => '',
  };
});

describe('Button', () => {
  it('defaults to type=button and runs onClick', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const btn = screen.getByRole('button', { name: 'Save' });
    expect(btn).toHaveAttribute('type', 'button');
    await userEvent.click(btn);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('loading keeps the label, disables the button and sets aria-busy', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Start capture
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'Start capture' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('shows the shortcut hint in the platform form', () => {
    render(
      <Button variant="primary" shortcut="Mod+Enter">
        Go
      </Button>,
    );
    expect(screen.getByText('Ctrl+Enter')).toBeInTheDocument();
  });
});

describe('Kbd and shortcuts', () => {
  it('formats Mod shortcuts for Windows and macOS', () => {
    expect(formatShortcut('Mod+Shift+U')).toBe('Ctrl+Shift+U');
    window.api = { ...window.api, platform: 'darwin' };
    expect(formatShortcut('Mod+Shift+U')).toBe('⌘⇧U');
    render(<Kbd>Mod+K</Kbd>);
    expect(screen.getByText('⌘K')).toBeInTheDocument();
  });

  it('matches key events against shortcut strings', () => {
    const ev = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);
    expect(matches(ev({ key: 'k', ctrlKey: true }), 'Mod+K', false)).toBe(true);
    expect(matches(ev({ key: 'k', metaKey: true }), 'Mod+K', true)).toBe(true);
    expect(matches(ev({ key: 'k' }), 'Mod+K', false)).toBe(false);
    expect(matches(ev({ key: 'U', ctrlKey: true, shiftKey: true }), 'Mod+Shift+U', false)).toBe(
      true,
    );
    expect(matches(ev({ key: 'u', ctrlKey: true }), 'Mod+Shift+U', false)).toBe(false);
    expect(matches(ev({ key: '1', ctrlKey: true, code: 'Digit1' }), 'Mod+1', false)).toBe(true);
    expect(matches(ev({ key: '?', shiftKey: true }), '?', false)).toBe(true);
    expect(matches(ev({ key: '|', ctrlKey: true, code: 'Backslash' }), 'Mod+\\', false)).toBe(true);
  });
});

describe('Field', () => {
  it('links the label, description and error to the control', () => {
    render(
      <Field
        label="Page URL"
        description="Starts with http or https."
        error="This is not a valid web address."
      >
        <Input mono />
      </Field>,
    );
    const input = screen.getByLabelText('Page URL');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(
      /Starts with http or https\. This is not a valid web address\./,
    );
  });

  it('has no invalid state without an error', () => {
    render(
      <Field label="Name">
        <Input />
      </Field>,
    );
    expect(screen.getByLabelText('Name')).not.toHaveAttribute('aria-invalid');
  });
});

describe('Status and progress', () => {
  it('status pills carry the status as text', () => {
    render(
      <>
        <StatusPill status="running" />
        <StatusPill status="partial" />
        <StatusPill status="awaiting_capture" />
      </>,
    );
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(screen.getByText('Partial')).toBeInTheDocument();
    expect(screen.getByText('Awaiting capture')).toBeInTheDocument();
  });

  it('progress never moves backwards and supports the indeterminate mode', () => {
    const { rerender } = render(<Progress value={0.6} label="Progress" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    rerender(<Progress value={0.4} label="Progress" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    rerender(<Progress value={0.9} label="Progress" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '90');
    rerender(<Progress label="Progress" />);
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
  });

  it('stage stepper marks done, active and pending stages', () => {
    render(<StageStepper stage="downloading" />);
    expect(screen.getByText(/Download/).closest('[aria-current]')).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(screen.getAllByText(/(done)/)).toHaveLength(2);
    expect(screen.getAllByText(/\(pending\)/)).toHaveLength(2);
  });
});

describe('Controls', () => {
  it('switch toggles through its label', async () => {
    function Harness() {
      const [on, setOn] = useState(false);
      return (
        <Switch
          checked={on}
          onCheckedChange={setOn}
          label="Strip trackers"
          description="Removes analytics."
        />
      );
    }
    render(<Harness />);
    const sw = screen.getByRole('switch', { name: 'Strip trackers' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(screen.getByText('Strip trackers'));
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toHaveAccessibleDescription('Removes analytics.');
  });

  it('segmented control selects one value and ignores deselection', async () => {
    const onChange = vi.fn();
    render(
      <Segmented
        aria-label="Theme"
        value="system"
        onValueChange={onChange}
        options={[
          { value: 'system', label: 'System' },
          { value: 'dark', label: 'Dark' },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(onChange).toHaveBeenCalledWith('dark');
    onChange.mockClear();
    await userEvent.click(screen.getByRole('radio', { name: 'System' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('checkbox reports booleans', async () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onCheckedChange={onChange} aria-label="Select row" />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select row' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('Dialog', () => {
  it('closes on Escape unless blocking', async () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <TooltipProvider>
        <Dialog
          open
          onOpenChange={onOpenChange}
          title="Delete job?"
          description="This can't be undone."
          footer={<Button>Cancel</Button>}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole('dialog', { name: 'Delete job?' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    rerender(
      <TooltipProvider>
        <Dialog open onOpenChange={onOpenChange} title="Before you start" blocking />
      </TooltipProvider>,
    );
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });
});

describe('Skeleton', () => {
  it('only appears after the 150 ms delay', () => {
    vi.useFakeTimers();
    const { container } = render(<Skeleton className="h-4" />);
    expect(container.firstElementChild).toHaveClass('invisible');
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(container.firstElementChild).not.toHaveClass('invisible');
  });
});

describe('format', () => {
  it('formats bytes in binary units with one decimal', () => {
    expect(formatBytes(512, 'en-US')).toBe('512 B');
    expect(formatBytes(1536, 'en-US')).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024, 'en-US')).toBe('5.0 MB');
  });

  it('formats durations', () => {
    expect(formatDuration(420)).toBe('420 ms');
    expect(formatDuration(1234)).toBe('1.2 s');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
  });

  it('gives older dates a short form: the year only when it is not this year', () => {
    const now = new Date(2026, 11, 26, 12).getTime();
    expect(formatRelative(new Date(2026, 11, 24, 9).getTime(), now, 'en-US')).toBe('Dec 24');
    expect(formatRelative(new Date(2025, 11, 24, 9).getTime(), now, 'en-US')).toBe('Dec 24, 2025');
    expect(formatRelative(new Date(2026, 11, 24, 9).getTime(), now, 'de')).toBe('24. Dez.');
  });

  it('truncates paths in the middle and keeps the file name', () => {
    const p = 'C:\\Users\\someone\\Documents\\Scrapper\\example.com-2026-12-21\\index.html';
    const short = truncateMiddle(p, 40);
    expect(short.length).toBeLessThanOrEqual(40);
    expect(short.endsWith('\\index.html')).toBe(true);
    expect(short).toContain('…');
    expect(truncateMiddle('/a/b.html', 40)).toBe('/a/b.html');
  });

  it('PathText shows the short form', () => {
    render(
      <TooltipProvider>
        <PathText path="/very/long/path/to/some/deeply/nested/output/folder/index.html" max={30} />
      </TooltipProvider>,
    );
    expect(screen.getByText(/…\/index\.html$/)).toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it('a component sheet has no axe violations', async () => {
    const { container } = render(
      <TooltipProvider>
        <main>
          <PageHeader
            title="Capture"
            subtitle="Save a page."
            actions={<Button variant="primary">Start</Button>}
          />
          <Card>
            <CardHeader title="Options" description="Applies to this capture." />
            <Field label="Page URL" error="This is not a valid web address.">
              <Input size="lg" />
            </Field>
            <Switch checked onCheckedChange={() => undefined} label="Strip trackers" />
            <Segmented
              aria-label="Mode"
              value="auto"
              onValueChange={() => undefined}
              options={[
                { value: 'auto', label: 'Automatic' },
                { value: 'interactive', label: 'Interactive' },
              ]}
            />
            <Checkbox
              checked="indeterminate"
              onCheckedChange={() => undefined}
              aria-label="Select all"
            />
            <Progress value={0.3} label="Capture progress" />
            <StageStepper stage="rewriting" />
            <Badge tone="success">Done</Badge>
            <StatusPill status="failed" />
            <Kbd>Mod+K</Kbd>
          </Card>
          <EmptyState
            icon={<span />}
            title="No jobs yet"
            description="Your captures will appear here."
          />
        </main>
      </TooltipProvider>,
    );
    await expectNoAxeViolations(container);
  });
});

describe('pagination', () => {
  it('counts pages, finds the page of an item and picks at most 7 page buttons', () => {
    expect(pageCount(0, 10)).toBe(1);
    expect(pageCount(10, 10)).toBe(1);
    expect(pageCount(11, 10)).toBe(2);
    expect(pageOf(0, 10)).toBe(1);
    expect(pageOf(10, 10)).toBe(2);
    expect(pageOf(-1, 10)).toBe(1);
    expect(pageItems(1, 1)).toEqual([1]);
    expect(pageItems(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pageItems(2, 20)).toEqual([1, 2, 3, 4, 5, 'gap', 20]);
    expect(pageItems(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
    expect(pageItems(19, 20)).toEqual([1, 'gap', 16, 17, 18, 19, 20]);
    for (let p = 1; p <= 20; p++) expect(pageItems(p, 20).length).toBeLessThanOrEqual(7);
  });
});

describe('proxy search', () => {
  const p = {
    id: 'p1',
    name: 'Office',
    protocol: 'socks5' as const,
    host: 'eu.example',
    port: 1080,
    username: 'alice',
    hasPassword: true,
    location: {
      country: 'DE',
      region: 'Hesse',
      city: 'Frankfurt am Main',
      ip: '203.0.113.7',
      checkedAt: '2026-12-22T10:00:00.000Z',
    },
  };
  it('matches every word against name, address, login, country code and name, region, city, IP', () => {
    for (const q of [
      'office',
      'socks5',
      'eu.example:1080',
      'alice',
      'de',
      'germany',
      'hesse',
      'frankfurt main',
      '203.0.113',
      '  OFFICE  Germany ',
      '',
    ])
      expect(proxyMatches(p, q)).toBe(true);
    for (const q of ['france', 'office paris', 'http://']) expect(proxyMatches(p, q)).toBe(false);
    expect(proxyMatches({ ...p, location: undefined }, 'germany')).toBe(false);
  });
});

describe('TruncatedText', () => {
  /** jsdom has no layout: fakes how wide the text is against its box. */
  function sized(el: HTMLElement, scrollWidth: number, clientWidth: number) {
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scrollWidth });
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth });
  }

  /** Every box 100 px wide and its text 8 px a character, so mounting measures as a browser would. */
  function textWidths() {
    const proto = HTMLElement.prototype;
    const scroll = Object.getOwnPropertyDescriptor(proto, 'scrollWidth');
    const client = Object.getOwnPropertyDescriptor(proto, 'clientWidth');
    Object.defineProperty(proto, 'scrollWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return (this.textContent ?? '').length * 8;
      },
    });
    Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => 100 });
    onTestFinished(() => {
      if (scroll) Object.defineProperty(proto, 'scrollWidth', scroll);
      else delete (proto as unknown as Record<string, unknown>).scrollWidth;
      if (client) Object.defineProperty(proto, 'clientWidth', client);
      else delete (proto as unknown as Record<string, unknown>).clientWidth;
    });
  }

  it('shows the full text in a tooltip only when it is cut off', async () => {
    textWidths();
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <TruncatedText>a-very-long-site-folder-name</TruncatedText>
      </TooltipProvider>,
    );
    const long = screen.getByText('a-very-long-site-folder-name');
    expect(long.closest('.truncate')).not.toBeNull();
    await user.hover(long);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('a-very-long-site-folder-name');
  });

  it('stays quiet when the text fits, and has no tooltip at all', async () => {
    textWidths();
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <TruncatedText tooltip="/sites/short">short</TruncatedText>
      </TooltipProvider>,
    );
    const short = screen.getByText('short');
    // Text that fits renders as plain text: no trigger, nothing to repeat it.
    expect(short.querySelector('span')).toBeNull();
    await user.hover(short);
    await new Promise((r) => setTimeout(r, 600));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('with always, shows a tooltip that adds to the text even when the text fits', async () => {
    textWidths();
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <TruncatedText always tooltip="/home/me/Sites/quizbp-unique">
          quizbp
        </TruncatedText>
      </TooltipProvider>,
    );
    await user.hover(screen.getByText('quizbp'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('/home/me/Sites/quizbp-unique');
  });

  it('sets up the cells of a row only once it comes near the view', () => {
    textWidths();
    const seen: Array<{ el: Element; callback: IntersectionObserverCallback }> = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private readonly callback: IntersectionObserverCallback) {}
        observe = (el: Element) => void seen.push({ el, callback: this.callback });
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    onTestFinished(() => void vi.unstubAllGlobals());
    render(
      <TooltipProvider>
        <table>
          <tbody>
            <Tr>
              <Td>https://x.test/a-long-address-1.png</Td>
            </Tr>
            <Tr>
              <Td>https://x.test/a-long-address-2.png</Td>
            </Tr>
          </tbody>
        </table>
      </TooltipProvider>,
    );
    const cells = () => screen.getAllByRole('cell');
    // The whole text is there from the start, but no cell has been measured.
    expect(cells().map((c) => c.textContent)).toEqual([
      'https://x.test/a-long-address-1.png',
      'https://x.test/a-long-address-2.png',
    ]);
    expect(cells().filter((c) => c.querySelector('[tabindex="0"]'))).toEqual([]);
    const first = seen.find((s) => s.el.contains(cells()[0]!))!;
    act(() =>
      first.callback(
        [{ target: first.el, isIntersecting: true } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
    );
    expect(cells()[0]!.querySelector('[tabindex="0"]')).not.toBeNull();
    expect(cells()[1]!.querySelector('[tabindex="0"]')).toBeNull();
  });

  it('does not take a tab panel for the control around the text', async () => {
    textWidths();
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <div role="tabpanel" tabIndex={0}>
          <TruncatedText>a-very-long-address-1</TruncatedText>
          <TruncatedText>a-very-long-address-2</TruncatedText>
        </div>
      </TooltipProvider>,
    );
    // Focusing the panel opens nothing; each text is then a stop of its own.
    await user.tab();
    expect(screen.getByRole('tabpanel')).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('a-very-long-address-1');
  });

  it('lets the keyboard reach cut-off text, alone or inside a button', async () => {
    textWidths();
    const user = userEvent.setup();
    const ui = (name: string) => (
      <TooltipProvider>
        <TruncatedText>{name}</TruncatedText>
        <button type="button">
          <TruncatedText>{`${name} in a button`}</TruncatedText>
        </button>
      </TooltipProvider>
    );
    // 11 characters fit in 100 px.
    const { rerender } = render(ui('a-long-name'));
    const plain = screen.getByText('a-long-name');
    // Fits: no extra tab stop.
    expect(plain).not.toHaveAttribute('tabindex');
    // A change of text measures again: 13 characters don't fit.
    rerender(ui('a-longer-name'));
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(plain).toHaveAttribute('tabindex', '0');
    await user.tab();
    expect(plain).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('a-longer-name');
    // Text inside a control never becomes a tab stop of its own; the control's focus opens it.
    const inButton = screen.getByRole('button').firstElementChild!;
    expect(inButton).not.toHaveAttribute('tabindex');
    await user.tab();
    expect(screen.getByRole('button')).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('a-longer-name in a button');
  });

  it('gives a table cell with plain text the same tooltip when it is cut off', async () => {
    textWidths();
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <table>
          <tbody>
            <tr>
              <Td>2 pages · 143 assets · 1 failed</Td>
              <Td>9 KB</Td>
            </tr>
          </tbody>
        </table>
      </TooltipProvider>,
    );
    await user.hover(screen.getByText('2 pages · 143 assets · 1 failed'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('2 pages · 143 assets · 1 failed');
    // The short cell has no trigger inside it.
    expect(screen.getByText('9 KB').querySelector('span')).toBeNull();
  });

  it('gives a path its tooltip when the box is narrower than the shortened path', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <PathText path="/home/me/sites" max={48} />
      </TooltipProvider>,
    );
    const text = screen.getByText('/home/me/sites');
    sized(text, 300, 80);
    await user.hover(text);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('/home/me/sites');
  });
});
