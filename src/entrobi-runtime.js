// The browser runtime. It runs a game module in a page and speaks the Entrobi
// page protocol to the page that hosts it. It knows nothing about this game:
// give it any game module and a render function.
//
//   run({ game, render, build })
//
// It expects these elements in the page (all but the canvas are optional):
//   [data-entrobi="stage"]    the box the canvas and the overlays live in
//   [data-entrobi="canvas"]   the canvas
//   [data-entrobi="start"]    shown before a played session starts
//   [data-entrobi="end"]      shown when a played session ends
//   [data-entrobi="score"]    text inside "end"
//   [data-entrobi="again"]    the "Play again" button inside "end"
//   [data-entrobi="replay"]   the small "Replay" label
//   [data-entrobi="toast"]    "You have the controls"
//   [data-entrobi="crash"]    shown when the game threw
//   [data-entrobi="pad"]      the touch d-pad
//   [data-entrobi="action"]   the touch action button (only if game.meta.action)
// An element is shown by adding the class "is-on".
//
// Time: the simulation advances in fixed ticks, 60 a second, however fast the
// screen refreshes. Each frame draws the latest state, eased from the one
// before it.

import { Session, Playback, ENTROBI, TICK_RATE } from './core.js';

const TICK_MS = 1000 / TICK_RATE;
const PROGRESS_MS = 250;
const MAX_FRAME_MS = 100; // a longer gap (a hidden tab, a stall) is not simulated
const KEY_BITS = {
  ArrowUp: 1, KeyW: 1,
  ArrowDown: 2, KeyS: 2,
  ArrowLeft: 4, KeyA: 4,
  ArrowRight: 8, KeyD: 8,
  Space: 16,
};
// Octants of the d-pad, clockwise from "right".
const PAD_BITS = [8, 8 | 2, 2, 2 | 4, 4, 4 | 1, 1, 1 | 8];

