// Compiles the QB64-PE version of the composer (qb64/) and compares what it
// exports with what the browser version makes, then plays a script of mouse and
// keyboard input through its editor.
// Usage: QB64PE=/path/to/qb64pe-folder node test/qb64-app.js     (or APP=/path/to/compiled/app)
// ffmpeg, if installed, checks the FLAC files. The editor test opens a window for a moment.
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
for (const f of ['js/engine', 'js/examples', 'js/qb-runtime', 'js/codegen', 'js/encoders', 'js/midi']) require(path.join(root, f));

const split = text => text.trim().split(/^(?=title )/m).map(Chip.parse);
const write = list => list.map(Chip.format).join('\n');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chip-app-'));
let app = process.env.APP;
if (!app) {
  if (!process.env.QB64PE) { console.log('QB64PE not set, skipped'); process.exit(0); }
  app = path.join(dir, 'composer');
  try {
    execFileSync('./qb64pe', ['-x', path.join(root, 'qb64/chiptune-composer.bas'), '-o', app], { cwd: process.env.QB64PE, stdio: 'pipe' });
  } catch (e) { console.log(String(e.stdout)); process.exit(1); }
}
let bad = 0;
function test(name, run) {
  try { run(); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + e.message.split('\n').slice(0, 12).join('\n     ')); }
}

//--- exports

const songs = split(ChipExamples);
songs.push(...split(`title Everything \`\${1}\\
bpm 97.5
grid 12 4
bars 9
loop 1
gain .3
chords Cm7 F#maj7 Bdim x Eaug Asus2 Dsus4 G7 Bbm
bass 8 .25 R--T--F.-O--
arp 4 .1 0-1-2-3-.-1-0123--------
drums .8 KHSBXZA-K-H-
notes 8 .2 C4:3 E4:6 R:3 B6:6 C7:18
notes 10 .2 R:24 C4:24 Eb4:12 G2:50
notes 2 .2 R:100 C3:8
notes 5 .137
title Canção nº 1
bars 2
gain .175
title victory
file victory
bars 1
notes 1 .2 C4:4
title Short tune, no rest at the end
file music7
notes 1 .26 C4:4 G4:4
`));
const chip = path.join(dir, 'in.chip');
fs.writeFileSync(chip, write(songs).replace(/\n/g, '\r\n'));
const bases = ChipCode.fileBases(songs);

function pcm(file) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 's16le', '-'], { maxBuffer: 1e9 });
  return new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}
for (const rate of [22050, 44100]) {
  const out = path.join(dir, 'out' + rate), t = Date.now();
  const run = spawnSync(app, ['--export', chip, out, String(rate)]);
  assert.strictEqual(run.status, 0, 'the app failed: ' + run.stderr);
  console.log(`exported ${songs.length} songs at ${rate} Hz in ${Date.now() - t} ms`);
  const read = f => fs.readFileSync(path.join(out, f));
  songs.forEach((song, i) => {
    const want = ChipFiles.toInt16(Chip.render(song, rate));
    test(`${bases[i]}, ${rate} Hz`, () => {
      const b = read(bases[i] + '.wav');
      assert.deepStrictEqual(b.subarray(0, 44), Buffer.from(ChipFiles.wav(want, rate).subarray(0, 44)), 'WAV header');
      let worst = 0;
      want.forEach((v, j) => { worst = Math.max(worst, Math.abs(v - b.readInt16LE(44 + j * 2))); });
      assert(worst <= 2, `WAV: largest difference ${worst}`);
      const want8 = ChipFiles.wav(Chip.render(song, rate), rate, 8), b8 = read(bases[i] + '-8bit.wav');
      assert.strictEqual(b8.length, want8.length, '8-bit length');
      assert.deepStrictEqual(b8.subarray(0, 44), Buffer.from(want8.subarray(0, 44)), '8-bit header');
      for (let j = 44; j < b8.length; j++) assert(Math.abs(b8[j] - want8[j]) <= 1, '8-bit sample');
      if (!spawnSync('ffmpeg', ['-version']).error) {
        const f = pcm(path.join(out, bases[i] + '.flac'));
        assert.strictEqual(f.length, want.length, 'FLAC length');
        f.forEach((v, j) => assert.strictEqual(v, b.readInt16LE(44 + j * 2), 'FLAC sample ' + j));
      }
      assert.deepStrictEqual(read(bases[i] + '.mid'), Buffer.from(ChipFiles.midi(song)), 'MIDI');
    });
  });
  if (rate === 22050) {
    test('songs.chip', () => assert.strictEqual(String(read('songs.chip')), write(songs)));
    test('QB64-PE code', () => assert.strictEqual(String(read('chipmusic.bm')), ChipCode.qb64(songs, { folder: 'sfx' })));
    test('Leap Line code', () => assert.strictEqual(String(read('leapline-cases.txt')), ChipCode.leapLine(songs)));
    test('JavaScript code', () => assert.strictEqual(String(read('chipmusic.js')), ChipCode.javascript(songs)));
  }
}
test('bad songs are refused', () => {
  for (const t of ['bpm', 'bpm x', 'chords H', 'chords Cx', 'notes 1 .2 E5', 'notes 1 .2 E5:0', 'notes 1 .2 R', 'notes 1 .2 E:2', 'notes 1 .2 Ex5:2', 'notes 99 .2', 'bass 2 .3 Q', 'what 1', 'bars 2.5']) {
    fs.writeFileSync(chip, t + '\n');
    assert.strictEqual(spawnSync(app, ['--export', chip, path.join(dir, 'bad')]).status, 1, t);
  }
});

