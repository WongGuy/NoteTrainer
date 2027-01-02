# Turtlepick

Learn the guitar or bass fretboard by ear and by hand. The site shows a note
(or a root and an interval, or a song's chords); you pick it on the neck; it hears what you
played and times you. Your history syncs across computers.

**Instruments.** Guitar (6-string, standard tuning) and bass (4-string, E A D G).
New accounts play both; Account Settings turns either off. With both on, a
Guitar | Bass switch on each page picks the instrument in use, for the whole app:
each instrument has its own input, detection settings, drill choices and stats.
Instruments are data (`shared/instruments.ts`), and strings count from the
highest, so a 5-string bass can be added without renumbering.

Notes, intervals and chords are written and saved with #, b, m and maj, and shown with ♯, ♭, min and Maj:
every name goes on the page through `asShown()` in `shared/theory.ts`.

- **Web app** (Svelte + TypeScript) with the note detector written in Rust and
  compiled to WebAssembly, running in an AudioWorklet.
- **Server**: one Cloudflare Worker (static site + JSON API) with a D1 (SQLite)
  database.
- **Windows ASIO helper** (`nt-helper.exe`, optional): runs the same Rust
  detector natively on an ASIO input for the lowest latency, and sends note
  events to the page over a WebSocket on `127.0.0.1`. Audio never leaves your
  machine.

Chrome on desktop only, for now.

## Drills

**Fretboard** (the first tab). Drag a box over part of the neck (drag inside it to
move it, drag an edge or corner to resize it; arrow keys move it, Shift+arrows
resize it). Except for All (below), the box can never hold the same pitch twice, so every note you play
maps to one square: in standard tuning that means at most 4 frets across all six
strings, or 5 frets when the box leaves out the G-B pair (on bass, 5 frets across
all four strings). Then play one-minute rounds:

- The prompt shows a note name. Any octave of it inside the box counts; the
  octave you play tells the board which square you used. The same note outside
  the box counts as wrong.
- The first round's bag holds every note in the box 4 times, in random order
  with no note twice in a row (enharmonic spellings count as the same note, and
  the rule holds across bags). Each bag's whole order is planned when it is
  made, so it can never run into a corner. **Go again** keeps the bag's size
  but gives each note 1 to 8 copies, in proportion to its average time relative
  to the other notes, raised by its error rate (a note missed half the time
  counts double). Notes never tried count as weak. A note name with fewer than
  20 tries keeps at least the average number of copies per name, so every
  square fills in at about the same pace. No note may hold more than
  about half the bag, so a repeat-free order always exists (a box with a single
  note is the one exception).
- Each square shows its speed (notes per minute, from its average time) and
  accuracy over its last 30 tries, colored by speed or by accuracy (brighter =
  needs work). Squares with fewer than 20 tries are drawn faintly. Accuracy =
  tries with no wrong note before the right one.
  Paused tries are left out of the time.
- **All** is a box of 12 frets across every string, which slides along the neck.
  Every note is there once per string, so prompts scroll in on a tab staff, each on
  the string to play it on. The exact pitch counts, and a miss shows the fret. The
  box repeats pitches (no other box may), and the same pitch played on another
  string can't be told apart, so it counts.
  Its queue is a walk, not a bag (`shared/walk.ts`). With every note asked, each
  square's debt grows by its share of the notes, a quarter to twice the average by
  its speed and errors; being asked pays off one. The next square is drawn at
  random, favoring those with more debt and those that move the hand least: a hand
  covers four frets, and open strings are free. Two fretted notes in a row are at
  most four frets apart (fret 1 to 5), and each note further back allows only half a
  fret more, so it crosses the neck gradually. The walk also leans toward the frets of the square most in need of a turn, by its debt and its
  speed and errors, so weak squares seldom wait long. The last four pitches are left out.
  Times are compared with the usual time for the same size of hand shift, so a
  square isn't slow for being far from the last. Only answers in All count.
- After the round: answered, wrong notes, accuracy, median time, the slowest
  notes, and the change since the previous round.
- Stats → the heatmap, which on opening runs through the range from its first day
  or session to now. Under it, for the box shape chosen, speed only:
  - a line per box: the mean of its squares' averages over their last 30 tries in
    that box, after each session (each day for the longer ranges);
  - Overall: the mean of every box played so far, a box counting as 0 until its
    first session, so starting a new one never lowers the line. Shaded over the
    middle half of their squares. A dot per session (or day) shows its own average.

**Intervals**. Prompts scroll in on a tab staff, one line per string: a root (its
fret or its note, in a circle on its string), then the name of the interval to
play from it, on the string to play it on.

- The root is at one fret, at a random fret in a chosen range (within 1-12), on
  one note, or on any of several chosen notes.
  Every shape an interval can be asked as is listed in `shared/intervals.ts`;
  one that would land more than 4 frets from the root, or more than 3 when two
  strings away (some do across guitar's G-B pair), or off the neck is left out there.
- Green is what to play now: the root, then the interval. The root only leads in: nothing played
  before it counts as right or wrong, and the answer is timed from it.
- Each right note, root or interval, moves the staff on by one. It scrolls like
  the note queue on the other pages (`web/src/lib/lane.ts`): gentle slides that
  stop for a slow player, a steady scroll at a quick player's own speed.
- A miss shows the answer's fret. Across guitar's G-B pair, a dotted circle also shows
  the fret where the shape would land if those strings were a fourth apart like the rest.
- The exact pitch counts; the right note in another octave is wrong. The same
  pitch played on another string can't be told apart, so it counts.
- Learn is an endless session that shows each shape on a close-up of the neck, the
  answer always showing, instead of the tab staff. Its answers are
  saved as their own drill (`intervals-learn`), so they count in no stats and
  don't change what the bag favors.
- Bags work as on the Fretboard page, but hold interval shapes: 2 to 4 copies of
  each, weighted by its last 30 tries under each name. With no history every shape
  that fits the chosen roots comes up equally often, so an interval with more
  shapes comes up more. Intervals played as the same shape (4 and 11) share its
  copies, the weaker name getting more.
  The same shape comes up twice in a row (from another root) only when it is weak
  enough to hold more than half the bag, and the same interval as rarely as can be.
- Stats → every shape at its place around the root, colored like the fretboard's
  heatmap (last 30 tries per shape in the range; faint under 20). On opening, it
  runs through the range from its first day or session to now. Intervals played as
  the same shape (♯4 and ♭5, 2 and 9) count together, or with the Fretboard page's
  Split ♯ / ♭ on, each on its own part of the shape's square. A shape across guitar's G-B pair
  counts as the same one elsewhere.
  Under it, a line per shape: its speed over its last 30 tries, those from before the
  range too, after each session (each day for the longer ranges).

**Chords** (guitar). Chord shapes, played one note at a time or strummed
(`web/src/pages/Chords.svelte`). Each diagram has the intervals on the left; the
shape is worked out. An interval moves to its fret once played.
The next two chords wait beside it.

- The notes count in any order. One played again goes by; another octave or a note not
  in the chord is a mistake. A note heard well below the chord goes by: with strings left
  ringing, the detector can hear one there.
- A strum counts as every note still to come. With one note wrong it is a mistake; when
  the detector can't tell, it goes by. Its speed is only compared with other strums.
- After 2 mistakes, or 10 seconds without a right note, the shape shows, and the chord
  counts as missed. New ones start hidden too.
- The chords are on a tree (`shared/chordTree.ts`, drawn by
  `web/src/components/ChordTree.svelte`): 48 chords, in the lesson order of Jody Fisher's
  Complete Jazz Guitar Method, each grown from a simpler one, and every shape from the
  nearest one before it. Nothing is locked.
- With no chord picked, Start plays the **mix**: what is due, practice, and new shapes
  while there is room. New ones come in lesson order, two shapes of a chord at a time, with
  more of the earlier chords in between, so every chord is met before every shape of one
  (`MIX_SHAPES`). "Next" marks the chords of the next 6.
- With chords picked on the tree, Start plays only those, or with **Include other chords** they
  take every other turn with the mix. A lesson's name picks all its chords. Picks are kept on
  the computer until the day is over; what was played of them stays in the mix.
- A picked chord's shapes can be listed in groups (`GROUPS` in `shared/chordTree.ts`): the
  triads are, by inversion.
- A click on a shape's card switches it off or on. One switched off is never asked, but its
  history stays. A group's switch does all of its shapes.
- The shapes are in `shared/chordShapes.ts`, from the Jazz Guitar Chord Dictionary
  (jazzguitar.be): Basic (25), Shell (24), Extension (67) and Altered (33). Shell m7b5 is left
  out, being m7. A few fingerings that would cross were corrected. Triads and a few more
  chords are not from it. The book's inversions count on the Chart page only.
- By fret, the root is on its fret from the start, with its number. It is in the same column
  of 8 frets for every shape, so it says nothing of the rest. By note, nothing says
  where it is until the shape has to be shown.
- By note, the whole shape counts 12 frets up too, where the neck has room. The two don't mix:
  the first note only one of them has says which it is. Two notes that only the other has
  move it there, at one mistake.
- What is asked is spaced by FSRS (`shared/chordSrs.ts`, with `ts-fsrs`): 95% retention,
  at most 30 days. One card per shape, whatever the root. Its grade: Again when the shape was shown, Hard
  with a mistake or over twice the usual time per note, Easy when clean and under 0.6 of
  it, else Good. The usual time is the player's own, over the last 30 clean tries.
- The brake on new shapes: they come while fewer than 12 (`SRS.room`) are unsettled, meaning
  not yet recalled on a later day, or due. Picked chords only count their own, so they can be
  started however full the mix is. No more than 3 new or failed shapes wait to come back at once.
- Only answers are saved (`chord-shapes`). The schedule is replayed from them, so it can
  change without losing anything. A day starts at 4:00.
- Stats → every shape of a lesson, faint until it is met, outlined while it is being learned.

**Chart**. The chord tones of a song's changes, or whole chords
(`web/src/pages/ChartPage.svelte`), chord by chord at the player's own speed. The sheet is to this page what the neck is to
Fretboard: bars are picked on it, it lights the chord to play, and after a session
each chord has its time and misses under it.

- **Bars** asks one section, or any run of bars (Custom). Handles on the sheet stand
  at both ends of the bars asked; dragging one (or moving it with the arrow keys) makes them
  Custom, as does a drag across bars or a click on one.
- Charts are written in the page's editor (`web/src/components/ChartEditor.svelte`: pick
  a bar, then its chords' roots and qualities), or come from iReal Pro links
  (`shared/ireal.ts`): paste a link, or a forum post copied with its links. A playlist
  adds all its songs. Titles, composers, keys, chords and the playlist's name are kept;
  comments (which can hold lyrics) and chords in brackets are not. Charts stay on that
  computer.
- Charts can be picked from one playlist or from all. A song that comes in two playlists
  is kept once, in both, and deleting a playlist leaves the songs also in another.
  Starred charts are in one named Favorites, so they stay too. To name the playlist of
  charts pasted before names were kept, paste its link again.
- The key is a button that moves the chart to another key: the sheet, and what is asked.
  The chart is kept as written, with the key it was moved to. Editing its chords or key
  while moved makes that the key it is written in. A chart without a key can't be moved;
  the editor sets one.
- The editor sets sections, repeats and endings. D.C., D.S., codas, Fine and time
  signatures come in with a pasted chart and are kept, but can't be set there.
- Chords are asked in the order they are played (`shared/chart.ts`), with repeats,
  endings and jumps followed. A chord held into the next bar is asked once.
- Drag over bars, click one, or pick a section to practice only those. **Loops** counts
  times through them.
- Any octave counts. A miss shows the note. **Tones** picks which parts of each chord
  are asked: root, 3rd (or the 4 of a sus), 5th, 7th (or 6th) and extensions.
- **Chords** (guitar) asks for each chord whole, picked or strummed, in any shape, anywhere
  on the neck (`shared/chordWays.ts`). The neck starts empty and shows what was played.
  - Every shape of the app counts, and those of other chords with the same notes (Am7
    is C6). The root and a plain 5th can be left out under a 9th or more. A slash
    chord's bass isn't asked. An alt chord takes any altered 5th and 9th. A chord with no shape is
    asked as the nearest simpler one.
  - A note is right while some shape has it with the others. Two that fit each other but
    not those are another shape begun: one mistake. A note played again goes by.
  - A small shape can finish the chord before the player does. What goes on with it in the
    next 1.5 seconds is let go by, and counts for the next chord if that needs it.
  - When stuck, as on the Chords page, the shape nearest to the last one shows.
  - These answers don't count for the Chords page's reviews.
- Its answers are saved as their own drill (`charts`) and count in no stats yet, since
  the next chord is seen coming.

Stats opens on the drill last used (the fretboard if none).

The pages share the stage (the note queue, pause and auto-pause, the detected
note), `web/src/components/DrillStage.svelte`, and the engine,
`web/src/lib/drill.ts`; a drill plugs in its own bag and its own rule for what
counts as right.

## How detection works

`crates/dsp` is one detector shared by the browser and the helper:

1. **Picks**: fast/slow level followers on the whole signal and on octave
   bands (a 55 Hz band joins when the range reaches below 80 Hz, for bass). The fast one rises in 2 ms but falls over ~1.5 periods of the lowest
   note, so it doesn't ripple with low strings. A pick is a jump of `onsetDb`
   above the recent level, louder than the noise gate.
2. **Double-pick guards**: within `minGapMs` of a pick, only a much louder attack
   counts (the real attack after the pick scrapes the string). A pick that gives
   the same note as the previous pick within `repeatMs` is reported as `repeat`,
   not as a new note. So is one that gives the note already sounding while the level
   rises less than 2 dB: noise over a ringing note, or a click from samples lost on
   the way in, not a new pick.
3. **Pitch**: YIN on the few milliseconds after the pick (period refined between
   samples), confirmed by `confirmations` agreeing estimates. Typical delay from
   pick to note: 15 ms (low E: about 30 ms).
4. **Safety net**: when fast playing changes the pitch without a detectable pick,
   a stricter check reports the new note.

The Chords drill listens another way (`crates/dsp/src/ringing.rs`), as its strings ring on
under each other: a pick is a jump of the short-time spectrum, and what was picked is read from
the difference between the spectrum just after it and just before it. One note takes about 60 ms.
More than one is a strum, compared after 150 ms with the chord asked for (on the Chart page, with every way to play it) and
its near misses.
Of the settings below only the gain, noise gate and pitch range count there.

Every threshold is a knob under Settings → Detection, saved per input device on
each computer, plus an input gain. The plot above them shows what the detector sees
over the last 6 s (level against the noise gate, pick signal against pick
sensitivity, and each pick's result); drag the dashed lines to set them.

**Calibrate** (browser audio only for now) sets the ones that depend on the guitar,
the player and the input. In steps the user starts one by one, it records some silence, each open string picked, the same
softly, and the hand sliding along the strings; then it replays the recording through
the detector with about 50 combinations of settings (`web/src/lib/calibrate.ts`) and
offers the one that hears the most picks with the fewest false notes, a missed pick
counting as three false ones.

- Always: the noise gate, pick detection threshold and pitch strictness.
- Only when needed: the same-note repeat window (a pick read as two) and the octave
  check (a string read in the wrong octave).
- Settings that already do as well as any stay. The recording is kept in memory, and
  only until the popup closes.

To check detection against a recording (a WAV file):

```powershell
cargo run -p nt-dsp --release --example replay_wav -- ..\example_audio\example-30-notes.wav gateDb=-40
```

`crates/dsp/tests/recorded.rs` runs the recordings in `example_audio/` as tests.
`example-double-pick.png` shows what the plot in Settings → Detection made of that performance; its
second A2 is not in the WAV (see the test).

Response time = time of the correct pick (from the audio clock, corrected for
input latency) minus the moment the target appeared.

## Layout

```
app/
  crates/dsp        detector + guitar synth (for tests), Rust
  crates/dsp-wasm   C-ABI WebAssembly wrapper (no JS glue)
  crates/helper     nt-helper: ASIO (cpal) → detector → WebSocket
  web/              Svelte app (pages, audio engine, drill engine)
  worker/           Cloudflare Worker API + D1 migrations
  shared/           music theory, fretboard geometry and weighting, types, stats
                    (used by web and worker)
  tests/            unit tests (vitest), helper protocol test, e2e (Playwright)
  tools/ai-review/  local page for reviewing AI-written text, never deployed
  tools/chord-recorder/  local page for recording chords to develop detection on, never deployed
```

## Develop (Windows, PowerShell)

Needs Rust (with the `wasm32-unknown-unknown` target), Node 22+ and Chrome.

```powershell
rustup target add wasm32-unknown-unknown
```

```powershell
cd app; npm install
```

```powershell
npm run dev
```

Open http://localhost:5173. `npm run dev` builds the WebAssembly, creates a
local database and runs the Worker (port 8787) and Vite (port 5173).

To see changes on real data, copy an account from production first (needs
`npx wrangler login`):

```powershell
npm run dev:prod -- <username>
```

Sign in with the account's own password. Production is only read, and only that
account's rows; nothing done locally goes back. The copy is a database of its own,
`.wrangler/prod` (not in git), next to the one `npm run dev` uses.

- `npm run dev:prod` copies the same account again and keeps you signed in.
  Anything changed in the last copy is replaced.
- `npm run dev:prod -- --keep` starts on the last copy as it is.
- Migrations not yet in production run on the copied data, as they will when deployed.

Tests:

```powershell
cargo test --workspace --no-default-features --release
```

```powershell
npm run check; npm test
```

```powershell
npx playwright test
```

The Playwright tests build the site, serve it with a fresh local database,
start the helper with its fake device, and play notes into Chrome two ways:
through the helper, and through Chrome's fake microphone.

## Review AI-written text

```powershell
npm run review
```

Opens http://localhost:5190, on its own (no Worker, database or WebAssembly
needed). It lists every text wrapped in `ai()` and shows each one in the real app,
with made-up data. Accept, remove or rewrite; ↑ and ↓ move through the list, and
clicking a text in the preview selects it.

- Decisions are kept in `tools/ai-review/decisions.json` (not in git) until applied.
- **Apply** edits the source: accepted and rewritten texts lose their `ai()`.
- **Concerns** lists texts Claude found something wrong with, marked with `ai()` or
  not, each with the problem and a suggestion. They come from
  `tools/ai-review/concerns.json` (not in git), and go once decided and applied.
- **Copy Removals** copies the removed texts as a request for Claude, since the
  element around a text often goes with it.
- Tests that look for a rewritten text (`tests/e2e`) need the new wording.

**Shapes** (top left) has every chord shape wrapped in `aiShape()` as a diagram on a C root,
to accept or remove; the arrow keys move between them.

- Decisions are kept in `tools/ai-review/shape-decisions.json` (not in git) until applied.
- **Apply** edits `shared/chordShapes.ts`: accepted shapes lose their `aiShape()`, and
  removed ones are deleted.
- Until then, the shape has a `*` on the Chords page, for everyone.
- Tests that name a removed shape (`tests/chordWays.test.ts`) need another.

The previews are app states listed in `tools/ai-review/preview/scenes.ts`. A text
marked "Not shown in app" has no state there that shows it: add one.

## Record chords

```powershell
npm run record
```

Opens http://localhost:5191, on its own. It asks for chords from full diagrams and records
the browser input in one piece, strings ringing from one chord into the next. The numbers on
the notes are the order to play them in.

- 60% are played one by one (low to high, high to low or mixed), 20% quickly, 20% strummed.
  Shapes recorded least come first.
- The next chord shows once the picking stops.
- Each session is a folder in `chord-recordings/` (not in git): `audio.wav`, the raw input,
  and `session.json`, the notes asked for and from where to where (`tools/chord-recorder/types.ts`).

To score the detector on them, by what the Chords drill would have counted:

```powershell
cargo run -p nt-dsp --release --example score_chords -- list=1 near=1
```

`near=1` also asks for chords that are nearly the ones strummed, which must not pass. Where
something else was played than asked, a `played.json` in the folder says what (see the example).

## The ASIO helper

Download `nt-helper.exe` from the GitHub releases page and run it. A console window
lists your ASIO devices. In the site, open **Settings → ASIO helper → Connect**,
pick the device and input, then **Use this input**. Chrome asks once whether the
site may connect to apps on your computer (Local Network Access): allow it.

```
nt-helper --help
nt-helper --list                    # show ASIO inputs
nt-helper --fake-device             # synthesized guitar, for testing without hardware
nt-helper --allow-origin https://…  # accept another site origin
```

Only pages from allowed origins can connect: local development addresses, the
hosted site (set at build time with `NT_SITE_ORIGIN`), and any `--allow-origin`.

Design notes: every ASIO call (list, open, close) happens on one control thread.
The audio callback only runs the detector and writes to a lock-free ring buffer
(no allocation, locks or I/O). A forwarding thread wakes when there are events
and sends them right away (`TCP_NODELAY`), plus a level meter about 30 times a
second. Measured with the fake device: pick to page about 17 ms median.

### Building the helper

Needs Visual Studio Build Tools (C++) and LLVM (for `libclang`). `asio-sys`
downloads Steinberg's ASIO SDK into `%TEMP%\asio_sdk` during the build. Newer SDKs
include headers relative to the SDK root, so put that folder on the include
path:

```powershell
$env:LIBCLANG_PATH = "C:\Program Files\LLVM\bin"; $sdk = "$env:TEMP\asio_sdk" -replace '\\','/'; $env:CXXFLAGS = "-I$sdk"; $env:BINDGEN_EXTRA_CLANG_ARGS = "-I$sdk"; cargo build -p nt-helper --release
```

Without ASIO (fake device only, any OS): `cargo build -p nt-helper --no-default-features`.

**License note.** Since version 2.3.4, Steinberg dual-licenses the ASIO SDK:
their proprietary license or GPLv3. That makes it compatible with this project's
GPLv3 license. Check the SDK's own `LICENSE.txt` before distributing builds.
"ASIO" is a Steinberg trademark.

## Deploy (Cloudflare)

Use the Workers Paid plan ($5/month): password hashing (100,000 PBKDF2 rounds)
takes more CPU per sign-in than the free plan's 10 ms limit allows. Everything
else fits comfortably in the included usage.

One-time setup:

```powershell
npx wrangler login
```

```powershell
npx wrangler d1 create notetrainer
```

Put the printed `database_id` into `wrangler.jsonc`, then:

```powershell
npm run deploy
```

The site will be at `https://notetrainer.<your-subdomain>.workers.dev`.

Automatic deploys: the CI workflow deploys `main` after the tests pass, once the
repository has these secrets: `CLOUDFLARE_API_TOKEN` (a token with *Workers
Scripts: Edit* and *D1: Edit*) and `CLOUDFLARE_ACCOUNT_ID`. Set the repository
variable `NT_SITE_ORIGIN` to the site's origin so release builds of the helper
accept it. Release the helper by pushing a tag like `helper-v0.1.0`.

## Accounts and data

- The app opens as a **guest**: everything works, including Stats, but answers are
  kept only in the browser tab (sessionStorage): a reload keeps them, closing the
  tab or signing in wipes them, and nothing is sent to the server. Drill choices
  and A4 stay on that computer. The sign-in screen only appears from the **Sign in**
  button; signing in from a guest session switches to the account's saved drill
  and A4 (a brand-new account takes the guest's choices).
- Username and password (PBKDF2-SHA256). There is no password reset: a forgotten
  password means a new account.
- Sessions last 30 days (HttpOnly cookie).
- Each answer is saved on the computer first, then sent to the server in batches,
  so a dropped connection loses nothing.
- Drill choices and the A4 reference follow your account (the most recent change
  wins). Input device and detection settings stay on each computer.

## Limitations (MVP)

- Desktop Chrome only. The layout is kept simple so a phone version is not a rewrite.
- Picked notes only (no hammer-ons as answers). Standard tunings only: 6-string
  guitar and 4-string bass (the detector itself only needs a pitch range; bass
  defaults to 35-500 Hz). Bass detection is tested on synthesized strings only.
- No offline mode, no password reset, no saved drill presets. The fretboard,
  intervals and chords drills adapt to your results; a chart is asked as written.
