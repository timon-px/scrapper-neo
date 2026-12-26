import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PreviewState } from '@scrapper/contracts';
import {
  BaseWindow,
  nativeTheme,
  screen,
  session as electronSession,
  WebContentsView,
  type Session,
  type WebContents,
} from 'electron';
import { hardenAppWebContents, isPreviewToolbarUrl, rendererDevUrl } from '../security';
import { previewRequest } from './policy';
import { fromMain } from '../paths';
import { currentLanguage, onLanguageChanged, t } from '../i18n';

export const PREVIEW_TOOLBAR_HEIGHT = 40;
export const PREVIEW_PARTITION = 'preview'; // no `persist:`: in memory
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 860;

export interface PreviewPage {
  ordinal: number;
  /** The file shown; for a uniqueized copy, the copy until `resolve` finds its start page. */
  path: string;
  /** The name in the page list (the file name by default). */
  name?: string;
  /** What "Reveal" shows (the shown file by default). */
  reveal?: string;
  /**
   * Finds the file to show and the only folder it may load from (a uniqueized copy, unpacked
   * first when it is an archive). Without it the page loads from the job folder.
   */
  resolve?: () => Promise<{ path: string; dir: string }>;
}

export interface PreviewWindowOptions {
  jobId: string;
  title: string;
  /** The job folder: the only place file:// loads may come from. */
  jobDir: string;
  pages: PreviewPage[];
  ordinal: number;
  onClosed: () => void;
}

export interface PreviewWindowHandle {
  readonly toolbarId: number;
  state(): PreviewState;
  /** Rejects when the page can't be shown (the toolbar reports it). */
  show(ordinal: number): Promise<void>;
  revealPath(): string;
  focus(): void;
  setOverlay(open: boolean): void;
  destroy(): void;
}

function toolbarEntry(): { url?: string; file?: string } {
  const devUrl = rendererDevUrl();
  return devUrl
    ? { url: `${devUrl}/preview/index.html` }
    : { file: fromMain('../renderer/preview/index.html') };
}

/** Per-page-view listeners on the shared preview session's request hook. */
const blockedListeners = new Map<number, (url: string) => void>();
const allowedDirs = new Map<number, string>();
let prepared: Session | null = null;

/** Security model §4 for the preview partition: offline, no permissions, no downloads. */
function previewSession(): Session {
  if (prepared) return prepared;
  const ses = electronSession.fromPartition(PREVIEW_PARTITION);
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (event) => event.preventDefault());
  ses.webRequest.onBeforeRequest((details, callback) => {
    const id = details.webContentsId;
    const dir = id !== undefined ? allowedDirs.get(id) : undefined;
    const verdict = dir ? previewRequest(details.url, dir) : 'deny';
    if (verdict === 'remote' && id !== undefined) blockedListeners.get(id)?.(details.url);
    callback({ cancel: verdict !== 'allow' });
  });
  prepared = ses;
  return ses;
}

