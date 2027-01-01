# Contributing

Thank you for helping. Bug reports, ideas and pull requests are all welcome.

## Report a bug

[Open an issue](https://github.com/jasontheweird/fillux/issues) and say what you did, what you expected and what happened. A screenshot helps a lot, as does your system (macOS or Windows, and whether you use the desktop app).

## Work on the code

```bash
npm install
npm run build       # makes dist/, which manifest.json points at
npm test            # builds, then runs every test
npm run typecheck
npm run pack        # makes release/fillux-plugin.zip, the download for a release
npm run harness     # makes test/.harness.html: the plugin window in your browser, without Figma
```

After a change, run `npm run build`, then close Fillux in Figma and open it again.

[How it works](docs/architecture.md) explains where things are.

## Pull requests

- Keep each one to a single change.
- Add a test for what you fix or add. Most logic is in plain functions, so that is usually easy.
- Make sure `npm test` and `npm run typecheck` pass.
- If you add or change a shortcut, update `editor/shortcuts.ts` and `docs/shortcuts.md`.
- Say in the description what changes for the person using Fillux.
- Use commit messages like `feat: …`, `fix: …` or `docs: …`.

By contributing, you agree that your work is shared under the [MIT licence](LICENSE).
