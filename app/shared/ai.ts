/**
 * Marks user-facing text that Claude wrote and a human has not approved yet.
 * It returns the text unchanged; it exists so AI-written strings can be found
 * with a search for `ai(` (see the "UI text" rule in CLAUDE.md). When the text
 * is rewritten or approved, drop the wrapper.
 */
export const ai = <T extends string>(text: T): T => text;

/**
 * Marks a chord shape that Claude wrote and a human has not checked yet, as ai()
 * marks text: found with a search for `aiShape(`, and unwrapped once approved.
 * It puts a `*` in front, which the app shows on the shape.
 */
export const aiShape = (line: string): string => `* ${line}`;
