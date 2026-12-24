# Style bible

Saltlight is a harbour game growing out of grey boxes: a courier delivering parcels along wooden piers. Read this page before you change anything, and keep it true when your change makes it false.

## Art direction

A harbour at night, in the rain. Deep blues, and one warm light.

- The palette is deep blue: near-black navy water, slate-blue planks, pale blue-white for rain, foam and text. No purple, no neon, nothing saturated.
- The only warm thing in the picture is the lantern the courier carries.
  It lights the planks around it in amber, picks out the rain that falls through it and leaves a faint smear on the water.
  Everything else stays cold.
  Do not add a second warm light; if something new needs to glow, make it pale and cool like the lighthouse lamp.
- How the light is done: the deck (planks and crates) is painted in daylight colours and then multiplied by the light that reaches it, amber near the lantern and dim blue far away.
  Paint new things that stand on the deck in daylight colours inside that pass and they are lit for free.
  Water, rain and scenery are painted directly.
- The planks are wet: thin glints along the seams near the lantern, and small rings where drops land. On the water the rings are wider and slower.
- Waves are pale and cold, like everything that is not the lantern.
  A stretch about to be swept is outlined and blinks faster as the wave nears.
  It is also a clock, and the clock must be honest: pale water fills it evenly from the edge the wave will come over, and the wave lands the moment it is full.
  While the wave is on it the whole stretch is under water, because all of it is dangerous, and a bright crest runs across the deck and off the other side.
  The warning must be readable at a glance from anywhere on the map.
  A wave all but puts the lantern out for a moment.
- A parcel lost to a wave is never out of sight.
  It is thrown off the pier (upwards from the quay, so that it stays in the picture), bobs across the water in a curve with a pale, cool sheen, leaves a trail of rings that marks the way it went, shows fainter between the planks when it passes under a pier, and hops up onto the tile it was picked up from.
- The weather tells you where you are in the round.
  It starts almost calm: a little rain, nearly upright, and a flat sea.
  The rain thickens as the sea rises, and when the storm breaks with fifteen seconds left it turns heavy, fast and slanting, and the water breaks into whitecaps.
  However heavy it gets, a wave's warning must still be the clearest thing on the water.
- Twice in the storm there is lightning far out: one soft, pale flash on the water that leaves the piers dark. No more than that, and never a flicker.
- Scenery stays out of the way: a small lighthouse on a rock in open water, with a pale lamp and a faint beam that sweeps the harbour.
- What the player must find is always readable in the dark.
  The parcel is pale paper, a small solid box tied with string.
  The drop-off is a hollow dashed square with heavy corners, chalk-pale.
  Both have a dark edge, so they show against pale water too.
  They are told apart by shape, not colour, and both warm up as the lantern nears.
- The courier is still a box, and crates are still boxes with a lighter top and a darker front. Shapes are flat and square-edged; the atmosphere comes from light, not detail.
- A parcel worth two has a small `×2` over the courier's head, in lantern light. It jumps out the moment it is earned. When it is delivered, `+2` rises from the drop-off.
- One typeface, `system-ui`. Score top left, time left top right, pale on the dark.
- The view is 640 by 360 units (16:9): 20 by 11 tiles of 32 units. The page scales it to fill the frame and letterboxes the rest in near-black navy.
- Rain, light and scenery move with the simulation's clock, so a paused game holds still.
  Overlays (start, end, replay label) are plain HTML over the canvas, quiet, and respect `prefers-reduced-motion`.
  No sound yet.
- The start screen says what to do in two small pictures with one short line each: a parcel goes to the square, marked planks mean a wave.
  The pictures copy the game's own shapes, so the player knows them again.
  If the look of the parcel, the drop-off or the warning changes, change them here too.

## Game design

One mechanic: carry a parcel from where it appears to where it is wanted.

- You are a courier in a harbour.
  A parcel appears on a pier; walk over it to pick it up.
  A drop-off then appears on another pier tile; walk onto it to deliver.
  A delivery pays one point, or two for nerve (below), and the next parcel appears.
- The harbour is a quay along the bottom, three finger piers and a narrow jetty reaching out from it, and two gangways joining them.
  Water cannot be walked on: it stops you like a wall.
  There is always a second way round, and choosing the shorter one is the game for now.
- Parcels and drop-offs only appear on pier tiles that can be reached.
- Waves sweep the piers.
  A wave takes a stretch: up to three tiles of a pier, across its whole width, so it cannot be side-stepped.
  The stretch is marked for 1.2 seconds, then the wave is on it for 0.6 seconds.
  How often a new one is marked follows the storm.
  Two in three are aimed at the courier's shortest way to its target, at least four tiles ahead; the rest land anywhere nearby.
  So the question each time is: run it, wait, or go the other way round.
