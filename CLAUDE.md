# Sikke Desk — project memory

**Sikke by TEA Media** (سکه in Farsi) is a social-media "magazine desk" that finds, fact-checks and writes surprising true stories about money, banking, cons, crypto and frozen money ("money lock"), from ancient history to this week. Owners and approvers: Ardalan and Niloofar (TEA Media founders). Either can approve an edition. Nothing is ever posted without approval.

## Standing decisions

- Brand: Sikke by TEA Media. Tagline EN "Money's strangest true stories" · TR "Paranın en tuhaf gerçek hikâyeleri" · FA "عجیب‌ترین داستان‌های واقعی پول".
- Languages: English, Farsi, Turkish in every edition.
- Platforms: Telegram channel, WhatsApp channel, Instagram + Facebook (carousel, caption, reel script), LinkedIn. Configurable per edition via the Mini App's Settings tab (`GET /api/settings` → `platforms`); these are just the defaults.
- Pace: 2 editions per week by default. All 8 research desks exist; the editor rotates 3 per edition (see `.claude/skills/sikke-editor/references/capacity.md`) unless Settings' `default_desks` pins a specific set. Both are configurable via the Mini App's Settings tab.
- Tone: the "reader-load" (gym weight) rule in `.claude/skills/sikke-voice/SKILL.md`. Tone follows the story and the post length.
- Magazine-grade standards: two sources per fact, an independent fact-checker that never sees reporter notes, exact legal status for named people, no investment advice, political neutrality.
- **Regional politics policy:** resolved via the Mini App's Settings tab (`GET /api/settings` → `regional_politics_policy`: `ask_each_time` | `allow_neutral_coverage` | `always_hold`), not a standing open question any more. Full behavior per value is in `.claude/skills/sikke-editor/references/newsroom.md`. Default remains `ask_each_time` until Ardalan or Niloofar changes it.
- UI work: use Lucide icons (or similar), never emojis as icons.

## The team (in `.claude/`)

