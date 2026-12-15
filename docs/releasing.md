# Releasing calendar: what makes ricsul update, and what makes its subscribers update

Calendar is a **stock desk app**: the source of truth is this git repo, the publisher is `~ricsul-bilwyt`, and every other ship gets it from ricsul. Two separate mechanisms move a change along that path, and they fail in different ways. nisfeb/lattice and nisfeb/auspex carry their own versions of this file, because the mechanism is identical for all three and the thing that costs hours is not knowing which half you are looking at. The testing section and its checklist (§7) are the calendar's own.

Written 2026-09-15 from the grubbery kernel source (`gub/nex/desk.hoon`) and from failures measured on `~ricsul-bilwyt`, `~martyr-sanryg` and `~wex` that day. Line references are to grubbery's `desk/gub/nex/desk.hoon`.

## The short version

```
you: git push  (ref main)
  |
  |  ricsul's forge polls the remote every 15 min  (config.json "poll": 15)
  v
ricsul's forge repo         /apps/forge.git_forge/repos/calendar.git_repo/data/tree/code
  |
  |  ricsul's calendar.desk watches that tree's code/version.json
  |  and pulls when it DIFFERS from its own root version.json
  v
ricsul's desk               /apps/shell.shell/desks/calendar.desk/desk/code
  |
  |  ricsul REPUBLISHES the version file; subscribers watch that
  v
every subscriber's desk     source.json -> ~ricsul-bilwyt/apps/shell.shell/desks/calendar.desk/desk/code
```

**The single thing that makes anything update is `code/version.json` changing.** Not a new commit, not changed code: the version number. Everything below is detail on that one fact.

## 1. What makes ricsul update

Ricsul's forge repo tracks this repo. Its config:

```json
{"token":"","ref":"main","repo":"nisfeb/calendar","poll":15}
```

So a `git push` to `main` reaches ricsul **on its own within about 15 minutes**. There is no staging state for a desk app: pushing is deploying, on a timer.

To make it immediate instead of waiting for the poll:

```sh
POST https://urbit.sneagan.com/grubbery/forge/api/run
     {"repo":"calendar.git_repo","command":"pull"}
```

It answers `ok`, which means the forge accepted the command, **not** that the desk has rebuilt. The pull checks the repo out into the forge tree; the desk then has to notice.

Ricsul's calendar desk points at that tree:

```json
{"code":"/apps/forge.git_forge/repos/calendar.git_repo/data/tree/code"}
```

A local path, not a ship: ricsul reads its own forge. (Subscribers point at ricsul over ames instead; see §2.)

## 2. What makes ricsul's subscribers update

Every subscriber's calendar desk has a `source.json` naming ricsul:

```json
{"code":"~ricsul-bilwyt/apps/shell.shell/desks/calendar.desk/desk/code"}
```

The desk nexus keeps a subscription on the source's `code/version.json` (desk.hoon:163-186). On a `%news` for that file it runs `do-snapshot` then `sync-release`. **No user action is required.** Nobody has to press Fetch Latest, and no consent prompt appears unless the release adds a road to `ask.json`.

The gate is exactly this (`+source-behind`):

```hoon
(pure:m !=(src-ver own))
```

An inequality between the source's `code/version.json` and the desk's own root `version.json`. Nothing else is compared: not file hashes, not commit ids, not timestamps.

`sync-release` then mirrors the code tree and **republishes the version file locally**, with the kernel's own comment explaining why:

> mirror the source's version file locally, under its own name, so followers of THIS desk watch our republished version

That is the relay hop. It is why a subscriber can itself be a publisher.

## 3. Therefore: bump `code/version.json` on every release

| what you did | what happens |
|---|---|
| changed code, bumped version | ricsul syncs, subscribers sync. Correct. |
| changed code, **forgot** the bump | **nothing propagates.** Ricsul's forge has your commit; no desk ever pulls it. Everything looks fine and nothing shipped. |
| bumped version, no code change | the version file syncs and nothing else does. `sync-dir` is content-addressed (only real changes write), so no nexus rebuilds. |