test('MIDI files are read as the browser version does', () => {
  const { files } = require('./midi-files.js');
  songs.slice(0, 3).forEach((s, i) => { files['own' + i] = Buffer.from(ChipFiles.midi(s)); });
  for (const n in files) {
    const file = path.join(dir, `my_${n}.mid`), out = path.join(dir, 'midi');
    fs.writeFileSync(file, files[n]);
    assert.strictEqual(spawnSync(app, ['--export', file, out]).status, 0, n);
    assert.strictEqual(fs.readFileSync(path.join(out, 'songs.chip'), 'utf8'), Chip.format(Chip.parse(ChipMidi.read(files[n], `my_${n}.mid`).text)), n);
  }
  fs.writeFileSync(path.join(dir, 'bad.mid'), 'MThd');
  assert.strictEqual(spawnSync(app, ['--export', path.join(dir, 'bad.mid'), path.join(dir, 'bad')]).status, 1);
});

//--- the editor

// Each line of a script is one frame (see readScript in qb64/ui.bm).
function script(lines, store = '') {
  const file = path.join(dir, 'script.txt');
  fs.writeFileSync(file, lines.map(l => l.replace('@', dir + '/')).join('\n') + '\n');
  assert.strictEqual(spawnSync(app, ['--script', file, ...store ? [store] : []], { timeout: 60000 }).status, 0, 'the app failed');
}
const after = name => split(fs.readFileSync(path.join(dir, name), 'utf8'));
// where things are in the 1320 x 860 window of a script
const X = 206 + 58, CELL = 24, ROLL = 272 + 61, PAT = 860 - 12 - 233;
const click = (x, y) => [`move ${x} ${y}`, 'down', 'up'];
const examples = split(ChipExamples);
const scrollY = notes => { // as scrollToNotes does
  const ks = notes.map(n => n.k), mid = (Math.min(...ks) + Math.max(...ks)) / 2;
  return (96 - mid) * 15 - (860 - 12 - 233 - 10 - 333) / 2;
};
const at = (step, k) => [Math.round(X + step * CELL + 10), Math.round(ROLL + (96 - k) * 15 - scrollY(examples[0].notes[0].notes) + 7)];
const [x1, y1] = at(0, 76), [x2, y2] = at(5, 81), [x3, y3] = at(8, 79);

