# AGENTS.md

Rules for anyone, human or AI, working on Tabrega: a self-hosted web app for playing, practicing and collecting tabs.

## Stack

- TypeScript in npm workspaces: `web/` (React, Vite, alphaTab), `server/` (Node, Hono, SQLite), `shared/` (collection schema, API types)
- Tests: Vitest for unit and integration, Playwright for end-to-end

The code is not scaffolded yet. Add the real build, test and lint commands here when it is.

## Project rules

- **Song files are the source of truth.** The library must stay usable without the app. Never store song content only in SQLite.
- **Never modify or overwrite a song file** unless the user asked for that change.
- **alphaTex (`.atex`) is the native format.** Play other formats as they are; do not convert them.
- **Fetch remote URLs only through the safe-fetch module.** It blocks private addresses and limits redirects, time and size. Never add an endpoint that fetches an arbitrary URL.
- **Treat linked collections and song files as untrusted input.** Validate them, keep paths inside their folder, and never render their text as HTML.
- **There is no authentication.** Keep the `Origin` check on every request that changes data.
- **The browser makes no third-party requests.** Serve fonts, SoundFonts and scripts from the app.
- **Keep the "alphaTab.net" mark visible** on rendered scores. Removing it needs the maintainers' permission.
- **Never commit copyrighted music.** Fixtures and examples must be original or public domain.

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

- Commit, push or rewrite history only when the maintainer asks.
- Stage files by name. Do not use `git add .` or `git add -A`.
- One logical change per commit.
- Do not add AI co-author trailers. The README covers AI use.

### Commit messages

Follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/):

```
<type>(<optional scope>): <summary>

<optional body: why, not what>

<optional footer: BREAKING CHANGE: ..., Closes #123>
```

- **Types:** `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`
- **Scopes:** `web`, `player`, `library`, `editor`, `server`, `sources`, `collection`, `docker`. Leave it out for wider changes.
- **Summary:** imperative, lower case, no final period, 72 characters at most
- **Breaking changes:** add `!` before the colon and a `BREAKING CHANGE:` footer. This includes changes to the collection format or stored data.

```
feat(player): add speed trainer
fix(sources): reject redirects to private addresses
feat(collection)!: require a license for every song
```