The second row is the common mistake and it is silent. The third row matters when you are trying to force a rebuild: a version-only bump will not do it.

## 4. Verifying a release actually landed

Check all four, in this order. Each separates a different failure.

```sh
# 1. did the forge fetch?
GET /grubbery/ball/apps/forge.git_forge/repos/calendar.git_repo/data/tree/code/version.json?raw=1

# 2. did ricsul's desk mirror it?
GET /grubbery/ball/apps/shell.shell/desks/calendar.desk/desk/code/version.json?raw=1
GET /grubbery/ball/apps/shell.shell/desks/calendar.desk/version.json?raw=1

# 3. did the instance rebuild, or is it BANGed?
GET /grubbery/ball/apps/shell.shell/desks/calendar.desk/desk/data/calendar.calendar_app?info=1
#    bang: null  = healthy.  bang: "no built nexus %calendar--app ..." = dead.

# 4. does the route answer?
GET /apps/calendar        # fast 200/403 = alive.  hang = dead instance holding the route.
```

A version number is not proof. **The instance's `bang` is the proof**, and the route is the proof a user cares about.

## 5. The failure modes, all measured

### 5a. Version matches, code tree empty: wedged for ever

Measured on `~martyr-sanryg`, 2026-09-15. Its calendar desk read `{"version": 15}` at the root, ricsul published 15, and `code/` was **empty**, with zero children. `source-behind` compared 15 to 15, answered "not behind", and never synced again. The desk page reported itself up to date. `/apps/calendar` hung for 30 seconds on every request.

The version gate is the trap: it suppresses the only thing that would refill the tree. The escape is the unconditional pull, which has no version gate:

```sh
POST /grubbery/desk/calendar/fetch-latest
```

(`+do-fetch`, desk.hoon: *"pull the source's current code now, unconditionally (no version gate)"*. The same thing runs from a `{"action":"fetch"}` poke at the desk's `main.sig`.)

### 5b. A BANGed instance is not healed by a successful sync

Same ship, same incident. After `fetch-latest` refilled the tree, `/nex/calendar/app.hoon` compiled cleanly in 11.8s, and the instance stayed BANGed. `reload-changed-nexuses` ran for 28ms and never visited it, because a nexus that never built has no recorded refs for a changed-refs walk to follow.

It came back only when the instance was reloaded explicitly. Over HTTP, that is a form-encoded POST to the instance's own explorer URL:

```sh
POST /grubbery/ball/apps/shell.shell/desks/calendar.desk/desk/data/calendar.calendar_app
     action=reload-nexus
```

So: **a clean compile does not imply a live app.** Check the bang.

### 5c. A neck-less `/desk/code` never compiles anything

A `/desk/code` that was created as a plain directory, by an older kernel or by hand, has no `[/ %code]` neck, and a dir without that neck is not a code namespace, so grubbery never runs `build-code` over it. Files land with the right marks and nothing compiles them. The desk page says "nothing to pull" while the app is dead.

`+ensure-code-nexus` repairs it. It used to run only when the desk nexus rose, which a subscriber does not do by itself; since 2026-09-15 it also runs from `sync-release`, so an arriving release repairs it. Check the neck with:

```sh
GET /grubbery/ball/apps/shell.shell/desks/calendar.desk/desk?info=1
#    "code" child should have  neck: "/code"
```

### 5d. Symptom shapes

| symptom | usual cause |
|---|---|
| route **hangs** (no response, times out) | dead instance still holding the eyre binding |
| route **404s** | no instance bound at all |
| route **403s fast** | healthy; that is just unauthenticated |
| desk says up to date, app dead | 5a (empty tree) or 5c (neck-less dir) |

## 6. Desk apps and the kernel are delivered differently

Do not mix these up. Calendar, lattice and auspex are **desk apps**. Grubbery itself is the **kernel**.

| | desk app (calendar / lattice / auspex) | kernel (grubbery) |
|---|---|---|
| source of truth | this git repo | nisfeb/grubbery branch |
| how it reaches ricsul | `git push`, then forge poll or forge pull | `scp` to ricsul's mount, then `\|commit %grubbery` in the dojo |
| how it reaches subscribers | version bump, automatically | kiln desk sync, automatically |
| release unit | `code/version.json` | a clay commit |

Three notes on the kernel side, all learned the hard way:

- Touching `lib/*.hoon` or `app/grubbery.hoon` bumps the **gall agent**: the ship stops answering HTTP for minutes (~4.5 on `~wex`). Touching `gub/nex/*.hoon` only rebuilds a nexus, which is seconds.
- On ricsul, **deletions from the mount never reach clay**; adds and edits do.
- A `\|commit` that prints only `>=` with no rebuild means clay saw no change. That usually means it was already committed, not that the commit failed.

## 7. Testing before you ship

Test on the fleet sets, never on ricsul. `TESTING.md` has the ships, the resets, the cookie jars and the deploy: the set `calendar` (`~rux`) for the single-ship gates, and `calendar-pair` (`~bes` and `~reb`) for the ship-to-ship ones. `scripts/dev-deploy.py` puts a tree's `code/` on a test ship the way a release reaches a subscriber: it writes the files that differ and stamps a dev version, so the desk pulls. Then read the instance's `?info=1`: `bang: null` means it compiled, and a non-null bang **carries the compile error with line and column**.

Fake ships derive every keypair from the `@p`, so anything key-dependent behaves differently there than on a real ship. Verify crypto paths on ricsul, not only on a fake ship.

The previous release is the commit before the candidate's in `git log --format='%h %s' -- code/version.json` (there are no tags). The upgrade test needs a ship on it with data, so make one once per release and snapshot it (`F` is hoon-development's `fleet/fleet`, as in `TESTING.md`):