- The storm gives the round its shape.
  The sea is calm for ten seconds, rises slowly, and the storm breaks over two seconds with fifteen left.
  Waves are marked about every four seconds in the calm, every two and a half as the sea rises, and a little faster than every one and a half in the storm, when two are often on the piers at once.
  Only how often they come changes: the warning is always the same length, so what you learnt in the calm still holds.
  Get ahead early; hold on late.
- A courier caught on a swept tile is washed off the stretch, out of the end farthest from where it was heading, and cannot steer for 0.6 seconds.
  If it was carrying the parcel, the parcel floats back to where it was picked up; the drop-off stays where it is.
  The parcel cannot be picked up while it floats, but it always gets there before the courier can, so it costs no time.
- Nerve pays.
  Carry the parcel in at one end of a marked stretch and out at the other before the wave lands, and that parcel is worth two.
  It stays worth two until it is delivered, never more, and being washed away takes the bonus with it.
  Stepping on and back off, or cutting a corner, pays nothing.
  About one delivery in seven pays double for a careful player, most of them in the storm, so the storm is a chance as well as a danger.
- Waves must stay fair.
  The warning is always long enough to walk off the longest stretch from its middle, two marked stretches never touch, and a courier is never washed into another wave.
  However many are marked at once, they never close a way round that each of them alone would leave open: if one is on the quay, the gangway above it stays dry.
  A careful player is never washed away, even in the storm; a careless one is washed away about five times, half of them in the storm.
  If a change makes waves feel like bad luck rather than a bad decision, it is the wrong change.
- A session lasts 45 seconds. The score is what the deliveries paid.
- Movement is immediate: full speed the moment a key is down, a dead stop when it is released.
  Diagonals are slightly slower on each axis so they are not faster overall.
  Walking into the corner of a block slips you around it.
- A few crates stand on the piers to steer around. The action button does nothing yet.
- Where parcels and drop-offs appear is decided by the seed, so the same seed is the same session for everyone.

What is missing is the point. Anything that makes the 45 seconds more interesting is welcome, and so is cutting what does not work.

## Code architecture

Three parts, kept apart, and one shared core.

- `src/game.js` is the simulation.
  It is pure: `init(seed)`, `step(state, input)`, `isOver`, `score`, `observe`.
  The state is plain JSON.
  It uses integers only, never reads the clock, and takes all its randomness from a seeded generator stored in the state.
  `step` returns a new state and leaves the old one alone.
- `src/render.js` draws a state on a canvas. It reads the state and never changes it. It may use anything (floats, `Math.sin`, the frame clock), because the picture is not part of a replay.
- `src/entrobi-runtime.js` runs the game in a page: the fixed 60 ticks a second, keyboard and touch input, recording, replay playback, and the messages to the page that hosts the game.
  It knows nothing about this game and can run any other.
- `src/core.js` is shared by the browser and the headless tools: stepping, recording, replaying and fingerprints. Because both sides use the same code, they cannot disagree about what a replay is.
- `tools/` holds the headless commands (`play`, `replay`), the build, an example agent (`autoplay`) and the conformance check (`selftest`).

Why the split matters: a session is stored as its inputs and rerun to check it.
That only works if the same seed and inputs always give the same states.
So everything that decides what happens lives in `game.js` and follows its rules, and everything that only decides how it looks lives in `render.js`.

- A change to `render.js` alone leaves every old replay reproducing.
  A change to what `game.js` computes, or to the shape of its state, makes old replays drift; that is expected, and it means the change needs a new recorded playtest.
- `state.trail` is a running checksum of the inputs. It makes sure that two sessions with different inputs never have the same fingerprint, even when an input changed nothing you can see.
- When you add something to the game, add it to `observe()` too, and keep `tools/autoplay.mjs` able to play.
  An agent can only test what it can see.
  The storm is in `observe().storm`, 0 to 100.
  It is worked out from the tick by `storm(tick)` in `game.js`, which the picture uses too, so the weather you see is the sea you get.
  Waves are in `observe().waves` with the ticks until each one hits and clears, and the example agent plans its walk in time around them.
- The stretches a wave can sweep are worked out from the map when `game.js` loads (`STRETCHES`). Change the map and they follow.
- No dependencies and no bundler. `npm run build` copies `src/` to `dist/` and stamps the commit.
