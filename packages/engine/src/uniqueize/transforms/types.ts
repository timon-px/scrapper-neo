import type { TransformFlags } from '@scrapper/contracts';
import type { Element } from 'domhandler';
import type { Rng } from '../rng';

export interface TransformContext {
  rng: Rng;
  /** Per-file 10-digit token reused by T1–T4. */
  R: string;
  flags: TransformFlags;
  linkPlaceholder: string;
}

export type ElementTransform = (el: Element, ctx: TransformContext) => void;
