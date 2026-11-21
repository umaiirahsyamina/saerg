# SAERG — Day One at Nexora

**SAERG** (Social-engineering Awareness Escape Room Game) is a browser-based 3D first-person
escape room that teaches players to recognise and report six social engineering attacks.
Final Year Project, Universiti Putra Malaysia.

The full game specification is in [CLAUDE.md](CLAUDE.md).

## Requirements

- Node.js 22 LTS or newer
- A desktop browser: Chrome, Edge or Firefox

## Commands

| Command           | What it does                                          |
| ----------------- | ----------------------------------------------------- |
| `npm install`     | Install dependencies (first time only)                |
| `npm run dev`     | Start the local dev server at http://localhost:5173   |
| `npm test`        | Run the unit tests (Vitest)                           |
| `npm run lint`    | Check the code with ESLint                            |
| `npm run format`  | Format the code with Prettier                         |
| `npm run build`   | Type-check and build the production site into `dist/` |
| `npm run preview` | Serve the production build locally (under `/saerg/`)  |

## Deployment

Every push to `main` runs `.github/workflows/deploy.yml`, which lints, tests, builds and
publishes the site to GitHub Pages: https://umaiirahsyamina.github.io/saerg/

One-time setup on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Folder structure

```
src/
  main.ts       entry point
  config.ts     API URL and debug flags
  core/         game state machine, timer, scoring (pure logic)
  world/        3D scene, player controller, interactables, NPCs
  scenarios/    generic ScenarioRunner + per-scenario 3D hooks
  ui/           HTML/CSS overlays (HUD, quiz, email, phone, ...)
  audio/        audio manager and subtitles
  analytics/    event queue and local fallback
  data/         all game text and content as JSON
  styles/       CSS
server/         analytics API (Express + SQLite), added in Milestone 7
tests/          Vitest unit tests
public/assets/  3D models, textures and audio
```

## Changing the office layout

Everything in the 3D office is listed in `src/data/assets.json`: which model file each object
uses, where it stands and what its "E" prompt says. Edit the numbers there, save, and the dev
server reloads. Open the game with `?debug=1` to see your position (x, z) and the frame rate.

- A model that is missing or fails to load is replaced by a labelled pink box (and a console warning).
- `npm test` checks that every file named in `assets.json` exists.
- Original, uncompressed models are kept locally in `assets-source/` (not in Git).

## Editing the wording

All text shown to participants is in `src/data/`, so it can be changed without touching code:

| File             | Contents                                                                  |
| ---------------- | ------------------------------------------------------------------------- |
| `text.json`      | Consent sheet (placeholder), title, how to play, HUD, endings, thanks     |
| `quiz.json`      | Pre-quiz (Form A) and post-quiz (Form B). **Draft items, to be replaced** |
| `survey.json`    | SUS items, MEEGA+ placeholders and the two open questions                 |
| `scenarios.json` | The six scenarios: objectives, red flags, lessons                         |
| `voice.json`     | Voice line IDs, audio files and subtitles                                 |

## Sound

- Voice lines: `public/assets/audio/voice/`, listed with their subtitles in `src/data/voice.json`.
- Sound effects: `public/assets/audio/sfx/`. `src/data/assets.json` → `audio.sfx` says which file is
  which effect. An effect set to `null` has no file yet and is skipped (one console warning).
  To add one, copy the file into the folder and put its name in place of `null`.
- Browsers only allow sound after a click, so sound starts when the participant agrees on the
  consent screen. The PA chime is generated in code and needs no file.
- In the debug panel, pick a line and press **Play line**, or **Play all lines** to hear all 33.

## Debug panel

Open the game with `?debug=1` to get a panel that can jump to any state or scenario, apply a
safe / partly / unsafe outcome, add a breach, use a hint and set the timer.

A test case can also be opened with one link by adding `&do=` and a list of commands. Add
`&fast=1` to make speech, typing and waits inside scenarios 20 times faster.

```
http://localhost:5173/?debug=1&fast=1&do=scenario:3,interact,option:answer,option:protest,option:report-2,option:call-997
```

| Command                                    | What it does                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| `lockdown`                                 | Start the lockdown at scenario 1                                       |
| `scenario:N`                               | Jump to scenario N (1 to 6); earlier digits are granted                |
| `interact`                                 | Open the current scenario (like pressing E on its object)              |
| `use:OBJECT`                               | Press E on any object by its id in `assets.json`, e.g. `use:itDropBox` |
| `option:ID`                                | Choose an option by its `id` in `scenarios.json`                       |
| `hover:SELECTOR`                           | Point at a page element (reveals a red flag in inspect mode)           |
| `click:SELECTOR`                           | Click a page element, e.g. `click:.debrief .menu-button`               |
| `key:CODE`                                 | Press a key, e.g. `key:KeyI` (inspect) or `key:Digit2`                 |
| `wait:MS`                                  | Pause the script                                                       |
| `safe`, `partly`, `unsafe`                 | Apply an outcome directly, skipping the scenario                       |
| `breach`, `hint`, `time:SECONDS`, `code`   | Add a breach, use a hint, set the timer, enter the exit code           |
| `state:NAME`, `progress`, `pause`, `reset` | Jump to a state, open the Tab panel or pause menu, start again         |

## How a scenario is defined

All six scenarios are played from `src/data/scenarios.json` by one generic
`ScenarioRunner` (`src/scenarios/`). Each scenario is a decision tree:

- `nodes`: each node can show a view, chat `messages` or `speakerLines` (voice IDs), then offers `options`.
- An option has either `next` (another node) or `outcome` (`safe`, `partly`, `unsafe`).
- An option with `target` is chosen in the 3D office by pressing E on that object (carrying the USB drive to the IT drop box).
- 3D effects (NPC walks, the carried USB drive, the camera cut) live in `src/scenarios/hooks/` and contain no game rules.
- `redFlags[].anchor` names the part of the overlay that reveals the flag in inspect mode.
- `consequences`, `debrief` and `clue` hold the text shown after a choice.

`npm test` plays every path of every tree and checks each outcome against the specification.

## Third-party assets

- **Daniel (also reused as the courier):** "company employee" by alyzaak (CC-BY-4.0), a Ready
  Player Me avatar: see `public/assets/models/daniel_employee.license.txt`.
- **Aina:** Ready Player Me avatar.
- **Animations** (`public/assets/models/animations/`): Ready Player Me Animation Library,
  https://github.com/readyplayerme/animation-library. Licensed for use with Ready Player Me
  avatars only; the files may not be redistributed separately from this project.
- **Courier With Package** by restore50 (CC-BY-4.0): `public/assets/models/courier_package.license.txt`
  (model kept for reference, not currently used in the game).
- Other models were downloaded from Sketchfab; add their credits here before publishing the thesis.
