import { describe, expect, it, vi } from 'vitest';

const electron = vi.hoisted(() => ({
  setApplicationMenu: vi.fn(),
  buildFromTemplate: vi.fn((t: unknown) => ({ template: t })),
}));
vi.mock('electron', () => ({
  app: { getName: () => 'Scrapper' },
  Menu: {
    setApplicationMenu: electron.setApplicationMenu,
    buildFromTemplate: electron.buildFromTemplate,
  },
}));

const { handleAppKeys, installAppMenu, keyAction, macMenu } = await import('../../src/main/menu');
const { applyLanguage } = await import('../../src/main/i18n');

const key = (
  key: string,
  mods: Partial<Record<'control' | 'meta' | 'shift' | 'alt', boolean>>,
) => ({
  type: 'keyDown',
  key,
  control: false,
  meta: false,
  shift: false,
  alt: false,
  ...mods,
});

describe('application menu', () => {
  it('has no menu bar on Windows and Linux', () => {
    installAppMenu('win32');
    installAppMenu('linux');
    expect(electron.setApplicationMenu.mock.calls).toEqual([[null], [null]]);
  });

  it('keeps the app, Edit and Window menus on macOS (Cmd+C/V in fields)', () => {
    installAppMenu('darwin');
    expect(electron.setApplicationMenu).toHaveBeenLastCalledWith({ template: macMenu() });
    expect(macMenu().map((m) => m.role)).toEqual(['appMenu', 'editMenu', 'windowMenu']);
  });

  it('labels the menu in the app language, not the OS one', async () => {
    expect(macMenu()[1]!.label).toBe('Edit');
    await applyLanguage('de', ['en-US']);
    expect(macMenu()[1]!.label).not.toBe('Edit');
    await applyLanguage('en', ['en-US']);
  });
});

describe('keyAction', () => {
  it('zooms with Ctrl on Windows and Cmd on macOS', () => {
    expect(keyAction(key('=', { control: true }), 'win32', false)).toBe('zoomIn');
    expect(keyAction(key('+', { control: true, shift: true }), 'linux', false)).toBe('zoomIn');
    expect(keyAction(key('-', { control: true }), 'win32', false)).toBe('zoomOut');
    expect(keyAction(key('0', { control: true }), 'win32', false)).toBe('zoomReset');
    expect(keyAction(key('=', { meta: true }), 'darwin', false)).toBe('zoomIn');
    expect(keyAction(key('=', { control: true }), 'darwin', false)).toBeNull();
  });

  it('ignores other keys, key-ups and Alt combinations', () => {
    expect(keyAction(key('=', {}), 'win32', false)).toBeNull();
    expect(keyAction(key('1', { control: true }), 'win32', false)).toBeNull();
    expect(keyAction(key('=', { control: true, alt: true }), 'win32', false)).toBeNull();
    expect(keyAction({ ...key('=', { control: true }), type: 'keyUp' }, 'win32', false)).toBeNull();
  });

  it('opens the developer tools only in development builds', () => {
    expect(keyAction(key('F12', {}), 'win32', true)).toBe('devTools');
    expect(keyAction(key('I', { control: true, shift: true }), 'win32', true)).toBe('devTools');
    expect(keyAction(key('F12', {}), 'win32', false)).toBeNull();
    expect(keyAction(key('I', { control: true, shift: true }), 'win32', false)).toBeNull();
  });
});

describe('handleAppKeys', () => {
  function fakeContents(level = 0) {
    let listener: (e: { preventDefault: () => void }, input: ReturnType<typeof key>) => void = () =>
      undefined;
    const wc = {
      level,
      devTools: 0,
      on: (_: string, l: typeof listener) => (listener = l),
      getZoomLevel: () => wc.level,
      setZoomLevel: (l: number) => (wc.level = l),
      toggleDevTools: () => wc.devTools++,
    };
    const press = (input: ReturnType<typeof key>) => {
      const e = { preventDefault: vi.fn() };
      listener(e, input);
      return e.preventDefault.mock.calls.length > 0;
    };
    return { wc, press };
  }

  it('steps the zoom by half a level between -3 and 3, and resets it', () => {
    const { wc, press } = fakeContents(2.5);
    handleAppKeys(wc as never, 'win32', false);
    expect(press(key('=', { control: true }))).toBe(true);
    expect(wc.level).toBe(3);
    press(key('=', { control: true }));
    expect(wc.level).toBe(3);
    press(key('0', { control: true }));
    expect(wc.level).toBe(0);
    for (let i = 0; i < 8; i++) press(key('-', { control: true }));
    expect(wc.level).toBe(-3);
    expect(press(key('a', { control: true }))).toBe(false);
  });

  it('toggles the developer tools in development', () => {
    const { wc, press } = fakeContents();
    handleAppKeys(wc as never, 'win32', true);
    press(key('F12', {}));
    expect(wc.devTools).toBe(1);
  });
});
