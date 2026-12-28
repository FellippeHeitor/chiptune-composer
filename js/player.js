// Plays the current song. It is rendered with the same engine the exports
// use, so what you hear is what you get.
(function () {
  'use strict';
  const RATE = 22050;
  let ctx, src, gain, song, startedAt = 0, length = 0, onEnd = () => {};

  function context() {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume();
    return ctx;
  }
  function fadeOut() { // a very short fade, so stopping doesn't click
    if (!src) return;
    src.onended = null;
    gain.gain.setTargetAtTime(0, ctx.currentTime, .004);
    src.stop(ctx.currentTime + .03);
    src = null;
  }
  function start(newSong, seconds, skip) {
    context();
    const data = Chip.render(newSong, RATE, skip);
    const buffer = ctx.createBuffer(1, data.length, RATE);
    buffer.copyToChannel(data, 0);
    fadeOut();
    song = newSong; length = buffer.duration;
    const from = seconds % length, mine = ctx.createBufferSource();
    src = mine; gain = ctx.createGain();
    mine.buffer = buffer; mine.loop = song.loop;
    mine.connect(gain).connect(ctx.destination);
    mine.onended = () => { if (src === mine) { src = null; onEnd(); } };
    mine.start(0, from);
    startedAt = ctx.currentTime - from;
  }
  const position = () => { // seconds into the song
    const t = Math.max(0, ctx.currentTime - startedAt);
    return song.loop ? t % length : Math.min(t, length);
  };

  globalThis.ChipPlayer = {
    start, position,
    stop: fadeOut,
    get playing() { return !!src; },
    set onEnd(f) { onEnd = f; },
    // Swaps in an edited song without losing the place (in steps).
    refresh(newSong, skip) {
      if (!src) return;
      const secs = s => Chip.stepSamples(s, RATE) / RATE;
      start(newSong, position() / secs(song) * secs(newSong), skip);
    },
    preview(k, inst, vol) {
      context();
      const data = Chip.renderNote(k, .25, inst, vol * .6, RATE);
      const buffer = ctx.createBuffer(1, data.length, RATE);
      buffer.copyToChannel(data, 0);
      const s = ctx.createBufferSource();
      s.buffer = buffer; s.connect(ctx.destination); s.start();
    },
  };
})();
