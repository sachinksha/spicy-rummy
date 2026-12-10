// Is a set of groups a valid declaration? Rulebook: R15 (one meld per card),
// R21 (13 cards in melds), R22 (standard: two sequences, one pure), R23 (one pure sequence).

import type { Card } from './cards.ts';
import { classifyGroup, countsAsPure, isSequence, type GroupKind, type MeldContext } from './melds.ts';
import type { HouseRules } from './rules.ts';

export type DeclarationCheck =
  | { readonly valid: true; readonly kinds: readonly GroupKind[] }
  | { readonly valid: false; readonly kinds: readonly GroupKind[]; readonly rule: string; readonly reason: string };

/**
 * Checks groups that already cover exactly the 13 cards in question (the caller checks
 * coverage, R15/R21). Shared by the declare action, the P2 indicator and bots.
 */
export function checkDeclaration(groups: readonly (readonly Card[])[], ctx: MeldContext, rules: Pick<HouseRules, 'onePureSequence'>): DeclarationCheck {
  const kinds = groups.map((g) => classifyGroup(g, ctx));
  const invalid = (rule: string, reason: string): DeclarationCheck => ({ valid: false, kinds, rule, reason });

  if (kinds.includes('invalid')) return invalid('R21', 'Every group must be a valid meld');
  const pure = kinds.filter(countsAsPure).length;
  const sequences = kinds.filter(isSequence).length;

  if (pure === 0) return invalid(rules.onePureSequence ? 'R23' : 'R22', 'A declaration needs a pure sequence (a London counts)');
  if (!rules.onePureSequence && sequences < 2) return invalid('R22', 'A declaration needs at least two sequences');
  return { valid: true, kinds };
}
