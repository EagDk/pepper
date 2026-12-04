# Project status: Wow Forever Sync

Last Updated: 2026-12-04 (Europe/Copenhagen)

> The long-form account of this project. The dashboard's view of it lives in the Apex Console
> (`projects` row `wow-forever-sync`), changed there or with `PATCH /api/roadmap/projects/wow-forever-sync`.

## Executive summary

Bridges WoW: Forever `SavedVariables` to a website. **Pepper** (the addon) saves characters,
gear and enchants, bags, bank, mail and the guild roster (read-only); a local sync agent uploads
it; a Next.js app on AWS stores it in Supabase behind RLS and shows characters, a stockpile with
restock targets per spec (Moonkin / Tank), an enchant check, the roster, and a raid planner.
Every page needs sign-in.

**Current phase:** 🟡 INITIALIZING
**Current focus:** Pepper works in the real client and its file goes through agent, server
schema and database cleanly, and now live: apex-forge has the tables and the first real
upload is stored. Next: sign in, mark the main and bank alt, set restock targets, plan a raid.

---

## Recent changes (2026-12-04)

- **Stockpile in two columns, consumables first.** On wide screens Restock and On hand sit side
  by side (the site's frame went from 1024 to 1280 px for it). On hand shows consumables only by
  default, grouped flasks, elixirs, potions, oils and stones, food and drink, scrolls, bandages,
  other; a chip per kind with its count, plus trade goods and everything (`?show=`). The kind
  comes from the game's item class and subclass; where Forever files an item under "Other" the
  name decides (its Bloodkelp Elixir of Dodging is "Other"), and sharpening stones, weightstones
  and wizard or mana oils filed as trade goods count as oils and stones. Bags, bank and mail
  moved into the total's tooltip to fit the half width.
- **Crafting cost: no data for it yet.** No addon file holds reagents: Guild-Muster's hub export
  lists the guild's 1,488 recipes by category (Flasks, Elixirs, Weapon Oils…) and who crafts
  them, without reagents; ProfessionMaster keeps recipe names and links only. The owner's
  characters have no alchemy, enchanting or blacksmithing, so Pepper cannot read those recipes
  from their own windows. Prices exist only as the guild's 293 auction listings in the hub
  export. Classic data does not fit: Forever changed many alchemy recipes (its flasks take
  30 Dreamfoil and 10 Icecap, Mongoose takes Plaguebloom, other vials) and added about 80;
  Metaforge (datamined) refuses automated reads; wow.gg's list is the only readable Forever one,
  half of it unverifiable. The owner chose the game as the source: `/pepper probe` now asks
  whether `C_TradeSkillUI.GetRecipeSchematic` describes unlearned recipes with no profession
  window open (Alts Forever proves it works for learned ones), and sweeps spell ids to see if
  every recipe can be found that way. Prices: guild listings and auction house searches, the
  owner's choice; the probe also lists Forever's auction house calls.

## Recent changes (2026-12-03, fourth session)

- **The roster page no longer shows where members are** (the owner's request), and no longer
  reads the zone column. Pepper still saves zones and the database still holds them.
- **Guild-Muster profiles on the roster.** The agent also reads the account-wide
  `GuildMuster.lua` (read-only): `RevenantDB.guild[<guild>].profiles`, what each member who runs
  Guild-Muster shares with the guild (role and "can also play", raid ready, attunements ticked
  and confirmed by the game, professions, gear with enchants), plus `_saved` as the capture
  time. Mains and alts are paired with Guild-Muster's own rule on the PC; the account link is
  never sent. Not the hub export: it was hours older than the profiles and lacks the confirmed
  attunements. New: `musters` in the payload (optional, v1 unchanged), `wfs_ingest_muster()`,
  `wfs_muster_guilds` / `wfs_muster_members` (migration `20261203140000_wfs_guild_muster`).
  The guild page filters in the browser: level 60, raid ready, each attunement, confirmed only,
  role, mains only; the filters sit in the URL. A row opens to the member's gear and enchants.
  The real file: 400 profiles, 280 KB in one request, accepted unchanged by the server's
  schema; 106 at level 60, 6 raid ready, 21 attuned to Onyxia (9 confirmed).
  **Live:** the migration is on apex-forge (with the owner's go-ahead), `rls.sql` passes there
  and leaves no users behind, and `sync:once` stored the 400 profiles (again: 1 unchanged).
  Matched by name, 368 of them found their row on Pepper's roster; Guild-Muster itself finds
  383 (next item). 6 are level 60, raid ready and Onyxia-attuned.
- **Guild-Muster profiles are now matched the way Guild-Muster matches them.** An independent
  check of the real file against what apex-forge stored (Guild-Muster's own rules, not the
  agent's code; 400 profiles, 12 fields) found two differences. (1) The page matched profiles
  to the roster by the profile's `name`, which on Forever can be the first word alone (15
  profiles: "Bibos" for "Bibos Hairycoos"), so 368 members found their profile where
  Guild-Muster finds 383; two members sharing a first word could not both be stored. (2) "Can
  also play" was dropped when it repeated the main role (4 profiles). Now the agent sends
  Guild-Muster's `key` (the roster name in lower case) as each profile's identity, the
  database stores and keys profiles by it (`member_key`, migration
  `20261203170000_wfs_muster_member_key`, which clears the stored profiles: the next upload
  brings them back from the file), and the page matches on it. Flex is stored as saved; the
  page leaves it out where it repeats the role. Offline on the real file: 400 of 400 profiles
  sent and accepted, 383 roster members matched. Everything else matched: class, level, role,
  ready, main and alt, attunements and which are confirmed, professions, gear, gear time.
  Roles left empty (298 of 400) are empty in the file too: those members never picked one, and
  Guild-Muster's own list shows them blank. Its editor shows "Ranged" until a role is picked,
  but saves nothing.
  **Live:** the migration is on apex-forge (with the owner's go-ahead), `rls.sql` passes there,
  and `sync:once` brought the 400 profiles back. The independent check then found 0
  differences in all 13 fields (name included) and 383 roster members matched, Guild-Muster's
  own count.
- **The agent no longer crashes on exit** on Windows: `process.exit()` while fetch's sockets
  were closing tripped a libuv assertion (exit 0xC0000409) after a successful sync. It now
  sets `process.exitCode` and lets Node finish.
  Also looked at and left alone: the hub export's 1,488 recipes and who knows them, and the
  guild's auction listings (both could feed the stockpile later).
- **Live on apex-forge.** Restored by the owner (Postgres 17.6, eu-west-1). Both migrations
  applied over the session pooler, one transaction each; `rls.sql` passes against the real
  Supabase and rolls back; the API sees all 13 `wfs_` objects and refuses the anonymous key.
- **First real sync:** a sync token for the owner (stored as a hash; the plain token is only in
  `sync-agent/.env`), then `npm run sync:once`: 3 characters and the 660-member roster stored
  (15 parts). Run again: 0 stored, 15 unchanged.

- **Pepper ran in the real client** (`/pepper probe` with bank and mailbox open). Forever build
  1.60.1 (71139), interface 16001, region US, realm names empty, realm id 0 (the GUID carries
  6931). Every API Pepper relies on exists; bank tabs are `CharacterBankTab_1..9` (48 slots in
  tab 1); enchants come through as ids and as tooltip text. Officer notes are not visible at the
  owner's rank, so none are saved.
- **The real file, end to end, offline:** the agent reads it with no warnings (3 characters: the
  level-60 Druid main with 18 equipped, 4 enchanted, 56 in bags, 83 in the bank; a bank alt with
  59 in the bank; a level-14 alt; the 660-member roster with 626 last-online times; 322 item
  names) into one 152 KB upload, which the server's zod schema accepts. Stored twice in PGlite
  with the real migrations, the second pass changes nothing.
- **Supabase: apex-forge** (`jctx…`), the shared project for public apps. First the Apex
  Console's project was tried; its tables let any signed-in account read the console's private
  data, and its GitHub integration has applied nothing since 17 Oct, so the owner moved this app
  to apex-forge, which the owner restored the same day.
  `web/.env.local` comes from `forge/.forge/profile.env`; `sync-agent/.env` is filled too.
- **Sign-in is now email + password** (`signInWithPassword`, never creates a user): no email,
  no redirect URLs. `/auth/callback` and the `next` cookie are gone; `/login` is the only public
  page. The local stack has sign-ups off too.
- **Styling:** `globals.css` pointed `--font-sans` at itself, so every page fell back to serif;
  it now uses Geist. The site is always dark, for WoW's class and item colours.
- **Prerender fix:** with partial prefetching, Next prerenders with the real cookies, and
  supabase-js reads the clock to check the session; `createClient()` now awaits `io()` first.
- Web gate: typecheck, lint, tests, build pass (run from `D:\`, see `web/CLAUDE.md`).

## Earlier (2026-12-03, third session)

- **Sign-in required everywhere.** The proxy sends signed-out visitors to `/login` and remembers
  the page (through a cookie, since Supabase only redirects to exact URLs); every page checks
  again with `requireUser()`. Checked on a production build: every page answers 307 to
  `/login?next=…`, `/login` and the callback stay open, `/api/ingest` still answers 401 itself.
- **Raid planner** (owner-only): one guild on a US server, EU and US raiders.
  - Raiders: added from the guild roster (level 60 and up by default) or by hand, tagged
    EU / US, veteran / experienced / learning / alt, with a usual role (tank, healer, melee,
    ranged) and a note. Shown with level and last online from the roster.
  - Raids: Molten Core … Naxxramas, 10/20/40, a start time entered in Copenhagen, US East or
    US West, stored in UTC and shown in all three.
  - Per raid: confirmed / tentative / bench / absent, role, group (five each, enforced when
    assigning), and counts by role, region and experience.
  - New migration `20261203120000_wfs_raid_planner.sql`: owner-only RLS, column grants, and
    composite foreign keys so nobody can put another user's raider in their raid. `rls.sql`
    covers it; three planner mutants and three earlier ones all fail the suite.
  - Web: 54 tests; typecheck, lint, build pass.

## Earlier (2026-12-03, second session)

- **On GitHub:** github.com/EagDk/pepper (`main`).
- **Addon renamed to Pepper** (`addon/Pepper`, `PepperDB`, `/pepper`); the game's AddOns junction
  points at it. Rebuilt for Forever's quirks: realm names are empty, so characters are keyed by
  GUID and the ruleset stands in for the realm; first name + surname; secret values guarded.
- **Pepper saves** info, equipped (with enchant ids and tooltip text), bags, bank tabs (while the
  bank is open), mail (while open, with COD left out of the gold), and the guild roster. Each
  section has its own `capturedAt`. Work is debounced, deferred in combat, and errors are
  recorded instead of thrown. `/pepper probe` records which client APIs exist.
- **Guild: read-only by design.** Guild-Muster runs in the guild; Pepper never requests roster
  updates, changes settings or notes, or sends addon/chat messages. The harness traps each call.
  18 addon tests.
- **Contract v1** across addon → agent → zod → `wfs_ingest()`: per-section replace-if-newer,
  one transaction per upload, uploads split by size and count. Agent: 71 tests.
- **Database rewritten** (never applied anywhere, so in place): characters by GUID with a
  user-set role (Main / Bank alt / Other), info history, inventory sections and items, item
  names, guild rosters and members, restock targets, a `wfs_stockpile` view. RLS and column
  grants everywhere; `wfs_ingest()` runs for the service role only.
- **SQL tested without Docker:** PGlite runs the migration, the agent's real output through
  `wfs_ingest()` (idempotency, older-never-overwrites, renames, rosters, stockpile split) and
  `supabase/tests/rls.sql`. Mutation-checked: a leaked function grant, an open officer-notes
  policy, an updatable name, and a missing newer-than guard each fail the suite.
- **Web:** characters (role selector, gold incl. mail), character page (gear + enchant check,
  bags, bank, mail with "as of" times), stockpile (restock targets per spec, shortfall, on hand
  by role and location), guild roster. 37 tests; typecheck, lint, build pass.

## Not yet verified

- The pages have not been looked at against the live database by anyone but the owner: the
  restock upsert, the stockpile view through PostgREST, paging past 1000 rows and the raid
  planner's writes. `types/database.types.ts` is still hand-written (`supabase gen types` needs
  a CLI login to the eag account).
- The Wowhead base URL (`web/lib/wowhead.ts`, Classic) is unverified for Forever's items, and
  some of them have ids above 200000 (e.g. 226804, 249428) that may be Forever's own.
- The guild page's Guild-Muster columns and filters have only run in the build and the tests,
  not in a browser against the live profiles.

---

## Architecture snapshot

See `CLAUDE.md` (rules, contract table, guardrails) and each subproject's `CLAUDE.md`.

---

## Backlog (in priority order)

- [ ] Sign in, mark Main and Bank alt, try restock targets and a raid against the live data
- [ ] Raid planner, later: a read-only view for raiders (no officer notes), and the server's own
      clock from Pepper so raid times can show "server time"
- [ ] Create the Amplify app on `amplify.yml` (appRoot `web`), set the four env vars
- [ ] Run the agent at Windows login (Task Scheduler or a tray app)
- [ ] Guild-Muster, more: who can craft each restock item (the hub export's recipes), guildmates'
      auction listings next to restock items, raid sign-ups once the guild posts raids there

---

## Done

- [x] Project scaffolded (2026-12-03)
- [x] Pepper and contract v1: inventory, enchants, roster, stockpile and restock (2026-12-03)
- [x] Sign-in required on every page; raid planner (2026-12-03)
- [x] Probe in the real client; the real file verified offline end to end (2026-12-03)
- [x] Live on apex-forge: migrations applied, `rls.sql` passes there, first real sync (2026-12-03)
