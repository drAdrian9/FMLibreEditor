# FM27: competition rules (not found yet)

Looked for on the Windows Steam build 26577676 (14 November 2026), on a test career made with an editor data file
whose Indonesian Super League registration rules read: at most 13 foreign players, squad of 18 to 35, at least 3
goalkeepers, domestic players aged 20 or younger need no registration (the game's own: 11 and 33).

## What the editor's Pre-Game Editor shows

FM27 keeps match rules per nation, numbered: Advanced Rules → Show Rules For (a nation) → Match Rules → Rules 0
League One, Rules 1 League Two, ... A competition picks its set through "Match Day Rule"; custom reserve competitions
(type "Custom xml", teams U21s) default to the nation's "Custom U21" set.

## What was found in memory

- Competitions: `db::COMP` objects (8,248) with the full name at +0x40, the short name at +0x48, the nation at +0x60
  and the game's object (`sicomps::ACTUAL_COMP`) at +0xB0; the probe's `comps <text>` lists them. The Super League's
  UID is 41004312 (internal id 3295, at +0x08).
- `GAME_RULE_GROUP_MANAGER`: one object, with lists of 69 and 90 entries at +0x50 and +0x68; not decoded.
- No 8-, 16- or 32-bit layout holding 13, 35, 18 and 3 (and 20) together, near the competition's objects or
  anywhere, turned out to be the rules: every hit was a table of statistics or image data.

## Two careers diffed (15 November 2026)

A second career from the same file with the foreign limit at 14 instead of 13. The objects reachable from the
competition (`db::COMP`, its game object), `GAME_RULE_GROUP_MANAGER` (two pointers deep, 4,429 and 5,263 objects) and
the nation (`db::NATION`, three deep, 8,501 and 8,551) were read by the path that reaches them and compared: no place
read 13 in one and 14 in the other but in people's records (generated anew in each career), a match engine record
(`simatchshared::BASE_PLAYING_DATA`), strings' lengths and dates. The rules are not within those depths of those
objects, or are not kept as the number shown.

Left there: the remaining way is reading the game's code that builds the registration screen, which is beyond this
editor's reach. Competition rules stay the Pre-Game Editor's, for new careers.

## Debugger attempt (2026-11-15)

`fmlibre-probe watch` (hardware watchpoints, up to 4 addresses) works: writes to the in-game date were caught at
game_plugin.dll+0x1674be7 and the game carried on. On the registration screen FM shows "Maximum of 14 foreign
players" as a UTF-8 string assembled from pooled pieces ("Maximum of " + number + " foreign players"); the
dll only holds "Maximum of [%number#1] foreign or naturalised players in ..." templates. Read watchpoints on the
four pooled "Maximum of " copies caught nothing when the screen was reopened, only a constant stream of
single-step exceptions at game_plugin.dll+0x82ea160 (identical registers every time, scrambled values, stack in
the dll's protected sections .ecode/.xcode): the game's anti-tamper raising its own single steps, not our
watchpoint. Stopped here: the rule lookup sits behind that protection.