test('the editor', () => {
  script([
    'dump @0.chip',
    ...click(x1, y1), 'dump @1.chip', // a click removes the first note
    'mod 122', 'dump @2.chip', // undo
    'mod 121', 'dump @3.chip', 'mod 122', // redo
    `move ${x2} ${y2}`, 'down', `move ${x2 + 3 * CELL} ${y2}`, 'up', 'dump @4.chip', 'mod 122', // draw four steps of A5 over what is there
    `move ${x1} ${y1}`, 'down', `move ${x3} ${y3}`, 'up', 'dump @5.chip', 'mod 122', // move E5 to step 8, G5
    ...click(X + 3 * CELL + 5, PAT + 6 + 6 + 12 * 17 + 5), 'dump @6.chip', 'mod 122', // a kick at step 3
    `move ${206 + 330} 110`, 'down', 'up', 'type 90', 'key 13', 'dump @7.chip', 'mod 122', // tempo
    ...click(X + 100, 272 + 21 + 20), ...click(410 + 20 + 40, 277 + 60 + 42 + 18), 'dump @8.chip', 'state @chord.txt', 'key 27', 'mod 122', // first chord to F#
    ...click(30, 830), 'dump @9.chip', // a new song
    'key 32', 'wait .3', 'state @play.txt', 'key 32', 'state @stop.txt',
  ]);
  const same = (a, b) => assert.strictEqual(write(a), write(b));
  same(after('0.chip'), examples);
  const edit = f => { const list = split(ChipExamples); f(list[0]); return list; };
  same(after('1.chip'), edit(s => { s.notes[0].notes.shift(); }));
  same(after('2.chip'), examples);
  same(after('3.chip'), after('1.chip'));
  same(after('4.chip'), edit(s => { // C6 at 4 is cut to one step, G5 at 6 and D5 at 8 are covered
    const n = s.notes[0].notes; n[2].d = 1; n.splice(3, 2, { s: 5, d: 4, k: 81 });
  }));
  same(after('5.chip'), edit(s => { const n = s.notes[0].notes; n.splice(4, 1, { s: 8, d: 2, k: 79 }); n.shift(); }));
  same(after('6.chip'), edit(s => { s.drums.pat = 'K-HKK-H-'; }));
  same(after('7.chip'), edit(s => { s.bpm = 90; }));
  same(after('8.chip'), edit(s => { s.chords[0] = 'F#'; }));
  assert.match(fs.readFileSync(path.join(dir, 'chord.txt'), 'utf8'), /modal chord/);
  assert.deepStrictEqual(after('9.chip').map(s => s.title), ['Meadow', 'New song', 'Dusk', 'Desert', 'Night', 'Jungle', 'Victory']);
  assert.match(fs.readFileSync(path.join(dir, 'play.txt'), 'utf8'), /playing-1 song 1/);
  assert.match(fs.readFileSync(path.join(dir, 'stop.txt'), 'utf8'), /playing 0/);
});
test('selecting, copying and pasting notes', () => {
  const [bx, by] = at(3, 84), [ex, ey] = at(0, 72), [gx, gy] = at(1, 76), [hx, hy] = at(9, 77);
  const ruler = s => click(X + s * CELL + 5, 272 + 10), selectTool = click(206 + 90, 248);
  const first = s => s.notes[0].notes.filter(n => n.s < 4).map(n => ({ ...n }));
  const box = [`move ${bx} ${by}`, 'down', `move ${ex} ${ey}`, 'up']; // the notes that sound in steps 0 to 3
  script([
    ...selectTool, ...box, 'shot @s0.png', 'mod 99', 'mod 118', 'dump @s1.chip', // copies to the next bar
    'mod 118', 'dump @s2.chip', 'mod 122', 'mod 122', 'dump @s3.chip', // and the one after it
    ...box, 'mod 120', 'dump @s4.chip', 'mod 118', 'dump @s5.chip', 'mod 122', 'mod 122', // cut, and back in its place
    ...box, 'mod 99', ...ruler(16), 'mod 118', 'dump @s6.chip', 'mod 122', // at the ruler
    ...box, `move ${gx} ${gy}`, 'down', `move ${hx} ${hy}`, 'up', 'dump @s7.chip', 'mod 122', // moved together
    ...box, 'key 8', 'dump @s8.chip', 'mod 122',
    'mod 97', 'key 21248', 'dump @s9.chip', 'mod 122',
    ...click(206 + 28, 248), // Draw: Shift and click selects one
    `move ${x1} ${y1}`, 'down shift', 'up', 'key 8', 'dump @sa.chip',
  ]);
  const edit = f => { const list = split(ChipExamples); f(list[0]); return list; };
  const put = (s, from, up = 0) => { // as place() does
    for (const n of first(split(ChipExamples)[0]).map(n => ({ s: n.s + from, d: n.d, k: n.k + up }))) {
      const t = s.notes[0];
      t.notes = t.notes.filter(o => o.s < n.s || o.s >= n.s + n.d);
      for (const o of t.notes) if (o.s < n.s) o.d = Math.min(o.d, n.s - o.s);
      t.notes.push(n); t.notes.sort((a, b) => a.s - b.s);
    }
  };
  const cut = s => { s.notes[0].notes = s.notes[0].notes.filter(n => n.s >= 4); };
  const same = (a, b, what) => assert.strictEqual(write(after(a)), write(b), what);
  same('s1.chip', edit(s => put(s, 8)), 'paste');
  same('s2.chip', edit(s => { put(s, 8); put(s, 16); }), 'paste again');
  same('s3.chip', examples, 'undo');
  same('s4.chip', edit(cut), 'cut');
  same('s5.chip', examples, 'cut and paste');
  same('s6.chip', edit(s => put(s, 16)), 'paste at the ruler');
  same('s7.chip', edit(s => { cut(s); put(s, 8, 1); }), 'move');
  same('s8.chip', edit(cut), 'delete');
  same('s9.chip', edit(s => { s.notes[0].notes = []; }), 'select all');
  same('sa.chip', edit(s => { s.notes[0].notes.shift(); }), 'Shift and click');
});
test('opening a MIDI file', () => {
  fs.writeFileSync(path.join(dir, 'my_tune.mid'), Buffer.from(ChipFiles.midi(examples[0])));
  script(['open @my_tune.mid', 'shot @midi.png', 'dump @m.chip']);
  const list = after('m.chip');
  assert.deepStrictEqual(list.map(s => s.title), [...examples.map(s => s.title), 'my tune']);
  assert(list.at(-1).notes.some(t => JSON.stringify(t) === JSON.stringify(examples[0].notes[0])));
});
test('work is kept between runs', () => {
  const store = path.join(dir, 'store');
  script([...click(30, 830), ...click(x1, y1), 'dump @a.chip', 'state @a.txt'], store);
  script(['dump @b.chip', 'state @b.txt'], store);
  assert.strictEqual(after('a.chip').length, examples.length + 1);
  for (const f of ['.chip', '.txt']) assert.strictEqual(fs.readFileSync(dir + '/b' + f, 'utf8'), fs.readFileSync(dir + '/a' + f, 'utf8'));
  fs.writeFileSync(path.join(store, 'autosave.chip'), 'title Broken\nnonsense\n'); // set aside, and the newest version opens
  script(['dump @c.chip'], store);
  assert.strictEqual(write(after('c.chip')), write(after('a.chip')));
  assert.match(fs.readFileSync(path.join(store, 'unreadable.chip'), 'utf8'), /nonsense/);
});
const pickGrid = n => [...click(690, 115), ...click(690, 137 + n * 28 + 12), 'wait .05']; // 0: 4/4 eighths, 1: sixteenths...
const finer = () => { // the first example in sixteenths
  const list = split(ChipExamples), s = list[0], spread = p => p.replace(/./g, '$&-');
  s.steps = 16; s.beat = 4;
  for (const part of [s.bass, s.arp, s.drums]) part.pat = spread(part.pat);
  for (const t of s.notes) for (const n of t.notes) { n.s *= 2; n.d *= 2; }
  return list;
};
test('another grid keeps notes and patterns', () => {
  script([...pickGrid(1), 'dump @g1.chip', ...pickGrid(0), 'dump @g2.chip', ...pickGrid(2), 'dump @g3.chip', ...pickGrid(4), 'dump @g4.chip', ...pickGrid(3)]);
  assert.strictEqual(write(after('g1.chip')), write(finer()));
  assert.strictEqual(write(after('g2.chip')), write(examples));
  assert.strictEqual(after('g3.chip')[0].drums.pat, 'K-H-K-');
  assert.strictEqual(after('g4.chip')[0].drums.pat.length, 12);
});
test('another grid while playing', () => {
  script(['key 32', 'wait .3', ...pickGrid(1), ...Array(12).fill('wait .05'), 'state @gp.txt', 'dump @gp.chip']);
  assert.match(fs.readFileSync(path.join(dir, 'gp.txt'), 'utf8'), /playing-1/);
  assert.strictEqual(write(after('gp.chip')), write(finer()));
});
test('coming back after a crash', () => {
  const store = path.join(dir, 'crash'), file = path.join(dir, 'crash.txt');
  const state = n => fs.readFileSync(path.join(dir, n), 'utf8');
  const crash = lines => { // killed while it waits
    fs.writeFileSync(file, [...lines.map(l => l.replace('@', dir + '/')), 'wait 60'].join('\n') + '\n');
    assert.strictEqual(spawnSync(app, ['--script', file, store], { timeout: 5000, killSignal: 'SIGKILL' }).signal, 'SIGKILL');
  };
  const back = click(1070, 696), row = n => click(300, 192 + n * 28 + 13);
  crash([...pickGrid(1), ...click(x1, y1), 'dump @k0.chip']);
  // the window opens by itself; going back past both changes, then undoing that
  script(['state @k1.txt', 'dump @k1.chip', 'shot @k1.png', ...row(2), ...back, 'dump @k2.chip', 'state @k2.txt', 'mod 122', 'dump @k3.chip'], store);
  assert.match(state('k1.txt'), /modal history/);
  assert.strictEqual(write(after('k1.chip')), write(after('k0.chip')));
  assert.strictEqual(write(after('k2.chip')), write(examples));
  assert.doesNotMatch(state('k2.txt'), /modal history/);
  assert.strictEqual(write(after('k3.chip')), write(after('k0.chip')));
  script(['state @k4.txt'], store); // that one closed properly
  assert.doesNotMatch(state('k4.txt'), /modal history/);
  const heads = fs.readdirSync(path.join(store, 'versions')).sort().map(f => fs.readFileSync(path.join(store, 'versions', f), 'utf8').split('\n')[0].split('|')[2]);
  assert.strictEqual(heads[0], 'As it was when opened');
  assert.match(heads[1], /^Meadow: grid, bass, arpeggio, drums, melody$/);
  assert.strictEqual(heads[2], 'Meadow: melody');
  // songs that crash the program as it starts: the version before them opens
  const n = after('k3.chip');
  fs.writeFileSync(path.join(store, 'running.txt'), '0 1');
  script(['dump @k5.chip', 'state @k5.txt'], store);
  assert.strictEqual(write(after('k5.chip')), write(examples)); // "Went back to", before "Undo"
  assert.match(state('k5.txt'), /modal history/);
  assert.strictEqual(write(split(fs.readFileSync(path.join(store, 'unreadable.chip'), 'utf8'))), write(n));
});
test('text editing, melodies and undo of a deleted song', () => {
  script([
    ...click(1090, 115), 'mod 97', 'type title Typed', 'key 13', 'type notes 4 .2 C5:2', 'dump @t0.chip',
    ...click(1060, 704), 'dump @t1.chip', // Apply
    ...click(480, 180), 'dump @t2.chip', // + Melody
    ...click(158, 830), 'dump @t3.chip', 'mod 122', 'dump @t4.chip', // Delete, undo
    ...click(1090, 115), 'mod 97', 'type nonsense', ...click(1060, 704), 'state @t.txt', 'dump @t5.chip',
  ]);
  const typed = Chip.parse('title Typed\nnotes 4 .2 C5:2');
  assert.strictEqual(write(after('t0.chip')), write(examples));
  assert.strictEqual(write([after('t1.chip')[0]]), write([typed]));
  assert.strictEqual(after('t2.chip')[0].notes.length, 2);
  assert.deepStrictEqual(after('t3.chip').map(s => s.title), examples.slice(1).map(s => s.title));
  assert.strictEqual(write(after('t4.chip')), write(after('t2.chip')));
  assert.match(fs.readFileSync(path.join(dir, 't.txt'), 'utf8'), /modal text/); // refused
  assert.strictEqual(write(after('t5.chip')), write(after('t4.chip')));
});
fs.rmSync(dir, { recursive: true });
process.exit(bad ? 1 : 0);