/** ARCH-5 / PRV: the offline preview window (40 px strip over the page). */
export function createPreviewWindow(opts: PreviewWindowOptions): PreviewWindowHandle {
  const ses = previewSession();
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const win = new BaseWindow({
    width: Math.min(DEFAULT_WIDTH, area.width),
    height: Math.min(DEFAULT_HEIGHT, area.height),
    minWidth: 560,
    minHeight: 360,
    title: t('previewWindow.title'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0C0C10' : '#F7F7F9',
    show: false,
  });
  const toolbar = new WebContentsView({
    webPreferences: {
      preload: fromMain('../preload/preview.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  const page = new WebContentsView({
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  toolbar.setBackgroundColor('#00000000');
  win.contentView.addChildView(page);
  win.contentView.addChildView(toolbar);
  const tb: WebContents = toolbar.webContents;
  const wc: WebContents = page.webContents;
  const pageId = wc.id;

  let overlay = false;
  let ordinal = opts.pages.some((p) => p.ordinal === opts.ordinal)
    ? opts.ordinal
    : opts.pages[0]!.ordinal;
  let blocked: string[] = [];
  /** The file each resolved page shows. */
  const resolved = new Map<number, string>();

  const current = () => opts.pages.find((p) => p.ordinal === ordinal)!;
  const shownPath = () => resolved.get(ordinal) ?? current().path;
  const state = (): PreviewState => ({
    jobId: opts.jobId,
    title: opts.title,
    pages: opts.pages.map((p) => ({ ordinal: p.ordinal, name: p.name ?? basename(p.path) })),
    ordinal,
    path: shownPath(),
    blocked: [...blocked],
  });
  const title = () =>
    t('previewWindow.titleWithPage', {
      title: opts.title,
      page: current().name ?? basename(current().path),
    });
  const publish = () => {
    if (!tb.isDestroyed()) tb.send('event', { type: 'preview.state', payload: state() });
    if (!win.isDestroyed()) {
      win.setTitle(title());
    }
  };

  allowedDirs.set(pageId, opts.jobDir);
  /** The folder the shown page may load from. */
  let pageDir = opts.jobDir;
  blockedListeners.set(pageId, (url) => {
    if (blocked.includes(url)) return;
    blocked.push(url);
    publish();
  });

  const layout = () => {
    const { width, height } = win.getContentBounds();
    page.setBounds({
      x: 0,
      y: PREVIEW_TOOLBAR_HEIGHT,
      width,
      height: Math.max(0, height - PREVIEW_TOOLBAR_HEIGHT),
    });
    toolbar.setBounds({ x: 0, y: 0, width, height: overlay ? height : PREVIEW_TOOLBAR_HEIGHT });
  };
  layout();
  win.on('resize', layout);

  // PRV-2: the page may not leave the output folder; new windows are denied.
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (event, url) => {
    if (previewRequest(url, pageDir) !== 'allow' || !url.startsWith('file:')) {
      event.preventDefault();
    }
  });
  wc.on('will-redirect', (event, url) => {
    if (previewRequest(url, pageDir) !== 'allow') event.preventDefault();
  });

  hardenAppWebContents(tb, isPreviewToolbarUrl);
  tb.on('did-finish-load', publish);

  const show = async (next: number) => {
    const page = opts.pages.find((p) => p.ordinal === next);
    if (!page) return;
    // A uniqueized copy may load only from itself (not from the copies next to it).
    const target = page.resolve ? await page.resolve() : { path: page.path, dir: opts.jobDir };
    if (wc.isDestroyed()) return;
    resolved.set(next, target.path);
    pageDir = target.dir;
    allowedDirs.set(pageId, target.dir);
    ordinal = next;
    blocked = [];
    publish();
    void wc.loadURL(pathToFileURL(target.path).href).catch(() => undefined);
  };

  win.on('closed', () => {
    blockedListeners.delete(pageId);
    allowedDirs.delete(pageId);
    if (!tb.isDestroyed()) tb.close();
    if (!wc.isDestroyed()) wc.close();
    opts.onClosed();
  });

  const entry = toolbarEntry();
  const query = { lang: currentLanguage() };
  void (entry.url
    ? tb.loadURL(`${entry.url}?${new URLSearchParams(query)}`)
    : tb.loadFile(entry.file!, { query }));
  const stopLanguage = onLanguageChanged((language) => {
    if (!tb.isDestroyed()) tb.send('event', { type: 'app.languageChanged', payload: { language } });
    if (!win.isDestroyed()) win.setTitle(title());
  });
  win.on('closed', stopLanguage);
  void show(ordinal).catch(() => undefined);
  win.show();

  return {
    toolbarId: tb.id,
    state,
    show,
    revealPath: () => current().reveal ?? shownPath(),
    focus: () => {
      if (win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    },
    setOverlay: (open) => {
      overlay = open;
      layout();
    },
    destroy: () => {
      if (!win.isDestroyed()) win.close();
    },
  };
}
