// The rest-over chime. Made in the browser, so there is no sound file to load.
// Phones only let a page make sound after you've touched it, so the first tap anywhere wakes the audio up.
// On iPhone the "ambient" setting lets it play over your music without pausing it, and it follows the silent switch.
let ctx = null;
function wake() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = "ambient";
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!ctx) ctx = new AC();
    if (ctx.state === "suspended") ctx.resume();
  } catch (e) { /* no audio here */ }
}
document.addEventListener("pointerdown", wake, { passive: true });
document.addEventListener("keydown", wake);

/** Two rising notes. Returns true when it was able to play. */
export function chime() {
  try {
    wake(); if (!ctx || ctx.state !== "running") return false;
    const t0 = ctx.currentTime + 0.02;
    [[880, 0], [1174.7, 0.16], [1568, 0.32]].forEach(([hz, at]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(0.5, t0 + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.34);
      o.connect(g); g.connect(ctx.destination); o.start(t0 + at); o.stop(t0 + at + 0.36);
    });
    return true;
  } catch (e) { return false; }
}
