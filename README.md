# SAERG — Day One at Nexora

**SAERG** (Social-engineering Awareness Escape Room Game) is a browser-based 3D first-person
escape room that teaches players to recognise and report six social engineering attacks,
played over two days: **Day 1** in the office (phishing, baiting, tailgating) and **Day 2** in
the staff pantry (smishing, vishing, shoulder surfing).
Final Year Project, Universiti Putra Malaysia.

The full game specification is in [CLAUDE.md](CLAUDE.md).

## Requirements

- Node.js 22 LTS or newer
- A desktop browser: Chrome, Edge or Firefox

## Commands

| Command             | What it does                                            |
| ------------------- | ------------------------------------------------------- |
| `npm install`       | Install dependencies (first time only)                  |
| `npm run dev`       | Start the local dev server at http://localhost:5173     |
| `npm test`          | Run the unit tests (Vitest)                             |
| `npm run lint`      | Check the code with ESLint                              |
| `npm run format`    | Format the code with Prettier                           |
| `npm run build`     | Type-check and build the production site into `dist/`   |
| `npm run preview`   | Serve the production build locally (under `/saerg/`)    |
| `npm run test-plan` | Regenerate `docs/TEST_PLAN.md` after changing scenarios |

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
server/         analytics API (Express + SQLite)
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
| `scenarios.json` | The two days and six scenarios: objectives, red flags, lessons            |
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

| Command                                    | What it does                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `lockdown`                                 | Start the lockdown at scenario 1                                                          |
| `scenario:N`                               | Jump to scenario N (1 to 6); earlier digits are granted                                   |
| `interact`                                 | Open the current scenario (like pressing E on its object)                                 |
| `use:OBJECT`                               | Press E on any object by its id in `assets.json`, e.g. `use:itDropBox`                    |
| `option:ID`                                | Choose an option by its `id` in `scenarios.json`                                          |
| `hover:SELECTOR`                           | Point at a page element (reveals a red flag in inspect mode)                              |
| `click:SELECTOR`                           | Click a page element, e.g. `click:.debrief .menu-button`                                  |
| `key:CODE`                                 | Press a key, e.g. `key:KeyI` (inspect) or `key:Digit2`                                    |
| `wait:MS`                                  | Pause the script                                                                          |
| `safe`, `partly`, `unsafe`                 | Apply an outcome directly, skipping the scenario                                          |
| `breach`, `hint`, `time:SECONDS`, `code`   | Add a breach, use a hint, set the timer, enter the exit code                              |
| `state:NAME`, `progress`, `pause`, `reset` | Jump to a state, open the Tab panel or pause menu, start again                            |
| `consequence:ID`                           | Play a scenario's animated consequence on its own, e.g. `consequence:baiting` (no breach) |

## How a scenario is defined

All six scenarios are played from `src/data/scenarios.json` by one generic
`ScenarioRunner` (`src/scenarios/`). The `days` list at the top of the file says where each
day's code is typed; each scenario's `day` and `order` give its place (Day 1: office,
Day 2: pantry). Each scenario is a decision tree:

- `nodes`: each node can show a view, chat `messages` or `speakerLines` (voice IDs), then offers `options`.
- An option has either `next` (another node) or `outcome` (`safe`, `partly`, `unsafe`).
- An option with `target` is chosen in the 3D office by pressing E on that object (carrying the USB drive to the IT drop box).
- 3D effects (NPC walks, the carried USB drive, the camera cut) live in `src/scenarios/hooks/` and contain no game rules.
- `redFlags[].anchor` names the part of the overlay that reveals the flag in inspect mode.
- `consequences` are the animated scenes after an unsafe choice (Milestone 10). Each has a
  `title`, a closing `message` and 3–4 timed `beats` (6–10 s in total). A beat names an
  `action` its scene knows (`src/scenarios/consequences/`), a `caption` shown on screen, its
  length in `ms`, and optional `value` / `detail` text it draws (several items separated by `|`).
  The tests reject unknown actions, missing captions and scenes outside 6–10 s.
