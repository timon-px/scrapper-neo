// The engine's network diagnostics (proxy and text-rewrite tests) pull in the HTTP client; the
// IPC handlers import this module on first use so the main process starts without it.
export { lookupProxyGeo, TEXT_REWRITE_SAMPLES, testProxy, testTextRewrite } from '@scrapper/engine';
