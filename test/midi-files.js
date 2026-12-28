// MIDI files that try what other programs write, for test/run.js and test/qb64-app.js.
'use strict';
const be = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** (n - 1 - i)) & 255);
const vlq = v => { const o = [v & 127]; while (v = v >> 7) o.unshift(v & 127 | 128); return o; };
const str = s => [...Buffer.from(s)];
// tracks: lists of [tick, ...bytes]
const file = (tracks, ppq = 480, format = 1) => Buffer.from([...str('MThd'), ...be(6, 4), ...be(format, 2), ...be(tracks.length, 2), ...be(ppq, 2),
  ...tracks.flatMap(list => {
    let at = 0;
    const b = [...list].sort((p, q) => p[0] - q[0]).flatMap(([t, ...bytes]) => { const d = t - at; at = t; return [...vlq(d), ...bytes]; });
    b.push(0, 0xFF, 0x2F, 0);
    return [...str('MTrk'), ...be(b.length, 4), ...b];
  })]);
const note = (t, d, k, ch = 0, v = 100) => [[t, 0x90 | ch, k, v], [t + d, 0x80 | ch, k, 0]];
const tempo = (t, us) => [t, 0xFF, 0x51, 3, ...be(us, 3)], meter = (t, n, d) => [t, 0xFF, 0x58, 4, n, d, 24, 8];

const files = {
  // C major chords in a waltz, a bass below the roll, program and volume given in another track
  waltz: file([[meter(0, 3, 2), tempo(0, 400000), [0, 0xC1, 33], [0, 0xB1, 7, 80], [0, 0xC0, 48]],
    [0, 1440].flatMap(t => [60, 64, 67].flatMap(k => note(t, 1430, k))), [...note(0, 480, 19, 1), ...note(1440, 480, 31, 1)]]),
  // running status, note-on with velocity 0 as note-off, sysex, one track, two empty bars first
  running: file([[[0, 0xF0, 3, 1, 2, 0xF7], [3840, 0x90, 72, 90], [3960, 72, 0], [3960, 74, 90], [4080, 74, 0], [4080, 76, 90], [4320, 76, 0]]], 480, 0),
  triplets: file([Array.from({ length: 24 }, (_, i) => note(i * 32, 30, 60 + i % 5)).flat()], 96),
  // played by hand: late, early and overlapping a little
  human: file([Array.from({ length: 32 }, (_, i) => note(Math.max(0, i * 120 + (i * 7 % 23) - 11), 140, 70 - i % 7, 0, 60 + i)).flat()]),
  drums: file([Array.from({ length: 64 }, (_, i) => [...note(i * 240, 60, 42, 9, 70), ...i % 4 ? [] : note(i * 240, 60, 36, 9, 120), ...i % 8 === 4 ? note(i * 240, 60, 38, 9, 90) : []]).flat()]),
  // tempo changes, and longer than 128 bars
  long: file([[tempo(0, 500000), tempo(96000, 600000), tempo(300000, 450000)], Array.from({ length: 200 }, (_, i) => note(i * 1920, 1920, 50 + i % 30)).flat()]),
  odd: file([[meter(0, 7, 3)], Array.from({ length: 21 }, (_, i) => note(i * 240, 200, 60 + i % 3)).flat()]),
  hugebars: file([[meter(0, 99, 2)], note(0, 480, 60)]),
  // never let go, struck twice, and more voices than fit
  crowd: file([[[0, 0x90, 60, 80], [480, 0x90, 60, 80], [960, 0x90, 64, 80]], ...[0, 1, 2].map(ch => Array.from({ length: 30 }, (_, i) => note(0, 960, 40 + i, ch)).flat())]),
};
files.damaged = files.waltz.subarray(0, files.waltz.length - 30);
// made up, but the same every time
let seed = 7;
const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
for (let f = 0; f < 6; f++) {
  files['random' + f] = file([[tempo(rnd(500), 300000 + rnd(500000)), meter(0, 2 + rnd(5), 2 + rnd(2))],
    ...Array.from({ length: 4 }, (_, c) => [[0, 0xC0 | c, rnd(128)], [rnd(900), 0xB0 | c, 7, rnd(128)],
      ...Array.from({ length: 120 }, () => note(rnd(400) * 60 + rnd(9), 30 + rnd(700), rnd(128), c === 3 ? 9 : c, 1 + rnd(127))).flat()])], 240);
}
module.exports = { files, file, note };