export function run({ game, render, build = 'dev', root = document }) {
  const hosted = window.parent !== window;
  const find = (name) => root.querySelector(`[data-entrobi="${name}"]`);
  const el = {
    stage: find('stage'), canvas: find('canvas'), start: find('start'), end: find('end'),
    score: find('score'), again: find('again'), replay: find('replay'), toast: find('toast'),
    crash: find('crash'), pad: find('pad'), action: find('action'),
  };
  const ctx = el.canvas.getContext('2d');
  const view = game.meta.view;

  // --- the run ---
  let phase = 'idle'; // idle | waiting | running | ended | crashed
  let mode = 'play'; // play | replay
  let session = null; // the Session being played or watched
  let playback = null; // the Playback, while watching a replay
  let options = null; // the host's options for the replay being watched
  let paused = false;
  let open = false; // true between a `started` and its `ended`
  let hostSeed = null; // the seed the host asked for, if any
  let noticeShown = false; // has the recording notice been on screen?
  let pendingDrift = null;
  let previous = null; // the state one tick ago, for easing
  let sentAt = -1; // the tick at which this session was last reported

  // --- time ---
  let last = performance.now();
  let lag = 0;
  let lastProgress = 0;
  let dirty = true;
  let pixelRatio = 0;

  // --- input ---
  const keysDown = new Set();
  let latched = 0; // presses not yet seen by a tick, so a quick tap still counts
  let padBits = 0;
  let padPointer = null;
  let actionPointer = null;
  let touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  let toastTimer = 0;
  let endedAt = 0;

  // ---------------------------------------------------------------- host

  function post(type, fields) {
    if (!hosted) return;
    window.parent.postMessage({ entrobi: ENTROBI, type, ...fields }, '*');
  }

  function postStarted() {
    open = true;
    post('started', { mode, seed: session.seed, tick: session.tick });
    const drift = pendingDrift;
    pendingDrift = null;
    reportDrift(drift);
  }

  // A replay's first mismatch is reported once, and never before `started`.
  function reportDrift(drift) {
    if (!drift || !options || options.driftReported) return;
    if (!open) {
      pendingDrift = drift;
      return;
    }
    options.driftReported = true;
    post('drift', drift);
  }

  function postEnded() {
    if (!open) return;
    open = false;
    post('ended', { mode, score: session.score(), tick: session.tick });
  }

  // Report a played session. Never an empty one, never the same tick twice.
  function postSession(reason) {
    if (mode !== 'play' || !session || session.tick === 0 || session.tick === sentAt) return;
    sentAt = session.tick;
    post('session', { replay: session.replay({ reason }) });
  }

  function onMessage(event) {
    if (!hosted || event.source !== window.parent) return;
    const message = event.data;
    if (!message || message.entrobi !== ENTROBI || typeof message.type !== 'string') return;
    try {
      if (message.type === 'start') {
        if (message.mode === 'replay') startReplay(message);
        else if (message.mode === 'play') {
          hostSeed = Number.isSafeInteger(message.seed) ? message.seed : null;
          startPlay();
        }
      } else if (message.type === 'takeover') takeover();
      else if (message.type === 'pause') paused = true;
      else if (message.type === 'resume') resume();
      else if (message.type === 'stop') stop();
    } catch (error) {
      crash(error);
    }
  }

  // ---------------------------------------------------------------- runs

  function randomSeed() {
    const box = new Uint32Array(1);
    crypto.getRandomValues(box);
    return box[0] >>> 1;
  }

  // Close whatever run is in progress before another begins.
  function closeRun() {
    if (phase === 'running' || phase === 'waiting') {
      postSession('quit');
      postEnded();
    }
    clearTimeout(toastTimer);
    show(el.toast, false);
    show(el.end, false);
    show(el.crash, false);
    paused = false;
    pendingDrift = null;
    previous = null;
    sentAt = -1;
    lag = 0;
  }

  // A new recorded session. It waits behind the recording notice until the
  // player presses a key or taps, unless they have already seen the notice.
  function startPlay({ immediately = false } = {}) {
    closeRun();
    mode = 'play';
    playback = null;
    options = null;
    session = new Session(game, { seed: hostSeed === null ? randomSeed() : hostSeed, build, by: 'human' });
    phase = 'waiting';
    show(el.replay, false);
    show(el.start, true);
    noticeShown = true;
    refreshControls();
    dirty = true;
    if (immediately) begin();
  }

  // The player answered the start overlay.
  function begin() {
    if (phase !== 'waiting') return;
    show(el.start, false);
    phase = 'running';
    lag = 0;
    window.focus();
    postStarted();
    if (mode === 'replay') takeover(); // a replay shown with `notice` is handed over
    refreshControls();
  }

  function startReplay(message) {
    closeRun();
    session = playback = options = null;
    hostSeed = null;
    const replay = message.replay;
    const first = new Playback(game, replay, { build }); // throws if the replay is malformed
    const until = clampTick(message.until, replay.ticks, replay.ticks);
    options = {
      replay,
      until,
      from: clampTick(message.from, 0, until),
      loop: message.loop === true,
      speed: Math.min(32, Math.max(0.1, Number(message.speed) || 1)),
      notice: message.notice === true,
      driftReported: false,
    };
    mode = 'replay';
    show(el.start, false);
    rewind(first);
    if (options.notice) {
      phase = 'waiting';
      show(el.start, true);
      noticeShown = true;
    } else {
      phase = 'running';
      postStarted();
      settleReplay();
    }
    show(el.replay, true);
    refreshControls();
  }

  function clampTick(value, fallback, max) {
    return Number.isSafeInteger(value) ? Math.min(max, Math.max(0, value)) : fallback;
  }

  // Put the replay at `from`: simulate up to there without drawing.
  function rewind(fresh) {
    playback = fresh || new Playback(game, options.replay, { build });
    session = playback.session;
    reportDrift(playback.drift);
    while (playback.tick < options.from) reportDrift(playback.step());
    previous = null;
    lag = 0;
    dirty = true;
  }

  // A replay has reached its end: `until`, its last tick, or the game's end.
  function settleReplay() {
    if (mode !== 'replay' || phase !== 'running') return;
    if (playback.tick < options.until && !session.over) return;
    postEnded();
    if (options.loop && options.from < playback.tick) {
      rewind();
      postStarted();
    } else {
      phase = 'ended';
    }
  }

  // Hand the controls to the player. From here the session is theirs, and it
  // is recorded: its inputs so far are the replay's inputs up to this tick.
  function takeover() {
    if (mode !== 'replay' || !session || session.over) return;
    if (phase !== 'running' && phase !== 'ended') return;
    mode = 'play';
    session.by = 'human';
    playback = null;
    options = null;
    sentAt = -1;
    if (phase === 'ended') {
      phase = 'running';
      open = true; // the run goes on; the host hears `handover`, not a second `started`
    }
    lag = 0;
    latched = 0;
    post('handover', { tick: session.tick });
    show(el.replay, false);
    show(el.toast, true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => show(el.toast, false), 2200);
    window.focus();
    refreshControls();
  }

  function resume() {
    paused = false;
    lag = 0;
    last = performance.now();
  }

  function stop() {
    if (phase !== 'running' && phase !== 'waiting') return;
    postSession('quit');
    postEnded();
    phase = 'idle';
    paused = false;
    show(el.start, false);
    refreshControls();
  }

  function finishPlay() {
    postSession('finished');
    postEnded();
    phase = 'ended';
    endedAt = performance.now();
    if (el.score) el.score.textContent = `Score ${session.score()}`;
    clearTimeout(toastTimer);
    show(el.toast, false);
    show(el.end, true);
    refreshControls();
    if (el.again) setTimeout(() => phase === 'ended' && el.again.focus({ preventScroll: true }), 450);
  }

  function crash(error) {
    if (phase === 'crashed') return;
    phase = 'crashed';
    const text = error && error.message ? String(error.message) : String(error);
    let replay = null;
    try {
      if (session) replay = session.replay({ reason: 'crash', error: text });
    } catch (_) {
      replay = null;
    }
    open = false;
    post('crash', { error: text, tick: session ? session.tick : 0, replay });
    show(el.start, false);
    show(el.end, false);
    show(el.toast, false);
    show(el.replay, false);
    show(el.crash, true);
    refreshControls();
    console.error(error);
  }

  // ---------------------------------------------------------------- ticks

  function tick() {
    previous = session.state;
    if (mode === 'replay') {
      reportDrift(playback.step());
      settleReplay();
    } else {
      session.step(readInput());
      if (session.over) finishPlay();
      // A copy for the page to keep. A frame that is being closed has no time to send one.
      else if (session.tick % 120 === 0) post('session', { replay: session.replay({ reason: 'quit' }), so_far: true });
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const elapsed = Math.min(MAX_FRAME_MS, Math.max(0, now - last));
    last = now;
    try {
      if (phase === 'running' && !paused) {
        lag += elapsed * (mode === 'replay' ? options.speed : 1);
        while (lag >= TICK_MS && phase === 'running') {
          lag -= TICK_MS;
          tick();
        }
        if (phase === 'running' && now - lastProgress >= PROGRESS_MS) {
          lastProgress = now;
          post('progress', {
            tick: session.tick,
            ticks: mode === 'replay' ? options.replay.ticks : null,
            mode,
            score: session.score(),
          });
        }
        dirty = true;
      }
      if (window.devicePixelRatio !== pixelRatio) layout();
      if (dirty && session && phase !== 'crashed') {
        dirty = false;
        const alpha = phase === 'running' && !paused ? Math.min(1, lag / TICK_MS) : 1;
        ctx.setTransform(el.canvas.width / view.width, 0, 0, el.canvas.height / view.height, 0, 0);
        render(ctx, session.state, { prev: previous, alpha, width: view.width, height: view.height });
      }
    } catch (error) {
      crash(error);
    }
  }

  // ---------------------------------------------------------------- page

  function show(element, on) {
    if (element) element.classList.toggle('is-on', on);
  }

  // Fit the stage inside the window at the view's shape, and give the canvas
  // one backing pixel per device pixel so the picture stays crisp.
  function layout() {
    pixelRatio = window.devicePixelRatio || 1;
    const scale = Math.min(window.innerWidth / view.width, window.innerHeight / view.height);
    const width = Math.max(1, Math.floor(view.width * scale));
    const height = Math.max(1, Math.floor(view.height * scale));
    const box = el.stage || el.canvas;
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
    box.style.left = `${Math.floor((window.innerWidth - width) / 2)}px`;
    box.style.top = `${Math.floor((window.innerHeight - height) / 2)}px`;
    box.style.setProperty('--unit', `${width / view.width}px`);
    el.canvas.width = Math.max(1, Math.round(width * Math.min(pixelRatio, 3)));
    el.canvas.height = Math.max(1, Math.round(height * Math.min(pixelRatio, 3)));
    dirty = true;
  }

  function playing() {
    return mode === 'play' && (phase === 'running' || phase === 'waiting');
  }

  function refreshControls() {
    show(el.pad, touch && playing());
    show(el.action, touch && playing() && Boolean(game.meta.action));
    if (!playing()) {
      padBits = 0;
      padPointer = actionPointer = null;
    }
  }

  // ---------------------------------------------------------------- input

  function readInput() {
    let mask = latched | padBits;
    for (const code of keysDown) mask |= KEY_BITS[code];
    latched = 0;
    return mask;
  }

  function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const bit = KEY_BITS[event.code];
    if (bit) keysDown.add(event.code); // tracked always, so held keys count the moment play begins
    if (phase === 'waiting') {
      if (!bit && (event.key === 'Tab' || event.key === 'Escape' || event.key === 'Shift' || /^F\d+$/.test(event.key))) return;
      event.preventDefault();
      begin();
      return;
    }
    if (!bit || !playing()) return;
    event.preventDefault();
    if (!event.repeat) latched |= bit;
    if (touch) {
      touch = false; // a keyboard is in use: put the d-pad away
      refreshControls();
    }
  }

  function onKeyUp(event) {
    keysDown.delete(event.code);
  }

  function onPointerDown(event) {
    if (event.pointerType === 'touch' && !touch) {
      touch = true;
      refreshControls();
    }
    if (phase === 'waiting') begin();
  }

  function padFromPointer(event) {
    const box = el.pad.getBoundingClientRect();
    const dx = event.clientX - (box.left + box.width / 2);
    const dy = event.clientY - (box.top + box.height / 2);
    if (Math.hypot(dx, dy) < box.width * 0.12) return 0;
    const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    return PAD_BITS[(octant + 8) % 8];
  }

  // Keep getting this finger's moves when it slides off the control.
  function capture(element, pointerId) {
    try {
      element.setPointerCapture(pointerId);
    } catch (_) {
      // The pointer is already gone; nothing to hold on to.
    }
  }

  function wirePad() {
    if (el.pad) {
      const set = (event) => {
        padBits = padFromPointer(event);
        latched |= padBits;
      };
      el.pad.addEventListener('pointerdown', (event) => {
        if (!playing()) return;
        event.preventDefault();
        padPointer = event.pointerId;
        capture(el.pad, event.pointerId);
        set(event);
      });
      el.pad.addEventListener('pointermove', (event) => {
        if (event.pointerId === padPointer) set(event);
      });
      const release = (event) => {
        if (event.pointerId !== padPointer) return;
        padPointer = null;
        padBits &= 16;
      };
      el.pad.addEventListener('pointerup', release);
      el.pad.addEventListener('pointercancel', release);
    }
    if (el.action) {
      el.action.addEventListener('pointerdown', (event) => {
        if (!playing()) return;
        event.preventDefault();
        actionPointer = event.pointerId;
        capture(el.action, event.pointerId);
        padBits |= 16;
        latched |= 16;
      });
      const release = (event) => {
        if (event.pointerId !== actionPointer) return;
        actionPointer = null;
        padBits &= ~16;
      };
      el.action.addEventListener('pointerup', release);
      el.action.addEventListener('pointercancel', release);
    }
  }

  // ---------------------------------------------------------------- wiring

  window.addEventListener('message', onMessage);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('blur', () => {
    keysDown.clear();
    padBits = 0;
  });
  window.addEventListener('resize', layout);
  window.addEventListener('contextmenu', (event) => {
    if (touch) event.preventDefault(); // a long press must not open a menu
  });

  // The player may be leaving: report the session so far. If they come back
  // and play on, the finished session is reported again when it ends.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && phase === 'running') postSession('quit');
  });
  window.addEventListener('pagehide', () => {
    if (phase === 'running') postSession('quit');
  });

  window.addEventListener('error', (event) => {
    if (/ResizeObserver/.test(String(event.message))) return;
    crash(event.error || event.message);
  });
  window.addEventListener('unhandledrejection', (event) => crash(event.reason));

  if (el.again) {
    el.again.addEventListener('keydown', (event) => {
      if (event.repeat) event.preventDefault(); // a held key must not restart the game
    });
    el.again.addEventListener('click', () => {
      if (phase !== 'ended' || mode !== 'play' || performance.now() - endedAt < 400) return;
      startPlay({ immediately: noticeShown });
    });
  }

  wirePad();
  layout();
  requestAnimationFrame(frame);
  window.entrobiReady = true;
  post('ready', { game: game.meta.name, build, tickRate: TICK_RATE });
  if (!hosted) startPlay();

  return { stop };
}
