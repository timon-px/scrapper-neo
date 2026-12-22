import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: {}, BrowserWindow: class {}, nativeTheme: {}, screen: {} }));

const { titleBarOptions, TITLEBAR_HEIGHT } = await import('../../src/main/windows');

describe('titleBarOptions', () => {
  it('draws native controls over the title strip in the frame colours on Windows and Linux', () => {
    for (const platform of ['win32', 'linux'] as const) {
      expect(titleBarOptions(platform, false)).toEqual({
        titleBarStyle: 'hidden',
        titleBarOverlay: { color: '#F1F1F4', symbolColor: '#16161D', height: TITLEBAR_HEIGHT },
      });
      expect(titleBarOptions(platform, true)).toEqual({
        titleBarStyle: 'hidden',
        titleBarOverlay: { color: '#1B1B23', symbolColor: '#EDEDF2', height: TITLEBAR_HEIGHT },
      });
    }
  });

  it('keeps inset traffic lights on macOS', () => {
    expect(titleBarOptions('darwin', true)).toEqual({
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 13 },
    });
  });
});
