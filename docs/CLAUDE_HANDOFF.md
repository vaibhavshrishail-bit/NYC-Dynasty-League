# Handoff — NYC Dynasty League Cinematic Universe

Read this first in any new session. Everything needed to maintain the site is in this repo.

## What this is
A free, static public website for the 12-team NYC Dynasty League (Sleeper league `1312585067658223616`).
Hosted on GitHub Pages from `site/`. No paid hosting, database or AI inference at runtime.

## How data flows
1. `.github/workflows/refresh-and-deploy.yml` runs on every push to `main`, every 6 hours, and on manual dispatch.
2. `scripts/fetch-sleeper.mjs` (read-only Sleeper API) writes raw JSON to `site/data/sleeper/`.
3. `scripts/build-canonical.mjs` reconciles identities and writes `site/data/canonical.json`. If an owner ID does not match the config it exits non-zero, the commit is skipped and the site keeps serving the last good data.
4. The job commits the data and publishes `site/` to GitHub Pages.

A Claude session usually cannot reach `api.sleeper.app` directly. It does not need to: `git pull` and read `site/data/`.
To force a refresh, push any commit (an empty one works).

## One source of truth
`site/data/canonical.json` is the only current-season source. The Hub (`site/index.html`), franchise pages (`site/franchise.html?f=<slug>`) and the video build all read it. Never hardcode a team name, owner, record or roster anywhere else.
It holds, per franchise: IDs, live team name, manager, record, seed, streak, weekly results, generated storyline, featured players with points per start, owner nicknames, all-time head-to-head, season history and future picks. `generated_at` is the last-successful-update stamp shown on the site.
`docs/RECONCILIATION.md` is a readable snapshot of it; regenerate it after identity changes.

## Franchise identity
- Franchises are keyed by Sleeper `roster_id`, verified against `owner_id`. Team names are mutable and are always read live.
- `src/config/franchises.json` holds only what Sleeper cannot supply: URL slug, manager first name (override per user ID), cinematic theme, tagline, former names and managers.
- Roster 10 (owner `871044882217775104`, the commissioner) is currently **Die Another Day**. "The Pantheon" is a former name only.
- Roster 6 is **Nishant's Free Rollers** (owner `723759051976011776`) from 2026. Varun (`870740122004553728`) managed it 2022–2025 and is not in the 2026 league.
- If an owner changes, the build fails with a clear message: update `franchises.json`, then re-render that franchise's video.
- Slugs are permanent URL identifiers. Old links (`?f=pantheon`, `?f=varun`, `/hub/`) redirect.

## Player nicknames
Owner-assigned nicknames come live from Sleeper roster metadata (`p_nick_<player_id>`) and always win. `src/config/nicknames.json` holds `blocked` (owner nicknames kept off the public site, with the reason) and `creative` (nicknames written for the films, each marked `real` or `creative`). Emoji are stripped because the film fonts cannot draw them.

## Layout
- `site/` — the published site: `index.html` (Hub), `franchise.html`, `cinematics/` (MP4s, posters, gallery), `assets/` (shared CSS, JS, fonts), `data/`.
- `src/config/` — identity and nickname config.
- `src/engine/` — cinematic engine: `core.js` (timeline, acts), `themes.js` (13 looks; `temple` is retired), `audio.py`, `shell.html`, `fonts.css`.
- `scripts/` — `fetch-sleeper.mjs`, `build-canonical.mjs`, `build_cinematics.py`.
- `src/build_*.py`, `src/hub*`, `src/poster.css`, `src/league.json` — the September prototype. Not used by the site; kept for reference to the Commissioner's Playbook content.

## Standing rules from the commissioner
- Never change anything in Sleeper (rosters, lineups, settings). Read-only.
- No fabricated player images, logos, stats or history. Every number on screen must come from the Sleeper JSON.
- No player photographs unless properly licensed and recorded in `docs/ASSET_MANIFEST.md`.
- Nothing is sent to the league without his approval.
- Routine artistic choices do not need sign-off.

## The league hub (pages and what feeds them)
| Page | File | What it shows |
|---|---|---|
| League Pulse (home) | `site/index.html` | Current week, matchup of the week, headlines, playoff odds, power rankings, standouts, then the franchise grid and standings |
| Franchise HQ | `site/franchise.html?f=<slug>` | Cinematic, storyline, playoff path, remaining schedule with bye exposure, weekly results, top contributors, head-to-head, history, draft position, picks, roster |
| Stakes Center | `site/playoffs.html` | Playoff odds table, pick-the-winners scenarios, exact clinch notes, remaining schedule, rookie draft position |
| Rivalry Central | `site/rivalry.html?a=<slug>&b=<slug>` | Any two franchises: series split by game type, landmarks, every meeting, downloadable share card |
| Weekly | `site/week.html?w=<n>` | Recap for completed weeks, preview for upcoming ones |
| Archives | `site/archives.html` | Champions, all-time table, records, final standings by season, films, current-season trade log |
| Films | `site/documentary/`, `site/cinematics/` | Documentary archive (`documentary/index.json` lists films; add an entry per new film) and the 12 cinematics |

Everything is static and data-driven. Nothing on these pages is typed by hand, so the weekly "publishing pipeline" is the scheduled refresh: when Sleeper has new scores, the recap, preview, rankings, headlines and odds all change on their own.

- `scripts/build-league.mjs` writes `site/data/league.json`: every meeting since 2022 with its game type, all-time records, season standings, per-team form, power rankings, momentum, remaining schedule, bye weeks, weekly recaps, matchup-of-the-week scoring and headlines. Each formula is written out in that file and repeated on the page that uses it.
- `site/assets/sim.js` holds the playoff maths: `seedTeams` (the seeding rule), `simulate` (8,000 simulated finishes, in the browser), `exact`/`thisWeek` (certain clinch arithmetic for the top five), `winChance`.
- `site/assets/app.js` holds shared helpers, the crest drawing and the site navigation (`NAV`).
- Bye weeks come from an unofficial Sleeper schedule endpoint. If it stops working the last saved copy is used; if there is none, bye exposure is simply hidden.

### The living layer (added November 2026)
- **What "complete" means.** A week is complete only when Sleeper's NFL clock (`state.week`) has moved past it. Points on the board are not enough; Thursday scores appear mid-week. `through_week` is the last complete week, `current_week` the one being played or coming up, `week_in_progress` true once any score exists. Everything historical (results, streaks, head-to-head, records) uses complete weeks only.
- `scripts/build-weekly.mjs` writes two files:
  - `site/data/weekly.json`: the current week's preview (lineups as set, Sleeper projections scored with this league's settings, modeled win chance, headline, story, "when it swings" by game day, head-to-head, "how each side wins", live points while the week is played), weekly awards for every complete week, and season-to-date highlights. All sentences are templates in that script.
  - `site/data/history.json`: one snapshot per complete week of seeds, records, power rankings and playoff odds. **Append-only**: a week already in the file is never recalculated. Weeks 1–9 are marked `reconstructed` (calculated afterwards with the model as it was on 13 Nov 2026); every later week is `recorded` when it finishes. Do not delete this file: reconstructing it would rewrite what the site showed.
- `site/data/sleeper/projections/<week>.json` is refreshed only while that week is current, so past weeks keep the projections as they were. The endpoint is unofficial; without it the preview falls back to the scoring model and says so.
- New and changed pages: `week.html` (The Fallout recap with awards, The Hype Show preview with downloadable matchup posters), `universe.html` (The Race: playoff-race chart, power-rankings bump chart, schedule gauntlet, all sharing one franchise and week selection), `playoffs.html` (the Chaos Machine: picks for every remaining week, bracket), `rivalry.html` (rivalry web, The Receipts), `index.html` (live hero, Time Machine selector, season highlights).
- Named rivalries used to tag matchups are in `src/config/rivalries.json` (from the Commissioner's Playbook; roster 6's are left out because its manager changed).
- Jersey colours live in two places that must match: `NFLC` in `site/assets/app.js` (website) and `NFL` in `src/engine/core.js` (films).
- Weekly awards are calculated, not chosen. Definitions: Main Character = the winning-side starter whose points most exceeded the final margin; Heartbreaker = highest score by a losing team; Chaos = biggest upset by scoring average coming in; Steamroller = widest margin; Defensive Menace = top IDP starter; Collapse = biggest shortfall against a team's own average; Juggernaut = top of the power rankings.

### Scope rule
The site describes; it does not advise. No trade, waiver, draft-target or start/sit recommendations. Win chances and odds are labelled as model estimates.

## League rules that are not in Sleeper
- Playoff seeding: seeds 1–5 are the best records with points for as the tiebreaker; seed 6 is the highest points for among the other seven. Implemented in `scripts/build-canonical.mjs`.
- Bracket: Sleeper is configured for a fixed bracket (no reseeding) with one week per round, and the 2025 bracket was played that way, so the championship is Week 17. **Unconfirmed:** the commissioner's brief mentioned reseeding. If the league reseeds, change the two bracket lines at the end of the loop in `simulate()`.
- Rookie draft order: **unconfirmed.** Past drafts look like non-playoff teams in reverse regular-season order, then playoff teams by result, but not every past slot fits. The site says so wherever it shows a projected slot (`rules.draft_flag` in `build-league.mjs`).
- Toilet Bowl: the loser is the `w` of the placement-1 game in Sleeper's losers bracket (verified against the Commissioner's Playbook for 2022–2025).

## Status
- Done: canonical data, League Pulse, Franchise HQ, Stakes Center, Rivalry Central, weekly recaps and previews, Archives, 12 cinematics (45s), Week 9 documentary.
- Preserved as finished work: the 12 cinematics and `site/documentary/season-2026.mp4`. Do not re-render them without a reason.
- Open: confirm the bracket and draft-order rules; kickoff times are not in the data (windows are by game day only); posters are made in the visitor's browser, not pre-rendered; Sleeper avatars are still not shown; trades before the current season are not loaded; a moving playoff bracket view for Weeks 15–17 has not been built.
- The site is plain HTML, CSS and JS with no build step. A React + Vite + TypeScript shell was the stated preference and has not been done.
- Rendering video is the only step that needs a capable session; everything else updates itself.
- A checkpoint of the site before the league-hub work is on the branch `checkpoint-pre-league-hub`.

## Polish cycle (Nov 2026): design system v3 and the six-destination layout

Checkpoint before this work: branch `checkpoint-pre-polish`.

**Navigation.** Six destinations in `NAV` (`site/assets/app.js`): League Pulse (`./`), Matchups (`week.html`), Playoffs (`playoffs.html`), Franchises (`./#franchises`), Rivalries (`rivalry.html`), Archives (`archives.html`). Desktop shows a top bar; at 820px and below `nav()` also renders a fixed bottom tab bar (`.tabbar`). `universe.html` is now a sub-page of Playoffs ("The race so far"), linked by `subnav()`. No URL was removed.

**Page rules.** One primary story per screen, then a clear next action; reference material goes in `details.fold`.
- `index.html`: hero (matchup of the week, headline, `why`) → this week strip → playoff picture | power rankings → rivalry spotlight → four awards → season so far → Franchise HQ → films → standings (folded). Time Machine mode shows the sticky `.tmbar` and hides `#nowonly`, so no current-week content appears beside a past week.
- `week.html`: each game is a `details.mx` accordion. Summary = names, records, projected points, win chance, first headline line. Inside: headline, why it matters, jerseys, story, how each side wins, poster; then folds for game-day windows, head-to-head and lineups. `#m<n>` in the address opens that game.
- `playoffs.html`: leads with "What happens if [franchise] beats [opponent]?", Wins / Loses / Reset scenario, four result cards showing baseline → scenario, who else moves. Everything else is folded (`data-f` keys keep folds open across redraws). `#draft` opens the draft fold.
- `universe.html`: below 860px the charts use a narrow viewBox with full-height tap columns per week (no precision tapping), ◀ ▶ week buttons, a scrollable franchise chip row, and a card list for the gauntlet. Desktop keeps point clicks and adds crests to line-end labels.
- `rivalry.html`: "1. Pick a franchise 2. Pick a rival" steps drive the web's two-click selection.
- The chosen franchise is remembered in `localStorage` (`nyc.team`) via `myTeam` and pre-selects on Playoffs, the race and Rivalries.

**Copy variation.** `vary(list, ...seed)` in `scripts/build-weekly.mjs` picks phrasing deterministically from roster ids and the week, so wording changes week to week but never between refreshes. Each game now carries `stakes` (playoff chance now / with a win / with a loss) and a `why` sentence. `win` is stored to three decimals so the bar and the headline agree.

