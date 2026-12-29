// The scene list brings some of the app's own code into the review page, with its
// ai() calls tagged for the preview (see tagCalls). Here they are plain text.
// Must be imported before anything that loads the scenes.

const plain = (text: string | TemplateStringsArray, ...values: unknown[]) =>
  typeof text === 'string' ? text : text.reduce((out, s, i) => out + String(values[i - 1]) + s);
(globalThis as unknown as { __ai: (id: string) => typeof plain }).__ai = () => plain;
