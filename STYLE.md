# Style bible

This is Saltlight as it starts: an unfinished prototype that its community grows into a game. Read this page before you change anything, and keep it true when your change makes it false.

## Art direction

Grey boxes, on purpose. Nothing here is final art, and it should not pretend to be.

- The ground is a light cool grey with a faint grid. Obstacles are darker grey blocks with a lighter top face and a darker front face, so they read as boxes seen slightly from above. The courier is a mid-grey box.
- No colour at all. The only near-black is the text.
- Things are told apart by shape and outline, never by colour. The parcel is a small solid box tied with string. The drop-off is a hollow dashed square with heavy corners.
- One typeface, `system-ui`. Score top left, time left top right, drawn on the canvas.
- The view is 640 by 360 units (16:9): 20 by 11 tiles of 32 units. The page scales it to fill the frame and letterboxes the rest.
- Motion is small and useful: a ring where a parcel was delivered, a slow pulse on the drop-off. No sound yet.
- Overlays (start, end, replay label) are plain HTML over the canvas, quiet, and respect `prefers-reduced-motion`.

## Game design

One mechanic: carry a parcel from where it appears to where it is wanted.

- You are a courier. A parcel appears on a free tile; walk over it to pick it up. A drop-off then appears on another free tile; walk onto it to deliver. One point per delivery, and the next parcel appears.
- A session lasts 45 seconds. The score is the number of deliveries.
- Movement is immediate: full speed the moment a key is down, a dead stop when it is released. Diagonals are slightly slower on each axis so they are not faster overall. Walking into the corner of a block slips you around it.
- A few static blocks to steer around. The action button does nothing yet.
- Where parcels and drop-offs appear is decided by the seed, so the same seed is the same session for everyone.

What is missing is the point. Anything that makes the 45 seconds more interesting is welcome, and so is cutting what does not work.

## Code architecture

Three parts, kept apart, and one shared core.

- `src/game.js` is the simulation. It is pure: `init(seed)`, `step(state, input)`, `isOver`, `score`, `observe`. The state is plain JSON. It uses integers only, never reads the clock, and takes all its randomness from a seeded generator stored in the state. `step` returns a new state and leaves the old one alone.
- `src/render.js` draws a state on a canvas. It reads the state and never changes it. It may use anything (floats, `Math.sin`, the frame clock), because the picture is not part of a replay.
- `src/entrobi-runtime.js` runs the game in a page: the fixed 60 ticks a second, keyboard and touch input, recording, replay playback, and the messages to the page that hosts the game. It knows nothing about this game and can run any other.
- `src/core.js` is shared by the browser and the headless tools: stepping, recording, replaying and fingerprints. Because both sides use the same code, they cannot disagree about what a replay is.
- `tools/` holds the headless commands (`play`, `replay`), the build, an example agent (`autoplay`) and the conformance check (`selftest`).

Why the split matters: a session is stored as its inputs and rerun to check it. That only works if the same seed and inputs always give the same states. So everything that decides what happens lives in `game.js` and follows its rules, and everything that only decides how it looks lives in `render.js`.

- A change to `render.js` alone leaves every old replay reproducing. A change to what `game.js` computes, or to the shape of its state, makes old replays drift; that is expected, and it means the change needs a new recorded playtest.
- `state.trail` is a running checksum of the inputs. It makes sure that two sessions with different inputs never have the same fingerprint, even when an input changed nothing you can see.
- When you add something to the game, add it to `observe()` too, and keep `tools/autoplay.mjs` able to play. An agent can only test what it can see.
- No dependencies and no bundler. `npm run build` copies `src/` to `dist/` and stamps the commit.
