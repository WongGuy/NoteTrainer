/**
 * Marks user-facing text that Claude wrote and a human has not approved yet.
 * It returns the text unchanged; it exists so AI-written strings can be found
 * with a search for `ai(` (see the "UI text" rule in CLAUDE.md). When the text
 * is rewritten or approved, drop the wrapper.
 */
export const ai = <T extends string>(text: T): T => text;
