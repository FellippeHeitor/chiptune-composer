// The editor. The project is a list of songs (see parse() in engine.js); every
// change goes through commit(), which handles undo, autosave, sound and drawing.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const P = globalThis.ChipPlayer, STORE = 'chiptune-composer';
  const KEYS = 58, TOP = 96, LOW = 24, ROW = 15, PROW = 17; // highest and lowest note, row heights
  const NOTE_COLORS = ['#f08c2e', '#f3c13a', '#e8533a', '#e58fb0', '#b9d66b', '#d9a07a'];
  const PART_COLORS = { bass: '#4c9be0', arp: '#6fbf73', drums: '#c5b3a3' };
  const GRIDS = [['4/4, eighths', 8, 2], ['4/4, sixteenths', 16, 4], ['3/4, eighths', 6, 2], ['3/4, sixteenths', 12, 4], ['4/4, triplets', 12, 3]];
  const ROWS = [ // the pattern rows: part, letter, label
    ['bass', 'O', 'Octave'], ['bass', 'F', 'Fifth'], ['bass', 'T', 'Third'], ['bass', 'R', 'Root'], ['bass', '.', 'Stop'],
    ['arp', '3', 'Top'], ['arp', '2', 'Fifth'], ['arp', '1', 'Third'], ['arp', '0', 'Root'], ['arp', '.', 'Stop'],
    ['drums', 'S', 'Snare'], ['drums', 'H', 'Hat'], ['drums', 'K', 'Kick'],
  ];
  const DRUM_LETTERS = ['-', 'K', 'H', 'B', 'S', 'Z', 'X', 'A']; // index: kick 1 + hat 2 + snare 4

  //--- the project

  const writeProject = list => list.map(Chip.format).join('\n');
  function readProject(text) {
    const parts = text.trim().split(/^(?=title )/m).filter(s => s.trim());
    if (!parts.length) throw new Error('There is no song in it');
    return parts.map(Chip.parse);
  }

  let songs, cur = 0, track = 0, saved, undo = [], redo = [];
  let muted = new Set(), solo = null; // parts of the current song, for listening only
  let startStep = 0, cell = 24, tool = 'draw', lastLen = 2, chordBar = 0; // tool: draw, select or pan
  let clip = null, pasteAt = 0; // copied notes, and the step where they would be pasted
  try {
    songs = readProject(localStorage.getItem(STORE));
    cur = Math.min(songs.length - 1, Number(localStorage.getItem(STORE + '-song')) || 0);
  } catch { songs = readProject(ChipExamples); }
  saved = writeProject(songs);

  const song = () => songs[cur];
  const steps = () => song().bars * song().steps;
  const skip = part => solo !== null ? part !== solo : muted.has(part);
  function store() {
    try {
      localStorage.setItem(STORE, saved);
      localStorage.setItem(STORE + '-song', cur);
    } catch { /* private window: work isn't kept, Save still works */ }
  }
  function commit() {
    const now = writeProject(songs);
    if (now !== saved) {
      undo.push([saved, cur]);
      if (undo.length > 300) undo.shift();
      redo = [];
      saved = now;
    }
    store(); refresh();
  }
  function travel(from, to) {
    if (!from.length) return;
    const [text, at] = from.pop();
    to.push([saved, cur]);
    if (at !== cur) choose(at);
    saved = text; songs = readProject(text);
    cur = Math.min(at, songs.length - 1);
    store(); refresh();
  }
  function choose(i) { // everything that belongs to the song being shown
    deselect();
    cur = i; track = 0; startStep = pasteAt = 0; muted = new Set(); solo = null;
    P.stop();
  }
  let soundTimer;
  function refresh() {
    track = Math.min(track, Math.max(0, song().notes.length - 1));
    if (startStep >= steps()) startStep = 0;
    showSongs(); showSettings(); showTracks(); layout();
    $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
    clearTimeout(soundTimer);
    if (P.playing) soundTimer = setTimeout(() => P.refresh(song(), skip), 80);
    showPlay();
  }

  //--- small helpers

  function el(tag, props = {}, ...kids) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  }
  let toastTimer;
  function toast(text) {
    $('toast').textContent = text; $('toast').className = 'on';
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').className = ''; }, 3500);
  }
  function download(name, data, type) {
    const a = el('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  //--- songs and settings

  function showSongs() {
    $('songs').replaceChildren(...songs.map((s, i) => {
      const b = el('button', { textContent: s.title, onclick: () => { choose(i); store(); refresh(); scrollToNotes(); } });
      b.setAttribute('aria-current', i === cur);
      return b;
    }));
    $('remove').disabled = songs.length < 2;
  }
  function addSong(s) { songs.splice(cur + 1, 0, s); choose(cur + 1); commit(); scrollToNotes(); }
  function freeFile() { // musicN not used yet
    let n = 0;
    while (songs.some(s => s.file === 'music' + n)) n++;
    return 'music' + n;
  }
  $('new').onclick = () => addSong(Chip.parse(`title New song|file ${freeFile()}|bpm 120|chords C Am F G|bass 2 .3 R---F---|arp 3 .11 0-1-2-1-|drums 1 K-H-K-H-|notes 1 .26`));
  $('copy').onclick = () => { const s = structuredClone(song()); s.title += ' copy'; s.file = freeFile(); addSong(s); };
  $('remove').onclick = () => {
    const t = song().title;
    songs.splice(cur, 1); choose(Math.max(0, cur - 1)); commit();
    toast(`Deleted "${t}". Undo brings it back.`);
  };

  function showSettings() {
    const s = song();
    $('title').value = s.title; $('file').value = s.file; $('bpm').value = s.bpm; $('bars').value = s.bars;
    $('gain').value = Math.round(s.gain * 1000) / 10; $('loop').checked = s.loop;
    const known = GRIDS.some(g => g[1] === s.steps && g[2] === s.beat);
    const list = known ? GRIDS : [...GRIDS, [`${s.steps} steps, ${s.beat} a beat`, s.steps, s.beat]];
    $('grid').replaceChildren(...list.map(g => el('option', { textContent: g[0], value: g[1] + ' ' + g[2] })));
    $('grid').value = s.steps + ' ' + s.beat;
  }
  $('title').onchange = e => { song().title = e.target.value.replace(/[|\s]+/g, ' ').trim() || 'Untitled'; commit(); };
  $('file').onchange = e => { song().file = e.target.value.trim().replace(/\.(wav|mp3|ogg|flac)$/i, '').replace(/[^\w-]+/g, '_'); commit(); };
  const number = (id, lo, hi, set) => {
    $(id).onchange = e => {
      const v = Number(e.target.value);
      if (e.target.value && Number.isFinite(v)) set(Math.min(hi, Math.max(lo, v)));
      commit();
    };
  };
  number('bpm', 20, 400, v => { song().bpm = Math.round(v * 1000) / 1000; });
  number('gain', 1, 100, v => { song().gain = v / 100; });
  number('bars', 1, 128, v => {
    const s = song(), old = s.chords;
    s.bars = Math.round(v);
    s.chords = Array.from({ length: s.bars }, (_, i) => old[i % old.length]);
    trim(s);
  });
  $('loop').onchange = e => { song().loop = e.target.checked; commit(); };
  $('grid').onchange = e => { regrid(song(), ...e.target.value.split(' ').map(Number)); commit(); };

  function trim(s) {
    const end = s.bars * s.steps;
    for (const t of s.notes) {
      t.notes = t.notes.filter(n => n.s < end);
      for (const n of t.notes) n.d = Math.min(n.d, end - n.s);
    }
  }
  // Another grid: notes keep their place in the bar, what doesn't fit is dropped.
  function regrid(s, newSteps, newBeat) {
    const k = newBeat / s.beat, old = s.steps;
    for (const p of [s.bass, s.arp, s.drums]) {
      const bars = p.pat.length / old, out = Array(bars * newSteps).fill('-');
      [...p.pat].forEach((c, i) => {
        const at = (i % old) * k;
        if (c !== '-' && at < newSteps && Number.isInteger(at)) out[Math.floor(i / old) * newSteps + at] = c;
      });
      p.pat = out.join('');
    }
    s.steps = newSteps; s.beat = newBeat;
    for (const t of s.notes) {
      const list = t.notes;
      t.notes = [];
      for (const n of list) {
        const at = Math.round((n.s % old) * k);
        if (at < newSteps) place(t, { s: Math.floor(n.s / old) * newSteps + at, d: Math.max(1, Math.round(n.d * k)), k: n.k });
      }
    }
    trim(s); startStep = pasteAt = 0;
  }
  // Puts a note in a track, which plays one at a time: it cuts what it overlaps.
  function place(t, n) {
    t.notes = t.notes.filter(o => o === n || o.s < n.s || o.s >= n.s + n.d);
    for (const o of t.notes) if (o !== n && o.s < n.s) o.d = Math.min(o.d, n.s - o.s);
    if (!t.notes.includes(n)) t.notes.push(n);
    t.notes.sort((a, b) => a.s - b.s);
  }

  //--- tracks

  const colorOf = part => PART_COLORS[part] || NOTE_COLORS[part % NOTE_COLORS.length];
  function showTracks() {
    const s = song(), kids = [];
    const card = (part, name, data) => {
      const c = el('div', { className: 'track' + (part === track ? ' on' : '') });
      c.style.setProperty('--c', colorOf(part));
      const title = el('button', { className: 'name', textContent: name });
      if (typeof part === 'number') {
        title.title = 'Edit this melody'; title.setAttribute('aria-pressed', part === track);
        title.style.cssText = 'background:none;color:inherit';
        title.onclick = () => { if (part !== track) deselect(); track = part; showTracks(); draw(); };
      } else title.disabled = true, title.style.opacity = 1;
      let pick = el('span');
      if (data.inst) {
        pick = el('select', { ariaLabel: name + ' instrument' }, ...Chip.PITCHED.map(i => el('option', { value: i, textContent: Chip.INSTRUMENTS[i] })));
        pick.value = data.inst;
        pick.onchange = () => { data.inst = Number(pick.value); commit(); if (!P.playing) P.preview(60, data.inst, .3); };
      }
      const vol = el('input', { type: 'range', min: 0, max: part === 'drums' ? 2 : .6, step: .01, ariaLabel: name + ' volume' });
      vol.value = data.vol; vol.title = `Volume ${data.vol}`;
      vol.onchange = () => { data.vol = Number(vol.value); commit(); };
      const toggle = (text, on, tip, act) => {
        const b = el('button', { textContent: text, title: tip, onclick: () => { act(); refresh(); } });
        b.setAttribute('aria-pressed', on);
        return b;
      };
      const buttons = el('div', { className: 'group' },
        toggle('Mute', muted.has(part), 'Only while listening here; exports have every part', () => { if (!muted.delete(part)) muted.add(part); }),
        toggle('Solo', solo === part, 'Only while listening here; exports have every part', () => { solo = solo === part ? null : part; }));
      if (typeof part === 'number') {
        buttons.append(el('button', { textContent: '✕', title: 'Delete this track', ariaLabel: 'Delete ' + name, onclick: () => {
          deselect(); s.notes.splice(part, 1); muted = new Set(); solo = null; commit();
        } }));
      } else {
        const len = el('select', { ariaLabel: name + ' pattern length', title: 'Pattern length' },
          ...[...new Set([1, 2, 4, 8, data.pat.length / s.steps])].sort((a, b) => a - b).map(n => el('option', { value: n, textContent: n === 1 ? '1 bar' : n + ' bars' })));
        len.style.width = '70px'; len.value = data.pat.length / s.steps;
        len.onchange = () => { data.pat = data.pat.repeat(8).slice(0, len.value * s.steps).padEnd(len.value * s.steps, '-'); commit(); };
        buttons.append(len);
      }
      c.append(title, pick, vol, buttons);
      kids.push(c);
    };
    s.notes.forEach((t, i) => card(i, 'Melody ' + (i + 1), t));
    kids.push(el('button', { id: 'addtrack', textContent: '+ Melody', onclick: () => { deselect(); s.notes.push({ inst: 1, vol: .2, notes: [] }); track = s.notes.length - 1; commit(); } }));
    card('bass', 'Bass', s.bass); card('arp', 'Arpeggio', s.arp); card('drums', 'Drums', s.drums);
    $('tracks').replaceChildren(...kids);
  }
  function transpose(by) {
    const t = song().notes[track];
    if (!t || !t.notes.length) return;
    const list = selected().length ? selected() : t.notes;
    if (list.some(n => n.k + by > TOP || n.k + by < LOW)) return toast('That would go off the keyboard');
    for (const n of list) n.k += by;
    commit();
  }
  $('up').onclick = e => transpose(e.shiftKey ? 12 : 1);
  $('down').onclick = e => transpose(e.shiftKey ? -12 : -1);

  //--- selected notes: those of the current melody that have sel

  const selected = () => (song().notes[track]?.notes || []).filter(n => n.sel);
  function deselect() { for (const s of songs) for (const t of s.notes) for (const n of t.notes) delete n.sel; }
  function selectAll() { for (const n of song().notes[track]?.notes || []) n.sel = true; draw(); }
  function removeSelected() {
    const t = song().notes[track];
    if (!selected().length) return;
    t.notes = t.notes.filter(n => !n.sel);
    commit();
  }
  const wholeBars = n => Math.ceil(n / song().steps) * song().steps;
  function copyNotes(cut) {
    const list = selected();
    if (!list.length) return;
    const from = list[0].s, last = list[list.length - 1];
    clip = { beat: song().beat, notes: list.map(n => ({ s: n.s - from, d: n.d, k: n.k })) };
    pasteAt = cut ? from : from + wholeBars(last.s + last.d - from); // the same place in a later bar
    if (cut) removeSelected(); else draw();
  }
  function pasteNotes() {
    if (!clip) return;
    const f = song().beat / clip.beat, end = steps(); // the other song's grid may be finer
    const all = clip.notes.map(n => ({ s: pasteAt + Math.round(n.s * f), d: Math.max(1, Math.round(n.d * f)), k: n.k, sel: true }));
    const list = all.filter(n => n.s < end), last = all[all.length - 1];
    if (!list.length) return toast('No room to paste there. Add bars, or click the ruler to choose a place.');
    deselect();
    if (!song().notes.length) { song().notes.push({ inst: 1, vol: .26, notes: [] }); track = 0; }
    for (const n of list) { n.d = Math.min(n.d, end - n.s); place(song().notes[track], n); }
    const x = pasteAt * cell;
    pasteAt += wholeBars(last.s + last.d - pasteAt);
    commit();
    if (x < roll.scrollLeft || x > roll.scrollLeft + roll.clientWidth - KEYS - 60) roll.scrollLeft = x - 20;
    if (list.length < all.length) toast('The song ends before the last of those notes. Add bars to fit them all.');
  }
  $('cut').onclick = () => copyNotes(true);
  $('copynotes').onclick = () => copyNotes(false);
  $('paste').onclick = pasteNotes;

  //--- drawing

  const roll = $('roll');
  let vis; // events of the song, worked out once per change
  function fit(canvas, w, h) {
    const r = window.devicePixelRatio || 1;
    const W = Math.round(w * r), H = Math.round(h * r);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W; canvas.height = H;
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    }
    const g = canvas.getContext('2d');
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    g.font = '12px "Avenir Next", "Segoe UI", system-ui, sans-serif';
    g.textBaseline = 'middle';
    return g;
  }
  function layout() {
    vis = Chip.events(song());
    $('space').style.width = KEYS + steps() * cell + 'px';
    $('space').style.height = (TOP - LOW + 1) * ROW + 'px';
    const w = song().steps * cell;
    $('chords').replaceChildren(...song().chords.map((c, i) => {
      const b = el('button', { textContent: c === 'x' ? '–' : c, title: `Bar ${i + 1}`, onclick: () => openChord(i) });
      b.style.left = i * w + 1 + 'px'; b.style.width = w - 2 + 'px';
      return b;
    }));
    draw();
  }
  let queued = false;
  function draw() {
    $('cut').disabled = $('copynotes').disabled = !selected().length; $('paste').disabled = !clip;
    if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); }
  }
  function box(g, x, y, w, h, color, alpha = 1) {
    g.globalAlpha = alpha; g.fillStyle = color;
    g.beginPath(); g.roundRect(x, y, w, h, 3); g.fill();
    g.globalAlpha = 1;
  }
  function grid(g, x0, w, h, sx) { // step, beat and bar lines
    const s = song(), first = Math.floor(sx / cell);
    for (let i = first; i <= steps() && x0 + i * cell - sx <= w; i++) {
      const x = Math.round(x0 + i * cell - sx) + .5;
      if (x < x0) continue;
      g.strokeStyle = i % s.steps === 0 ? '#9c8877' : i % s.steps % s.beat === 0 ? '#5d4c41' : '#3d312a';
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
  }
  function playhead(g, x0, h, sx) {
    const at = P.playing ? P.position() * 22050 / Chip.stepSamples(song(), 22050) : startStep;
    const x = x0 + at * cell - sx;
    if (at > steps() || x < x0) return;
    g.fillStyle = P.playing ? '#fff' : '#f3c13a';
    g.fillRect(x - 1, 0, 2, h);
  }
  function paint() {
    const s = song(), sx = roll.scrollLeft, sy = roll.scrollTop, W = roll.clientWidth, H = roll.clientHeight;
    $('chords').style.transform = `translateX(${-sx}px)`;

    // ruler
    let w = W - KEYS, g = fit($('ruler'), w, 21);
    for (let b = 0; b < s.bars; b++) {
      g.fillStyle = '#c5b3a3';
      g.fillText(b + 1, b * s.steps * cell - sx + 5, 11);
    }
    grid(g, 0, w, 21, sx); playhead(g, 0, 21, sx);

    // piano roll
    g = fit($('rollcanvas'), W, H);
    const y = k => (TOP - k) * ROW - sy;
    const firstBar = Math.floor(sx / cell / s.steps), lastBar = Math.min(s.bars - 1, Math.floor((sx + W) / cell / s.steps));
    for (let k = TOP; k >= LOW; k--) {
      if (y(k) > H || y(k) < -ROW) continue;
      const black = Chip.NAMES[k % 12].length > 1;
      g.fillStyle = black ? '#241c18' : '#2b221d';
      g.fillRect(KEYS, y(k), W, ROW);
      for (let b = firstBar; b <= lastBar; b++) { // notes of the bar's chord stand out
        const c = Chip.parseChord(s.chords[b]);
        if (c && c.tones.some(t => (c.root + t) % 12 === k % 12)) {
          g.fillStyle = (c.root % 12 === k % 12) ? '#51402f' : '#423428';
          g.fillRect(KEYS + b * s.steps * cell - sx, y(k), s.steps * cell, ROW - 1);
        }
      }
      if (k % 12 === 0) { g.fillStyle = '#6b584b'; g.fillRect(KEYS, y(k) + ROW - 1, W, 1); }
    }
    const right = KEYS + steps() * cell - sx;
    if (right < W) { g.fillStyle = '#1d1714'; g.fillRect(right, 0, W - right, H); }
    grid(g, KEYS, W, H, sx);
    for (const e of vis) {
      if (e.part === 'drums' || e.part === track) continue;
      box(g, KEYS + e.s * cell - sx + 1, y(e.k) + 3, e.d * cell - 2, ROW - 6, colorOf(e.part), skip(e.part) ? .15 : .5);
    }
    for (const n of s.notes[track]?.notes || []) {
      const x = KEYS + n.s * cell - sx, nw = n.d * cell - 2;
      if (n.sel) box(g, x - 1, y(n.k) - 1, nw + 4, ROW + 2, '#fff');
      box(g, x + 1, y(n.k) + 1, nw, ROW - 2, colorOf(track), skip(track) ? .45 : 1);
      g.fillStyle = '#0005'; g.fillRect(x + nw - 4, y(n.k) + 3, 2, ROW - 6); // resize edge
      if (nw > 28) { g.fillStyle = '#1d1714'; g.fillText(Chip.noteName(n.k), x + 5, y(n.k) + ROW / 2 + 1); }
    }
    if (drag?.mode === 'box') {
      const { a, b, lo, hi } = drag.area, x = KEYS + a * cell - sx, bw = (b - a + 1) * cell, bh = (hi - lo + 1) * ROW;
      g.fillStyle = '#ffffff22'; g.fillRect(x, y(hi), bw, bh);
      g.strokeStyle = '#fff'; g.strokeRect(x + .5, y(hi) + .5, bw - 1, bh - 1);
    }
    playhead(g, KEYS, H, sx);
    for (let k = TOP; k >= LOW; k--) {
      if (y(k) > H || y(k) < -ROW) continue;
      const black = Chip.NAMES[k % 12].length > 1;
      g.fillStyle = black ? '#1d1714' : '#f7ecdf'; g.fillRect(0, y(k), KEYS - 2, ROW - 1);
      g.fillStyle = black ? '#c5b3a3' : '#1d1714'; g.fillText(Chip.noteName(k), 8, y(k) + ROW / 2);
    }

    // patterns: each repeats through the song, the repeats are paler
    const py = r => r * PROW + (r > 4 ? 6 : 0) + (r > 9 ? 6 : 0), ph = py(ROWS.length);
    let gn = fit($('patnames'), KEYS, ph);
    g = fit($('pat'), w, ph);
    ROWS.forEach(([part, letter, label], r) => {
      gn.fillStyle = colorOf(part); gn.fillRect(0, py(r), 4, PROW - 1);
      gn.fillStyle = '#c5b3a3'; gn.fillText(label, 9, py(r) + PROW / 2);
      g.fillStyle = '#241c18'; g.fillRect(0, py(r), Math.min(w, steps() * cell - sx), PROW - 1);
    });
    grid(g, 0, w, ph, sx);
    ROWS.forEach(([part, letter], r) => {
      const pat = s[part].pat;
      for (let i = Math.floor(sx / cell); i < steps() && i * cell - sx < w; i++) {
        const c = pat[i % pat.length];
        if (part === 'drums' ? !Chip.DRUMS[letter].includes(c) : c !== letter) continue;
        let d = 1;
        if (part !== 'drums' && letter !== '.') while ((i + d) % s.steps && pat[(i + d) % pat.length] === '-') d++;
        const x = i * cell - sx + 1, a = (skip(part) ? .35 : 1) * (i < pat.length ? 1 : .5);
        if (d > 1) box(g, x, py(r) + 5, d * cell - 2, PROW - 11, colorOf(part), a * .5);
        box(g, x, py(r) + 1, cell - 2, PROW - 3, letter === '.' ? '#8a7565' : colorOf(part), a);
      }
    });
    playhead(g, 0, ph, sx);

    if (P.playing) {
      const t = P.position();
      $('time').textContent = clock(t) + ' / ' + clock(songSeconds());
    }
  }
  const songSeconds = () => steps() * Chip.stepSamples(song(), 22050) / 22050;
  const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  function scrollToNotes() {
    const ks = song().notes.flatMap(t => t.notes.map(n => n.k)), mid = ks.length ? (Math.min(...ks) + Math.max(...ks)) / 2 : 69;
    roll.scrollLeft = 0;
    roll.scrollTop = (TOP - mid) * ROW - roll.clientHeight / 2;
  }

  //--- editing the piano roll

  let drag = null;
  const spot = (e, canvas, x0) => {
    const r = canvas.getBoundingClientRect();
    return { step: (e.clientX - r.left - x0 + roll.scrollLeft) / cell, y: e.clientY - r.top, x: e.clientX - r.left };
  };
  function capture(e) { try { e.target.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } }
  const rc = $('rollcanvas');
  rc.addEventListener('contextmenu', e => e.preventDefault());
  rc.addEventListener('pointerdown', e => {
    const p = spot(e, rc, KEYS), k = TOP - Math.floor((p.y + roll.scrollTop) / ROW);
    if (k < LOW || k > TOP) return;
    let t = song().notes[track];
    if (p.x < KEYS) { P.preview(k, t ? t.inst : 1, .3); return; }
    if (tool === 'pan' || e.button > 2 || e.button === 1) return;
    if (p.step < 0 || p.step >= steps()) return;
    const selecting = tool === 'select' || e.shiftKey;
    if (!t && selecting) return;
    if (!t) { t = { inst: 1, vol: .26, notes: [] }; song().notes.push(t); track = 0; }
    capture(e); roll.focus({ preventScroll: true });
    const at = Math.floor(p.step), hit = t.notes.find(n => n.k === k && at >= n.s && at < n.s + n.d);
    if (e.button === 2) {
      if (hit) { t.notes = t.notes.filter(n => n !== hit); commit(); }
      return;
    }
    if (hit && e.shiftKey) { hit.sel = !hit.sel; draw(); return; }
    const edge = hit && !selecting && (hit.s + hit.d - p.step) * cell < Math.min(9, cell * .4);
    if (!e.shiftKey && !hit?.sel) deselect();
    if (hit && selecting) hit.sel = true;
    const before = t.notes.map(n => ({ ...n }));
    if (!hit && selecting) {
      drag = { t, before, at, k, mode: 'box' };
      apply(at, k);
    } else if (hit) {
      drag = { t, i: t.notes.indexOf(hit), before, grab: at - hit.s, mode: edge ? 'size' : 'move', moved: false, at, k };
    } else {
      drag = { t, i: -1, before, start: at, k, at, mode: 'new', moved: true, len: Math.min(lastLen, steps() - at) };
      apply(at, k);
      P.preview(k, t.inst, t.vol);
    }
    draw();
  });
  function apply(at, k) { // redo the drag from the notes as they were
    const { t } = drag;
    if (drag.mode === 'box') { // selects what it touches, on top of what Shift kept
      const [a, b] = [drag.at, at].sort((p, q) => p - q), [lo, hi] = [drag.k, Math.max(LOW, Math.min(TOP, k))].sort((p, q) => p - q);
      drag.area = { a, b, lo, hi };
      t.notes.forEach((n, i) => { n.sel = drag.before[i].sel || (n.s <= b && n.s + n.d > a && n.k >= lo && n.k <= hi); });
      return;
    }
    if (drag.mode === 'move') { // with every other selected note
      const lead = drag.before[drag.i], goes = n => n === lead || n.sel, copy = n => ({ ...n });
      const list = drag.before.filter(goes).map(copy), limit = (v, lo, hi) => Math.max(Math.min(0, lo), Math.min(Math.max(0, hi), v));
      const by = limit(at - drag.grab - lead.s, -list[0].s, steps() - Math.max(...list.map(n => n.s + n.d)));
      const up = limit(k - lead.k, LOW - Math.min(...list.map(n => n.k)), TOP - Math.max(...list.map(n => n.k)));
      t.notes = drag.before.filter(n => !goes(n)).map(copy);
      for (const n of list) { n.s += by; n.k += up; place(t, n); }
      return;
    }
    t.notes = drag.before.map(n => ({ ...n }));
    let n = t.notes[drag.i];
    if (drag.mode === 'new') {
      n = { s: drag.start, d: at === drag.at && !drag.sized ? drag.len : Math.max(1, at - drag.start + 1), k: drag.k };
      if (at !== drag.at) drag.sized = true;
    } else n.d = Math.max(1, at - n.s + 1);
    n.d = Math.min(n.d, steps() - n.s);
    place(t, n);
    drag.len2 = n.d;
  }
  rc.addEventListener('pointermove', e => {
    const p = spot(e, rc, KEYS);
    if (!drag) {
      const t = song().notes[track], k = TOP - Math.floor((p.y + roll.scrollTop) / ROW);
      const hit = t && t.notes.find(n => n.k === k && p.step >= n.s && p.step < n.s + n.d);
      rc.style.cursor = tool === 'pan' ? 'grab' : p.x < KEYS ? 'pointer' : !hit ? 'crosshair' : tool === 'draw' && (hit.s + hit.d - p.step) * cell < Math.min(9, cell * .4) ? 'ew-resize' : 'move';
      return;
    }
    const at = Math.max(0, Math.min(steps() - 1, Math.floor(p.step))), k = TOP - Math.floor((p.y + roll.scrollTop) / ROW);
    if (at === drag.last && k === drag.lastK) return;
    if (at !== drag.at || k !== drag.k) drag.moved = true;
    if (drag.mode === 'move' && k !== (drag.lastK ?? drag.k) && k >= LOW && k <= TOP) P.preview(k, drag.t.inst, drag.t.vol);
    drag.last = at; drag.lastK = k;
    if (drag.moved) apply(at, k);
    vis = Chip.events(song()); draw();
  });
  function drop(e) {
    if (!drag) return;
    if (e.type === 'pointercancel') drag.t.notes = drag.before;
    else if (drag.mode === 'box') { drag = null; draw(); return; }
    else if (!drag.moved && tool === 'select') { deselect(); drag.t.notes[drag.i].sel = true; }
    else if (!drag.moved) { if (drag.mode === 'move') drag.t.notes.splice(drag.i, 1); } // a plain click removes it
    else if (drag.mode !== 'move') lastLen = drag.len2;
    drag = null;
    commit();
  }
  rc.addEventListener('pointerup', drop);
  rc.addEventListener('pointercancel', drop);

  //--- editing the patterns

  const pc = $('pat');
  let brush = null; // { row, on }
  function dab(e) {
    const p = spot(e, pc, 0), s = song(), [part, letter] = ROWS[brush.row], i = Math.floor(p.step);
    if (i < 0 || i >= steps()) return;
    const pat = [...s[part].pat], at = i % pat.length;
    if (part === 'drums') {
      const bit = { K: 1, H: 2, S: 4 }[letter], had = DRUM_LETTERS.indexOf(pat[at]);
      brush.on ??= !(had & bit);
      pat[at] = DRUM_LETTERS[brush.on ? had | bit : had & ~bit];
    } else {
      brush.on ??= pat[at] !== letter;
      if (brush.on) pat[at] = letter; else if (pat[at] === letter) pat[at] = '-';
    }
    s[part].pat = pat.join('');
    vis = Chip.events(s); draw();
  }
  pc.addEventListener('pointerdown', e => {
    if (tool === 'pan' || e.button) return;
    const y = spot(e, pc, 0).y;
    const row = ROWS.findIndex((_, r) => { const top = r * PROW + (r > 4 ? 6 : 0) + (r > 9 ? 6 : 0); return y >= top && y < top + PROW; });
    if (row < 0) return;
    capture(e); brush = { row }; dab(e);
  });
  pc.addEventListener('pointermove', e => { if (brush) dab(e); });
  for (const t of ['pointerup', 'pointercancel']) pc.addEventListener(t, () => { if (brush) { brush = null; commit(); } });

  //--- moving around

  roll.addEventListener('scroll', draw);
  for (const lane of document.querySelectorAll('.lane')) {
    lane.addEventListener('wheel', e => {
      const by = e.deltaX || (e.shiftKey ? e.deltaY : 0);
      if (by) { roll.scrollLeft += by; e.preventDefault(); }
    }, { passive: false });
    let x = null; // drag to scroll with the Scroll tool
    lane.addEventListener('pointerdown', e => { if (tool === 'pan' && lane.id !== 'rulerlane') x = e.clientX; });
    lane.addEventListener('pointermove', e => { if (x !== null) { roll.scrollLeft += x - e.clientX; x = e.clientX; } });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) lane.addEventListener(t, () => { x = null; });
    lane.addEventListener('scroll', () => { roll.scrollLeft += lane.scrollLeft; lane.scrollLeft = 0; }); // tabbing to a chord
  }
  let pan = null; // mouse drag on the roll (touch scrolls by itself)
  rc.addEventListener('pointerdown', e => { if (tool === 'pan' && e.pointerType === 'mouse') { pan = [e.clientX, e.clientY]; capture(e); } });
  rc.addEventListener('pointermove', e => { if (pan) { roll.scrollLeft += pan[0] - e.clientX; roll.scrollTop += pan[1] - e.clientY; pan = [e.clientX, e.clientY]; } });
  for (const t of ['pointerup', 'pointercancel']) rc.addEventListener(t, () => { pan = null; });

  function setTool(t) {
    tool = t;
    for (const id of ['draw', 'select', 'pan']) $(id).setAttribute('aria-pressed', t === id);
    rc.className = pc.className = t;
    $('hint').textContent = t === 'draw'
      ? 'Drag to draw a note, drag its right edge to resize it, click it to remove it. Shift and drag selects. Brighter rows fit the chord.'
      : t === 'select' ? 'Drag around notes to select them, then drag one to move them all. Shift adds more. Paste goes after what you copied, or where you click the ruler.'
      : 'Drag to scroll. Switch to Draw to edit.';
  }
  $('draw').onclick = () => setTool('draw');
  $('select').onclick = () => setTool('select');
  $('pan').onclick = () => setTool('pan');
  function zoom(by) {
    const mid = (roll.scrollLeft + roll.clientWidth / 2) / cell;
    cell = Math.max(8, Math.min(64, Math.round(cell * by)));
    layout(); roll.scrollLeft = mid * cell - roll.clientWidth / 2;
  }
  $('zoomin').onclick = () => zoom(1.3);
  $('zoomout').onclick = () => zoom(1 / 1.3);

  const ruler = $('ruler');
  const seek = e => { startStep = pasteAt = Math.max(0, Math.min(steps() - 1, Math.floor(spot(e, ruler, 0).step))); draw(); };
  ruler.addEventListener('pointerdown', e => { capture(e); seek(e); });
  ruler.addEventListener('pointermove', e => { if (e.buttons) seek(e); });
  ruler.addEventListener('pointerup', () => { if (P.playing) play(); showPlay(); });

  //--- playing

  function play() {
    P.start(song(), startStep * Chip.stepSamples(song(), 22050) / 22050, skip);
    showPlay(); requestAnimationFrame(tick);
  }
  let ticking = false;
  function tick() {
    if (ticking) return;
    ticking = true;
    (function frame() {
      if (!P.playing) { ticking = false; showPlay(); draw(); return; }
      if (!drag && !brush) { // keep the playhead in view
        const x = P.position() * 22050 / Chip.stepSamples(song(), 22050) * cell, view = roll.clientWidth - KEYS;
        if (P.position() < songSeconds() && (x < roll.scrollLeft || x > roll.scrollLeft + view)) roll.scrollLeft = x - 20;
      }
      paint(); requestAnimationFrame(frame);
    })();
  }
  function showPlay() {
    $('play').textContent = P.playing ? 'Stop' : 'Play';
    if (!P.playing) $('time').textContent = clock(startStep * Chip.stepSamples(song(), 22050) / 22050) + ' / ' + clock(songSeconds());
  }
  function togglePlay() { if (P.playing) { P.stop(); showPlay(); } else play(); }
  $('play').onclick = togglePlay;
  P.onEnd = showPlay;

  //--- chords

  function openChord(bar) { chordBar = bar; showChord(); $('chorddlg').showModal(); }
  function showChord() {
    const name = song().chords[chordBar], c = Chip.parseChord(name);
    $('chordtitle').textContent = `Bar ${chordBar + 1}: ${c ? name : 'no chord'}`;
    const set = (root, type) => {
      song().chords[chordBar] = root + type;
      commit(); showChord();
      const now = Chip.parseChord(root + type);
      if (!P.playing) for (const t of now.tones.slice(0, 3)) P.preview(60 + now.root + t, 3, .2);
    };
    const root = c ? /^[A-G][#b]?/.exec(name)[0] : 'C', type = c ? c.type : '';
    const pick = (text, on, act) => { const b = el('button', { type: 'button', textContent: text, onclick: act }); b.setAttribute('aria-pressed', !!on); return b; };
    $('roots').replaceChildren(...['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']
      .map(r => pick(r, c && Chip.semitone(r) === c.root, () => set(r, type))));
    $('types').replaceChildren(...[['', 'major'], ['m', 'minor'], ['7', '7'], ['m7', 'm7'], ['maj7', 'maj7'], ['dim', 'dim'], ['aug', 'aug'], ['sus2', 'sus2'], ['sus4', 'sus4']]
      .map(([t, label]) => pick(label, c && t === type, () => set(root, t))));
  }
  $('nochord').onclick = () => { song().chords[chordBar] = 'x'; commit(); showChord(); };

  //--- text, open and save

  $('astext').onclick = () => { $('text').value = Chip.format(song()); $('texterror').textContent = ''; $('textdlg').showModal(); };
  $('textcancel').onclick = () => $('textdlg').close();
  $('textok').onclick = () => {
    try { songs[cur] = Chip.parse($('text').value); } catch (e) { $('texterror').textContent = e.message; return; }
    $('textdlg').close(); commit();
  };
  $('save').onclick = () => { download('songs.chip', writeProject(songs), 'text/plain'); toast('Saved every song to songs.chip'); };
  $('open').onclick = () => $('picker').click();
  async function openFile(f) {
    try {
      const data = new Uint8Array(await f.arrayBuffer());
      const midi = ChipMidi.is(data) ? ChipMidi.read(data, f.name) : null;
      const list = readProject(midi ? midi.text : new TextDecoder().decode(data));
      const at = songs.length;
      songs.push(...list); choose(at); commit(); scrollToNotes();
      toast(midi ? `Added ${f.name}: ${midi.about}` : `Added ${list.length} song${list.length > 1 ? 's' : ''} from ${f.name}`);
    } catch (e) { toast(`Can't open ${f.name}: ${e.message}`); }
  }
  $('picker').onchange = async e => { const f = e.target.files[0]; if (f) await openFile(f); e.target.value = ''; };
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });

  //--- export

  const ABOUT = {
    audio: 'More than one song comes as a ZIP.',
    qb64: 'Everything needed is in this file: the songs and the synthesizer that makes their WAVs. Call chipOpen&(n) to get a sound handle.',
    leapline: 'For the makeMusicIfMissing sub of mrJumpS.bas, which already has a synthesizer. File names music0 to music4 decide the Case number.',
    js: 'For browser games that aren’t made with QBJS. The sound is made in memory, with no audio files.',
  };
  const NAMES = { qb64: 'chipmusic.bm', leapline: 'leapline-cases.txt', js: 'chipmusic.js' };
  $('format').replaceChildren(...Object.entries(ChipFiles.FORMATS).map(([k, f]) => el('option', { value: k, textContent: f.name })));
  const picked = () => songs.filter((_, i) => $('which').querySelectorAll('input')[i].checked);
  function showExport() {
    const kind = $('kind').value, list = picked(), audio = kind === 'audio', f = $('format').value;
    for (const d of document.querySelectorAll('[data-kind]')) d.hidden = d.dataset.kind !== kind;
    $('about').textContent = ABOUT[kind]; $('exporterror').textContent = '';
    $('code').hidden = $('copycode').hidden = audio;
    $('download').disabled = $('copycode').disabled = !list.length;
    $('rate').parentElement.hidden = f === 'mid';
    $('qualitylabel').hidden = !ChipFiles.FORMATS[f].lossy;
    if (audio) return;
    $('code').textContent = !list.length ? '' : kind === 'qb64' ? ChipCode.qb64(list, { folder: $('folder').value.trim(), web: $('web').value })
      : kind === 'js' ? ChipCode.javascript(list) : ChipCode.leapLine(list);
  }
  $('export').onclick = () => {
    $('which').replaceChildren($('which').querySelector('legend'), ...songs.map(s =>
      el('label', {}, el('input', { type: 'checkbox', checked: s === song(), onchange: showExport }), s.title)));
    showExport(); $('exportdlg').showModal();
  };
  for (const id of ['kind', 'format', 'rate', 'quality']) $(id).onchange = showExport;
  for (const id of ['folder', 'web']) $(id).oninput = showExport;
  $('exportclose').onclick = () => $('exportdlg').close();
  $('copycode').onclick = async () => {
    try { await navigator.clipboard.writeText($('code').textContent); } catch {
      getSelection().selectAllChildren($('code')); document.execCommand('copy');
    }
    $('copycode').textContent = 'Copied'; setTimeout(() => { $('copycode').textContent = 'Copy'; }, 1500);
  };
  $('download').onclick = async () => {
    const kind = $('kind').value, list = picked();
    if (kind !== 'audio') return download(NAMES[kind], $('code').textContent, 'text/plain');
    const b = $('download'), format = $('format').value, f = ChipFiles.FORMATS[format], names = ChipCode.fileBases(list), files = [];
    b.disabled = true;
    try {
      for (let i = 0; i < list.length; i++) {
        b.textContent = list.length > 1 ? `Making ${i + 1} of ${list.length}` : 'Making it';
        await new Promise(r => setTimeout(r, 20)); // let the button repaint
        files.push({ name: `${names[i]}.${f.ext}`, data: await ChipFiles.encode(list[i], format, { rate: Number($('rate').value), quality: $('quality').value }) });
      }
      if (files.length === 1) download(files[0].name, files[0].data, f.mime);
      else download('music.zip', ChipFiles.zip(files), 'application/zip');
    } catch (e) { $('exporterror').textContent = 'Export failed: ' + e.message; }
    b.textContent = 'Download'; b.disabled = false;
  };

  //--- keyboard

  $('undo').onclick = () => travel(undo, redo);
  $('redo').onclick = () => travel(redo, undo);
  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]')) return;
    const typing = e.target.matches('input:not([type=range]):not([type=checkbox]), textarea');
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === 's') { e.preventDefault(); $('save').click(); return; }
    if (typing) return;
    if (mod && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) travel(redo, undo); else travel(undo, redo);
    } else if (drag) { // not while notes are being dragged
    } else if (mod && key === 'a') { e.preventDefault(); selectAll();
    } else if (mod && (key === 'c' || key === 'x') && selected().length) { e.preventDefault(); copyNotes(key === 'x');
    } else if (mod && key === 'v') { e.preventDefault(); pasteNotes();
    } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected();
    } else if (e.key === 'Escape') { deselect(); draw();
    } else if (e.key === ' ' && !mod && !e.target.matches('select')) { e.preventDefault(); if (!e.repeat) togglePlay(); }
  });
  // Space plays; it must not also press the button that was clicked last
  document.addEventListener('keyup', e => { if (e.key === ' ' && e.target.matches('button') && !e.target.closest('dialog')) e.preventDefault(); });

  setTool('draw'); refresh(); scrollToNotes();
  new ResizeObserver(draw).observe(roll);
})();
