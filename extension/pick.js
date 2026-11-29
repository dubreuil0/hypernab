// Which <video> of a page gets the download button, and when the button may leave one. Pure rules, no page access: content.js
// describes each playing video (size on screen, muted, loop, controls, started by the user, duration) and asks here.
// General rules only (never a site name): a page's side previews and background loops must not take the button from the real player.
(() => {
  const g = globalThis;
  const GRACE_MS = 3000;       // a vanished video leaves its button in place this long (never while the pointer is on it or the panel is open)
  const HYSTERESIS = 10;       // a second ordinary video must beat the current one by this much before the button moves
  const MIN_WIDTH = 240, MIN_HEIGHT = 135;
  const SMALL_RATIO = 0.15;    // share of the window below which a muted, looping, control-less video is a preview
  const SMALL_AREA = 400 * 225;

  // info: { width, height, visibleRatio, muted, loop, controls (its own), shell (inside a player wrapper), duration, userStarted }
  // A wrapper called "player" does not make a preview a player: only the video's own controls take it out of the preview type.
  const usable = info => Boolean(info) && info.width >= MIN_WIDTH && info.height >= MIN_HEIGHT && info.visibleRatio > 0;
  const small = info => info.visibleRatio < SMALL_RATIO || info.width * info.height < SMALL_AREA;
  // The preview type: a small clip that plays by itself, silently and endlessly, with nothing to control it.
  const isPreview = info => Boolean(info) && Boolean(info.muted) && Boolean(info.loop) && !info.controls && small(info);
  function score(info) {
    if (!info) return -Infinity;
    let points = Math.min(40, (info.visibleRatio / 0.3) * 40);   // how much of the window it fills (the visible part only)
    if (!info.muted) points += 20;                                // somebody wants to hear it
    if (info.controls || info.shell) points += 15;                 // its own controls, or a player shell around it
    if (info.userStarted) points += 20;                            // the visitor pressed play (not an autoplay)
    if (info.duration === Infinity) points += 5;                   // a live stream
    else if (Number.isFinite(info.duration)) points += info.duration >= 30 ? 5 : info.duration < 12 ? -5 : 0; // a few seconds is a loop, not a film
    if (info.muted && info.loop && !info.controls) points -= 15;   // ambient
    if (isPreview(info)) points -= 50;
    return points;
  }
  // candidates: the playing videos, each with its info (and anything else the caller wants back); current: the info of the video that
  // has the button now (it may be paused) or null. Returns the one that should have the button, or null.
  function choose(candidates, current) {
    const live = (candidates || []).filter(usable);
    const real = live.filter(info => !isPreview(info));
    const pool = real.length ? real : live; // previews only when there is nothing else
    let best = null;
    for (const info of pool) if (!best || score(info) > score(best) || (score(info) === score(best) && current && info.video === current.video)) best = info;
    if (!best) return usable(current) ? current : null;
    if (!usable(current)) return best;
    if (best.video === current.video) return best;
    if (isPreview(current) && !isPreview(best)) return best;
    return score(best) > score(current) + HYSTERESIS ? best : current;
  }
  // The button's target may disappear (the page removes the preview, hides it, makes it 0 pixels). state is { lostAt: 0 }.
  // 'keep': the target is there. 'hold': stay where you were. 'remove': take the button down. busy (pointer on the button, panel open,
  // dragging) never lets it go, and the wait starts over once the user lets go.
  function grace(state, alive, busy, now, ms = GRACE_MS) {
    if (alive) { state.lostAt = 0; return 'keep'; }
    if (!state.lostAt || busy) state.lostAt = now || 1;
    return !busy && now - state.lostAt >= ms ? 'remove' : 'hold';
  }
  g.HypernabPick = { score, isPreview, usable, choose, grace, GRACE_MS, HYSTERESIS };
})();
