// Hand arrangement used by bots and by the UI's Auto-arrange and hints (P3).
// Backed by the exact solver; the names stay stable for callers.

export { bestArrangement as arrangeHand, solveDeclaration as findDeclaration, type Solution as Arrangement } from './solver.ts';
