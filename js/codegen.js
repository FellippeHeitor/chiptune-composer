// Turns songs into source code that games can use to make the music files.
(function () {
  'use strict';
  const C = globalThis.Chip;

  const fileBase = (song, i) => (song.file || song.title.toLowerCase()).replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'song' + i;

  // A different base name for each song, so files and cases never collide.
  function fileBases(songs) {
    const seen = new Set();
    return songs.map((s, i) => {
      const base = fileBase(s, i);
      let name = base;
      for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${base}_${n}`;
      seen.add(name.toLowerCase());
      return name;
    });
  }

  // Splits a list of words into pieces of at most width letters.
  function wrap(text, width) {
    const out = [''];
    for (const w of text.split(' ')) {
      const last = out[out.length - 1];
      if (last && last.length + w.length + 1 > width) { out[out.length - 1] += ' '; out.push(w); }
      else out[out.length - 1] = last ? last + ' ' + w : w;
    }
    return out;
  }
  const comment = s => s.replace(/[\r\n]+/g, ' ');

  function qbSong(song) {
    const out = [];
    let line = '';
    const flush = () => { if (line) out.push(line); line = ''; };
    for (const l of C.lines(song)) {
      if (/^(title|file) /.test(l)) continue; // names aren't needed to make the sound
      if (line.length + l.length > 90) flush();
      const parts = wrap(l + '|', 90);
      parts.forEach((p, i) => { line += p; if (i < parts.length - 1) flush(); });
    }
    flush();
    return out;
  }

  // Module for QB64-PE and QBJS. opt: { folder, web }
  function qb64(songs, opt = {}) {
    const folder = (opt.folder || '').replace(/[\\/]+$/, '').replace(/"/g, '');
    const web = (opt.web || '').trim().replace(/"/g, '');
    const dir = folder ? folder + '/' : '', bases = fileBases(songs), o = [];
    o.push(
      "' Music made with Chiptune Composer. Paste this at the end of your program, or",
      "' save it next to it and end the program with '$Include:'chipmusic.bm'",
      "'",
      "' To use it:",
      "'     Dim tune As Long",
      `'     tune = chipOpen&(0) ' ${songs.map((s, i) => `${i} = ${comment(s.title)}`).join(', ')}`,
      `'     ${songs[0] && songs[0].loop ? '_SndLoop' : '_SndPlay'} tune`,
      "'",
      "' A native build writes any missing WAV on startup, so the game doesn't need to",
      "' ship them. After changing a song, delete its WAV and run the game again.",
      "' QBJS can't write files: add the WAVs to the project, or host them and set",
      "' the address in chipOpen&.",
      '',
      "' Opens song n, making its file first if needed. Returns a _SndOpen handle.",
      'Function chipOpen& (n As Long)',
      '    Dim f As String',
      '    f = chipFile$(n)',
      '    If f = "" Then Exit Function');
    o.push('$If WEB Then');
    if (web) o.push(`    If Not _FileExists(f) Then f = "${web.replace(/\/*$/, '/')}" + f`);
    o.push('$Else');
    if (folder) o.push(`    If Not _DirExists("${folder}") Then MkDir "${folder}"`);
    o.push('    If Not _FileExists(f) Then chipMakeWav chipSong$(n), f', '$End If',
      '    chipOpen& = _SndOpen(f)', 'End Function', '',
      'Function chipFile$ (n As Long)', '    Select Case n');
    bases.forEach((b, i) => o.push(`        Case ${i}: chipFile$ = "${dir}${b}.wav"`));
    o.push('    End Select', 'End Function', '',
      '$If WEB Then', '$Else',
      "' The songs, in the composer's text format with | between lines.",
      'Function chipSong$ (n As Long)', '    Dim s As String', '    Select Case n');
    songs.forEach((song, i) => {
      o.push(`        Case ${i} ' ${comment(song.title)}`);
      qbSong(song).forEach((l, j) => o.push(`            s = ${j ? 's + ' : ''}"${l}"`));
    });
    o.push('    End Select', '    chipSong$ = s', 'End Function', '');
    return o.join('\n') + '\n' + globalThis.ChipQBRuntime + '$End If\n';
  }

  // Why a song can't be written as a Case of Leap Line's makeMusicIfMissing.
  function leapLineProblems(song) {
    const p = [];
    if (song.steps !== 8 || song.beat !== 2) p.push('the grid must be 4/4 in eighths');
    if (song.bars !== 8) p.push('it must have 8 bars');
    if (!song.loop) p.push('it must loop');
    if (song.notes.length !== 1) p.push('it must have exactly one melody track');
    else if (![1, 3, 4, 5].includes(song.notes[0].inst)) p.push('the melody must use Soft lead, Pluck, Bell or Marimba');
    if (song.chords.some(c => !/^[A-G][#b]?m?$/.test(c))) p.push('chords can only be major or minor');
    const near = (a, b) => Math.abs(a - b) < .0005;
    const same = pat => pat.length % 8 === 0 && pat === pat.slice(0, 8).repeat(pat.length / 8);
    if (![song.bass.pat, song.arp.pat, song.drums.pat].every(same)) p.push('patterns must be one bar long');
    if (/[^RFO-]/.test(song.bass.pat)) p.push('the bass can only use root, fifth and octave');
    if (/[^012-]/.test(song.arp.pat)) p.push('the arpeggio can only use root, third and fifth');
    if (/[^KHB-]/.test(song.drums.pat)) p.push('drums can only be kick and hat');
    if (/[^-]/.test(song.bass.pat) && (song.bass.inst !== 2 || !near(song.bass.vol, .3))) p.push('the bass must be Round bass at volume 0.30');
    if (/[^-]/.test(song.arp.pat) && (song.arp.inst !== 3 || !near(song.arp.vol, .11))) p.push('the arpeggio must be Pluck at volume 0.11');
    if (/[^-]/.test(song.drums.pat) && !near(song.drums.vol, 1)) p.push('drums must be at volume 1.00');
    if (!near(song.gain, .17)) p.push('loudness must be 17%');
    return p;
  }

  // Case blocks to paste over the ones in mrJumpS.bas.
  function leapLine(songs) {
    const o = ["' Paste over the matching Case in makeMusicIfMissing (mrJumpS.bas), then delete", "' that tune's WAV from sfx/ and run the game."];
    songs.forEach((song, i) => {
      const m = /^music(\d+)$/.exec(song.file), n = m ? Number(m[1]) : i, bad = leapLineProblems(song);
      if (bad.length) {
        o.push('', `' "${comment(song.title)}" doesn't fit the game's format:`, ...bad.map(b => `'   - ${b}`));
        return;
      }
      const t = song.notes[0], f = v => String(Number(v.toFixed(3))).replace(/^0\./, '.');
      const tokens = C.noteTokens(t), used = t.notes.reduce((a, x) => Math.max(a, x.s + x.d), 0);
      if (used < 64) tokens.push('R:' + (64 - used));
      o.push('', `        Case ${n} ' ${comment(song.title)}`,
        `            bpm = ${f(song.bpm)}: lead = ${t.inst}: leadVol = ${f(t.vol)}`,
        `            chords = "${song.chords.join(' ')}"`);
      wrap(tokens.join(' '), 100).forEach((l, j) => o.push(`            mel = ${j ? 'mel + ' : ''}"${l}"`));
      const p = x => x.pat.slice(0, 8);
      o.push(`            bassPat = "${p(song.bass)}": arpPat = "${p(song.arp)}": drumPat = "${p(song.drums)}"`);
    });
    return o.join('\n') + '\n';
  }

  // ES module with the engine inside, for browser games.
  function javascript(songs) {
    const quote = s => s.replace(/[\\`]/g, '\\$&').replace(/\$\{/g, '\\${');
    const bases = fileBases(songs), first = JSON.stringify(bases[0] || 'song');
    return [
      '// Music made with Chiptune Composer. Everything needed is in this file.',
      '//',
      "//   import { songs, chip } from './chipmusic.js';",
      '//   const ctx = new AudioContext();           // after a click or key press',
      `//   const tune = chip.play(ctx, songs[${first}]);  // tune.stop() ends it`,
      '//   chip.render(songs[...]) gives the samples (Float32Array, 22050 Hz mono)',
      '',
      'export const songs = {',
      ...songs.map((s, i) => `  ${JSON.stringify(bases[i])}: \`\n${quote(C.format(s))}\`,`),
      '};', '', globalThis.chipEngine.toString(), '', 'export const chip = chipEngine();', '',
    ].join('\n');
  }

  globalThis.ChipCode = { qb64, leapLine, leapLineProblems, javascript, fileBases };
})();
