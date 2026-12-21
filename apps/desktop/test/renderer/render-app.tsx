import { createMemoryHistory } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import axe from 'axe-core';
import { expect } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { createAppRouter } from '../../src/renderer/app/router';
import { createQueryClient } from '../../src/renderer/lib/queries';
import { useUi } from '../../src/renderer/lib/store';
import { installFakeApi, type FakeApi } from './fake-api';

/** Renders the whole app at `path` against a fresh fake main process. */
export function renderApp(
  path = '/',
  opts: Parameters<typeof installFakeApi>[0] = {},
  prepare?: (api: FakeApi) => void,
) {
  const api = installFakeApi(opts);
  prepare?.(api);
  useUi.setState({
    paletteOpen: false,
    shortcutsOpen: false,
    narrowExpanded: false,
    progress: {},
    update: { status: 'idle' },
  });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  const utils = render(<App queryClient={createQueryClient()} router={router} />);
  return { api, router, ...utils };
}

/** axe in jsdom; colour contrast needs layout and is covered elsewhere. */
export async function expectAxeClean(container: Element = document.body) {
  const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(
    r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target).join(', ')})`),
  ).toEqual([]);
}
