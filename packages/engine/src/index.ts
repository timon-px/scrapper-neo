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
