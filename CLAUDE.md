# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Goal

An application for creating Dampfross game plans on a hex grid: by hand in the editor, or generated automatically from the real landscape of a place, with printable export.

Everything in the repository is written in English. The app's user interface is German. Planning documents outside the repository are German.

## Status

Editor, print, generator, playability check, supplement sheet, examples and map mode with sliders, home country and plan size are done. Map mode is the only way to get plans from real landscape. Interfaces and known weaknesses: [`docs/architecture.md`](docs/architecture.md), user guide: [`README.md`](README.md). What comes next is kept outside the repository, see [“Planning documents”](#planning-documents).

## Structure

- `src/core/`: hex geometry, plan, commands, history, ferries, numbers, playability check (`check.ts`), plan file, name of the app (`app-name.ts`), removal of names from error texts (`redact.ts`). No Svelte, no browser.
- `src/render/`: `scene.ts` turns the plan into shapes in millimetres, `sheet.ts` adds legend, control bar and supplement sheet, `tiling.ts` splits across sheets. `svg.ts` and `pdf.ts` only output shapes. No Svelte, no browser.
- `src/geo/`: loading and reading map data, projection, source credits, addresses of the foreign services and of the repository (`services.ts`). `generate/` turns this into the plan, `live/` computes the preview of map mode in blocks. No Svelte, no browser, `generate/` also no network; fetching comes from outside via `Services`.
- `src/ui/`: Svelte user interface; `editor.svelte.ts` holds the state, `pointer.ts` the tools, `AboutDialog.svelte` is the page “Über, Quellen, Datenschutz” (about), `operator.ts` contact and imprint from the build settings, `version.ts` the version, `report.ts` the link of a report.
- `scripts/version.ts`: version and commit that the build writes into the app. `.github/ISSUE_TEMPLATE/` holds the forms that reports open.
- `scripts/licenses.ts`: Vite plugin that writes the license texts of the shipped packages to `licenses.json`; `licenses/` holds the texts that packages do not bring along. `LICENSE` is the AGPL-3.0.
- `tests/fixtures/beispiel.dampfross.json`: shared test plan, generated with `node scripts/beispielplan.ts`.
- `beispiele/`: three plans with PDFs, generated with `node scripts/beispiele.ts`; the app loads the JSON files via “Beispiel öffnen” (open example).

## Rules

- The plan is immutable. Changes go only as a `Command` through `History` or `Editor.run`.
- Fields are pointy-top hexagons, 12 mm from edge to edge, only this orientation.
- Map style like the original: everything straight along the field edges, flat land white, no smoothing.
- Building costs live only in `src/core/rules.ts`.
- `src/render/font-metrics.json` is created with `node scripts/font-metrics.mjs`, do not edit it by hand.

## Commands

```bash
npm run dev       # development server on http://localhost:5173
npm run check     # svelte-check
npm run test      # unit tests
npm run test:e2e  # browser tests
npm run test:live # checks against the real map services, needs network
npm run build     # build into dist/
npm run verify    # everything in sequence, before every commit
npm run preview:release # builds and starts what a release would put online
```

## GitHub

Private repository `dampfross-map-editor`. It was created on 23.12.2026 from the folder `map-editor/` of a larger local repository; the commits were rewritten in the process and have new hashes.

- **`main` on GitHub is always the current, checked state.** Whoever changes `main` pushes it immediately.
- **Features are built on `ai/<topic>` and stay local until the stage is done.** Then push the branch and open a PR: ready for review if `npm run verify` is green and the docs are correct, otherwise as a draft with a list of what is missing.
- **The user decides about merging.** No force push, do not delete branches, do not change visibility.
- **Every pull request** runs the same checks on GitHub as `npm run verify`. Red is not merged.
- **After the move to `hexrailmap-editor`:** work goes through pull requests only, merged with “Squash”. Titles follow the table under [“Releases”](README.md#releases), a check enforces it. Stacked pull requests are fine. Only the user merges the pull request with the next version.
- **Before every push**, check for secrets, private data and large files.

## Sessions, agents, models

Save on context and thinking effort first, then on the model; the acceptance bar stays the same.

- Start a new session at stage boundaries, on a change of topic or above roughly 150,000 tokens, never in the middle of debugging. Only one session writes at a time.
- Use agents only for lots of reading with a short answer (Haiku) or for self-contained, testable modules of about 15 steps or more (Sonnet). No parallel teams.
- Opus: architecture, geometry, generator, debugging, judging maps. Sonnet: clearly described modules with tests. Haiku writes no application code.
- If Sonnet fails twice at the same point, Opus takes over. No commit of agent work without green tests and a review.

## Documents

- [`docs/requirements.md`](docs/requirements.md): what the tool should be able to do. Read before any planning or implementation.
- [`docs/architecture.md`](docs/architecture.md): interfaces, rules in the model, scripts, known weaknesses. Keep it up to date when changing code.
- [`docs/decisions.md`](docs/decisions.md): decisions made, with reasons.

## Planning documents

**Plans, progress, open questions and notes are never committed.** They live outside this repository in `~/dev/games/dampfross/planung/`; start with the `README.md` there.

- Before working on a stage, read its plan, then record the progress there. The folder is shared by all worktrees.
- What applies permanently goes here: interfaces and weaknesses into `docs/architecture.md`, decisions into `docs/decisions.md`.
- Do not silently settle open points yourself; add them to `offene-fragen.md`.
- Committed files and commit messages contain no names, verbatim quotes or details about accounts, pricing tiers and costs. Write “user” instead of a name.

## Old prototype

[tobikrs/dampfross-map-generator](https://github.com/tobikrs/dampfross-map-generator) (last push February 2021): Vue 2, Vuetify 2, `hexapi`, Pug. Draws a grid of "flat" hex fields with coordinates on a canvas; terrain types, rivers, map data and export are missing. Meant as a reference, it does not determine the stack of the new development.

## Environment

Development under WSL2. Node 26 (via nvm), npm and `/usr/bin/chromium` are available, as are `pdfinfo`, `pdffonts`, `pdftotext` and `pdftoppm`, which the tests use to measure PDFs. Browser tests use this Chromium via `playwright-core`, without downloading a browser.
