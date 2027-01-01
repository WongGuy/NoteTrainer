# Turtlepick

## Deploys

Pushing `app/**` changes to `main` deploys to production by itself (GitHub Actions, `.github/workflows/ci.yml`): tests, then database migrations and the Cloudflare deploy. If the tests fail, nothing deploys. Never suggest `npm run deploy` after a push.

## UI writing style

Drawn from the user's answers on the first review sheet, where they deleted or cut down most of the text Claude had written. The default is less text: when unsure, leave it out.

- **No explaining.** Don't add intro paragraphs, how-it-works notes, hints before a button, or notes on how a stat is calculated ("last 30 per note" is the most detail wanted). If the user needs to know something, the UI should make it obvious.
- **No tooltip that repeats or explains a visible label.** Use one only when there's nothing visible to read (an icon button, a shortened value) or to say why a control can't be used right now ("Fretboard box is locked until session is ended").
- **No filler.** No placeholder text in empty areas ("Detected notes appear here"), no headings or summaries that repeat what's on screen, no legends when the hover tip already labels the lines.
- **Labels, not sentences.** Short fragments are fine: "Audio not set up.", "Sign in to save stats", "Pick note or ⎵ to continue", "100% = same speed on all notes". Drop articles and lead-ins.
- **Symbols and units over words:** ⎵ for Space, `<30 tries`, `Time (min)` with choices `1 / 3 / 5 / Endless`, `{C#/Db} (4)`.
- **No key hints on buttons** ("Resume", not "Resume [Space]"). For a main action, the ways to trigger it go in one small line under the button's label ("Start", then "Click, ⎵, or C E G C").
- **Errors say what's wrong in one line,** not the steps to fix it ("Box contains no notes that match your settings."). When the fix is going somewhere, make it a button ("Configure Audio"), not a sentence.
- **One message per situation:** the same problem in two states gets the same text, stored once.
- **Prefer a better control to more words:** switches for on/off, one segmented bar for a set of choices, a button that does the thing.
- **Screen-reader text is short too** ("detected note", "Session length in minutes").
- **Words the user chose:** "session" (not "round"), "Delete" (not "Erase"), "accidentals" (not "black keys"), "input device". Several of their own button and switch labels use Title Case ("Configure Audio", "Start Audio", "Note Names", "Auto-Paused"): follow that for new action labels.

## UI text: mark everything you write

Every piece of user-facing text that Claude writes must be marked, so the user can later pull a list of AI-written text and rewrite it by hand. "User-facing" means anything a person can see or hear: visible labels and copy, button text, headings, tooltips (`title`, `data-tip`), placeholders, `aria-label` and other screen-reader text, error messages (including ones the worker or the helper send to the page), canvas text, and the helper's console output.

How to mark it:

- **TypeScript and Svelte** (`app/web`, `app/worker`, `app/shared`): wrap the string in `ai()` from `app/shared/ai.ts`. It returns the text unchanged.
  - Markup text: `<p>{ai('Choose an input first.')}</p>`
  - Attributes: `title={ai('Locked during the round')}`
  - Strings with values: `` ai(`No helper answered on port ${port}.`) ``
  - Lookup tables: wrap each value, `{ speed: ai('Speed'), accuracy: ai('Accuracy') }`
- **Rust** (`app/crates`): put `// ai-text` at the end of the line holding the string (on the line above for a multi-line string).
- **Static HTML** (`app/web/index.html`): put `<!-- ai-text -->` right before the element.

Rules:

- Mark a string when you add it, and when you change the wording of an existing one (even one the user wrote).
- Never remove a marker yourself, except when applying text the user wrote or approved (for example from a review sheet). Unmarked text means a human wrote or approved it.
- Music notation (note names, interval names like `b3`, chord symbols like `maj7`), numbers, units on their own (`Hz`, `dB`) and symbols like ✓ ✗ ♯ ♭ need no marker.
- The first review sheet, "NoteTrainer UI text review" (https://claude.ai/artifact/GxMDhm5Ar4xDPm5kQkWAxm), listed all text from before this rule (December 2026). Its answered rows were applied; every string it listed that was not yet answered was then marked like any other, so a search for the markers finds all text still to review.

### Chord shapes

A chord shape that Claude writes itself, instead of copying it from the book (`app/shared/chordShapes.ts`), is wrapped in `aiShape()` from `app/shared/ai.ts`, one per shape and each on a line of its own. Mark it again when changing its frets, intervals or fingers. Remove the marker only when the user approves that shape. The user accepts or removes them in the Shapes view of `npm run review`, which edits the file itself. Find the ones still to check:

```
rg -n "aiShape\(" app/shared/chordShapes.ts
```

### The review tool

`npm run review` (in `app/`) is where the user accepts, removes or rewrites `ai()` texts; see `app/README.md`. It applies accepts and rewrites itself. Removals are left for Claude: they are the `remove` entries in `app/tools/ai-review/decisions.json`, and the user pastes them as a list (file:line and text). Remove each text and anything that only existed to show it. When adding an app state with new `ai()` text, add a scene for it in `app/tools/ai-review/preview/scenes.ts`.

When asked to review texts (wording, facts, spelling), put what you find in `app/tools/ai-review/concerns.json` so the user can go through it there: a list of `{ file, text, problem, suggestion }`, with `text` exactly as the tool shows it (values as `{names}`) and `suggestion` using the same names. A text that no longer matches the source is silently left out, so check that every entry appears under Concerns in the tool. When you remove a text that has a concern, delete its entry.

### Making a review sheet

When the user asks for a new sheet of AI-written text, search for the markers:

```
rg -n "ai\(" app/web app/worker app/shared -g "!app/shared/ai.ts"
rg -n "ai-text" app/crates app/web/index.html
```

Build a Sheet with the columns **Page**, **Where it shows**, **Current text**, **Keep** (checkbox), **Delete** (checkbox), **Rewrite**, **Notes**, **Source** (file:line), one row per string, with values shown as `{placeholders}`. When applying the user's answers: Keep → remove the marker; Delete → remove the text (and anything that only existed to show it); Rewrite → use their text exactly, unmarked; follow Notes where given and ask if a note is unclear.
