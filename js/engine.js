// The synthesizer and the song text format.
//
// chipEngine() must stay self-contained (nothing from outside the function):
// the JavaScript export ships its source, taken with toString(), inside games.
// The BASIC version of the same code is in qb-runtime.js. Keep the two in
// step; test/run.js and test/qb64.js compare them.
function chipEngine() {
  'use strict';

  const INSTRUMENTS = {
    1: 'Soft lead', 2: 'Round bass', 3: 'Pluck', 4: 'Bell', 5: 'Marimba',
    6: 'Kick', 7: 'Hat', 8: 'Square', 9: 'Snare', 10: 'Pad',
  };
  const PITCHED = [1, 8, 3, 4, 5, 10, 2];
  // third, fifth and top note of each chord type, in semitones above the root
  const CHORDS = {
    '': [4, 7, 12], m: [3, 7, 12], 7: [4, 7, 10], m7: [3, 7, 10], maj7: [4, 7, 11],
    dim: [3, 6, 12], aug: [4, 8, 12], sus2: [2, 7, 12], sus4: [5, 7, 12],
  };
  // letters that sound each drum; the other letters are combinations
  const DRUMS = { K: 'KBZA', H: 'HBXA', S: 'SXZA' };
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const TAIL = 1.7; // seconds left for the last notes to ring in a song that doesn't loop

  //--- notes and chords

  // Semitone of a note or chord name above C: "C" 0, "F#" 6, "Bb" 10.
  function semitone(name) {
    let k = 'C D EF G A B'.indexOf(name[0]);
    if (name[1] === '#') k++;
    if (name[1] === 'b') k--;
    return (k + 12) % 12;
  }
  const noteName = k => NAMES[k % 12] + (Math.floor(k / 12) - 1);

  function parseChord(name) { // null for "x" (no chord)
    if (name === 'x') return null;
    const m = /^([A-G][#b]?)(.*)$/.exec(name);
    if (!m || !Object.hasOwn(CHORDS, m[2])) throw new Error(`Unknown chord "${name}"`);
    return { root: semitone(m[1]), tones: [0, ...CHORDS[m[2]]], type: m[2] };
  }

  //--- song text <-> song object

  // One song. Lines end with a line break or "|" (as in the BASIC export).
  function parse(text) {
    const song = {
      title: 'Untitled', file: '', bpm: 120, steps: 8, beat: 2, bars: 8, loop: true, gain: .17,
      chords: ['C'], bass: { inst: 2, vol: .3, pat: '' }, arp: { inst: 3, vol: .11, pat: '' },
      drums: { vol: 1, pat: '' }, notes: [],
    };
    const num = (v, lo, hi, what) => {
      const n = Number(v);
      if (v === undefined || v === '' || !(n >= lo && n <= hi)) throw new Error(`${what} must be ${lo} to ${hi}, not "${v ?? ''}"`);
      return n;
    };
    const whole = (v, lo, hi, what) => {
      const n = num(v, lo, hi, what);
      if (n % 1) throw new Error(`${what} must be a whole number, not "${v}"`);
      return n;
    };
    const inst = v => {
      if (!PITCHED.includes(Number(v))) throw new Error(`Unknown instrument "${v ?? ''}"`);
      return Number(v);
    };
    for (const raw of text.split(/[\r\n|]+/)) {
      const line = raw.trim();
      if (!line || line[0] === "'") continue;
      const [key, ...w] = line.split(/\s+/);
      switch (key) {
        case 'title': song.title = w.join(' ') || 'Untitled'; break;
        case 'file': song.file = w.join('_'); break;
        case 'bpm': song.bpm = num(w[0], 20, 400, 'bpm'); break;
        case 'grid':
          song.steps = whole(w[0], 1, 32, 'Steps per bar');
          song.beat = whole(w[1], 1, 8, 'Steps per beat');
          break;
        case 'bars': song.bars = whole(w[0], 1, 128, 'bars'); break;
        case 'loop': song.loop = w[0] !== '0'; break;
        case 'gain': song.gain = num(w[0], .01, 1, 'gain'); break;
        case 'chords': w.forEach(parseChord); if (w.length) song.chords = w; break;
        case 'bass': song.bass = { inst: inst(w[0]), vol: num(w[1], 0, 2, 'volume'), pat: w[2] || '' }; break;
        case 'arp': song.arp = { inst: inst(w[0]), vol: num(w[1], 0, 2, 'volume'), pat: w[2] || '' }; break;
        case 'drums': song.drums = { vol: num(w[0], 0, 4, 'volume'), pat: w[1] || '' }; break;
        case 'notes': {
          const track = { inst: inst(w[0]), vol: num(w[1], 0, 2, 'volume'), notes: [] };
          let s = 0;
          for (const tok of w.slice(2)) {
            const m = /^(?:R|([A-G][#b]?)(\d)):(\d+)$/.exec(tok);
            if (!m || m[3] === '0') throw new Error(`Can't read the note "${tok}"`);
            const d = Number(m[3]);
            if (m[1]) track.notes.push({ s, d, k: semitone(m[1]) + 12 * (Number(m[2]) + 1) });
            s += d;
          }
          song.notes.push(track);
          break;
        }
        default: throw new Error(`Unknown line "${key}"`);
      }
    }
    const pattern = (part, name, ok) => {
      if (!ok.test(part.pat)) throw new Error(`The ${name} pattern "${part.pat}" has a letter it can't use`);
      const n = song.steps * Math.max(1, Math.ceil(part.pat.length / song.steps)); // whole bars
      part.pat = part.pat.padEnd(n, '-');
    };
    pattern(song.bass, 'bass', /^[RTFO.-]*$/);
    pattern(song.arp, 'arpeggio', /^[0-3.-]*$/);
    pattern(song.drums, 'drum', /^[KHSBXZA-]*$/);
    const given = song.chords; // a short list repeats
    song.chords = Array.from({ length: song.bars }, (_, i) => given[i % given.length]);
    const end = song.bars * song.steps;
    for (const t of song.notes) {
      t.notes = t.notes.filter(n => n.s < end);
      for (const n of t.notes) n.d = Math.min(n.d, end - n.s);
    }
    return song;
  }

  function noteTokens(track) {
    const out = [];
    let at = 0;
    for (const n of track.notes) {
      if (n.s > at) out.push('R:' + (n.s - at));
      out.push(noteName(n.k) + ':' + n.d);
      at = n.s + n.d;
    }
    return out;
  }

  const short = n => String(Number(n.toFixed(3))).replace(/^0\./, '.');

  function lines(song) {
    const used = p => /[^-]/.test(p.pat);
    const out = [`title ${song.title.replace(/[|\r\n]/g, ' ')}`];
    if (song.file) out.push(`file ${song.file}`);
    out.push(`bpm ${short(song.bpm)}`, `grid ${song.steps} ${song.beat}`, `bars ${song.bars}`,
      `loop ${song.loop ? 1 : 0}`, `gain ${short(song.gain)}`, `chords ${song.chords.join(' ')}`,
      `bass ${song.bass.inst} ${short(song.bass.vol)}${used(song.bass) ? ' ' + song.bass.pat : ''}`,
      `arp ${song.arp.inst} ${short(song.arp.vol)}${used(song.arp) ? ' ' + song.arp.pat : ''}`,
      `drums ${short(song.drums.vol)}${used(song.drums) ? ' ' + song.drums.pat : ''}`);
    for (const t of song.notes) out.push(['notes', t.inst, short(t.vol), ...noteTokens(t)].join(' '));
    return out;
  }
  const format = song => lines(song).join('\n') + '\n';

  //--- song -> list of notes to play
  // { s: step, d: steps, k: MIDI note, vol, inst, part }

  function events(song) {
    const out = [], { steps } = song;
    const cell = (pat, bar, st) => pat[(bar * steps + st) % pat.length];
    const held = (pat, bar, st) => { // steps until the next one in this bar that isn't "-"
      let d = 1;
      while (st + d < steps && cell(pat, bar, st + d) === '-') d++;
      return d;
    };
    for (let bar = 0; bar < song.bars; bar++) {
      const chord = parseChord(song.chords[bar]);
      for (let st = 0; st < steps; st++) {
        const s = bar * steps + st;
        const b = 'RTFO'.indexOf(cell(song.bass.pat, bar, st));
        if (chord && b >= 0) {
          const up = b === 3 ? 12 : chord.tones[b];
          out.push({ s, d: held(song.bass.pat, bar, st), k: 36 + chord.root + up, vol: song.bass.vol, inst: song.bass.inst, part: 'bass' });
        }
        const a = '0123'.indexOf(cell(song.arp.pat, bar, st));
        if (chord && a >= 0) {
          out.push({ s, d: held(song.arp.pat, bar, st), k: 60 + chord.root + chord.tones[a], vol: song.arp.vol, inst: song.arp.inst, part: 'arp' });
        }
        const dr = cell(song.drums.pat, bar, st);
        if (DRUMS.K.includes(dr)) out.push({ s, d: 1, k: 0, vol: .32 * song.drums.vol, inst: 6, part: 'drums' });
        if (DRUMS.H.includes(dr)) out.push({ s, d: 1, k: 0, vol: .05 * song.drums.vol, inst: 7, part: 'drums' });
        if (DRUMS.S.includes(dr)) out.push({ s, d: 1, k: 0, vol: .16 * song.drums.vol, inst: 9, part: 'drums' });
      }
    }
    song.notes.forEach((t, i) => {
      for (const n of t.notes) out.push({ s: n.s, d: n.d, k: n.k, vol: t.vol, inst: t.inst, part: i });
    });
    return out;
  }

  //--- sound

  // The same pseudo-random numbers as an unseeded Rnd in BASIC, so the noise
  // of the drums is identical everywhere.
  function noise() {
    let seed = 327680;
    return () => (seed = (seed * 16598013 + 12820163) % 16777216) / 16777216;
  }

  // Adds one note to buf, starting at sample st and held for dur samples
  // (plucked sounds ring on regardless). In a loop, what rings past the end
  // wraps round to the start.
  function note(buf, st, k, dur, vol, inst, rate, rnd, loop) {
    const { sin, exp } = Math, TAU = 6.283185307, total = buf.length;
    const hz = 440 * 2 ** ((k - 69) / 12), hzStep = TAU * hz / rate;
    const rel = Math.floor((inst === 10 ? .3 : .08) * rate);
    const soft = n => Math.floor(n * rate / 22050); // attack, given in samples at 22050 Hz
    const ring = { 3: .5, 4: 1.6, 5: .6, 6: .16, 7: .05, 9: .2 }[inst];
    const n = ring ? Math.floor(ring * rate) : dur + rel;
    const attack = soft({ 1: 300, 2: 200, 3: 80, 4: 120, 5: 60, 6: 40, 7: 0, 8: 60, 9: 20, 10: 2600 }[inst]);
    const h5 = hz * 5 < rate / 2 ? .2 : 0, h7 = hz * 7 < rate / 2 ? 1 / 7 : 0; // no aliasing
    let ph = 0, prev = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      let v, env;
      switch (inst) {
        case 1: // soft lead: a few harmonics, slight vibrato
          ph += hzStep * (1 + .004 * sin(t * 31) * Math.max(0, t - .15));
          v = sin(ph) + .3 * sin(2 * ph) + .12 * sin(3 * ph);
          env = .6 + .4 * exp(-t * 6);
          break;
        case 2: // round bass
          ph += hzStep;
          v = sin(ph) - sin(3 * ph) / 9 + sin(5 * ph) / 25;
          env = .5 + .5 * exp(-t * 5);
          break;
        case 3: // pluck
          ph += hzStep;
          v = sin(ph) + .25 * sin(2 * ph) * exp(-t * 12);
          env = exp(-t * 7);
          break;
        case 4: // bell
          ph += hzStep;
          v = sin(ph) + .3 * sin(2.76 * ph) * exp(-t * 4) + .12 * sin(5.4 * ph) * exp(-t * 9);
          env = exp(-t * 2.4);
          break;
        case 5: // marimba
          ph += hzStep;
          v = sin(ph) + .35 * sin(4 * ph) * exp(-t * 30);
          env = exp(-t * 7);
          break;
        case 6: // kick: a quick drop in pitch
          ph += TAU * (45 + 75 * exp(-t * 30)) / rate;
          v = sin(ph);
          env = exp(-t * 18);
          break;
        case 7: { // hat: filtered noise
          const nz = rnd() * 2 - 1;
          v = nz - prev; prev = nz;
          env = exp(-t * 70);
          break;
        }
        case 8: // square: odd harmonics
          ph += hzStep;
          v = .7 * (sin(ph) + sin(3 * ph) / 3 + h5 * sin(5 * ph) + h7 * sin(7 * ph));
          env = .6 + .4 * exp(-t * 9);
          break;
        case 9: { // snare: noise over a short thump
          const nz = rnd() * 2 - 1;
          ph += TAU * (170 + 90 * exp(-t * 40)) / rate;
          v = .8 * nz + .7 * sin(ph) * exp(-t * 12);
          env = exp(-t * 22);
          break;
        }
        case 10: // pad: two slightly detuned voices, slow to start and stop
          ph += hzStep;
          v = .5 * (sin(ph * .997) + sin(ph * 1.003)) + .15 * sin(2 * ph);
          env = 1;
          break;
      }
      if (i < attack) env = env * i / attack;
      if (!ring && i > dur) env = env * (1 - (i - dur) / rel);
      env = env * (1 - i / n); // always fade to silence, no clicks
      const at = st + i;
      if (at < total) buf[at] += v * env * vol;
      else if (loop) buf[at % total] += v * env * vol;
      else break;
    }
  }

  const stepSamples = (song, rate) => Math.floor(60 / song.bpm / song.beat * rate);

  // The whole song as a Float32Array (mono). skip(part) leaves parts out.
  function render(song, rate = 22050, skip) {
    if (typeof song === 'string') song = parse(song);
    const step = stepSamples(song, rate), rnd = noise();
    const buf = new Float32Array(song.bars * song.steps * step + (song.loop ? 0 : Math.floor(TAIL * rate)));
    for (const e of events(song)) {
      if (!skip || !skip(e.part)) note(buf, e.s * step, e.k, e.d * step, e.vol, e.inst, rate, rnd, song.loop);
    }
    let peak = 0;
    for (const v of buf) peak = Math.max(peak, Math.abs(v));
    if (peak > 0) for (let i = 0; i < buf.length; i++) buf[i] = buf[i] * song.gain / peak;
    return buf;
  }

  // One note on its own, for previews.
  function renderNote(k, seconds, inst, vol, rate = 22050) {
    const dur = Math.floor(seconds * rate);
    const buf = new Float32Array(dur + Math.floor(TAIL * rate));
    note(buf, 0, k, dur, vol, inst, rate, noise(), false);
    return buf;
  }

  // For games: song text -> AudioBuffer, and playing it.
  function toAudioBuffer(ctx, song, rate = 22050) {
    const data = render(song, rate);
    const buffer = ctx.createBuffer(1, data.length, rate);
    buffer.copyToChannel(data, 0);
    return buffer;
  }
  function play(ctx, song, out = ctx.destination) {
    if (typeof song === 'string') song = parse(song);
    const src = ctx.createBufferSource();
    src.buffer = toAudioBuffer(ctx, song);
    src.loop = song.loop;
    src.connect(out);
    src.start();
    return src; // call .stop() on it to stop
  }

  return {
    INSTRUMENTS, PITCHED, CHORDS, DRUMS, NAMES, semitone, noteName, parseChord, parse, lines, format,
    noteTokens, events, stepSamples, render, renderNote, toAudioBuffer, play,
  };
}

globalThis.chipEngine = chipEngine;
globalThis.Chip = chipEngine();