**Checks (run locally, not in CI).** Start `python3 -m http.server 8765` in `site/`, then:
- `python3 scripts/ux-audit.py <outdir>`: 8 pages × 1440/768/390/320; reports horizontal overflow, page height, text under 12px, tap targets under 30px, console errors; saves screenshots.
- `python3 scripts/ux-interact.py`: time machine in/out, scenario win/reset, fold persistence, deep links, chart tap and save, poster download, rivalry selection, old URLs.

**Known and unresolved.** Nameplates on the jersey graphics render at 5–7px on phones (decorative; the name is printed underneath at 17px+). Headline/story templates have not been tuned against the Weeks 1–9 previews (not yet provided). No benchmark against other league sites was run. Charts were not screen-reader tested beyond labels and titles.

## Newsletter library and Playbook rules (13 Nov 2026)
See `docs/reference/NEWSLETTER_ARCHIVE.md`. The commissioner's Weeks 1–8 previews and the League History series are stored in `site/library/` and listed in `site/data/library.json`; Archives shows them under "Newsletter library". Reseeding and the draft-order rule are now taken from the Commissioner's Playbook and are no longer flagged as unconfirmed (`sim.js` reseeds after Week 15).

## Playoff War Room 2.0 (13 Nov 2026)
Checkpoint before this work: branch `checkpoint-pre-warroom2`. Only `site/playoffs.html` was rebuilt; its styles are scoped to `body.wr` inside that file, so no other page changed look.

**Design.** Warm off-white page (`#f3f0e8`) with white analytical cards; deep navy (`#0f1b2d`, not black) only for the hero/flagship diagram and the bracket. Body 18px, secondary 15px, nothing under 13px; primary controls 44px or taller.

**One shared state** (`S` in the page script): `me` (franchise), `wk` (historical week, `null` = now), `forced` (scenario picks). Every section re-renders from it in `draw()`, so sections cannot disagree. Choosing a historical week clears the scenario and vice versa; a sticky bar says HYPOTHETICAL or HISTORICAL with Reset / Return to current week.

**Sections.** A "Road to the playoffs" (`road()`): the franchise's playoff chance after each week (filled dot = win, hollow = loss), dashed gold rings on its biggest swings, a NOW marker, and a fork to the win and loss outcomes of this week's game. Phones and tablets (<1000px) get a separate composition sized to the screen in CSS pixels, with no other teams' lines and full-height tap columns. B What if: now / win / lose table from three real simulations, plus "Test other games". C league-wide ranking with week stepper. D road ahead: per-game leverage (playoff chance with a win and with a loss in that game alone, 4,000 simulations each). E reseeded bracket. F folds: exact clinch notes, full table, draft order (`#draft`), method, data status.

**Turning points** are computed, never written by hand: weeks where the saved playoff chance moved 12 points or more, described by that week's actual result, plus the longest streak of three or more.

**Result finalization policy** (`scripts/build-weekly.mjs`, history section): a week counts once Sleeper's NFL week has moved past it. The latest completed week's snapshot has `status: "open"` and is rewritten if its results change at a later refresh (stat corrections, marked `corrected_at`); when the next week completes it becomes `"locked"` and is never recalculated. A week in progress is never counted.

**Checks.** `node scripts/test-playoff-model.mjs` (10 checks: seeding rule, sixth seed on points, six qualifiers per simulation, determinism, forced results, reseeding, clinch arithmetic, identities, results reconcile). It also runs in the GitHub workflow before data is committed, so a failing check leaves the last good site in place. `python3 scripts/ux-warroom-audit.py <outdir>` renders the page at 320/375/390/430/768/1440 and reports overflow, text under 13px, contrast under 4.5:1, tap targets under 40px and near-black share. `scripts/ux-interact.py` covers franchise select, win scenario, reset, historical week, keyboard activation, other games and the draft deep link.

**Not done.** `universe.html` (full twelve-line chart and schedule matrix) keeps the older dark look and is linked from the War Room. The reference article named in the brief could not be opened from the build environment. No screen-reader pass beyond labels, roles and keyboard activation. Weeks 1–9 probabilities are reconstructions.

## Sitewide stability and design-system sprint (14 Nov 2026)
Checkpoint before this work: branch `checkpoint-pre-sitewide`. Route list: `docs/SITE_INVENTORY.md`.

**One design system.** All colours are tokens defined once at the end of `site/assets/app.css` ("DESIGN TOKENS"). Pages are light by default (`--bg` warm off-white, `--card` white). Any element in the dark scope list (`.dark`, `.nav`, `.card`, `.hero`, `.hero2`, `details.mx`, `.panel`, `.aw`, `svg.chart`, `#web`, `.side`, `.film`, `.banner`) re-declares the same tokens for navy, so one component style works on both surfaces. Never write a hex colour in a page; use a token. Alias tokens (`--ink`, `--mut`, `--rule`) must be re-declared inside the dark scope because custom properties resolve where they are declared. The War Room component classes (`band`, `cardw`, `b2`, `q`, `tg`, `fd`, `tw2`, `w-row`, `cmp`) now live in `app.css` and are available to every page. Every `<body>` has class `wr`; the two film galleries add `dark`.

**Root causes of "breaks after clicking" and the fixes.**
1. Pages re-render whole sections with `innerHTML`, which destroys the browser's scroll anchor, so content jumped when anything above changed height. Fix: `keepPlace(fn)` in `app.js` remembers the control the reader touched and restores its screen position after the re-render. Used by the War Room, race, rivalry and homepage. Any new re-render must go through it.
2. Charts were drawn in a fixed desktop coordinate space and scaled down, so labels shrank to 10px at tablet widths. Fix: below 1000–1100px the charts are drawn in real pixels for the container (`narrow()` in `playoffs.html` and `universe.html`) and redrawn on resize.
3. Wide tables forced sideways scrolling inside cards on phones. Fix: `labelTables()` in `app.js` tags each cell with its column heading and CSS turns rows into labelled cards at 600px and below (`table.stk`, `table.kv`).
4. Tight display line-heights (0.82–0.92) made headings collide with the labels around them. Fixed in the shared heading styles.
5. The franchise picker re-centred on every redraw. It now keeps its scroll position unless the selected chip is out of view.
6. Rivalry web was simply removed on phones. It is replaced there by a tap-to-pick "against everyone" list.

**Automated browser test.** `python3 tests/site_test.py` opens every route at 320/375/390/430/768/1024/1440, performs the interaction sequences in the file (War Room lifecycle, matchup accordions, time machine, race, rivalry, franchise video, archives, and the 14-step phone journey) and after every step checks: sideways scroll, text or controls off-screen, clipped text, overlapping text, small text, small tap targets, charts rendered, stuck loading text, duplicate ids, JavaScript errors, failed requests, and scroll jumps. `--shots DIR` saves a screenshot per state; `--quick` runs 390 and 1440 only; `--smoke` loads pages without interacting; `--root DIR` tests another copy; `--only a,b` limits routes. Last local full run: 424 states, 0 critical.
The publish workflow runs `tests/site_test.py --ci` after the data build and the model checks. In CI only hard breakage fails the run (sideways scroll, JS error, failed request, chart not rendered, stuck loading, an interaction that cannot be performed); layout heuristics are reported as warnings because fonts differ between machines. A failed run publishes nothing, so the last good site stays up.

**Week-transition rehearsal.** On a throwaway copy, set `nfl_state.week` in `site/data/sleeper/index.json` to a later week (or `season_type` to `post`), run the three build scripts and `tests/site_test.py --smoke --root <copy>/site`. Rehearsed for Week 11, Week 15 and the postseason: all pages load cleanly. The model check "records agree with results" fails in the rehearsal because Sleeper's win totals are not updated in the copy; in production that same check is the guard that stops a week being published before Sleeper's records and scores agree.

**Moving to the 2027 league.** Sleeper creates a new league id each season, linked by `previous_league_id`.
1. In `src/config/franchises.json` set the league id to the 2027 league (the fetch script walks `previous_league_id` back, so history stays).
2. Check each roster's `owner_id` against the config; the build stops with a clear error if a roster changed hands. Add any new manager's first name; move the old one to `former_managers`.
3. Push. The workflow fetches, rebuilds and tests. `site/data/history.json` is per-season: archive the 2026 file as `history-2026.json` before the first 2027 build so the Time Machine starts fresh.
4. Franchise films and the documentary are static files; they stay until someone re-renders them (see `VIDEO_PRODUCTION.md`).

**Still open.** Player imagery remains jersey graphics. Chart screen-reader support is labels and keyboard only. `universe.html` and `rivalry.html` charts use franchise accent colours on navy panels rather than light surfaces. Scheduled refreshes are configured every six hours but GitHub has been running them about twice a day.

## Visual, accuracy and matchup upgrade (14 Nov 2026)
Checkpoint before this work: branch `checkpoint-pre-visual-upgrade`.

**Probability display (one system).** `pct(x, cert)` and `p1(x, cert)` in `site/assets/app.js` are the only formatters. A simulated value can never print as `0%` or `100%`: zero hits in 8,000 simulations is `<1%`, every hit is `>99%`. `0%` / `100%` print only when the caller passes proof from `certainty(C, L)` in `site/assets/sim.js`: a top-five seed clinched by arithmetic, or the regular season being complete. Nobody is ever shown as eliminated while regular-season games remain, because the sixth seed is decided on points. The build script has its own `p1` for headline text. History stores raw numbers only; reconstructed weeks stay labelled.

**NFL team identity.** `NFL` registry in `app.js` (32 teams: name, abbreviation, primary and secondary colour, `logo`). `nflBadge(abbr)` draws an original badge (abbreviation on team colours); `playerToken()` and `jerseySVG()` show a jersey with the player's real number. **No NFL logo files, mascot art or player photographs are in the repository.** Finding: none of the candidate sources (league and team sites, ESPN/Sleeper image CDNs, logo repositories) grants a licence to redistribute team marks or player photos on a public site, so the site uses original graphics. If the league obtains permission, add `site/assets/nfl/<ABBR>.svg` and set `NFL_LOGOS.<ABBR> = true`; every badge on the site switches to the logo with automatic fallback. Team shown for a player is the current team from Sleeper; badges are therefore only used on current-week lineups, the latest week's awards and current rosters, not on older weeks.

**When it swings.** `scripts/fetch-sleeper.mjs` saves `site/data/sleeper/nfl_kickoffs.json` (this week and next) from ESPN's public scoreboard feed. `scripts/kickoff-windows.mjs` classifies each kickoff in Eastern Time (Thursday night, Sunday morning/international, 1:00, late afternoon, Sunday night, Monday night, Thanksgiving, Friday, Saturday). `build-weekly.mjs` writes `game.timeline` (`has_times`, windows with each side's players, projections and actual points). `site/assets/matchup.js` draws the interactive timeline and the poster. If the feed is unavailable the timeline groups by game day and says so. The feed is unofficial; if ESPN changes it, nothing breaks, the times just disappear.

**Poster.** `posterTall()` in `matchup.js` draws a 2520 × 5400 PNG: crests, headline, projected score, win chance, three featured players a side with jersey, team badge and position, why it matters, the kickoff-window chart, series, how each side wins. "View and download poster" opens it in the lightbox first.

**Lightbox.** `openLightbox()` in `app.js`; any `<a data-lb="title">` opens its image whole, fitted to the screen width, scrollable, with a visible Close button and Esc. Used for posters and the newsletter library.

