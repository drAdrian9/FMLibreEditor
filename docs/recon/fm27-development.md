# FM27: how players develop, and speeding it up

Read on the Steam build 26797085 (FM 27.1.1), a save of July 2032 (69,957 players), with `fmlibre-probe players
--export --stored` taken after every press of Continue and compared, and `fmlibre-probe set` for the abilities given.
What the app's development speed is built on (`app/src-tauri/src/development.rs`, discussion #314).

## The game raises ability and attributes together, at a player's step

The game keeps a player's current ability (`player +0x264`) apart from his attributes, and moves the attributes
towards it (see the recommended ability, #282, which found attributes set above it pulled down within a month). It
changes both at once, at what this note calls his development step:

- Between 2 and 5 July 2032, 507 players had a higher ability and 855 a lower one. The attributes of 500 of the 507
  moved at the same time, worth about what the ability gained (the recommended ability's sum, `abilityFit`, rose by
  1.28 on average for a mean rise of 1.55); those of 833 of the 855 fell likewise. Over the same days the attributes
  of 4,368 players whose ability stayed moved too, up and down by as much (the sum's mean change 0.00).
- A player gets a step about once a month. From 2 to 14 July, the attributes or the ability of 23,903 of 69,627
  players moved in exactly one of the five spans between the reads, and those of 53 in two. Players of a club do not
  share a day: no club of 20 or more had more than 40% of its players moved in one span.

The rises were small and rare for the young: in the first three days, 66 of 3,942 players of 16 gained ability.

## A higher ability alone is filled in by the game

Four players of 15 to 17 with a potential 60 to 75 above their ability (Barcelona, Villarreal, AS Monaco and
Brighton, each beside a team-mate of his age and ability left alone) were given 15 more current ability on 2 July,
their attributes left as they were. Each one's next step raised his attributes to fit it: every attribute the sum
counts, most of them by 3 to 5 stored points (about one step of 1–20), one by 8 or 9, as the game's own rises do:

| Player's club | Ability given | Step | Attributes' sum before → after |
| --- | --- | --- | --- |
| Barcelona | 76 → 91 | 5–8 July | 75.8 → 90.2 |
| Villarreal | 83 → 98 (99 at the step) | 5–8 July | 82.2 → 97.9 |
| AS Monaco | 88 → 103 | 14–17 July | 90.0 → 103.0 |
| Brighton | 90 → 105 (106 at the step) | 22–24 July | 89.7 → 105.8 |

Nothing else changed for them meanwhile (the ability stayed what was given), and the team-mates kept to their own
pace. The aggression, determination, flair, natural fitness and hidden attributes, which no sum counts, were left
alone, as the pull downwards leaves them.

## Speeding it up

So a player develops N times as fast when each rise of his ability the game gives him counts N times: the editor
adds the rise again N − 1 times, up to his potential, and the game fills in his attributes at his next step. A fall
is left to the game, and the next rise counts only from the most he had before it (a high-water mark), so that a
rise and fall of the game's own add nothing up.

Tried by hand on 20 July: Atlético Madrid's player of 16 (77 / 145) was raised by the game 77 → 80 with his attributes
at his step; the extra 12 (×5) took him to 92, which his next step is to fill in.

The editor does it while it is connected, reading the players every 10 seconds from the 2-second hold the freezes
use, and remembers the speeds in `frozen.json` per save. Once a day at the day's start is not enough: the game gives
a player his step at some hour of its day, so a read when the date changed missed that day's rises until the next. It does not catch up on what the game gave while it was closed: on
connecting, each player counts from the ability he has then. A save loaded again (of an earlier day, perhaps) has
every player count from what he has after it.
