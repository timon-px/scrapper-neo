import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CaptureNotice, CaptureState, JobDTO } from '@scrapper/contracts';
import {
  BaseWindow,
  dialog,
  nativeTheme,
  screen,
  session as electronSession,
  WebContentsView,
  type Input,
  type Session,
  type WebContents,
} from 'electron';
import { hardenAppWebContents, isCaptureToolbarUrl, rendererDevUrl } from '../security';
import { CaptureSession } from './session';
import { fromMain } from '../paths';
import { currentLanguage, languageInfo, onLanguageChanged, t } from '../i18n';

/** Tags the capture window's log lines. */
export const CAPTURE_WINDOW_MARKER = 'scrapper.capture-window';

export const TOOLBAR_HEIGHT = 48;
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 860;
const THUMB_WIDTH = 320;
const THUMB_QUALITY = 70;
const MAX_PROXY_AUTH_ATTEMPTS = 3;
const ERR_ABORTED = -3;

export interface CaptureProxy {
  protocol: 'http' | 'https' | 'socks5';
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export interface CaptureWindowOptions {
  job: JobDTO;
  computedStyles: boolean;
  maxDocumentBytes: number;
  userAgent: string;
  proxy: CaptureProxy | null;
  /** `<userData>/tmp/<jobId>`. */
  tmpDir: string;
  /** Capture state for the app windows (the toolbar gets it directly). */
  onState: (state: CaptureState) => void;
  /** Native fallback answers when the toolbar cannot show the close dialog. */
  finish: () => Promise<void>;
  discard: () => void;
  /** The window is gone (closed by the controller or by the app quitting). */
  onClosed: () => void;
  log: { warn(message: string, e?: unknown): void };
}

export interface CaptureWindowHandle {
  readonly session: CaptureSession;
  readonly toolbarId: number;
  focus(): void;
  /** Closes without asking (finish, discard, quit). */
  destroy(): void;
  navigate(url: string): void;
  back(): void;
  forward(): void;
  reload(): void;
  stop(): void;
  setOverlay(open: boolean): void;
  /** Ctrl/Cmd+B in either view. */
  onSnapshotShortcut(handler: () => void): void;
}

/** Chromium proxy rules for the capture partition; loopback is proxied too, like NET. */
export function proxyConfig(proxy: CaptureProxy | null): Electron.ProxyConfig {
  if (!proxy) return { mode: 'direct' };
  return {
    mode: 'fixed_servers',
    proxyRules: `${proxy.protocol}://${proxy.host}:${proxy.port}`,
    proxyBypassRules: '<-loopback>',
  };
}

function isSnapshotShortcut(input: Input): boolean {
  if (input.type !== 'keyDown' || input.key.toLowerCase() !== 'b') return false;
  const mod = process.platform === 'darwin' ? input.meta : input.control;
  return mod && !input.alt && !input.shift;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** The minimal built-in error page shown in the page view when navigation fails (CAP UI §6). */
export function errorPage(url: string, description: string, dark: boolean): string {
  const retry = /^https?:\/\//i.test(url)
    ? `<a href="${escapeHtml(url)}">${escapeHtml(t('captureWindow.errorPage.retry'))}</a>`
    : '';
  const language = currentLanguage();
  const [bg, fg, muted, accent] = dark
    ? ['#0C0C10', '#EDEDF2', '#9A9AA8', '#8B8BFF']
    : ['#F7F7F9', '#16161D', '#5E5E6E', '#4F46E5'];
  const html = `<!doctype html><html lang="${language}" dir="${languageInfo(language).dir}"><head><meta charset="utf-8"><title>${escapeHtml(t('captureWindow.errorPage.title'))}</title>
<style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:${bg};color:${fg};font:14px/1.5 system-ui,sans-serif}
main{max-width:520px;padding:24px}h1{font-size:18px;margin:0 0 8px}p{margin:0 0 4px;color:${muted};word-break:break-all}
code{font-family:ui-monospace,monospace}a{display:inline-block;margin-top:16px;color:${accent};font-weight:600}</style></head>
<body><main><h1>${escapeHtml(t('captureWindow.errorPage.heading'))}</h1><p><code>${escapeHtml(url)}</code></p><p>${escapeHtml(description)}</p>${retry}</main></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function toolbarEntry(): { url?: string; file?: string } {
  const devUrl = rendererDevUrl();
  return devUrl
    ? { url: `${devUrl}/capture/index.html` }
    : { file: fromMain('../renderer/capture/index.html') };
}

async function prepareSession(ses: Session, opts: CaptureWindowOptions): Promise<void> {
  // Security model §4: deny every permission, cancel downloads.
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (event) => event.preventDefault());
  if (opts.userAgent) ses.setUserAgent(opts.userAgent);
  await ses.setProxy(proxyConfig(opts.proxy));
}

/** ARCH-4 / CAP-1: the capture window with a toolbar view and a page view. */
export async function createCaptureWindow(
  opts: CaptureWindowOptions,
): Promise<CaptureWindowHandle> {
  const { job } = opts;
  const ses = electronSession.fromPartition(`capture:${job.id}`); // no `persist:`: in memory
  await prepareSession(ses, opts);

  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const small = area.width < DEFAULT_WIDTH || area.height < DEFAULT_HEIGHT;
  const win = new BaseWindow({
    width: Math.min(DEFAULT_WIDTH, area.width),
    height: Math.min(DEFAULT_HEIGHT, area.height),
    minWidth: 640,
    minHeight: 420,
    title: t('captureWindow.title', { title: job.title }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0C0C10' : '#F7F7F9',
    show: false,
  });

  const toolbar = new WebContentsView({
    webPreferences: {
      preload: fromMain('../preload/capture.cjs'),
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
  // The toolbar is transparent outside its bar, so its overlay mode can show popovers over the page.
  toolbar.setBackgroundColor('#00000000');
  win.contentView.addChildView(page);
  win.contentView.addChildView(toolbar);

  const tb: WebContents = toolbar.webContents;
  const wc: WebContents = page.webContents;
  if (opts.userAgent) wc.setUserAgent(opts.userAgent);

  let overlay = false;
  let toolbarReady = false;
  let closing = false;
  let shortcut: () => void = () => undefined;

  const layout = () => {
    const { width, height } = win.getContentBounds();
    page.setBounds({
      x: 0,
      y: TOOLBAR_HEIGHT,
      width,
      height: Math.max(0, height - TOOLBAR_HEIGHT),
    });
    toolbar.setBounds({ x: 0, y: 0, width, height: overlay ? height : TOOLBAR_HEIGHT });
  };
  layout();
  win.on('resize', layout);

  const sendToolbar = (type: string, payload: unknown) => {
    if (!tb.isDestroyed()) tb.send('event', { type, payload });
  };

  const capture = new CaptureSession({
    jobId: job.id,
    computedStyles: opts.computedStyles,
    maxDocumentBytes: opts.maxDocumentBytes,
    page: {
      url: () => wc.getURL(),
      title: () => wc.getTitle(),
      canGoBack: () => wc.navigationHistory.canGoBack(),
      canGoForward: () => wc.navigationHistory.canGoForward(),
      run: (script) => wc.executeJavaScript(script, true),
      thumbnail: async () => {
        const image = await wc.capturePage();
        if (image.isEmpty()) return '';
        const thumb = image.resize({ width: THUMB_WIDTH, quality: 'good' });
        return `data:image/jpeg;base64,${thumb.toJPEG(THUMB_QUALITY).toString('base64')}`;
      },
    },
    onState: (state) => {
      sendToolbar('capture.state', state);
      opts.onState(state);
    },
    onNotice: (notice: CaptureNotice) => sendToolbar('capture.notice', notice),
    persist: async (seq, snapshot) => {
      await mkdir(opts.tmpDir, { recursive: true });
      await writeFile(join(opts.tmpDir, `snapshot-${seq}.json`), JSON.stringify(snapshot));
    },
    unpersist: (seq) => rm(join(opts.tmpDir, `snapshot-${seq}.json`), { force: true }),
    onError: (message, e) => opts.log.warn(`[${CAPTURE_WINDOW_MARKER} ${job.id}] ${message}`, e),
  });

  // ── page view (remote site) ──────────────────────────────────────────────
  wc.setWindowOpenHandler(({ url }) => {
    // CAP-1: window.open / target=_blank load in the same view.
    if (/^https?:\/\//i.test(url)) void wc.loadURL(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (!/^https?:\/\//i.test(url)) event.preventDefault();
  });
  wc.on('did-start-loading', () => capture.loadingChanged(true));
  wc.on('did-stop-loading', () => capture.loadingChanged(false));
  wc.on('did-navigate', (_e, url) => {
    if (!url.startsWith('data:')) capture.navigated();
  });
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (isMainFrame && !url.startsWith('data:')) capture.navigated();
  });
  wc.on('page-title-updated', () => capture.changed());
  wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === ERR_ABORTED || url.startsWith('data:')) return;
    capture.loadFailed(url);
    void wc.loadURL(errorPage(url, description, nativeTheme.shouldUseDarkColors));
  });
  let authAttempts = 0;
  wc.on('login', (event, _details, authInfo, callback) => {
    if (!authInfo.isProxy || !opts.proxy?.username) return; // site auth: cancelled by default
    event.preventDefault();
    if (++authAttempts > MAX_PROXY_AUTH_ATTEMPTS) return callback();
    callback(opts.proxy.username, opts.proxy.password ?? '');
  });

  const onInput = (event: Electron.Event, input: Input) => {
    if (!isSnapshotShortcut(input)) return;
    event.preventDefault();
    shortcut();
  };
  wc.on('before-input-event', onInput);
  tb.on('before-input-event', onInput);

  // ── toolbar view (local bundle) ──────────────────────────────────────────
  hardenAppWebContents(tb, isCaptureToolbarUrl);
  tb.on('did-finish-load', () => {
    toolbarReady = true;
  });
  tb.on('render-process-gone', () => {
    toolbarReady = false;
  });

  // ── close flow (CAP-8) ───────────────────────────────────────────────────
  const askNatively = async () => {
    const n = capture.count;
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message:
        n > 0 ? t('captureWindow.close.process', { count: n }) : t('captureWindow.close.none'),
      detail: n > 0 ? undefined : t('captureWindow.close.noneDetail'),
      buttons: [
        n > 0 ? t('captureWindow.close.processButton') : t('captureWindow.close.captureAndProcess'),
        t('captureWindow.close.discard'),
        t('captureWindow.close.keepBrowsing'),
      ],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (response === 0) await opts.finish().catch(() => undefined);
    else if (response === 1) opts.discard();
  };
  win.on('close', (event) => {
    if (closing) return;
    event.preventDefault();
    if (toolbarReady && !tb.isDestroyed()) {
      sendToolbar('capture.closeRequested', { jobId: job.id, snapshots: capture.count });
    } else {
      void askNatively();
    }
  });
  win.on('closed', () => {
    closing = true;
    if (!tb.isDestroyed()) tb.close();
    if (!wc.isDestroyed()) wc.close();
    void ses.clearStorageData().catch(() => undefined);
    void ses.clearCache().catch(() => undefined);
    opts.onClosed();
  });

  const entry = toolbarEntry();
  const query = { lang: currentLanguage() };
  void (entry.url
    ? tb.loadURL(`${entry.url}?${new URLSearchParams(query)}`)
    : tb.loadFile(entry.file!, { query }));
  const stopLanguage = onLanguageChanged((language) => {
    sendToolbar('app.languageChanged', { language });
    if (!win.isDestroyed()) win.setTitle(t('captureWindow.title', { title: job.title }));
  });
  win.on('closed', stopLanguage);
  // CAP-2: the initial URL is the job URL, fragment included.
  void wc.loadURL((job.input as { url: string }).url).catch(() => undefined);

  if (small) win.maximize();
  win.show();
  wc.focus();

  return {
    session: capture,
    toolbarId: tb.id,
    focus: () => {
      if (win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    },
    destroy: () => {
      if (win.isDestroyed()) return;
      closing = true;
      win.close();
    },
    navigate: (url) => void wc.loadURL(url).catch(() => undefined),
    back: () => wc.navigationHistory.goBack(),
    forward: () => wc.navigationHistory.goForward(),
    reload: () => wc.reload(),
    stop: () => wc.stop(),
    setOverlay: (open) => {
      overlay = open;
      layout();
    },
    onSnapshotShortcut: (handler) => {
      shortcut = handler;
    },
  };
}