**Draft board.** Section `#draft` in `playoffs.html` (`drawG`). One card per first-round pick: most likely slot, confidence, original franchise, current holder, a 12-cell probability strip. Tap for detail (today's slot, simulated landing spots, range, all picks that holder owns). Recalculates under any scenario. Ownership is from Sleeper's traded-picks record; how picks moved is not stored.

**Dynasty Universe.** The rivalry web has four layers (`layer` in `rivalry.html`): every game, playoff games, this season's trades, draft picks owed. Layer → franchise → rival → the full head-to-head file. Phones get the same layers as a list.

**Tests.** `node scripts/test-playoff-model.mjs` now has 24 checks (adds probability display, certainty, kickoff windows, registry, timeline totals). `tests/site_test.py` adds kickoff-window selection, poster open/close, lightbox fit, draft-board drill-down and the network layers.

**What is automated and what is not.**
| Feature | Automated by the GitHub workflow | Notes |
|---|---|---|
| Scores, matchups, standings, rosters, records | Yes | Sleeper, every scheduled run |
| Projections | Yes | Unofficial Sleeper endpoint; falls back to the model |
| Playoff odds, scenarios, draft board | Yes | Calculated in the browser from the refreshed data |
| Weekly preview text, headlines, tags, awards, season highlights | Yes | `build-weekly.mjs` |
| Historical snapshots | Yes | Latest week open to corrections, earlier weeks locked |
| Rivalry records, network layers | Yes | Trades layer covers the current season only |
| Kickoff-window timeline | Yes, if the ESPN feed responds | Falls back to game days |
| Matchup posters | Yes | Drawn in the visitor's browser on demand; nothing to generate weekly |
| Franchise films and the documentary | **No** | Static files; re-rendering is a manual job (see VIDEO_PRODUCTION.md) |
| Newsletter library | **No** | Copied once from Nihar's archive |
| Season rollover to 2027 | **Manual, documented** | See the sitewide sprint section above |

**Not done in this cycle.** The cinematic video rebuild (see VIDEO_PRODUCTION.md, "Next edition plan"). NFL logos, mascots and player photographs (see the finding above). A separate mobile-size poster export.

## Dynasty Timeline and the second-edition film (14 Nov 2026)
`site/timeline.html`: season rail (2022 → now) → that season's moments on a vertical rail → tap a moment for detail and links. Events are computed in the page from `league.json` (meetings, records, seasons), `canonical.json` (trades, franchise seasons, former managers) and `weekly.json` (season highlights); filters by kind, and a "follow a franchise" select dims everything else. Linked from Archives and the homepage films block; covered by `tests/site_test.py` (`timeline` flow). Trades exist for the current season only, and team names from earlier seasons are not stored, so earlier seasons name the manager of that season and the current team name.
Second-edition film pipeline: see VIDEO_PRODUCTION.md, "Second edition". One reference film exists (`site/cinematics/vaibhav-v2.mp4`); it is not linked from any page yet.

## Feedback round: nine screenshot fixes, preseason odds, player awards, trade ledger, film notes (Week 10)

What changed and where:

- **Standings cut line** (`site/index.html`): the sixth-place row used class `cut`, which collided with the War Room `.cut` component. It is now `sixth` (dashed red line with a PLAYOFF LINE label).
- **Week by week bars** (`site/franchise.html`, `.weeks` rules at the end of `app.css`): bar and opponent line share one scale. The black line sits at the opponent's real score, above the bar in a loss. The margin is printed under each week.
- **Preseason expectation** (`site/assets/sim.js` `priorWeight`, `modelOf`; `scripts/build-league.mjs` `preseason`; `scripts/build-weekly.mjs` history loop):
  each franchise starts from last season's points per game for the same roster spot, pulled halfway to the league average. Weight is 100% before Week 1 and falls by a sixth per game to zero after six games. While the prior has weight the simulation also draws an uncertainty in each team's true level (8 points per game times the weight). `history.json` now has `preseason` (odds, expected points, power order) and reconstructed Weeks 1 to 5 were rebuilt with `model: 2`. Weeks 6 on are unchanged. Charts on the War Room and the race page start at a PRE point. It is a scoring-based proxy, not a roster valuation.
- **Weekly awards** (`scripts/build-weekly.mjs` "player awards"; `awardItem` in `app.js`): `weekly.json` `awards[w].list` holds eleven awards per week, all for players or position groups (Week MVP, Main Character, Defensive Menace, IDP Unit, Receiver Room, Backfield, TE Mafia, Field General, The Boot, Wasted Masterpiece, Bench Mob). A player wins at most one solo award a week; the text says so when the true top scorer already holds another award. The older manager-based fields are kept for the hero and season highlights.
- **Recap results** (`site/week.html`, `.resg/.res`): result cards, winner over loser, instead of the three-column row that squeezed on phones.
- **Trade ledger and draft capital board** (`site/rivalry.html` `tradesView`, `picksView`): the two layers no longer use the bar list. Trades: a week rail of cards showing what each side received, with a franchise filter and season chips. Picks: a ladder ordered by firsts then total, and a board per franchise (season by round) where each crest is the pick's original owner, dashed crests are own picks held elsewhere, and tapping a crest tells that pick's story. `canonical.json` trades now carry `from_roster`, `position`, `nfl_team`.
- **Past-season trades**: `scripts/fetch-sleeper.mjs` fetches completed trades for finished seasons once (they never change) into `seasons/<year>/transactions.json`; `build-canonical.mjs` writes `past_trades` and `trade_seasons`. The ledger and the Dynasty Timeline show them once the first refresh after this change has run.
- **Rivalry share card** (`site/rivalry.html` `paint`): portrait "tale of the tape": series score, level of dominance meter, up to four rule-based badges (kill streak, title games, season ender, longest run, blowout, photo finish, sweep, robbed), last five meetings, split records. Height adapts to the number of badges.
- **The season so far** (`site/index.html` `#hl`; `weekly.json` `season_story`): one headline per completed week on a rail (race swing of 25 points or more, thriller, upset, season high, rout), with MVP, high score, race swing and the No. 1 seed, plus a grid of season leaders.
- **Race swings**: `season_story[].swing` is the game behind the biggest one-team change in playoff chance each week; shown on the homepage rail and as moments on the Dynasty Timeline.
- **Dynasty Timeline bug**: 2025 threw `typeLabel is not a function` (it is an object) and the page kept showing 2026. Fixed; the browser test now opens every season.
- **Film, second pass** (`scripts/build_cinematics.py`, `src/engine/*`): no player cut under about 2.2 seconds and the film runs as long as that needs (`V2.dur`); each player's tag is their season rank at the position (total points in this league's scoring across every rostered player); `src/music/` holds an optional licensed track per film with a credit line; `auto2` re-renders the films listed in `src/config/films.json`; `.github/workflows/render-films.yml` does that weekly.

Checks: `scripts/test-playoff-model.mjs` has 26 checks (new: preseason odds, awards). `tests/site_test.py` covers the new ledger, board and all timeline seasons.

## Draft Room, crest v2, ranks and punishments (Week 10, second pass)

- **Draft Room** (`site/draft.html`, seventh navigation item): round-one projected board (moved from the War Room, which now links here), a grid of who holds every pick in every round for each draft year, the draft-capital ladder and all twelve boards (`pickBoard` in `app.js`, also used on franchise pages).
- **Crest v2** (`emblem` and `crestCanvas` in `app.js`): a self-contained medallion with its own dark field, metal rim and white keyline, so it reads on light and dark. Every page uses these two functions. The films draw their own crest in `src/engine/core.js` and pick the change up only when re-rendered.
- **Season position ranks**: `canonical.json` `player_ranks` (total points in league scoring through the last completed week). Used on franchise pages, previews, posters, award chips and the films.
- **Toilet Bowl punishments**: `src/config/punishments.json`, shown through `punishOf` / `punishTag`.
- **Season titles on the Dynasty Timeline**: `seasonTitle` / `seasonSub` in `site/timeline.html`, generated from results (first crown, dethrones, takes the crown back, back-to-back, three-peat, wire to wire).
- **Hype banner**: "NEXT UP" names the unbeaten team's actual opponent; a data check enforces it.

### Crest glyphs and championship stars
- Glyphs live in `src/engine/themes.js` (`glyph:`). After editing run `sh scripts/export-themes.sh` to refresh `site/data/themes.json`. Glyph parts can be filled `ink`, `hot`, `mid`, `hi` or (default) the metal gradient.
- Redrawn from scratch: eclipse (Die Another Day: heart with a live pulse), bunker (The RB shelter: roof over a football), beach (Its your bye week: palm, island, sun).
- Championship stars: `loadLeague` copies each franchise's title count onto its theme; `emblem` and `crestCanvas` draw one gold star per title on the upper rim. Films and existing poster images keep the old crest until re-rendered.

### League logo, upset rule, Wednesday films
- **League logo** (supplied by the commissioner; five stars = fifth season, so the artwork needs a sixth star for 2027): `site/assets/brand/logo-{64,192,512}.png` (favicon, navigation, homepage header, link preview image) and `src/engine/league-logo.png` (documentary open and close).
- **Upset rule** (`upsetOf` in `scripts/build-weekly.mjs`): an upset is decided before the game. The winner must have had a 40% or lower chance on the site's model going in (this season's scoring so far, blended with the preseason expectation while it still has weight). The old rule compared season averages only and, after one week, called a favourite an underdog. "UPSET" / "STUNS" appear in a headline only when that week has an upset under this rule; a data check enforces it. Sleeper's own pre-game projections are not stored for past weeks, so they are not used.
- **Wednesday films**: `.github/workflows/render-films.yml` runs Wednesdays at 11:40 UTC (6:40am Eastern in winter, 7:40am in summer) and re-renders the documentary second edition and the approved franchise films from fresh data.

## Refinement round (audit brief, 14 November): what was reproduced and fixed

Baseline for the audit: `1529ce1`. Each item was reproduced on that version before it was changed. Regression checks live in `tests/regression_test.py` (browser) and `scripts/test-playoff-model.mjs` (data); both run before every publish.

| Finding | Reproduced? | Fix |
|---|---|---|
| Historical awards showed current position ranks | Yes (Week 8: Swift RB9, Hooker DB24, Schwesinger LB8) | `site/data/ranks.json` holds one snapshot per completed week; awards read the snapshot for their own week (RB4, DB18, LB17). `rank_through` is stored on each award player. |
| Rank population depended on league rosters | Yes | `fetch-sleeper.mjs` now fetches every NFL player's weekly stats and scores them with the league's `scoring_settings` (`seasons/<y>/nfl_points.json`). `build-canonical.mjs` uses it only if it agrees with the league's own scores for rostered players (97% within 0.01 over at least 100 comparisons); otherwise it falls back to roster points and says so in `rank_basis.population`. League-scored points always win where they exist, so nothing is counted twice. |
| Film gallery accumulated franchise links | Yes | One persistent link (`#vl`), updated with the selected film. |
| "Try this week's scenarios" opened the War Room on the wrong franchise | Yes (links had no franchise) | Franchise, matchup and draft links carry `?f=`; URL beats the remembered franchise, which beats the default. Draft stakes opens the Draft Room. |
| Image viewer let focus reach the page behind | Yes (focus left the viewer every few Tabs) | Native `<dialog>` with `showModal()`, Tab wrap, Escape, focus returned to the opener. |
| Race chart "Save as image" produced nothing | **Not reproduced** in headless Chromium at 390 and 1440 (both files downloaded). The old code used a data-URL download, which some mobile browsers ignore. | Replaced with one shared path (`exportSvgPng`, `saveBlob`, `exportButton` in `app.js`): explicit SVG size, inlined styles, Blob URLs, `toBlob`, non-blank check, visible progress/success/failure, and a viewer fallback where downloads are unsupported. Output is at least 1800px wide. Not yet verified in Safari/WebKit (no WebKit build in this workspace). |
| This week's win chance differed between Matchups and the franchise page | Yes (two models) | The franchise table uses the Matchups lineup forecast for the current week and labels later weeks "season strength". |
| Preview described Thursday as upcoming after it was final; pregame totals shown beside live ones | Yes | `live_forecast` per game: expected final = points scored + projections for players still to play; win chance narrows with the share unplayed. Pregame projection is kept and labelled. Lineup players carry `game_state` (final, live, upcoming, bye) so a zero from a finished game is not the same as not started. |
| Race page said "every chart follows" but the gauntlet stayed current | Yes | The gauntlet is labelled as current and the claim is corrected. |

Rank definitions now in force: metric = season total fantasy points under this league's scoring through the snapshot week; position = primary Sleeper position (DE/DT → DL, CB/S → DB, OLB/ILB → LB); ties ordered by player id; population as stated in `rank_basis`. Points-per-game, weekly and projection ranks are not shown anywhere yet.

### After the first refresh with NFL-wide stats (14 November, 20:11 UTC)
- `nfl_points.json` arrived for Weeks 1 to 9 (about 1,800 players a week). All 2,733 comparisons against the league's own player scores agreed exactly, so the local scoring matches Sleeper's and the rank population is now **all NFL players**.
- Effect: a player's games before he was rostered now count. Example: Amani Hooker's Week 8 snapshot moved from DB18 (52.2 points while rostered) to DB1 (103.9 points in all games).

### UX addendum (14 November): status
- **Done**: optional "Which franchise is yours?" panel on the homepage (`mine()` in `site/index.html`). Remembered on the device, dismissible, `?f=` in a link wins. Shows my matchup (scored, expected final, players still to play, win chance with its basis), my stakes, my picks.
- **Not started**: five-tab navigation with a League index, player inspector and search, game-day view tabs, rooting guide and scenario A/B, pick transfer chain, "since your last visit", native share.

## Player inspector, search and game-day scores (Nov 14, 2026)