- `consequences`, `debrief` and `clue` hold the text shown after a choice.

`npm test` plays every path of every tree and checks each outcome against the specification.

## Analytics (research data)

The game records the events listed in Section 11 of the specification (consent, quiz answers,
every choice, red flags, hints, reports, breaches, the ending, the survey) and sends them to the
analytics server in `server/`. The participant's name (typed on the consent screen) and a random
session ID identify each visit; nothing is recorded before consent. The name travels in the field
called `participantCode` (`participant_code` in the database and the CSV export).

**If the server cannot be reached, nothing is lost.** Events are kept in the browser's storage on
that computer and sent on the next visit. With `?researcher=1` in the address, the THANKS screen
shows **Download session data (JSON)** to save them by hand.

### Run the server on your computer

Needs Node.js 20.12 or newer.

```
cd server
npm install
copy .env.example .env      (macOS / Linux: cp .env.example .env)
```

Open `server/.env` and set `ADMIN_TOKEN` to a long random secret. To make one:

```
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Then start it, and in a second terminal start the game pointed at it:

```
cd server
npm start                   (listens on http://localhost:3000)
```

```
set VITE_API_URL=http://localhost:3000 && npm run dev        (Windows cmd)
$env:VITE_API_URL="http://localhost:3000"; npm run dev       (PowerShell)
VITE_API_URL=http://localhost:3000 npm run dev               (macOS / Linux)
```

The game's debug panel (`?debug=1`) shows `analytics: delivered · 0 unsent` when it works.

### Download the data

Open this address, with your token, in a browser:

```
http://localhost:3000/api/export.csv?token=YOUR_ADMIN_TOKEN
```

or, without putting the token in the address:

```
curl -H "Authorization: Bearer YOUR_ADMIN_TOKEN" -o events.csv http://localhost:3000/api/export.csv
```

### Leaderboard

The THANKS screen shows a leaderboard of players who chose to join it with a nickname
(their real name is never shown). It needs this server: until `VITE_API_URL` points at it,
the section says the leaderboard is not available.

- `GET /api/leaderboard?sessionId=…` returns the top 10 (nickname, XP, time used) and, if that
  session joined, its own place.
- `POST /api/leaderboard` with `{ "sessionId": "…", "nickname": "…" }` joins the board.
- The score is never sent by the browser: the server reads the session's own stored `game_end`
  event (the first full playthrough; replays and quits don't count). Ranking: most XP, then
  least time used. Nicknames are kept in their own `nicknames` table in the same database.

The CSV has one row per event. Useful columns:

| Column                                     | Meaning                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| `participant_code`, `session_id`           | Who and which visit                                                    |
| `event`, `ts`                              | What happened, and when (the participant's computer clock)             |
| `is_replay`                                | `true` for events after "Play again"                                   |
| `session_complete`                         | `true` if that session reached the feedback form; `false` if abandoned |
| `scenario_id`, `option_id`, `outcome`, ... | The event's own fields, copied into columns                            |
| `data`                                     | Every field of the event, as JSON                                      |

### Server tests

```
cd server
npm test
```

### Put the server online

The game on GitHub Pages needs the server at a public `https://` address. Any host that runs a
Node.js web service works. Whichever you choose:

1. **Persistent storage is essential.** The data lives in one SQLite file. On many free plans the
   disk is wiped whenever the service restarts or sleeps, which would delete your data. Choose a
   plan with a persistent disk or volume, and set `DB_PATH` to a file on it. Check the host's
   current terms before your study; free tiers change often.
2. Point the host at the `server` folder. Build command `npm install`, start command `npm start`.
3. Set the environment variables there (not in a committed file): `ADMIN_TOKEN`, `DB_PATH`, and
   `ALLOWED_ORIGIN=https://umaiirahsyamina.github.io`. The host sets `PORT` itself.
4. Open `https://YOUR-SERVER/api/health`. It should say `{"ok":true}`.
5. In GitHub: **Settings → Secrets and variables → Actions → Variables → New repository variable**,
   name `VITE_API_URL`, value `https://YOUR-SERVER` (no trailing slash). Push to `main`; the next
   deploy sends events to it.
6. Download the CSV after every lab session, so a server problem can never cost more than one day.

#### Step by step on Fly.io

`server/` already holds a `Dockerfile` and `fly.toml` (Singapore region, a persistent volume at
`/data`, the database at `/data/saerg.db`). Fly.io's free plan needs a payment card on the
account; check its current terms first. In PowerShell:

```powershell
# 1. Install the Fly command-line tool, then sign up or log in (opens the browser).
iwr https://fly.io/install.ps1 -useb | iex
fly auth signup            # or: fly auth login

# 2. Register the app from the settings in fly.toml (do not deploy yet).
cd server
fly launch --copy-config --no-deploy
#    If "saerg-analytics" is taken, pick another name; it is saved in fly.toml.

# 3. Create the persistent disk for the database (1 GB is plenty).
fly volumes create saerg_data --region sin --size 1

# 4. Set the secret that unlocks the CSV export. Keep a copy somewhere safe.
$token = node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
fly secrets set ADMIN_TOKEN=$token
$token

# 5. Deploy ONE machine: a SQLite file must never be split across two machines.
fly deploy --ha=false
```

Then open `https://YOUR-APP.fly.dev/api/health` (it should say `{"ok":true}`) and do step 5 of the
list above with `https://YOUR-APP.fly.dev`. To download the data:
`https://YOUR-APP.fly.dev/api/export.csv?token=YOUR_ADMIN_TOKEN`.

The server sleeps when nobody is playing and wakes on the next request, which takes a few
seconds; the game keeps events in its queue until they are delivered.

**Simplest option for a supervised lab session:** run the server on your own laptop (above) and
the game from the same laptop with `npm run dev`. No hosting is needed, and the data never leaves
your computer.

## Quality checks (Milestone 8)

Measured on 21 November 2026. Targets from Section 2 of the specification.

**Frame rate** (target: at least 30 fps at 1080p on integrated graphics). Measured with the debug
command `fps:15` on a laptop with AMD Radeon integrated graphics (Ryzen class), browser window
about 1900 × 1000:

| Browser     | Whole office | Courier scene (NPC walking) |
| ----------- | ------------ | --------------------------- |
| Chrome 157  | 60 fps       | 60 fps                      |
| Edge 157    | 60 fps       | 60 fps                      |
| Firefox 143 | 47 fps       | not measured                |

60 fps is the browser's limit (the screen's refresh rate). If a slower computer stays below 30 fps
for 3 seconds, the game lowers the 3D resolution step by step (`src/world/ResolutionGovernor.ts`);
menus and text stay sharp because they are HTML.