1. `$F reset calendar v33`, then `git worktree add /tmp/prev <commit>` and `scripts/dev-deploy.py http://localhost:8121 /tmp/rux.jar --code /tmp/prev/code --approve` (`--approve` grants the roads a newer release added; without it fibers start parked). Read `?info=1`: no bang.
2. Seed it the way a user's calendar looks: import `scripts/fixtures/roundtrip.ics` and a file with repeats, moved instances, EXDATEs, tasks and alarms (`POST /apps/calendar/import?cal=<id>`), link a calendar to the fake Google (`scripts/fake-google.py`), and share one with `~bes` if the pair is up. A release that changes what a cache holds (`++  expansion`) rebuilds it at first start, and an empty ship has nothing to rebuild.
3. `$F --fast snap calendar prev-data`.

Then, for the checklist's items 5 and 6, start each from that snapshot (`$F reset calendar prev-data`): an interrupted or failed upgrade-check leaves the tree half there.

### Before every release: the checklist

Nothing below is optional. Calendar 18 and 19 each locked users' ships, and each would have been caught by one of these (lattice `/reference/grubbery-crash-loops` has the why).

1. The version is bumped (§3). On the release commit, `git diff --stat $(git log -1 --format=%h -- code/version.json) -- code` lists nothing, and `git show <previous release>:code/version.json` holds a smaller number than `code/version.json` (a commit that touches the file without changing the number passes the first test). When the release changes what a rule expands to for the same data, `++  expansion` in `code/lib/calendar.hoon` is set to the new version too: it is in every cache's version, so caches built by older code are rebuilt.
2. The tests with no ship: `scripts/offline-tests.sh`, `node tests/js/google-setup.test.cjs`, `node tests/js/page-logic.test.cjs`, `node tests/js/event-modal.test.cjs`, `node tests/js/google-meet-prompt.test.cjs`, `node tests/js/header-timezone.test.cjs`, `node tests/js/multi-day-view.test.cjs`, and `node tests/js/drag-drop.test.cjs` (or `node --test tests/js/*.test.cjs`). Then `scripts/hoon-test-kit/hoon-test.sh <pier>` on the test ship: every unit suite passes (`docs/hoon-testing.md`).
3. The single-ship gates on `~rux` with the candidate: `roundtrip.sh`, `edge-matrix.py`, `todo-matrix.py`, `google-matrix.py`, `page-matrix.py`, and `dav-matrix.py` with the ship URL and cookie jar as its fourth and fifth arguments (without them it skips the ship-to-client direction).
4. The ship-to-ship gates on `~bes` and `~reb`, both on the candidate: `ship-share-matrix.py`, `invite-matrix.py`, `caldav-client-matrix.py`, and `cross-matrix.py` with the fake Google's URL as its sixth argument (without it the Google calendar shared onward is skipped). When the release changes what ships send each other, run `ship-share-matrix.py` and `invite-matrix.py` again with one ship on the previous release, both ways round: subscribers update at different times.
5. `scripts/upgrade-check.sh ~/fleet/piers/rux http://localhost:8121 /tmp/rux.jar` on the `prev-data` snapshot (§7): the candidate goes on through `dev-deploy.py`, in one event as a release does. It passes on the deploy taken (the desk's `code/version.json` names the stamp `dev-deploy.py` wrote, within ten minutes), five quiet minutes, no fiber crashing in `rise.json` but once within 90 s of that (the retry doing its job), a poke acknowledged, and the routes compared: read each difference and say why it is meant. It exits 2 when the ship already runs the candidate.
6. `scripts/weir-check.sh` twice on the candidate (the ship as item 5 left it), with `/sys/behn/` and with `/sys/bowl.sig` refused, written exactly so: a fiber shows parked, the calendar never spins, and the park clears once the road is back. Then `$F reset calendar prev-data` and `scripts/quiet-check.sh ~/fleet/piers/rux http://localhost:8121 /tmp/rux.jar code` (`docs/logging.md`): the console captured while the calendar reloads, upgrades to the candidate (upgrade-check must pass), loses the timer road and the web road in turn and gets each back. A healthy calendar prints nothing; a refused road is one line and a record.
7. A big input, if the release touches a parser, a sync path or the cache: `scripts/scale-matrix.py <ship-url> <cookie-jar>` on `~rux` imports a Google-shaped calendar of 1,400 objects into a new calendar, makes one-event changes on it, imports it again under new UIDs into a second calendar, and deletes both. It fails when the second import costs over 1.5 times the first, a one-event change on the big store over 2.5 times one on the small, or a big delete over 3 times that. Measured on `~rux` on 2026-11-03: 22 s an import, 2.7 s a one-event change (1.9 s on a small store), 4 s a delete, the ship answering nothing while each runs. Most of a one-event change is the kernel's cost of each large write, about half a second each for the store, the cache and the copy other apps read, so it cannot go well under a second without fewer writes. One series with thousands of overrides is still timed by hand.
8. When the release touches reminders: `scripts/push-matrix.py` (a browser gets one) and `scripts/trunk-matrix.py` (a phone does, through trunk's push-notice; the test ship needs `%trunk` at wire 12 and the kernel's mark for it).
9. When the release touches Talon calls: `scripts/talon-matrix.py` (the test ship needs `%trunk` at wire 19; `TESTING.md` says how to ready one).

Once the release is pushed, the four checks in §4 say whether it landed.

Test the upgrade, not just the new code. Put the previous release on the test ship, give it the data real ships have (including what the old code accepted without checking), then switch to the new release and watch the console for a few minutes. Calendar 18 skipped this: its one-time conversion of preset repeats crashed at every start on an event version 17 had stored unchecked, and its crash retry turned that into an endless loop on a subscriber's ship. Anything that runs at start must not crash on old data, and a retry must back off (see `+rise-later`).
