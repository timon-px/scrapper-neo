/**
 * @scrapper/engine — UI-free capture and uniqueize engine.
 * MUST NOT import from `electron` or `react` (ARCH-2).
 */
export const ENGINE_NAME = 'scrapper-engine';

export * from './errors';
export * from './url/normalize';
export * from './url/resolve';
export * from './fs/names';
export * from './fs/atomic';
export * from './net/types';
export * from './net/retry';
export * from './net/limits';
export * from './net/proxy';
export * from './net/client';
export * from './html/charset';
export * from './html/parse';
export * from './html/serialize';
export * from './html/srcset';
export * from './html/filters';
export * from './html/selector';
export * from './html/discover';
export * from './html/rewrite';
export * from './html/post';
export * from './html/computed';
export * from './css/parse';
export * from './css/discover';
export * from './css/rewrite';
export * from './css/loader';
export * from './assets/classify';
export * from './assets/registry';
export * from './assets/download';
export * from './filters/defaults';
export * from './scrape/progress';
export * from './scrape/pipeline';
export * from './scrape/retry';
export * from './uniqueize/rng';
export * from './uniqueize/constants';
export * from './uniqueize/homoglyphs';
export * from './uniqueize/php';
export * from './uniqueize/transforms/color';
export * from './uniqueize/tokens';
export * from './uniqueize/rules';
export * from './uniqueize/modifier';
export * from './uniqueize/paths';
export * from './uniqueize/site';
export * from './uniqueize/archive';
export * from './uniqueize/validate';
export * from './uniqueize/pipeline';
export * from './integrations/diagnostics';
// The main process previews uniqueized archives: read safely, written to a temporary folder.
export { readZip, writeFolder } from './uniqueize/archive';
