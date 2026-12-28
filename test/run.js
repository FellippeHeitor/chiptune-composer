// node test/run.js        (needs node 18+; ffmpeg, if installed, checks the encoders)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { execFileSync, spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
for (const f of ['js/engine', 'js/examples', 'js/qb-runtime', 'js/codegen', 'js/encoders']) require(path.join(root, f));
vm.runInThisContext(fs.readFileSync(path.join(root, 'vendor/wasm-media-encoders.js'), 'utf8'));

const songs = ChipExamples.trim().split(/\n\s*\n/).map(Chip.parse);
const tests = {
  'song text survives a round trip'() {
    for (const s of songs) assert.deepStrictEqual(Chip.parse(Chip.format(s)), s);
    for (const s of songs) assert.deepStrictEqual(Chip.parse(Chip.format(s).replace(/\n/g, '|')), s);
  },
  'bad song text is refused'() {
    for (const t of ['bpm', 'bpm x', 'chords H', 'chords Cx', 'notes 1 .2 E5', 'notes 1 .2 E5:0', 'notes 99 .2', 'bass 2 .3 Q', 'what 1', 'bars 2.5']) {
      assert.throws(() => Chip.parse(t), undefined, t);
    }
  },
  "matches Leap Line's own WAV"() { // every 499th sample of sfx/music3.wav (no drums, so no noise)
    const want = JSON.parse(fs.readFileSync(path.join(__dirname, 'leapline-music3.json')));
    const got = ChipFiles.toInt16(Chip.render(songs[3]));
    assert.strictEqual(got.length, want.length);
    want.samples.forEach((v, i) => assert(Math.abs(v - got[i * want.every]) <= 1, `sample ${i * want.every}`));
  },
  'loudness and loop length'() {
    for (const s of songs) {
      const b = Chip.render(s), peak = b.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      assert(Math.abs(peak - s.gain) < 1e-4);
      if (s.loop) assert.strictEqual(b.length, s.bars * s.steps * Chip.stepSamples(s, 22050));
    }
  },
  'every instrument makes finite sound at both rates'() {
    for (const rate of [22050, 44100]) for (const i of Chip.PITCHED) {
      for (const k of [24, 60, 108]) {
        const b = Chip.renderNote(k, .3, i, .3, rate);
        assert(b.every(Number.isFinite) && b.some(v => Math.abs(v) > .05), `instrument ${i}`);
      }
    }
  },
  'Leap Line Case blocks carry the original data'() {
    const code = ChipCode.leapLine(songs);
    assert(code.includes('Case 0 \' Meadow') && code.includes('bpm = 132: lead = 1: leadVol = .26'));
    assert(code.includes('bassPat = "R-F-O-F-": arpPat = "0121-121": drumPat = "K-H-K-H-"'));
    assert(code.includes('"Victory" doesn\'t fit'));
    for (const m of code.matchAll(/((?: +mel = .*\n)+)/g)) {
      const mel = [...m[1].matchAll(/"([^"]*)"/g)].map(x => x[1]).join('');
      assert.strictEqual(mel.split(' ').reduce((n, t) => n + Number(t.split(':')[1]), 0), 64);
    }
  },
  async 'the JavaScript export works on its own'() {
    const src = ChipCode.javascript(songs);
    const mod = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
    assert.deepStrictEqual(mod.chip.render(mod.songs.music0), Chip.render(songs[0]));
  },
  'same file name twice gets a number'() {
    assert.deepStrictEqual(ChipCode.fileBases([{ title: 'A', file: '' }, { title: 'a', file: '' }]), ['a', 'a_2']);
  },
  async 'encoded files decode to the same sound'() {
    if (spawnSync('ffmpeg', ['-version']).error) return console.log('   (no ffmpeg, skipped)');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chip-'));
    for (const rate of [22050, 44100]) for (const f of ['wav', 'wav8', 'flac', 'ogg', 'mp3']) {
      const file = path.join(dir, 'x.' + ChipFiles.FORMATS[f].ext);
      fs.writeFileSync(file, await ChipFiles.encode(songs[5], f, { rate }));
      const raw = execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 's16le', '-'], { maxBuffer: 1e9 });
      const want = ChipFiles.toInt16(Chip.render(songs[5], rate));
      const got = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
      if (f !== 'mp3') assert.strictEqual(got.length, want.length, f + ' length');
      const slack = { wav: 0, flac: 0, wav8: 260, ogg: 3000 }[f];
      if (slack !== undefined) for (let i = 0; i < want.length; i++) assert(Math.abs(got[i] - want[i]) <= slack, `${f} sample ${i}`);
    }
    const zip = path.join(dir, 'x.zip');
    fs.writeFileSync(zip, ChipFiles.zip([{ name: 'a.txt', data: Buffer.from('hello') }, { name: 'b.txt', data: Buffer.from('there') }]));
    if (!spawnSync('unzip', ['-v']).error) execFileSync('unzip', ['-tq', zip]);
    fs.rmSync(dir, { recursive: true });
  },
  'MIDI sets the instrument before the first note'() {
    for (const s of songs) {
      const m = Buffer.from(ChipFiles.midi(s));
      let at = 14 + 8 + m.readUInt32BE(18); // past the header and the tempo track
      while (at < m.length) {
        const status = m[at + 9] & 0xF0, drums = (m[at + 9] & 15) === 9;
        assert.strictEqual(m[at + 8], 0);
        assert(drums || status === 0xC0, s.title);
        at += 8 + m.readUInt32BE(at + 4);
      }
    }
  },
  'MIDI is well formed'() {
    for (const s of songs) {
      const m = Buffer.from(ChipFiles.midi(s));
      let at = 14, n = 0;
      while (at < m.length) { assert.strictEqual(m.toString('latin1', at, at + 4), 'MTrk'); at += 8 + m.readUInt32BE(at + 4); n++; }
      assert.strictEqual(at, m.length);
      assert.strictEqual(n, m.readUInt16BE(10));
    }
  },
};
(async () => {
  let bad = 0;
  for (const [name, run] of Object.entries(tests)) {
    try { await run(); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n' + e.stack); }
  }
  process.exit(bad ? 1 : 0);
})();
