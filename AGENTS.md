# AGENTS.md

Rules for anyone, human or AI, working on Tabrega: a self-hosted web app for playing, practicing and collecting tabs.

## Stack

- TypeScript in npm workspaces: `web/` (React, Vite, alphaTab), `server/` (Node, Hono, SQLite), `shared/` (collection schema, API types)
- Tests: Vitest for unit and integration, Playwright for end-to-end

Node 26 or later. The server and scripts run as TypeScript directly, so use `.ts` import extensions and erasable syntax only (no enums or parameter properties).

```
npm run dev          server and web app with live reload
npm run typecheck
npm test             unit and integration tests
npm run build        web app
npm run e2e          builds, then runs browser tests
npm run perf         performance budgets (build first)
```

## Project rules

- **Song files are the source of truth.** The library must stay usable without the app. Never store song content only in SQLite.
- **Never modify or overwrite a song file** unless the user asked for that change.
- **alphaTex (`.atex`) is the native format.** Convert other formats to it when a song is added. Never convert files already in the library folder or in linked collections.
- **Fetch remote URLs only through the safe-fetch module.** It blocks private addresses and limits redirects, time and size. Never add an endpoint that fetches an arbitrary URL.
- **Treat linked collections and song files as untrusted input.** Validate them, keep paths inside their folder, and never render their text as HTML.
- **There is no authentication.** Keep the `Origin` check on every request that changes data.
- **The metronome must stay accurate.** Clicks come from alphaTab's synth, never from JavaScript timers, and must stay within 3 ms.
- **Keep it fast.** Run `npm run perf` after changing library, search or page-load code.
- **Containers use Podman**, rootless. Do not add Docker or compose files.
- **The browser makes no third-party requests.** Serve fonts, SoundFonts and scripts from the app.
- **Keep the "alphaTab.net" mark visible** on rendered scores. Removing it needs the maintainers' permission.
- **Never commit copyrighted music.** Fixtures and examples must be original or public domain. In `collections/`, run `npm run make-index -- collections/<name>` after a change, and give every new song a `license`.

## Working rules

- Read the surrounding code before changing it, and follow its conventions.
- Make the smallest change that solves the problem. Keep refactors separate.
- Ask before adding a dependency, changing the collection format, or changing how data is stored.
- Comment only where the reason isn't clear from the code.
- Add or update tests with every behavior change. For a bug, write the failing test first.
- Run the relevant tests before calling work done. Report failures and skipped checks; never hide them.
- Never commit secrets, personal data, or anything in `/data`.
- Keep AI plans, specs and scratch files out of git. They belong in `docs/superpowers/` or `.superpowers/`, which are ignored.

## Git

- When a piece of work is complete, commit it and merge it into `main` without asking, unless it has a major issue: a failing check or an unfixed serious bug. Then leave it off `main` and say why. A test that fails the same way on `main` does not block.
- Push or rewrite history only when the maintainer asks.
- Stage files by name. Do not use `git add .` or `git add -A`.
- One logical change per commit.
- Do not add AI co-author trailers. The README covers AI use.

### Releases

1. Set the version with `npm version <x.y.z> --no-git-tag-version`, then commit and push it.
2. Once CI passes, push the tag `v<x.y.z>`.

The release workflow publishes the image and the tarball, then updates the [demo](https://tabrega.ozenc.dev).

### Commit messages

Follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/):

```
<type>(<optional scope>): <summary>

<optional body: why, not what>

<optional footer: BREAKING CHANGE: ..., Closes #123>
```

- **Types:** `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`
- **Scopes:** `web`, `player`, `library`, `editor`, `server`, `sources`, `collection`, `container`. Leave it out for wider changes.
- **Summary:** imperative, lower case, no final period, 72 characters at most
- **Breaking changes:** add `!` before the colon and a `BREAKING CHANGE:` footer. This includes changes to the collection format or stored data.

```
feat(player): add speed trainer
fix(sources): reject redirects to private addresses
feat(collection)!: require a license for every song
```
