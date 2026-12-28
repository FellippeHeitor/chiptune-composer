// Compiles the exported BASIC with real compilers and compares its WAVs with the
// composer's. Usage: QB64PE=/path/to/qb64pe-folder QBJS=/path/to/qbjs node test/qb64.js
// (either can be left out; QBJS's compiler needs node 23+)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
for (const f of ['js/engine', 'js/examples', 'js/qb-runtime', 'js/codegen', 'js/encoders']) require(path.join(root, f));

// the example tunes, plus one that uses everything they don't
const songs = ChipExamples.trim().split(/\n\s*\n/).map(Chip.parse);
songs.push(Chip.parse(`title Everything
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
notes 2 .2 R:100 C3:8`));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chip-qb-'));
const bas = path.join(dir, 'song.bas'), exe = path.join(dir, 'song');
const code = ChipCode.qb64(songs, { folder: 'sfx', web: 'https://example.com/tunes' });
fs.writeFileSync(bas, `Option _Explicit\n$Console:Only\nChDir _StartDir$\nDim i As Long, h As Long\nFor i = 0 To ${songs.length - 1}: h = chipOpen&(i): Next\nSystem\n\n${code}`);
if (process.env.QB64PE) {
  try { execFileSync('./qb64pe', ['-x', bas, '-o', exe], { cwd: process.env.QB64PE, stdio: 'pipe' }); } catch (e) {
    console.log(String(e.stdout)); process.exit(1);
  }
  const t = Date.now();
  execFileSync(exe, { cwd: dir, stdio: 'inherit' });
  console.log(`QB64-PE made ${songs.length} songs in ${Date.now() - t} ms`);
  ChipCode.fileBases(songs).forEach((name, i) => {
    const b = fs.readFileSync(path.join(dir, 'sfx', name + '.wav'));
    const want = ChipFiles.toInt16(Chip.render(songs[i]));
    assert.strictEqual(b.length, 44 + want.length * 2, name + ' length');
    let worst = 0; // a few units are fine: BASIC adds up in single precision
    want.forEach((v, j) => { worst = Math.max(worst, Math.abs(v - b.readInt16LE(44 + j * 2))); });
    console.log(`${worst <= 4 ? 'ok  ' : 'FAIL'} ${name}: largest difference ${worst} of 32767`);
    if (worst > 4) process.exitCode = 1;
  });
} else console.log('QB64PE not set, skipped');
if (process.env.QBJS) {
  const out = String(execFileSync(process.execPath, ['qbc.js', bas, path.join(dir, 'song.js')], { cwd: process.env.QBJS }));
  if (/^ERROR/m.test(out)) { console.log(out); process.exitCode = 1; } else console.log('ok   QBJS compiles it');
} else console.log('QBJS not set, skipped');
fs.rmSync(dir, { recursive: true });
