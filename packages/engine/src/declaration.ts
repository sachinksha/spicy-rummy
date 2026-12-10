// Is a set of groups a valid declaration? Rulebook: R15 (one meld per card),
// R21 (13 cards in melds), R22 (at least two sequences, at least one pure; a London counts as pure).

import type { Card } from './cards.ts';
import { classifyGroup, countsAsPure, isSequence, type GroupKind, type MeldContext } from './melds.ts';

export type DeclarationCheck =
  | { readonly valid: true; readonly kinds: readonly GroupKind[] }
  | { readonly valid: false; readonly kinds: readonly GroupKind[]; readonly rule: string; readonly reason: string };

/**
 * Checks groups that already cover exactly the 13 cards in question (the caller checks
 * coverage, R15/R21). Shared by the declare action, the P2 indicator and bots.
 */
export function checkDeclaration(groups: readonly (readonly Card[])[], ctx: MeldContext): DeclarationCheck {
  const kinds = groups.map((g) => classifyGroup(g, ctx));
  const invalid = (rule: string, reason: string): DeclarationCheck => ({ valid: false, kinds, rule, reason });

  if (kinds.includes('invalid')) return invalid('R21', 'Every group must be a valid meld');
  if (!kinds.some(countsAsPure)) return invalid('R22', 'A declaration needs a pure sequence (a London counts)');
  if (kinds.filter(isSequence).length < 2) return invalid('R22', 'A declaration needs at least two sequences');
  return { valid: true, kinds };
}