- Skills (`.claude/skills/`): sikke-editor (runs the whole cycle), story-budget, fact-hunter (+ 8 beat briefs and source library), fact-card (format, taxonomy), fact-verify (+ known myths), money-converter, archive-keeper, sikke-voice, post-writer (+ platform specs), trilingual-localizer (+ glossary), farsi-translator (the method and orthography linter for all Farsi text; a copy of `~/.claude/skills/farsi-translator`, kept in the repo so the cloud routine has it), standards-check, visual-brief.
- Agents (`.claude/agents/`): antiquity-, history-, cons-, crypto-, moneylock-, oddities-, region-, wire-reporter; fact-checker; fa-editor; tr-editor; standards-editor.
- Paths inside the skills point at `.claude/skills/...` (rewritten from the plugin's `${CLAUDE_PLUGIN_ROOT}`).

To run: "run the Sikke desk" → follow `.claude/skills/sikke-editor/SKILL.md`.

## Shared newsroom (source of truth)

- Newsroom: a private Telegram Mini App (bot `@TEAMedia_SekkeBot`) backed by Cloudflare Workers + D1. Editions queue with Approve / Request changes / Mark as posted, notes, trilingual post viewer, fact archive, a "Generate new edition" button, and one-tap Telegram publishing. Replaces the old Claude Artifact newsroom (`claude.ai/artifact/5EqRF3KSQAGLTh3i93yGRH`), which is no longer the source of truth.
- API base: `https://sikke-newsroom-api.etemadansari-ardalan.workers.dev`. Mini App: `https://sikke-newsroom.etemadansari-ardalan.workers.dev`.
- Schema, auth and rules: `.claude/skills/sikke-editor/references/newsroom.md`. Do not use `ArtifactData` for this any more.
- Source code: `telegram-miniapp/` in this repo (also pushed to the public GitHub repo `ardalanea/sikke-desk-project`, which a scheduled cloud routine clones to run unattended editorial cycles queued from the Mini App).
- Never set an edition's status to approved or published on your own. Record an approval only when Ardalan or Niloofar says so in chat. Publishing to Telegram happens only through the Mini App's "Publish" button, on their tap.

## Architecture (`telegram-miniapp/`)

- `app/` — static Mini App (`index.html`, `app.js`, `style.css`), deployed as the Worker `sikke-newsroom`. Interface in English and Farsi (one string table in `app.js`); post content keeps its own EN / FA / TR tabs.
- `worker/src/` — API Worker `sikke-newsroom-api`: `index.js` (OAuth provider + routes), `auth.js`, `authorize.js` (connector consent page), `mcp-tools.js` (the "Sikke Newsroom" connector at `/mcp`), `editions.js`, `cards.js`, `settings.js`, `generation.js` (request queue + routine start), `notify.js`, `publish.js`.
- Storage: D1 database `sikke-newsroom` (`worker/schema.sql`: editions, edition_notes, cards, allowed_users, generation_requests, settings) and KV `OAUTH_KV`.
- Four ways in: Telegram `initData` + `allowed_users`; web passphrase on the Mini App URL; service key (local sessions); OAuth connector (cloud routine).
- `migrate.js`, `data/`, `worker/seed.sql` — the one-off migration from the old Artifact newsroom. Do not load the seed again; it holds old data.

## Run and deploy

- No local server is needed; everything is live on Cloudflare. First time on a machine: `npm install` in `telegram-miniapp/worker`, then `npx wrangler login`.
- Deploy API: `cd telegram-miniapp/worker && npx wrangler deploy`
- Deploy Mini App: `cd telegram-miniapp/app && npx wrangler deploy` — run it from `app/`. Run from `worker/`, the Worker's config takes over and the app is not published. `app/.assetsignore` keeps config files off the public site.
- Pushing to GitHub does not deploy. It only changes what the cloud routine reads.
- Local API calls: bearer key in `telegram-miniapp/.service-api-key` (gitignored; never print or commit it).
- Worker secrets (set by Ardalan with `npx wrangler secret put <NAME>`): `BOT_TOKEN`, `SERVICE_API_KEY`, `MCP_AUTH_PASSPHRASE`, `ARTIFACT_PASSPHRASE` (web login), `ROUTINE_FIRE_TOKEN`, and `TELEGRAM_CHANNEL_ID` (needed for Publish; not set when last listed, 2026-10-13).

## Cloud routine and the on/off switch

- Routine "Sikke Desk: generate requested edition", id `trig_01MJGNLSS8gYj22mKpjTgX1j`, cron `17 */6 * * *` (UTC). The Worker also fires it when a request is queued.
- "Turn Sikke on/off" in chat means enabling or disabling this routine (RemoteTrigger `update`, `{"enabled": true|false}`). It has been off since 2026-10-14. While off, the Mini App still works and new requests wait in the queue.
- The routine's prompt lives on claude.ai, not in this repo. It reaches the newsroom only through the MCP connector.
- Cost matters: each edition runs about 7 agents. Do not raise the check frequency or add agents without asking.

## Decisions and why

- Newsroom moved from a Claude Artifact to Cloudflare: a Telegram Mini App and an unattended routine need their own API. A second Artifact front end was built and removed, because Artifacts cannot call external APIs.
- The GitHub repo is public so the routine can clone it without a credential. Never commit secrets or personal IDs. Do not change visibility without asking.
- Routine credentials go through the OAuth connector: routine environment variables did not reach the run, and keys must never sit in a routine prompt.
- Direct start plus four safety checks a day replaced hourly polling, to save usage.
- Story packages are prompts only (no media generation APIs, for cost), in Sikke's paper-collage style. The glass look belongs to the app interface only.

## Working rules

- All Farsi goes through the `farsi-translator` skill and its linter. Farsi and Turkish posts, overlay text and voiceover must read as written by a native speaker. The repo copy of the skill is re-synced by hand.
- App readability: post text shows in full (no scroll boxes), tables render as tables, editing sits behind an Edit button, Farsi is right-to-left in Vazirmatn.
- Passphrases and tokens are typed by Ardalan into the terminal or Claude settings, never pasted into chat.

## Local working copy (`sikke/`)

The newsroom is ahead of these files; read current editions and cards from the API.

- `sikke/archive/fact-archive.csv` — partial mirror of the newsroom cards.
- `sikke/cards/` — verified card files; `sikke/cards/draft/` — unverified drafts by desk, waiting for stock checks.
- `sikke/editions/` — local packs for editions `SK-2026-10-05` (Tabriz 1294) and `SK-2026-10-08` (Tsai) only.

## Other references

- `HANDOFF.md` — the 1 October starting point (historical).
- Dated handoff notes with current status and next steps: `/Volumes/Aretan T7 1/Claude Code Projects Backup/Session Notes/sikke-desk-project/`.
- `plugin/sikke-desk.plugin` — the team packaged as a Cowork plugin (v0.3.0); `plugin/sikke-desk-source/` is its source. Both are behind `.claude/`.
- `docs/` — HTML sources of the blueprint, the test-edition review page and the old newsroom page.
