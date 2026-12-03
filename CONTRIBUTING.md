# Contributing to Velstave

Thank you for helping. Velstave is a free, offline music studio, and contributions of every size are welcome: bug reports, ideas, presets, translations, documentation and code.

## Reporting a bug

Use the **Bug report** issue template. The most useful reports include:

- what you did, step by step;
- what you expected, and what happened instead;
- your Velstave version (Settings → About) and Windows version;
- for sound problems: your output device, and the Audio health section of Settings → Hardware tests (Copy diagnostics);
- a small `.velstave` file that shows the problem, if you can share it.

Only share music you're happy to make public. Check a diagnostics paste before posting it: it contains your track names.

## Suggesting a feature

Use the **Feature request** template. Describe the music you're trying to make and what gets in the way. That helps more than a finished design.

## Code

1. Fork, then create a branch.
2. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/BUILDING.md](docs/BUILDING.md).
3. Keep changes focused, and match the style of the code around them.
4. Prove your change, and include the test with it:
   - `npm test` (unit and engine checks);
   - `npm run test:audio` (real audio renders);
   - the packaged-app test closest to your change (listed in docs/BUILDING.md);
   - `npm run test:network` if your change touches anything that loads or sends data.
   - A sound change needs a measured render test.
   - A bug fix needs a test that fails before the fix.
5. Open a pull request that says what changed, why, and how you tested it.

## What the project keeps

- **Offline and private.** No accounts, no telemetry, no network connections (see [PRIVACY.md](PRIVACY.md)). A change that needs the network won't be accepted.
- **Free.** No paywalls for built-in features.
- **Honest.** Nothing pretends to work. Untested behaviour is labelled as such.
- **Original.** Contribute only code, sounds, presets and artwork you wrote, or that you have the right to share under the project's licence.
  - Never copy code, samples, presets or artwork from commercial products.
  - Keep third-party licence notices intact.

## Translations

The interface strings are in `src/studio/strings.js`, one row per text with one column per language. Corrections from native speakers are especially welcome.

## Conduct

Be kind and constructive. Harassment or discrimination of any kind isn't accepted in issues, pull requests or discussions.
