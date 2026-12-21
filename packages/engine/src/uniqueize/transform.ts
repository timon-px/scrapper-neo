import type { TransformFlags } from '@scrapper/contracts';
import type { CheerioAPI } from 'cheerio';
import type { AnyNode, Element, Text } from 'domhandler';
import { ALPHABET, FILLER_LENGTH, R_LENGTH } from './constants';
import { swapHomoglyphs } from './homoglyphs';
import type { Rng } from './rng';
import { applyElementTransforms } from './transforms/element';
import type { TransformContext } from './transforms/types';

export interface DocumentTransformOptions {
  flags: TransformFlags;
  linkPlaceholder: string;
  rng: Rng;
  /** T11: rewrites the collected texts; absent when text rewrite is off. */
  rewrite?: (texts: string[]) => Promise<{ texts: string[]; warning?: string }>;
  /** Called after the traversal and after the text rewrite (UNQ-RUN-2 fractions). */
  onPhase?: (phase: 'traversed' | 'rewritten') => void;
}

export interface DocumentTransformResult {
  R: string;
  warnings: string[];
}

function isElement(node: AnyNode): node is Element {
  return node.type === 'tag' || node.type === 'script' || node.type === 'style';
}

/** Applies T1–T11 to a parsed document, in the normative order. */
export async function transformDocument(
  $: CheerioAPI,
  opts: DocumentTransformOptions,
): Promise<DocumentTransformResult> {
  const { flags, rng } = opts;
  const R = rng.digits(R_LENGTH);
  const ctx: TransformContext = { rng, R, flags, linkPlaceholder: opts.linkPlaceholder };
  const warnings: string[] = [];
  const textRewrite = flags.textRewrite && opts.rewrite !== undefined;
  const texts: Text[] = [];

  const walk = (node: AnyNode, inRawText: boolean) => {
    if (isElement(node)) {
      applyElementTransforms(node, ctx);
      const raw = inRawText || node.name === 'script' || node.name === 'style';
      for (const child of [...node.children]) walk(child, raw);
      return;
    }
    if (node.type === 'text' && !inRawText) texts.push(node as Text);
    const children = (node as { children?: AnyNode[] }).children;
    if (children) for (const child of [...children]) walk(child, inRawText);
  };
  for (const node of [...$.root()[0]!.children]) walk(node, false);
  opts.onPhase?.('traversed');

  if (textRewrite) {
    const candidates = texts.filter((t) => t.data.trim() !== '');
    const res = await opts.rewrite!(candidates.map((t) => t.data));
    if (res.warning) warnings.push(res.warning);
    candidates.forEach((t, i) => {
      const v = res.texts[i];
      if (typeof v === 'string') t.data = v;
    });
  }
  opts.onPhase?.('rewritten');

  if (flags.homoglyphs) for (const t of texts) t.data = swapHomoglyphs(t.data);

  const body = $('body').first();
  if (flags.hiddenDivs) {
    const count = rng.int(1, 5);
    for (let i = 0; i < count; i++) {
      const div = $('<div style="display: none;"></div>');
      div.text(rng.chars(FILLER_LENGTH, ALPHABET));
      body.append(div);
    }
  }
  if (flags.consoleMarker) {
    body.append(`<script>console.log('msg: ${rng.digits(R_LENGTH)}');</script>`);
  }
  return { R, warnings };
}