**Player inspector** (`openPlayer(pid, {week})` in `site/assets/app.js`). One panel for every player: a side panel on wide screens, a full sheet on phones.
- Opens from any element carrying `data-pid` (award chips, franchise player cards, matchup jersey tiles, lineup rows, timeline rows, homepage MVP chips) by click, Enter or Space, from search, or from a link ending `#player=<id>`. Back or Escape closes it and focus returns to what opened it.
- Data: `site/data/player_log.json`, written by `scripts/build-canonical.mjs` (every player in Sleeper's file with a position: name, eligibility, NFL team, number, status, league owner, points for each completed week, total, rank per eligible position, plus the same `basis` block as `ranks.json`). A `null` week means no game on record; it is shown as a dash, never as zero.
- The panel always shows current information and says "through Week N". Opened from a past week (`data-pweek`), it adds a separate line with the rank as it stood after that week, read from `ranks.json`.
- "What this rank means" lists measure, scoring, population, position rule, ties and source from the data file, so the wording cannot drift from the calculation.
- Not included: PPG rank, weekly rank, projection rank, snap or usage data (not in the data we fetch).

**Search** (`openSearch()`; the Search button in the header). Players, franchises, managers, former team names and former managers, in separate groups. A match on a former name says so.

**Game-day scores** (`overlayLive`, `startLivePoll` in `app.js`).
- While the fantasy week is in progress, every page that uses `loadLive()` reads `api.sleeper.app/v1/league/<id>/matchups/<week>` in the visitor's browser (read-only, confirmed reachable from the live site on Nov 14) and lays the scores over the built data. Team totals, player points and timeline windows are replaced; the live expectation is recomputed with the build's own rule using `live_sd` that `build-weekly.mjs` now writes per game.
- Between builds a game window's state is advanced by the clock (started → live, 5 hours after kickoff → final) until the next build confirms it from the schedule. If a starting lineup changed since the build, the expectation is left as built.
- The bar at the bottom shows the source and time; it is rechecked every 3 minutes while the tab is visible. When scores change it offers "Show new scores" (a reload), and reloads by itself when the visitor returns to the tab. If Sleeper can't be reached, the page keeps the built numbers and the bar says so.
- Full rebuilds now also run every 20 minutes during game windows (extra cron lines in `refresh-and-deploy.yml`). GitHub may delay scheduled runs; the browser overlay does not depend on them.
- Tests block `api.sleeper.app` so they read built data only; the overlay is tested with simulated responses (unchanged scores must reproduce the build exactly; changed scores must appear; failure must keep built scores and say so).

Status: inspector, search and overlay implemented and tested in Chromium at 390px and 1280px. Not tested in Safari/WebKit or on a physical phone. The overlay has not been observed during a real live game window yet.

## Rooting guide and scenario A/B (Nov 14, 2026)

Both live in the War Room (`site/playoffs.html`, `drawR()`, section `#rooting`, compare block `#compare`).
- **Rooting guide.** For the chosen franchise, every other game this week is simulated twice (each side winning) on the same 4,000 simulated seasons (`simulate(..., 4000, seed)`; the new optional `seed` argument makes paired runs comparable). The gap is what that game is worth. Gaps under 2 points show "No preference". Measure can be playoff chance, first-round bye or top-five seed. Tapping a result fixes it in the page-wide scenario. "If the week breaks its way / if nothing does" forces every stated preference plus the franchise's own game. It runs on top of any scenario already fixed and is then labelled Hypothetical.
- It describes standings math only: no lineup, trade or waiver suggestions.
- **Scenario A/B.** Save the currently fixed results as A or B (kept in `sessionStorage` key `nyc.scen`, this tab only), then compare Now / A / B for the chosen franchise and, in a fold, for all twelve. Each column is an 8,000-season run with its own seed, so differences of about a point can be noise (stated on the page).
- Known limit: both use the season-strength model for this week's games, not the live lineup forecast, so points already scored this week are not reflected.
- Tests: regression checks that every other game is listed, each verdict matches its bars, tapping fixes the result, and a saved scenario survives a reset. Chromium only.

## Pick history (Nov 14, 2026)

- `scripts/build-canonical.mjs` writes `pick_chains` and `pick_chain_basis` into `canonical.json`: for each of the 144 future picks, the trades that moved it in time order (trades now carry `at`, Sleeper's completion timestamp), what every franchise received in each trade, and `complete`. A chain is complete only if it starts at the original franchise, each step leaves from where the last one delivered it, and it ends at the holder in Sleeper's traded-picks record. On Nov 14: 144 picks, 33 moved, 0 incomplete, from 105 trades (2022–2026). An incomplete chain is published as incomplete with a notice; nothing is filled in.
- `openPick(key)` in `app.js` opens the history from any element with `data-chain="<season>-<round>-<original roster>"`: franchise pick boards, the Draft Room every-round grid and round-one pick detail, and "Full history" in the rivalry picks layer. Players in a trade open the player inspector.
- If a franchise had a different manager in the trade's season, the step says who ran it then.
- Not included: where a pick will fall (that is the Draft Room's simulated board), pick values, or any judgement of who won a trade.
- Tests: chain integrity against current holders, dialog content, 390px fit, focus return, untraded-pick wording. Chromium only.

## Since your last visit, and sharing (Nov 14, 2026)

- Homepage section `#since` (`since(now)` in `site/index.html`), under the my-franchise panel. `localStorage['nyc.seen'] = {prev, cur}`; each is `{at, week, data, seeds, odds}`. A new visit begins when the page opens more than 3 hours after the previous visit began; `prev` is then what the device saw last time. Nothing leaves the device.
- Lists only real differences: weeks that became final (with the chosen franchise's result), a seed change, a playoff-chance change of 3+ points for the chosen franchise, the biggest move elsewhere (8+ points), trades completed since (`trade.at`), and a film re-render (`editions.json.rendered_at`). Odds lines are tagged Simulated. First visits, unchanged data and the time machine show nothing. Dismiss clears `prev`.
- Player inspector: "Share this player" uses the device share sheet where the browser has one (`navigator.share`), otherwise copies the link. The share sheet itself was not exercised in tests (Chromium on Linux has none).

## Game-day view (Nov 15, 2026)

Shown inside each matchup on `week.html` while the week is in progress (`WK.in_progress`); before kickoff the page is unchanged. Code: `site/assets/gameday.js` (`gameDayHTML`, `gdStats`, view state `GD[i]`) and the handlers in `preview()` in `week.html`.
- **Strip:** Scored · Expected final (with a "likely" range of about two outcomes in three, from `live_sd` × √unplayed share) · Players remaining (to play / playing / done, plus projected points yet to start). Definitions sit in a fold under the strip. Expected final and win chance are labelled estimates.
- **Overview:** who leads, starters yet to finish (largest projection first), the next kickoff window, and the windows still to come with each side's projected points.
- **Lineups:** both lineups with filters by game state and position.
- **Timeline:** the existing kickoff-window chart, pregame versus current win chance, and a score-update log.
- **Score-update log:** Sleeper gives running totals only. `_liveLog()` in `app.js` records differences between two readings of a team's total (sessionStorage, this tab). A drop is labelled a stat correction. Nothing describes a play.
- **Updates in place:** `startLivePoll` calls `window.onLiveScores` (set by `week.html`) instead of offering a reload. Numbers change where they are, changed numbers get a brief highlight (an outline instead when reduced motion is on), the viewport is re-anchored and keyboard focus is kept. If the Lineups tab of an open matchup is on screen, the table is left alone and an "Update the table" control appears. A hidden status line announces changes for the followed matchup only.
- **Follow:** `localStorage['nyc.follow']`; defaults to the remembered franchise's matchup. A card at the top carries its score and opens it. Matchups are not reordered, so `#m<n>` links stay valid.
- The pregame headline, story and "how each side wins" move into a "Pregame preview" fold during the week.
- Limits: game states between full builds move by the clock; lineups are as of the last full build; the log starts when the page is opened.
- Tests: values against data, counts, estimate labels, keyboard tabs, filter, update without reload/scroll/focus change, agreement across strip, chip and summary, deferred table, log wording, follow, 390px. Simulated Sleeper responses, Chromium only. Not yet observed during a real game window.

## Spacing and dividers (Nov 15, 2026)

Requested: pages felt crowded; roughly double the space between items and add light separation.
- One block at the end of `site/assets/app.css` ("Rhythm layer"). Two sizes: `--gap-sec` (between sections, 30–46px, applied as margin + hairline + padding) and `--gap-item` (between cards in a group, 18–24px). Rules are prefixed with `body` so they override the older per-page rules without editing them.
- Sections (`.blk`, `.band`, `.two`, `.fold`, `.fd`) get the larger rhythm and a hairline between them; two-column groups get a rule between columns on desktop and a divider when they stack on phones; card groups get wider gaps; rows that had nothing between them (playoff picture, roster list) get hairlines; body text line-height is 1.55.
- Also fixed: the home panel's `.mine` rule was leaking onto Draft Room cards marked `.mine`, which made the gaps between draft cards uneven.
- To tune the whole site, change the two variables. To exempt something, add a more specific rule after the block.
- Pages are longer as a result (about 5–9% on phones).

## Cache, shared picker, rivalry card (Nov 15, 2026)

- **Stale stylesheet on phones.** The spacing pass looked unapplied on a phone because the browser kept the old `app.css`. The deploy job now rewrites every `assets/*.css|js"` link to `...?v=<commit>` before upload (`Version the stylesheet and script links` in `refresh-and-deploy.yml`); the repo's HTML is unchanged. `app.js` finds its own path with `script[src*="assets/app.js"]` so the suffix is harmless.
- **Rhythm layer, second pass:** Franchise HQ and "Season leaders" get the section divider; button rows get space above and between; award cards no longer stretch to the tallest card.
- **One franchise picker** (`franchiseBar(el, c, {value, onPick, none, label, light})` in `app.js`): crest + manager pills, alphabetical, same label on every page. Used on Pulse (`#fbm`), Matchups preview (`#fbw`), Playoffs (`#pk`), Draft (`#pk`), Teams (`#fb`), Rivals (`#fb`, sets the first franchise), the race page (`#fc`) and the timeline (`#mef`). Any pick stores `localStorage['nyc.team']`; every page opens on it. A link with `?f=` still wins for that view. "None"/"All twelve" clears it. `franchise.html` with no `?f=` opens the remembered franchise.
- **Rivalry share card** (`site/rivalry.html`, `paint()`): league navy field with each side's colour as a glow, the league logo in the masthead, the same medallion crests as the rest of the site (`crestCanvas`, with title stars), a gold-framed series plate, the red/white/blue rule, an active-streak banner with the last eight results as pips, and medals in gold/silver/bronze tiers with a "×n" tag. Medal rules (all from results): Hot Streak, Title Game, Unbeaten, Season Ender, Dynasty Run, Streak Breaker, Blowout, Photo Finish, Firepower, Sweep, Nail-Biters, Robbed, Last Word. Medal art and names are original to this site.

## Nov 15, 2026: game-day tabs, card colour key, share links, badges

- **Game-day tabs:** Overview removed at the commissioner's request. Timeline is first and the default; Lineups is second. The strip (scored / expected final / players remaining) is unchanged.
- **Rivalry card colour key:** two franchises can have nearly the same colours (Soham and Achal), so every bar, dot, ribbon and label on the card uses a fixed key: first franchise blue, second red, with a matching bar under each name. Crests are unchanged and each side's own colour remains only as the glow behind its crest. The card now lives in `site/assets/rivalcard.js` (`rivalryCard(canvas, c, L, A, B)`), shared by `rivalry.html` and `week.html`.
- **Share links in a matchup:** "Matchup image" and "Rivalry card" at the top of every opened matchup download the poster and the rivalry card as PNGs (`data-dlposter`, `data-dlrival`, via `exportButton`/`savePng`). If two franchises have never met, the rivalry link says so.
- **NFL team logos: not added.** The commissioner asked to hotlink team logos from ESPN's image CDN. The request itself notes that public distribution needs a licence and this site is public, so the earlier finding stands. Instead the original team badge was made bolder (team colours, stripe in the second colour, larger). The switch described under "NFL team identity" still exists if permission is ever obtained. Films do not draw team badges yet.

## Franchise header consistency (Nov 15, 2026)

All twelve franchise pages now share one header layout: back link, previous/next in two equal columns, picker, crest left (same size) with the kicker and name to its right, stats grid, cinematic button. Each theme keeps its own typeface. The name is fitted by `fitName()` in `franchise.html` to at most two lines with a per-typeface scale (Cinzel 1, Bebas 1.36, Orbitron .84; Advaith's page is the reference the commissioner chose) so they read as the same height. Cause of the old mismatch: `fontOf()` sets `font-size` in em on the h1 itself, which resolves against the parent's size, so Bebas and Orbitron names rendered at about 19px.

## Original NFL team badges: review set (Nov 15, 2026) — NOT on the site yet

- `src/nfl-badges/build_review.py` holds 32 original emblems (city and fan identity, never a club's mascot or mark), a typeface per team from six open-licence faces (Graduate, Russo One, Alfa Slab One, Righteous, Rye, Staatliches; SIL OFL, to be self-hosted from the `@fontsource` packages), and colour rules. It writes `src/nfl-badges/badges.json` and a review sheet (`review-sheet.png`).
- Agreed with the commissioner: large patch (emblem + abbreviation) for films and feature spots; beside player names only the abbreviation in the team's typeface on its colours.
- Awaiting approval of the full set before wiring into `nflBadge()` and the film engine.

## Team badges approved and wired in (Nov 15, 2026)

- The commissioner approved the 32-team set (`src/nfl-badges/badges.json`, review sheet beside it). His changes: Cincinnati claw marks, Dallas ten-gallon hat, Chargers power plug, Minnesota longship, Denver mountain peaks in solid black. Chicago uses the city-flag star (the Bean is a copyrighted sculpture) and Kansas City the fountain (a headdress was declined).
- **Site:** `python3 src/nfl-badges/apply.py` writes the `NFL_BADGES` block into `site/assets/app.js`. `nflBadge()` is the small tag (abbreviation only, team typeface, team colours) used beside player names everywhere it was used before; `nflPatch()` is the large patch with the emblem, used in the player inspector header. `badgeCanvas()` in `matchup.js` uses the same typeface on the matchup poster. Six typefaces are self-hosted in `site/assets/fonts/` (SIL OFL, notice file included).
- **Films:** `teamPatch()` in `src/engine/core.js` draws the patch on each player shot; `build_cinematics.py` passes the needed badges in `CFG.badges`; the fonts are embedded in `src/engine/fonts.css`. Verified on local stills. The published films change at the next render (Wednesday, or run the "render-films" workflow by hand). The documentary does not show patches.
- To change a badge: edit `build_review.py`, run it, run `apply.py`, commit.

## Names aligned beside team tags (Nov 15, 2026)

Team tags differ in width because each team has its own typeface. `nflBadge()` now wraps the tag in `.nbs`, a fixed-width slot (3.45em: the widest tag plus a gap), so the text after a tag starts at the same x in every row (lineups, timeline windows, franchise player cards, awards, search). The tags themselves are unchanged. Measured: one distinct name x-position per list.

## Pulse restyle and a real Teams page (Nov 15, 2026)

- **Teams tab.** New `site/teams.html`: the twelve franchise cards (moved off Pulse; `franchiseCard()` in `app.js`), with the picker. `nav()` sends Teams to `teams.html` when no franchise is remembered and to that franchise's page when one is; both show the tab as selected. "← All franchises" on a franchise page goes to `teams.html`.
- **Pulse (`index.html`).** Navy masthead with the league logo and the red/white/blue rule (`.top.mast`); scoreboard first, one card per game with a row per franchise (crest, record, score, leader emphasised; `.sb2`/`.sbr`); playoff picture and power rankings as two cards with crests, coloured momentum pills; a tri-colour tick on each section heading; "The twelve" crest grid in place of the big franchise cards. Order: masthead, picker, my franchise, since last visit, this week, matchup of the week, tables, rivalry spotlight, awards, season so far, the twelve, films, standings.

## One look across every page (Nov 15, 2026)

- **Masthead:** every page opens with the same band (`section.band.dark.hero-w`, class `mastb` where newly added): navy with the blue and red league glows, Bebas title, and the red/white/blue rule. Applied to Pulse, Matchups, Playoffs, Draft, Teams, Rivals, The race so far, Timeline, Archives, and both film pages. Franchise pages keep their own colours and take the same rule under the header.
- **Section headings** carry the three-colour tick on every page; cards share a 12px radius.
- **Film pages** (`cinematics/`, `documentary/`) now use `app.css` and the site navigation (`nav('Archives','../')`) instead of bare back links. Cinematics cards use class `cc` (not `card`, which has a glow pseudo-element in app.css).

## Timeline windows show scored and projected (Nov 15, 2026)

In the Timeline tab, a kickoff window that has started (in progress or final) now shows points scored as the large number with "proj" beneath, per player and per side; the summary says "in progress", scored so far and the window's projection. The chart counts the larger of scored and projected for a window in progress (same rule as the expected final). Upcoming windows still show projections, labelled. Added Sunday-morning rebuilds (13:00–16:59 UTC) for early kickoffs. Regression tests that compare the page with built data now hold the page clock at build time.

## Review fixes (Nov 15, 2026) — see docs/SITE_REVIEW_2026-11-15.md

1. Timeline: in-progress season tile reads "Week 17 · Title game still to come".
2. Momentum labels shown as "Scoring up"/"Scoring down" (`momLabel()` in app.js; data labels unchanged) with the rule in "How this is ranked".
3. Pulse my-franchise panel is one compact strip of three rows on phones (`.strip3`).
4. Pick-board cells are 44px (were 38px): Draft Room and franchise pages.
5. Archives: all-time table and final standings show six rows on phones with "Show all twelve"; trades beyond the latest five fold; darker gold stars; larger tap area on inline links. 14.2 → 9.5 phone screens.
6. Story-kind chips darkened for light backgrounds; labels under 12px raised to 12.5px.
7. `jumpIndex()` in app.js adds a "Jump to" row under the masthead on Pulse, Playoffs, franchise pages and Archives, built from the page's own section headings.
8. Race page gauntlet colours darkened (white text now passes 4.5:1).
9. Safari/iPhone: still untested by the builder.
Re-measured: small tap targets Draft 178 → 1, Archives 48 → 2, franchise 18 → 0; contrast failures Race 30 → 0, Pulse 3 → 0.

## Nov 18, 2026
- Pulse: the rivalry spotlight no longer repeats the matchup of the week; it picks a different rivalry game from the slate or is omitted.
- Films: the Wednesday 11:40 UTC schedule had not fired by 13:27 UTC on Nov 18 (GitHub delays scheduled runs; the 6-hourly refresh was also running over an hour late). Added a backstop step in `refresh-and-deploy.yml` ("Re-render the films if a new week has finished"): when `canonical.through_week` is ahead of `editions.json` and no render is queued or running, it dispatches `render-films.yml`.

## League bulletin at the top of Pulse (Nov 18, 2026)
- **Notices:** `src/config/announcements.json` (instructions inside the file). `build-canonical.mjs` copies valid entries to `canonical.notices`; `bulletin()` in `index.html` shows them above the franchise picker with a countdown. A dated notice disappears the day after its date; `show_from`/`show_until` override. Current entry: league event, Dec 6 2026, location to be announced.
- **Trades (automatic):** any trade completed in the last 7 days (newest three) appears there with what each side received, linking to the trade ledger. Marked "Major trade" by rule: a first-round pick moves, or a player ranked top 12 at his position this season.
- Hidden in time-machine views. To edit without Claude: open the file on github.com, pencil icon, change, commit.

## New trades on Pulse within minutes (2026-11-18)
- Cause of the gap: a trade completed between data builds was invisible until the next build, and GitHub skipped a scheduled run.
- `site/index.html`: on each Pulse load the browser reads `/v1/league/{id}/transactions/{current_week}` and the following week from Sleeper (read-only, once per load, 6s timeout, silent on failure). Completed trades not already in `canonical.trades` are added to the bulletin, marked "just in from Sleeper". Player names come from `player_log.json`.
- `.github/workflows/refresh-and-deploy.yml`: base schedule is hourly (was every 6 hours). Game-window schedules unchanged.
- `tests/regression_test.py`: simulated fresh trade must appear on Pulse.
- Not tested: Safari/iPhone; a real fresh trade on the live site.

## Trade card day label (2026-11-19)
- Bug: "today/yesterday" counted 24-hour blocks, so a trade from the previous afternoon still read "today" the next morning. Now counts calendar days in Eastern Time (`site/index.html`, `bulletin`). Regression check added with a frozen clock.

## Live week by the clock; Dev v Taylor tag removed (2026-11-19)
- Bug: pages only read live scores when the build had set `week_in_progress`. On Thursday night every scheduled build after kickoff was skipped by GitHub, so the site stayed on projections. `overlayLive` in `site/assets/app.js` now also goes by the clock: once the first kickoff in `weekly.json` has passed it asks Sleeper and, if Sleeper answers, treats the week as live. A page left open before kickoff reloads itself 90s after kickoff.
- Still build-dependent during a skipped build: standings-derived items, awards, timeline window states confirmed by the build.
- `src/config/rivalries.json`: removed Dev (4) v Taylor (11) at the commissioner request.
- Regression checks added. Not tested on Safari/iPhone.

## Deploy retries (2026-11-24)
- From Nov 24 00:57 to 11:00 UTC four deploys failed at `actions/deploy-pages` with "Found 0 artifact(s)" right after a successful upload (GitHub-side lag). Data was built and committed but not published, so the site showed pre-Monday-night data. A manual run at 18:18 UTC succeeded.
- `refresh-and-deploy.yml` deploy job now waits 20s after upload and retries the deploy twice (after 60s and 180s).
- Separate, unsolved: GitHub skips many scheduled runs (none between 11:00 and 18:18 UTC on Nov 24).

## Mobile bottom bars and odds bars (2026-11-30)
- `.tabbar` fully opaque (page text showed faintly through it on iPhone). `--tabh` now measured in `app.js` so the live-score strip sits flush on the tab bar (a sliver of page showed between them). Pulse odds bars mixed toward ink so pale franchise colours stay visible on the light card. Checked in Chromium at phone width only.

## Film pacing (2026-11-30)
- Commissioner: weekly films moved too fast to read. `src/config/films.json` now has `pace` (2 = each screen holds twice as long). `scripts/build_cinematics.py` `v2_plan` scales the conflict cards, player shots, moment cards and (partly) the outro; the opening title is unchanged. `scripts/build_documentary2.py` scales every shot`s bar count. Franchise films go from about 55s to about 105s; the documentary from about 85s to about 160-170s.
- First editions are untouched. `render-films.yml`: duration check widened to 40-330s, job timeout 150 min. Films roughly double in size (site about 630 MB of the 1 GB Pages limit).
- Checked by stills only (frames late in each longer hold still show full content). Audio not listened to.

## Records from completed weeks (2026-11-30)
- Builds failed from Mon Nov 30 07:57 UTC: the playoff-model check found a franchise with 8 wins on Sleeper but 7 in completed weeks (Week 12 still in progress). Nothing was published, so the site stayed on Sunday-night data. `scripts/lib-record.mjs` `settle()` now takes wins, losses, ties and points for the current season from the completed weeks` matchups (regular season only) in `build-canonical.mjs` and `build-league.mjs`, and logs when Sleeper differed. Why Sleeper ran ahead was not determined (the Sleeper API is not reachable from the workspace).

## Official scores ledger; documentary layout fixes (2026-11-30, late)
- CORRECTION to the "Records from completed weeks" entry above: that diagnosis was wrong and its fix (`scripts/lib-record.mjs`, now deleted) published wrong standings for about an hour. Sleeper's standings had NOT run ahead. Sleeper's matchup endpoint had changed two finished Week 11 scores (roster 10: 137.54 to 140.54; roster 12: 120.64 to 120.14) while Sleeper's standings stayed as they were. Deriving records from the endpoint flipped Manas v Vaibhav.
- Now: `scripts/official-scores.mjs` runs straight after `fetch-sleeper.mjs` in both workflows. Sleeper's standings decide. If fetched scores add up to the standings they are saved to `site/data/official/scores-<season>.json`; if not, the ledger's copy of the changed weeks is put back; if neither adds up the build stops and nothing is published. The 2026 ledger was seeded from the Nov 30 04:18 UTC data commit (a792268).
- Not covered: position ranks use Sleeper's NFL-wide stats file, which may include the late correction.
- Documentary (`src/engine/doc2.js`, `themes.js`): no moon in documentary city scenes (it sat under a crest and the chart legend); race caption moved between title and chart and shown for the whole shot; VS fully fades before FINAL/BY appears; THE LINE title and column headers separated. Checked by stills.
- Also: `back()` in `doc2.js` now returns exactly 0 before its start. Rounding left a tiny positive value, so star jerseys waiting above the frame were partly drawn across the title (visible for seconds at the slower pace).

## Rulebook and draft-day ballot (2026-12-01)
- New page `site/rules.html`, built from `src/config/rulebook.json` (hand-edited; instructions inside) via `canonical.rulebook`. Three parts: the ballot (topics going to a vote at the draft-day meeting), items the Playbook lists as open or proposed, and the rules by section with a status chip. `canonical.sleeper_settings` shows what Sleeper is actually set to beside the written rule.
- Rules were read from the Commissioner's Playbook 2026-27 PDF (Nihar's archive repo) and restated; the PDF is still linked, not copied.
- Ballot so far: trade deadline (Week 12 v Week 14) and a second IR spot. The page states the rule and the proposal only; it takes no side. A regression check guards that.
- Linked from the top of Pulse (bulletin card), the Draft Room header and the Archive links. Not a tab: the commissioner keeps the seven tabs.
- No voting on the site (static, no backend).

## Deep File features brought into the site, part 1 (2026-12-02)
Source: the commissioner's "NYC Dynasty Deep File" artifact. He asked for everything in it to be implemented, with the bracket on the Playbook rule (re-seeded every round, which `sim.js` already does).
- `scripts/build-lab.mjs` -> `site/data/lab.json` (in the refresh workflow after build-weekly): model backtest, Elo rating after every game since 2022, schedule multiverse, luck v all-play, bench (scored v best possible lineup, taxi included as in Sleeper's Max PF), ballot evidence.
- War Room (`playoffs.html`, section N): seed-by-seed odds grid, own-games tiles, Toilet Bowl odds (`simulate()` now returns `toilet`; format read off Sleeper's 2023-2025 loser brackets and labelled PROVISIONAL), model track record.
- `site/lab.html` "League Lab": time machine (Elo, play/drag), multiverse grid + luck bars, bench weeks + efficiency by season, methods. One highlighted franchise, finding-style headings, "How to read this" notes. Linked from Pulse, Archive and the War Room; not a tab.
- Rulebook: "What the records show" under each ballot topic (IR tags per roster; trades by week; playoff field after Week 12 v final). Counts only, no verdict.
- Still to do from the Deep File: draft audit, waiver audit, trade court, scouting report, position-by-position, talent map, roster map, rank profile. Market value needs FantasyCalc (third party, untestable from the workspace). Lineup check and offseason plan are forward-looking advice, which the commissioner's standing rule forbids; held until he confirms.

## Deep File features, part 2 (2026-12-02)
- `build-lab.mjs` part 2: positions (starter points a week v league), talent (top-ranked players by owner, from ranks.json), draft audit (192 rookie picks; points above replacement per season v picks within four slots), waivers (current season only; Sleeper history for earlier seasons holds trades only), trade court (each side credited with what its new players and the rookies its received picks became produced in its own lineup; pieces traded on are not followed; no market values), weekly scores. Replacement = 20th-percentile start at the position that season.
- `lab.html` now also has: rank profile, weekly scores, position by position, who owns the best players, draft room audit, waiver wire, trade court.
- NOT built: roster map (age v value, how acquired), manager scouting report beyond weekly scores, trade trees, market value (FantasyCalc is unreachable from the workspace so it could not be tested), lineup check and offseason plan (forward-looking advice; against the commissioner's standing neutrality rule until he says otherwise).

- 2026-12-02: the commissioner could not find the new pages (no tab, and the Pulse link was a small button far down). Added a League Lab card to the top-of-Pulse bulletin next to the Rulebook card.

## Declutter pass (2026-12-02, late)
Commissioner: the site looked "clunky and cluttered"; in the War Room you had to scroll away from your picks to see what they changed. Method used: measure every page at phone width (screens tall, word count, section count), then cut or fold.
- War Room rebuilt around ONE simulator block (`drawSim` in `playoffs.html`): week tabs, six two-sided game cards, and the seed-by-seed results table directly underneath (side by side on wide screens). A sticky bar shows the chosen franchise's before and after with a Clear button. Own-games tiles and "other results that move X" sit under it. Removed: the win/lose table, the long rooting-guide cards, "Compare scenario A against B", the league-wide race list with its week stepper, the road-ahead cards, the draft teaser. Kept lower down: bracket, Toilet Bowl, the season path chart (now its own section), details (track record moved here). Phone height 11,233px -> 6,247px.
- League Lab: one chapter on screen at a time, sticky chapter chips, previous/next pager (hash-driven). 14,723px -> 1,500-3,000px per chapter.
- Pulse: one trade card (with "and n more"), Rulebook and Lab as two small side-by-side links, power rankings and season leaders folded, two awards and two season-so-far weeks shown, "The twelve" grid removed (Teams tab). 11,950px -> 7,297px.
- Draft Room: the other eleven boards folded. 10,932px -> 5,555px. Rulebook: rule sections are accordions. 7,229px -> 4,722px.
- Not yet reviewed in the same way: franchise page (8,784px), timeline (8,034px), archives (8,103px), matchups (6,180px).

## Declutter pass 2: franchise, archives, timeline, matchups, race (2026-12-02)
Same method: full-length phone captures of each page, then cut or fold.
- Phone tables (`.stk`): each row is now a title line plus one line of inline labelled values, not a tall card with a label above every value. Affects franchise head-to-head and history, archive all-time table and final standings, and any other `.stk` table.
- Franchise page: five player cards then "Show all 10"; the six playoff tiles in three columns (`.big3.six`); two long notes behind "How to read this". 8,784px -> 6,783px.
- Matchups: every game starts as a summary card so the whole slate shows at once (a deep link, or the followed game on game day, still opens). 6,180px -> 3,043px.
- Timeline: with "Everything" selected, a week holding three or more trades shows them as one line that expands. 8,034px -> 5,885px.
- Archives: tighter newsletter library rows plus the compact tables. 8,103px -> 6,229px.
- Race page: schedule gauntlet in two columns on phones; the long chart note behind "How to read this". 4,860px -> 3,923px.
- Site test warnings fell from 33 to 15, with 0 critical. Rivalry, Teams and the film pages were looked at and left as they are.

## Visual pass (December 3)

Reviewed every page at 390px and 1440px from screenshots. Changes are presentation only; no data, model or live-update code changed.

- Tables turned into visual forms: Archive champions (trophy cards), all-time table (win-share bars), records (tiles); franchise head-to-head (win/loss split bars) and history (season columns).
- Fixed: award cards had ~70px dead space (chip row was a `<footer>` inheriting page-footer padding); League Lab rank profile lost its top-four/bottom-four colours after a class rename; week-by-week legend showed a green swatch that matched no bar; history columns were uneven and tags overflowed.
- Schedule gauntlet uses one pale-to-rust scale instead of green-yellow-red.
- Phones: a heading's aside and a fold's aside sit under the title instead of wrapping mid-line; odd tile at the end of a two-column grid spans the row; balanced headline wrapping.
- Wide screens: Pulse power rankings and season leaders open by default; Archive all-time table and records sit side by side; timeline column capped at 920px; rank profile in two columns; franchise player cards three per row.
- Verified in Chromium only (regression 0 failed, site test 0 critical / 15 warnings, playoff model 29 checks). Not tested: Safari/iPhone.

## Clean lines, share sheet and folding sections (December 3, second pass)

User feedback: text clipping and stray second rows; a chart whose meaning was unclear; downloads landing in Files instead of showing the image; site still cluttered and hard to navigate. He asked for research first.

Research used (and what it changed):
- Baymard, "Avoid horizontal tabs": the cause of long pages is secondary content; on phones use collapsed sections whose titles act as the page's contents, on desktop keep sections expanded. Tabs only for 2–3 subsections, never scrolling sideways.
- NN/g, tabs and accordions: few tabs, plain one- or two-word labels, default = most important, accordion headings as a mini table of contents, remember open state.
- Shneiderman via Observable/Toptal: overview first, details on demand.
- Apple Sports reviews: a scoreboard you read without drilling.
- web.dev Web Share: `navigator.canShare({files})` then `navigator.share`, with a download fallback.

What was built:
- `data-sx="open|closed"` folding sections (app.js `sxInit/sxSet/sxReveal`, CSS `.sx`): on screens under 1000px a closed section shows its heading only; tap opens in place; state kept in sessionStorage for the visit; a hash link or "jump to" target opens its section; 1000px and wider shows everything open. Heading must be a direct child h2/h3/h4. Applied on Pulse, War Room, Draft, Franchise, Rivalry, Race, Archive.
- Franchise picker is one row on phones (`.fb-cur`, opens the twelve). "Jump to" chips are hidden on phones (the folded headings are the contents). League Lab chapters are one select on phones.
- Pulse: notices are compact rows; this week's six games are a two-column scoreboard; Rulebook/Lab/Timeline/Teams links moved to a "More" list at the foot (the ballot keeps a notice row at the top).
- Matchups: compact cards (one tag, no "tap for" line), two tabs plus the week select in one row; "The Stakes" link removed (duplicate of the Playoffs tab).
- Rivalry: the pair and its share card come first; the one-franchise league map is a folded section below (open when no rival is chosen).
- Franchise: "Still to play" is rows, not a table; "Season by season" is one bar row per season.
- Every image export (matchup image, rivalry card, charts) opens full screen in the viewer with "Share or save" (system share sheet) where the browser supports sharing files, plus a file link. No silent download to Files.
- Running-score chart (was "When it swings"): names in the key and on the end labels, a one-line explainer, window buttons as one row. End labels no longer collide (the higher line is labelled above, the lower below).
- Rivalry card: four medals draw 2×2 instead of 3+1.

Tests: `nyc.openall=1` in localStorage (set only by the regression tests' contexts) opens every section and the picker so content checks read the whole page; a separate block tests the real folded phone state, page lengths and widths. Site test opens folded things before clicking them.
Phone page heights after this pass (were 4,400–7,300px): Pulse ~3,900, War Room ~3,500, Draft ~2,600, Franchise ~2,200, Rivalry ~2,400, Race ~2,300, Archive ~2,000, Matchups ~2,300.
Not tested: Safari/iPhone, and the share sheet itself (headless Chromium has no share target; the button is feature-detected).

## Roster Map, Trade Trees, directory and confirmed Toilet Bowl format (December 3, third pass)

- **Toilet Bowl format confirmed by the commissioner** (loser advances; seeds 11 and 12 sit out the first week). "Provisional" removed from the War Room and from `sim.js`.
- **Market values come from DynastyProcess open data, not KeepTradeCut.** The user asked for KTC. KTC's FAQ says there is no API, that scraping values "is expressly forbidden by our Terms and Conditions", and that reproducing its values in other tools is forbidden. DynastyProcess (github.com/dynastyprocess/data) publishes `values.csv` and `db_playerids.csv` "for the purpose of supporting apps and developers", refreshed weekly from FantasyPros expert consensus; it is on GitHub so both the workspace and Actions can reach it. `scripts/fetch-values.mjs` writes `site/data/market/values.json` (a failed download keeps the last copy); `scripts/build-values.mjs` writes `site/data/market.json` (rosters with value and age, pick values, all 114 trades with where each piece is now). Both run in the deploy workflow after build-lab.
  - 1QB values. Offensive players and picks only: IDP and kickers have no value and are counted as "unvalued", never as zero in the copy.
  - Next year's picks are priced Early/Mid/Late by today's standings (13 − seed: 1–4 early, 5–8 mid, 9–12 late); the year after by round; later years use that same round value; rounds past five have none.
  - Neutrality: both pages describe (what a market says, where a piece went). No verdicts, no "winner", no suggestions.
- `site/values.html` (Roster Map): league scatter of value-weighted age v total value; one roster's players by age and value; value by position and the full list are folded sections.
- `site/trades.html` (Trade Trees): season select and franchise filter; one collapsed card per trade; each piece says kept / traded on (links to and opens that trade) / became a drafted player / no longer rostered; "worth today" per side. Multi-team trades show every side.
- `site/more.html` and `directory()` in app.js: a numbered list of the eight pages outside the first six tabs, in two groups. The seventh tab is now **More** (was Archive); Archive, Lab, Rulebook, Films, Timeline, Race, Trade Trees and Roster Map all sit under it and highlight it. The same list is the foot of Pulse. Modelled on bdge.co's home page, which lists its tools as short numbered entries; only that page's text could be read from here (it is rendered in the browser and the host is blocked), so the visual design was not copied or seen.
- Class-name collisions caught by the layout test while building this: `.tt`, `.pk`, `.pp` already existed. New names: `.trd`, `.pkk`, `.ppl`.

## One league table, scoreboard cards, unpriced players (December 4)

User feedback from 13 iPhone screenshots: the same thing (standings, odds, power rankings) drawn differently on different pages, plain text lists, misaligned text, the "Marquee Rivalry" tag box hanging below the Live chip, defensive players showing as 0 in trades.

- `leagueTable(c, rows, opts)` in app.js (CSS `.lt`): the single layout for any ordered list of franchises: rank, crest, manager + one sub-line, and on the right either odds with a bar, a record, or a move arrow and chip. Used for Pulse standings (which now carry the playoff odds; the separate "playoff picture" and "Full standings" lists are gone), Pulse power rankings, recap standings and power rankings, the Race page side panel (rows select a franchise there), Archive final standings. Old `.odds`, `ol.pr`, `#stand` markup removed from those pages.
- Matchup cards (`.gc2` in week.html): tag and status on one line; two team rows with crest, name, score; win bar; one caption. The status says what the big numbers are: Projected, Live (real score, with expected final in the caption), Final. Later weeks use the same card with win chance.
- Recap order is results, standings, then awards (three shown, button for the rest).
- Race page: sub-navigation row and instructions removed; on phones one franchise is drawn in white and the rest in grey, the rank chart names each line at its end, swing rings only on wide screens.
- Trade Trees: a player the market does not price shows "not valued" plus his position rank and points in this league's scoring (from ranks.json, via build-values.mjs `rk`/`pts`). A side that is all unpriced says "not valued"; a mixed side says "N plus 1 piece the market does not price"; a trade with any unpriced piece gets no comparison bar. Compared trades show each side's total at the ends of the bar. Roster Map lists unpriced players in their own folded section.
- Also: War Room "certain this week" is a compact list and the wide "All the numbers" table is hidden on phones (the seed table covers it); Rivalry "Every meeting" is score lines with a split bar; League Lab draft lists are bars; Roster Map labels use leader lines instead of overlapping; crest gradient ids renamed `emg*` (they collided with `#m0` matchup ids); Pulse "your franchise" card has one Change control.
- Nothing was estimated for defensive players: no source prices them, and an invented number would have looked like data.

## Playoff mode, stage-matched draft audit, clean-up (December 5)

- `scripts/build-postseason.mjs` writes `site/data/postseason.json`: the bracket by the Commissioner's Playbook (seeds 1 and 2 sit out; re-seeded each round; fifth and third place games; Toilet Bowl where the loser advances and seeds 11 and 12 sit out Week 15). `phase` is `regular`, `playoffs` or `complete`. Sleeper's own bracket does not re-seed (`playoff_seed_type: 0`); when the two differ the game carries `sleeper_pairs_differently` and the site says so.
- `scripts/test-postseason.mjs` checks that file against the rules on every deploy. Tested by hand against a pretend postseason (weeks 15, 16, 17 and complete) built from this season's real scores; no page raised an error at any stage. That fixture is not in the repository.
- Pulse, Matchups and the War Room switch on `phase !== 'regular'` (`loadPostseason`, `postseasonHTML` in `app.js`). `g.stakes` is null in the postseason; both pages guard it.
- Draft audit (`build-lab.mjs`, `lab.html`): each pick is compared with picks near the same slot at the same career year; the current rookie class is shown hollow and is not counted.
- Roster Map: each position bar is scaled to the league-best roster at that position.
- The private event notice was removed from `src/config/announcements.json`. Do not put it back.
- `app.css`: 156 rules that no page, script or data label uses were removed (181 KB to 169 KB). Before and after screenshots of 16 routes at two widths matched. The file is still layered; a full rewrite was not attempted.
- `.github/workflows/webkit-check.yml` runs the regression checks in WebKit on GitHub after site changes. It reports only and never blocks a deploy. `tests/regression_test.py --webkit-only`.
- Page counter: `PAGE_COUNTER` at the top of `app.js` is empty, so nothing is counted. Put a GoatCounter site code there to turn it on.
- Trades are listed in one place, Trade Trees. The Archive's trade log is now a link to it; Pulse and Timeline link to it.
- Not done: a single player-list design across franchise page, Roster Map and Draft Room; desktop declutter; outside scheduler (needs the owner's GitHub token).

## One player list, rivalry meeting tags, wide-screen folding (December 5, second pass)

- `playerList(rows, opts)` in `app.js` (CSS `.vlist`, `.vl-h`, `.vl-g`) is the one list for players and picks. Used by the franchise page's Current roster (grouped Starters / Bench / Taxi / IR, league rank on the right) and both Roster Map lists (market value or points on the right). Rows open the player card. `build-league.mjs` now writes `player_id` on roster entries.
- Rivalry: the Landmarks and Receipts tables are gone. Record-setting games are tagged (`.mtg`) inside Every meeting; `.mfacts` carries next meeting, longest run and the count.
- Wide screens now fold the same sections phones do (`SX_WIDE` is true only for the test switch). `data-sxw="open"` opens a section by default at 1000px and up; power rankings on Pulse uses it. The franchise picker is the compact "Following … Change" control at every width.
- `body.wr #hero` margin now applies only to Pulse's `section#hero`; it had been putting a blank strip above the franchise page header.
- Reviewed and left alone: Rulebook, Timeline (already cards and rails).

## NFL Slate (December 6)

- `scripts/build-nfl.mjs` writes `site/data/nfl.json` from data the refresh already saves: every rostered player with the franchise that holds him and whether he is in that franchise's current lineup; each NFL week from the current one to 18 with games, kickoff times where known, byes, and the league pairings for that week (regular-season schedule, or the Playbook bracket, marked `provisional` until the regular season ends); the current week's Sleeper projections scored with league settings; points scored so far this week. Runs after `build-weekly` in both workflows.
- `site/nfl.html` is the eighth tab ("NFL"). List view: week chips, the followed franchise's games, one card per NFL game with a starter count per franchise and the league matchup with starters on both sides. Game view (`?w=13&g=DET-ATL`): league matchups in the game, then every rostered player grouped by franchise using `playerList`. Later weeks show current lineups and say so; league rank replaces projections there.
- It describes who holds whom. It must not recommend lineups, trades or pickups; a regression check looks for that wording.
- Team tags use the existing `NFLC` colour table. No NFL logos.
- The Matchups page's NFL slate chips link to the game views.
- Phone tab bar (December 6): two rows of four, icon beside a 15px label, 10px clear of the screen edges. `body` bottom padding is 112px plus the safe area; the live bar still sits on the measured `--tabh`.

## Film renders failing for a week (found December 12)

- Cause: `build-weekly.mjs` used `Object.groupBy` (added with playoff mode on December 5). The deploy workflow ran Node 22, the film workflow Node 20, so every film render failed at "Fresh league data" and the published films stayed at Week 12. The backstop in `refresh-and-deploy.yml` restarted the failing render on every refresh (over 100 failed runs).
- Fixed: the call is replaced; both workflows run Node 22 and `scripts/test-workflows.mjs` fails the deploy if they differ; the backstop waits six hours between attempts and prints a warning whenever the films are behind the site.

## Evergreen weekly films (December 13)

- A weekly film is re-rendered when what it is made from changes, not on a day of the week. `build_cinematics.py fingerprint` prints one hash per franchise (its full film config and cut plan, plus the engine files and `films.json`) and one for the documentary (season, last finished week, postseason phase, champion). `scripts/film_targets.py` compares those with `editions.json` on the films branch and lists the films that differ.
- `render-films.yml`: the plan job builds fresh data and renders only the listed films; nothing changed means nothing runs. Inputs `only` (named films, always rendered) and `force: yes` (all). Each render writes `<slug>-v2.json` (`inputs`, `through_week`, `season`, `rendered_at`); `editions.json` now has `films: { slug: {...} }`.
- `refresh-and-deploy.yml` runs the same comparison on every refresh and starts a render when any film is out of date, with at most one start every three hours. So a trade or an offseason roster change reaches the film within a few hours. The Wednesday schedule stays as a backstop.
- The last card and the end card follow the season: regular season = THE STAKES (simulated playoff chance); playoffs = THE POSTSEASON (bracket position from `postseason.json`); season complete = THE FINISH (champion, runner-up, third, last place, or seed). The second title line drops "N TO PLAY" and the race wording once the regular season is over. Checked by plan output and two stills on a pretend playoff state; not yet seen on real playoff data.
- Franchise page: "Film through Week N · made Dec 12" under the play button, plus "a newer one is on the way" when the film is behind the site.
- First editions (`<slug>.mp4`, `season-2026.mp4`) are untouched.

## Site frozen at the start of the playoffs; the postseason tower (December 16–17)

- The site stopped deploying on December 14. Cause: `tests/regression_test.py` waited for regular-season elements (the franchise page's "Still to play" forecast, the War Room simulator) that playoff mode removes, so every refresh failed its checks and nothing was published. Playoff mode itself had only been checked for page errors on pretend data, never against the regression suite.
- Fixes so this cannot hide again: the suite reads `postseason.json` and has a postseason block; it also lays three pretend later stages (`tests/make_postseason_stage.mjs`: w16, w17, done) over the real bracket and checks the pages at each. When a refresh check fails, the fetched data is kept as an artifact and on the branch `failed-data`, so the failure can be reproduced.
- `site/assets/bracket.js` + `bracket.css`: the postseason as one tower. The Summit (championship bracket, bright) climbs from the first round to the final and the crown; The Trenches (Toilet Bowl, dark) sink from the first round to the last game and last place. Root class is `psb` (`.bk` was already taken in `app.css`); parts are `bk-*`, the game sheet `bs-*`, the Pulse summary `bm-*`.
  - `Bracket.resolve(PS, picks, live)` carries results forward by the Playbook's rules (re-seeding included). `Bracket.chances` walks every remaining result: title chance and last-place chance per franchise.
  - Tap a game for the sheet (score or projection, win chance, what the result decides, series, links). Tap a seed to follow that franchise's path. "My picks" is a what-if kept in the browser and the link (`?picks=C1.3-C2.8`); it never changes the real bracket.
  - Connector lines are measured from the tiles and redrawn on resize. Live scores come from Sleeper every minute while a game is open.
- `playoffs.html` mounts it in `postMode`; the Pulse shows `Bracket.summary` in place of the weekly scoreboard; the franchise page's two race sections become "The postseason" and "Next game".
- Rivalry page: the followed franchise now leads even when it was the default opponent.
- Second blocker the same night: `official-scores.mjs` stopped every run because Sleeper's matchup endpoint changed a Week 14 score (roster 2, 132.44 to 132.94) while Sleeper's standings did not, and the ledger held only Weeks 1–11. The ledger was saved only when a fresh fetch agreed in full, which had not happened since the Week 11 change on November 30. Now the script also saves newly finished weeks when the ledger-corrected set agrees. Weeks 12–14 were added to the ledger from the 00:38 UTC December 17 fetch, which agreed with the standings.

## Playoff hype films and the fan vote (December 17)

- Hype films: `scripts/build_hype.py` (list | plan | stills | render) makes one film of about 40 seconds per playoff game whose two franchises are known, on the documentary engine with extra shots in `src/engine/hype.js` (card, tale of the tape, each side's top three starters by projection, what the result decides, forecast and "Who you got?"). Keep drawing between y 138 and 942: the engine letterboxes the rest. Output `site/hype/<season>-<game>.mp4|jpg|json`, 720p.
- `.github/workflows/render-hype.yml` renders the games that have no film for their pairing (`scripts/hype_targets.py`), publishes to the `hype` branch (one commit, replaced each time) with `site/hype/hype.json`, then starts a deploy. `refresh-and-deploy.yml` lays the `hype` branch over the site and starts a render when a game has no film, at most once every 90 minutes. A film is made once per pairing; its key also covers `hype.js` and `build_hype.py`, so changing the film re-makes it.
- The bracket shows a ▶ on a game with a film; the film plays inside the game's sheet. The sheet lives outside the bracket's redraw so live-score updates do not restart a film.
- Fan vote: Supabase project `nyc-dynasty-votes` (free tier, ref `yrpapwussetjohzepzvm`, in the owner's organization; created December 17). Table `public.votes` (season, game_id, voter, a, b, pick), row level security on with no policies; the public key can only call `vote_tally(season)` and `cast_vote(season, game, a, b, pick, voter)`. One row per browser id per game; a second vote replaces the first. A vote counts only for the pairing it was cast on. Voting closes in the page when the game has points or is final; the database does not know kickoff times, so that is not enforced there. There is no protection against someone clearing their browser storage and voting again, beyond the cap. The cap is 20 votes a game (changed from 5,000 on December 17 at the owner's request), enforced in `cast_vote`; a browser that has voted can still change its vote when the game is full. `VOTE_CAP` in `bracket.js` must match.
- In the page (`bracket.js`): the "Who you got?" panel lists the round's games; the split is hidden until this browser has voted or voting has closed. Tests replace the database with an in-memory stand-in, so no test vote is sent.
- `official-scores.mjs` (December 17, later): Sleeper's standings took the Week 14 corrections but still hold the old Week 11 score, so neither "all fetched" nor "all ledger" agreed and the refresh stopped again. The script now tries every mix of the weeks that differ and uses the one that adds up to the standings, preferring the endpoint's copy, and saves that to the ledger.

## The "Who you got?" share card (Dec 17)

- What it is: a 1200 by 630 picture of the week's playoff games (two columns, two to three rows, so four, five or six games fit) with projected scores, win chance, a split bar, and the sender's picks filled in. It is the link preview when a share link is pasted into a message; tapping it lands on `playoffs.html#bv-h` (the fan vote).
- How: a static site cannot draw a picture per visitor, so every combination of picks is drawn ahead of time. `site/share/card.html` is the template (`?p=a-b-0-b`, one letter per game in vote-panel order: a = first franchise, b = second, 0 = no pick). `scripts/build_share_cards.py` photographs it for all 3^n combinations and writes `site/share/<season>-w<week>/<code>.jpg`, `<code>.html` (Open Graph tags, then a redirect) and `index.json`. 81 cards for four games (about 8 MB, 7 s); 729 for six (about 70 MB, about a minute). More than six games: nothing is made.
- The cards are NOT committed (`.gitignore`: `site/share/*/`). They are drawn in the refresh job (so the checks see them) and again in the deploy job (`continue-on-error`, so a card failure never blocks a deploy). Last week's folder is removed.
- The page: `bracket.js` shows "Share my picks" and "See the card" under the fan vote only when `share/<season>-w<week>/index.json` is there and lists the same games in the same order. Share uses the phone's share sheet (`navigator.share`), else copies the link.
- Known limits: message apps keep a preview once fetched, so a card shared early in the week keeps that moment's projections; the card shows picks only, not vote totals. Not checked on a real phone or in a real message thread.

### Share card, second pass (Dec 17, after the first real share)

- Share sends the link alone (no title or text: iMessage showed the text as a second bubble).
- Card redrawn: no win chance, no split bar, no "my pick" label (the lit side is the pick), no footer. Bigger names and projected points. Labels on the card only: Playoff Wild Card / Playoff Semifinal / Championship, Toilet Bowl Rd. 1 / Rd. 2 / Final, 5th and 3rd Place Game. Playoff games are ivory and gold with a white glow; Toilet Bowl games are charcoal and ember.
- Drawn at 2x (2400 by 1260) for up to five games, 1.5x for six (`CARD_SCALE` overrides). 81 cards: about 21 MB, 30 s.
- Vote line no longer says "N of 20 votes": "7 of 11 votes for Nihar", "Tied, 5 votes each", "No votes yet", or "N votes in" before this browser has voted.
- Summit game cards and the playoff vote cards have a white and gold glow (end of bracket.css).

### Share card, third pass (Dec 17)

- One palette: navy ground, gold for playoff games, rust for Toilet Bowl games, cream text. No ivory boxes, no outer glows.
- Each game is one hard-edged box: a title band, two equal halves split by a rule with a VS badge. The picked half is filled edge to edge; the other half is dimmed.
- Card classes are `wpk`, `wfd`, `wv` (not `pick`, `fade`, `vs`): app.css has its own rules for those names and they bent the layout.

## Voting on the bracket, the dock, results, the pick'em (Dec 17)

- **No separate vote panel.** In "The bracket" view a game this week with both sides known is a group (`.bk-g.vg`): the two sides are the vote buttons (`button.bk-s.vt[data-vote]`) while voting is open; under them a vote line (`.bk-vl`), then `▶ Film` (if a hype film is on file; opens the sheet and plays) and `Details`. After kickoff the buttons become plain rows and the line reads "Voting closed · 7 of 11 for Nihar"; after the final it reads "League vote: 7 of 11 had Nihar, right" and "You had Manas: wrong".
- **The dock** (`.bk-dock`, sticky above the tab bar, placed between the Trenches and the pick'em so it settles there at the bottom): "2 of 4 picked · Next game ↓" (jumps to the next unvoted game), then the gold "Share my picks" button (`#bv-share`, `data-share="<week>"`), then, when the week is final, "You went 3–1 · Share my results". It only offers sharing when `share/<season>-w<week>/index.json` is there.
- **Share cards in results form.** `card.html` shows real scores for final games and "· called it / · missed" in the title band; when the whole week is final the headline is "I went 3–1". `build_share_cards.py` now draws this week and last week (results) and removes older folders; the share page lands on `playoffs.html`.
- **Names.** `Bracket.label(g)` / `Bracket.short(g)` are the one set of names (Playoff Wild Card, Playoff Semifinal, Championship, 5th/3rd Place Game, Toilet Bowl Rd. 1 / Rd. 2 / Final). postseason.json keeps its own labels; nothing should print `g.label` directly.
- **Pulse flicker fixed:** index.html waits for postseason.json before its first draw.
- **The pick'em** (`.bk-pe`, bottom of the Playoffs tab). Opt-in and on the honour system: "Play as <franchise> · Join". Joining stores `nyc.pickem.<season>` and sends this browser's open votes again with `p_who`; later votes carry it. Leaving clears it on open votes. The board is one point per correct pick, from `rpc pickem`. Votes from browsers that have not joined stay anonymous and are not on the board.
- **Database** (Supabase `nyc-dynasty-votes`, migration `pickem_who`): `votes.who smallint` (1 to 12 or null); `cast_vote(..., p_who default null)` (the six-argument call still works); `pickem(p_season)` returns the latest pick per franchise per game. Known limit: `pickem` can be called by anyone with the public key, so a curious person could read named picks before kickoff; the page itself only scores final games.
- Checks: regression 123 ok on real Week 15 data (vote on card, dock, pick'em join/leave, share link, cap, film button with the hype branch laid in); results state looked at on the pretend Week 16 stage. Not checked: real phone, WebKit, a real vote or join against the live database from the site.

### Pick'em: weekly lock and doubling points (Dec 17)

- **Lock:** every game of a playoff week locks five minutes before that week's first NFL kickoff. The page works it out from `data/nfl.json` (`S.lock[week]`; if the first game's kickoff time is not published it uses noon Eastern on its date) and redraws at that moment. The database refuses later votes (`vote_locks` table, checked in `cast_vote`, error `vote_locked`). Seeded for 2026: Week 15 Dec 18 01:10 UTC, Week 16 Dec 25 01:10 UTC, Week 17 Jan 1 01:10 UTC. **The Week 17 time assumes an 8:15 PM Eastern Thursday kickoff; nfl.json had no time for that game on Dec 17. Update the three T5/C6/C7 rows if the real kickoff differs. Next season needs new rows.**
- **The week being voted on** (`wkN`) is the first playoff week with a game that has both sides and is not final, so next week's games take votes as soon as this week's results fill in the pairings. `build_share_cards.py` uses the same rule and writes `site/share/cards.json` (which weeks have cards); a placeholder is committed so the page never asks for a missing file.
- **Points:** a right pick scores 1 in the first playoff week, 2 in the second, 4 in the third (`PTS`, by `g.round`; placement and Toilet Bowl games count the same as playoff games of their week). Most possible: 4 + 10 + 12 = 26. Board order: points, then right picks, then fewer wrong.
- Checks: lock (page clock moved one minute past it: no vote buttons), doubling (7 points for right in Weeks 15, 16, 17 and one miss, on the pretend finished season), database lock (in a rolled-back transaction).

- **Points changed later on Dec 17 (this replaces the 1, 2, 4 above):** a right pick scores 10, 20, 40 by week (`PTS`), a perfect week (every game of the week final and all called right) adds 1 (`PERFECT`), and the board total runs across all three weeks. Most possible: 41 + 101 + 121 = 263.

- **Spelling is American English** across the site (favorite, color, labeled, gray, honor, center, defense). Dec 17: all page and build-script text converted; the data key `favourite_won` in lab.json keeps its name. Film scripts (scripts/*.py, src/) were left alone so no film re-renders.

### One bracket view and the name step (Dec 17)

- **"My picks" (the what-if bracket) is removed.** There is one bracket; picks are the votes cast on it. An old `?picks=` link just opens the bracket. (`resolve()` still carries the what-if code but nothing feeds it.)
- **"Who are you?" is the first thing on the Playoffs tab** (`#bk-id` in bracket.js): twelve name buttons. Choosing one sets the pick'em franchise (`nyc.pickem.<season>`), sets the site-wide followed franchise (`onIdentify` in playoffs.html), and collapses to "You are picking as X · Not you?". The Following picker (`#pk`) is hidden on this tab in the postseason.
- **A pick needs a name.** A tap on a team before choosing is held, the page jumps to the name step ("Tap your name first"), and the pick is saved once the name is chosen. So every new vote carries a franchise; there are no new anonymous votes. Changing the name re-sends this browser's open picks under the new one.
- The join/leave control in the pick'em section is gone; the dock only appears once a name is chosen.
- Status lines from postseason.json that say "First round" are shown as "Wild Card".

## Hands-off hardening for the rest of the season (Dec 17)

Goal: no attention needed through Week 17 and the weeks after. What was done, and why.

**The weeks ahead were simulated** (scratch copies of the repo with Sleeper's week counter moved to 16, 17, 18 and the NFL postseason, made-up scores, and Sleeper pairings shuffled so they differ from the Playbook). Every build script, both data checks and both browser suites were run in each state. That found, before they happened:
- `test-playoff-model` compared regular-season standings with results that include playoff games: it would have stopped every refresh once Week 15 closed. Now compares regular-season weeks only.
- `build-canonical` paired two franchises on a playoff bye with each other (both have no matchup id). Now a week with no matchup id is no game.
- From Week 16 Sleeper's fixed bracket can pair different teams than the Playbook's re-seeded one, and finished-week records (week-by-week results, head-to-head history, closest game, upsets) read Sleeper's pairings. New step `scripts/apply-playbook-pairings.mjs` sets the playoff weeks' pairings in the fetched data to the Playbook's before the builds (scores untouched). `test-postseason` checks the results follow it. So the commissioner re-seeding Sleeper by hand is no longer needed for the site to be right.
- The regression test waited for things that do not exist once the season is over (franchise forecast line, matchup cards, a poster). Now those checks say "not run".

**What can stop a refresh now**
- A push (code change) is still held back by any failed check.
- On scheduled runs the two browser suites are advisory (`continue-on-error` unless the event is a push): a failure warns, saves the data to the `failed-data` branch, and the site still publishes. The build scripts and the two data checks (playoff model, bracket against the Playbook) still stop a run.
- `official-scores`: once the regular season is over, a stat correction it cannot reconcile no longer stops the run; the saved record of the finished weeks is used.
- Jobs have time limits (45 and 30 minutes; the browser suites 15 each) so a hung browser cannot hold the queue.

**Other changes**
- Lock times come from the database (`rpc lock_times`), the same times it enforces; nfl.json is the fallback. All three are five minutes before an 8:15 PM Eastern Thursday kickoff (Week 17's confirmed against the published schedule on Dec 17).
- Share cards: the scheduled refresh job only lists them (`build_share_cards.py --index`); the pictures are drawn in the deploy job. Week 16 has five games: 243 cards plus 81 results cards, about 85 MB, about a minute.
- The pick'em names its winner (or winners, on a tie) when the season is complete.

**Still true**
- Nothing here has been checked on a real phone. The WebKit run on GitHub is report-only.
- Supabase free projects pause after about a week with no requests. Votes each week keep it awake through Week 17; after that the vote and pick'em panels simply show no totals if it pauses (the bracket and results do not depend on it).
- If Sleeper changes the shape of its data, or GitHub delays scheduled runs (it does, by minutes to an hour at busy times), nothing here can help.
- The Playoffs tab headline line is about the reader: who they said they are on the bracket, else the linked or followed franchise, else no franchise (it used to fall back to the sixth seed).
- Names at the source: build-postseason.mjs now writes the display names itself (Playoff Wild Card, Playoff Semifinal, Championship, 5th/3rd Place Game, Toilet Bowl Rd. 1 / Rd. 2 / Final; 'Wild Card bye'), so Matchups, the NFL Slate and status lines agree with the bracket. Existing hype films keep their old wording; new ones use the new names.
- Share card: playoff games use the site's Summit colors (cream card, gold rule, navy lettering, gold pick with a dark-gold edge); Toilet Bowl games unchanged.
- Share card colors, final choice (user picked from four options, Dec 17): playoff games are forest green with a gold rule and a gold pick outlined in white; Toilet Bowl games charcoal and rust with the same white outline.
- Site: forest green accents on the Summit to match the card (round markers, card labels, the picked team, vote bar, YOU badge, action row). Cards stay cream and gold.
- Game sheet (Details): order is film, vote, then the two franchises; each franchise is a fold (`details.bs-lu`) that opens to its starting lineup from weekly.json (slot, player, NFL opponent, kickoff from nfl.json in the reader's time zone, projection or live points, injury tag). The button row is three outline buttons; 'Detailed Lineups & Scores' links to `week.html#m<i>`, which opens that game.
- Share card type (Dec 17): each side is the name across the top (82px, about half again as large as before) with the crest beside the number under it. Up to four games the card is 1200 by 630; with five or six it is 1200 by 880 so the type is the same size every week (the card grows, the names do not shrink). og:image:height follows the real height.
- Pick'em board (Dec 17, after the Week 15 lock): (1) the vote counts and the board are read again every minute and when the reader returns to the tab; before this a page left open showed a stale board (10 of 11 managers, one with 2 of 4 picks). (2) Once a week is locked, each row shows that manager's picks for it on one small line (`.pe-pk`), in the order of the key line above the list (`.pe-key`); right picks turn green and wrong ones are struck through when games go final. The newest locked week is the one shown.
