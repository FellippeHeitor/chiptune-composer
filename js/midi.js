// Turns a MIDI file into a song. qb64/midi.bm does the same; change both
// together. test/qb64-app.js compares them.
(function () {
  'use strict';
  const C = globalThis.Chip;
  // the instrument for each of the 128 MIDI programs; A is 10, the pad
  const INST = '33333333' + '44445543' + '11111111' + '33333333' + '22222222' + '1111A335' + 'AAAAAAAA' + '88888888'
    + '88888888' + '11111111' + '88188888' + 'AAAAAAAA' + '44444444' + '33333333' + '55555555' + '33333333';
  const KICKS = [35, 36, 41, 43, 45], SNARES = [37, 38, 39, 40, 47, 48, 50]; // every other drum is a hat
  const DRUM_LETTERS = '-KHBSZXA'; // index: kick 1 + hat 2 + snare 4
  const LOW = 24, TOP = 96, MAXBARS = 128, MAXVOICES = 64;

  // The answer is { text, about }: the song as text, and what to tell about it.
  function read(data, name) {
    const byte = i => data[i] ?? 0, num = (i, n) => { let v = 0; while (n--) v = v * 256 + byte(i++); return v; };
    const tag = i => String.fromCharCode(byte(i), byte(i + 1), byte(i + 2), byte(i + 3));
    if (tag(0) !== 'MThd') throw new Error("It isn't a MIDI file");
    const ppq = num(12, 2);
    if (!ppq || ppq >= 0x8000) throw new Error('Its timing is in video frames, not beats');

    //--- the events

    const notes = [], groups = [], sets = [], tempos = [];
    let meter = 4, meterAt = Infinity; // quarter notes in a bar
    let at = 8 + num(4, 4), track = 0;
    while (at + 8 <= data.length) {
      const last = Math.min(data.length, at + 8 + num(at + 4, 4)), isTrack = tag(at) === 'MTrk';
      let p = at + 8, tick = 0, status = 0;
      at = last;
      if (!isTrack) continue;
      const open = new Map(); // key + channel * 128 -> note
      const length = () => { let v = 0, b, n = 0; do { b = byte(p++); v = v * 128 + (b & 127); } while (b > 127 && ++n < 4); return v; };
      while (p < last) {
        tick += length();
        if (byte(p) > 127) status = byte(p++);
        if (status < 0x80) break; // damaged
        if (status >= 0xF0) {
          const type = status === 0xFF ? byte(p++) : -1, n = length();
          if (type === 0x2F) break;
          if (type === 0x51 && num(p, 3)) tempos.push({ t: tick, us: num(p, 3) });
          if (type === 0x58 && tick < meterAt && byte(p) && byte(p + 1) < 6) { meter = byte(p) * 4 / 2 ** byte(p + 1); meterAt = tick; }
          p += n; status = 0;
          continue;
        }
        const ch = status & 15, kind = status >> 4, a = byte(p) & 127, b = byte(p + 1) & 127;
        p += kind === 0xC || kind === 0xD ? 1 : 2;
        if (p > last) break;
        if (kind === 0xC) sets.push({ t: tick, ch, kind: 0, v: a });
        if (kind === 0xB && a === 7) sets.push({ t: tick, ch, kind: 1, v: b });
        if (kind === 8 || kind === 9) {
          const key = a + ch * 128;
          if (open.has(key)) { open.get(key).e = tick; open.delete(key); }
          if (kind === 9 && b) {
            let g = groups.findIndex(o => o.track === track && o.ch === ch);
            if (g < 0) g = groups.push({ track, ch, t: tick, sum: 0, n: 0 }) - 1;
            groups[g].sum += b; groups[g].n++;
            const n = { t: tick, e: 0, k: a, v: b, g };
            notes.push(n); open.set(key, n);
          }
        }
      }
      for (const n of open.values()) n.e = tick;
      track++;
    }
    if (!notes.length) throw new Error('There are no notes in it');

    //--- tempo: the one that lasts longest

    tempos.sort((a, b) => a.t - b.t);
    const end = notes.reduce((m, n) => Math.max(m, n.e), 0);
    let us = 500000, longest = tempos.length ? Math.min(tempos[0].t, end) : end;
    let changes = false, before = longest ? us : 0;
    tempos.forEach((t, i) => {
      const d = Math.min(end, i + 1 < tempos.length ? tempos[i + 1].t : end) - t.t;
      if (d <= 0) return;
      if (before && before !== t.us) changes = true;
      before = t.us;
      if (d > longest) { longest = d; us = t.us; }
    });
    const bpm = Math.min(400, Math.max(20, Math.round(6e10 / us) / 1000));

    //--- grid: the coarsest one that the notes fit well

    let beat = 0, least = Infinity;
    for (let turn = 0; !beat; turn++) {
      if (turn) meter = 4; // no grid holds such long bars
      for (const b of [2, 3, 4, 6, 8]) {
        const steps = meter * b;
        if (steps % 1 || steps > 32) continue;
        let off = 0;
        for (const n of notes) { const x = n.t * b / ppq; off += Math.abs(x - Math.floor(x + .5)); }
        off = off / notes.length / b + .003 * b;
        if (off < least) { least = off; beat = b; }
      }
    }
    const steps = meter * beat;
    let first = Infinity, songEnd = 0, cut = false;
    for (const n of notes) {
      n.s = Math.floor(n.t * beat / ppq + .5);
      n.d = Math.max(1, Math.floor(n.e * beat / ppq + .5) - n.s);
      first = Math.min(first, n.s);
    }
    first = Math.floor(first / steps) * steps; // no empty bars at the start
    for (const n of notes) {
      n.s -= first;
      if (n.s >= MAXBARS * steps) { cut = true; n.g = -1; continue; }
      songEnd = Math.max(songEnd, groups[n.g].ch === 9 ? n.s + 1 : n.s + n.d);
    }
    const bars = Math.min(MAXBARS, Math.ceil(songEnd / steps));

    //--- melodies play one note at a time, so chords are spread over several

    const setting = (g, kind, usual) => { // the last one before the first note, or else the first one
      let v = usual, t = -1;
      for (const o of sets) {
        if (o.ch !== g.ch || o.kind !== kind) continue;
        if (o.t <= g.t ? t > g.t || o.t >= t : t < 0 || (t > g.t && o.t < t)) { v = o.v; t = o.t; }
      }
      return v;
    };
    const lines = [], drums = Array(bars * steps).fill(0);
    let voices = 0, left = 0, kickSum = 0, kicks = 0, hasDrums = false;
    groups.forEach((g, gi) => {
      const mine = notes.filter(n => n.g === gi), loud = setting(g, 1, 100) / 100;
      if (g.ch === 9) {
        for (const n of mine) {
          const bit = KICKS.includes(n.k) ? 1 : SNARES.includes(n.k) ? 4 : 2;
          drums[n.s] |= bit; hasDrums = true;
          if (bit === 1) { kickSum += (n.v - 40) / 220 * loud / .32; kicks++; }
        }
        return;
      }
      const vol = Math.floor(Math.min(.6, Math.max(.03, (g.sum / g.n - 40) / 220 * loud)) * 100 + .5) / 100;
      const inst = parseInt(INST[setting(g, 0, 0)], 16);
      for (const n of mine) { // onto the piano roll
        while (n.k < LOW) n.k += 12;
        while (n.k > TOP) n.k -= 12;
      }
      mine.sort((a, b) => a.s - b.s || b.k - a.k);
      const own = []; // lists of notes
      let prev = null;
      for (const n of mine) {
        if (prev && prev.s === n.s && prev.k === n.k) { prev.d = Math.max(prev.d, n.d); continue; }
        let best = null, how = Infinity;
        for (const v of own) {
          const o = v[v.length - 1], over = o.s + o.d - n.s;
          if (over > 1 || o.s === n.s) continue;
          const far = Math.abs(o.k - n.k) + (over === 1 ? 1000 : 0); // a small overlap is cut, if it must be
          if (far < how) { how = far; best = v; }
        }
        if (!best) {
          if (voices === MAXVOICES) { left++; continue; }
          voices++; own.push(best = []);
        } else if (how >= 1000) best[best.length - 1].d--;
        best.push(n); prev = n;
      }
      for (const v of own) {
        let s = 0, line = `notes ${inst} ${vol}`;
        for (const n of v) {
          if (n.s > s) line += ` R:${n.s - s}`;
          line += ` ${C.noteName(n.k)}:${n.d}`;
          s = n.s + n.d;
        }
        lines.push(line);
      }
    });

    //--- the drums become the shortest pattern that repeats

    if (hasDrums) {
      let len = steps;
      while (drums.some((v, i) => i >= len && v !== drums[i - len])) len += steps;
      const vol = kicks ? Math.floor(Math.min(1.5, Math.max(.3, kickSum / kicks)) * 20 + .5) / 20 : 1;
      lines.push(`drums ${vol} ${drums.slice(0, len).map(v => DRUM_LETTERS[v]).join('')}`);
    }
    const title = name.replace(/\.[^.]*$/, '').replace(/[|_]/g, ' ');
    let about = voices ? voices + (voices === 1 ? ' melody' : ' melodies') : '';
    if (hasDrums) about += (about && ' and ') + 'drums';
    about += '.';
    if (changes) about += ' Its tempo changes were left out.';
    if (cut) about += ` It was cut after ${MAXBARS} bars.`;
    if (left) about += ` ${left} notes didn't fit.`;
    return { text: [`title ${title}`, `bpm ${bpm}`, `grid ${steps} ${beat}`, `bars ${bars}`, 'chords x', ...lines].join('\n') + '\n', about };
  }

  globalThis.ChipMidi = { read, is: data => data[0] === 77 && data[1] === 84 && data[2] === 104 && data[3] === 100 };
})();