**Download size** (target: at most 40 MB; first playable in at most 15 s):

| Part                                        | Size  |
| ------------------------------------------- | ----- |
| Whole site (`dist/`)                        | 24 MB |
| 3D models and animations                    | 14 MB |
| Voice lines and sound effects               | 3 MB  |
| Program code (JavaScript + CSS, compressed) | 1 MB  |
| Needed before the consent screen appears    | 15 MB |

At 20 Mbit/s the first playable screen needs about 6 s of downloading (about 13 s at 10 Mbit/s).
Voice lines load in the background while the consent sheet is read.

**Accessibility.** Lighthouse accessibility audit (desktop): 100 on the consent, title, quiz,
email scenario, debrief, exit keypad, ending, feedback and thanks screens. All text colours meet
the 4.5:1 contrast ratio (checked by `tests/contrast.test.ts`). Every button is at least 44 px
tall, every voice line has a subtitle, focus is always visible, and animations stop for players
who ask their system for reduced motion.

**Browsers.** Chrome 157, Edge 157 and Firefox 143 (Windows) all play the same scripted route
through scenarios 1, 4 and 6 with identical results.

**Test plan.** `docs/TEST_PLAN.md` lists all routes through all six scenarios. Each is checked by
`npm test` and has a link that plays it in the browser through the debug panel.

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
