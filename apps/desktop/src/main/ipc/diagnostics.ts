// The engine's network diagnostics (proxy test and exit lookup) pull in the HTTP client; the
// IPC handlers import this module on first use so the main process starts without it.
export { lookupProxyGeo, testProxy } from '@scrapper/engine';
