// Audio and MIDI files from samples and songs, plus a small ZIP writer.
(function () {
  'use strict';
  const C = globalThis.Chip;

  // Growing byte buffer. String = ASCII, le/be = integers of n bytes.
  class Bytes {
    constructor() { this.b = []; }
    str(s) { for (const c of s) this.b.push(c.charCodeAt(0) & 255); return this; }
    le(v, n) { for (let i = 0; i < n; i++) this.b.push(Math.floor(v / 2 ** (8 * i)) & 255); return this; }
    be(v, n) { for (let i = n - 1; i >= 0; i--) this.b.push(Math.floor(v / 2 ** (8 * i)) & 255); return this; }
    done() { return Uint8Array.from(this.b); }
  }
  function join(chunks) {
    const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out;
  }
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const toInt16 = f => Int16Array.from(f, v => clamp(Math.round(v * 32767), -32768, 32767));

  function wav(samples, rate, bits = 16) {
    const size = bits / 8, n = samples.length * size;
    const head = new Bytes().str('RIFF').le(36 + n + (n & 1), 4).str('WAVEfmt ').le(16, 4).le(1, 2).le(1, 2)
      .le(rate, 4).le(rate * size, 4).le(size, 2).le(bits, 2).str('data').le(n, 4).done();
    const data = new Uint8Array(n + (n & 1));
    if (bits === 16) {
      const view = new DataView(data.buffer);
      toInt16(samples).forEach((v, i) => view.setInt16(i * 2, v, true));
    } else {
      samples.forEach((v, i) => { data[i] = clamp(Math.round(v * 127) + 128, 0, 255); });
    }
    return join([head, data]);
  }

  //--- FLAC: 16-bit mono, fixed predictors, Rice coded. Lossless.

  class Bits {
    constructor(size) { this.out = new Uint8Array(size); this.n = 0; this.acc = 0; this.k = 0; }
    byte(v) {
      if (this.n === this.out.length) { const o = new Uint8Array(this.n * 2 + 64); o.set(this.out); this.out = o; }
      this.out[this.n++] = v;
    }
    put(v, bits) { // up to 32 bits, most significant first
      for (let i = bits - 1; i >= 0; i--) {
        this.acc = this.acc << 1 | (v >>> i & 1);
        if (++this.k === 8) { this.byte(this.acc); this.acc = 0; this.k = 0; }
      }
    }
    align() { while (this.k) this.put(0, 1); }
    done() { return this.out.slice(0, this.n); }
  }
  function crc(bytes, bits, poly) {
    const top = 1 << (bits - 1), mask = 2 ** bits - 1;
    let c = 0;
    for (const b of bytes) {
      c ^= b << (bits - 8);
      for (let i = 0; i < 8; i++) c = (c & top ? c << 1 ^ poly : c << 1) & mask;
    }
    return c;
  }
  const zigzag = v => v < 0 ? -2 * v - 1 : 2 * v;

  function flac(samples, rate) {
    const x = toInt16(samples), BLOCK = 4096, frames = [];
    for (let f = 0; f * BLOCK < x.length; f++) {
      const s = x.subarray(f * BLOCK, (f + 1) * BLOCK), n = s.length;
      // keep differencing; the order with the smallest residual wins
      let res = Int32Array.from(s), best = res, order = 0, least = Infinity;
      for (let o = 0; o <= 4 && o < n; o++) {
        if (o) res = res.map((v, i) => i < o ? 0 : v - res[i - 1]);
        let sum = 0;
        for (let i = o; i < n; i++) sum += Math.abs(res[i]);
        if (sum < least) { least = sum; best = res; order = o; }
      }
      const w = new Bits(n * 2 + 64);
      w.put(0xFFF8, 16);
      w.put(7, 4); // block size follows as 16 bits
      w.put({ 22050: 6, 44100: 9, 48000: 10 }[rate] || 0, 4);
      w.put(0, 4); w.put(4, 3); w.put(0, 1); // mono, 16 bits
      if (f < 128) w.put(f, 8);
      else if (f < 2048) { w.put(0xC0 | f >> 6, 8); w.put(0x80 | f & 63, 8); }
      else { w.put(0xE0 | f >> 12, 8); w.put(0x80 | f >> 6 & 63, 8); w.put(0x80 | f & 63, 8); }
      w.put(n - 1, 16);
      w.put(crc(w.done(), 8, 0x07), 8);
      w.put(8 + order << 1, 8); // fixed predictor of this order
      for (let i = 0; i < order; i++) w.put(s[i] & 0xFFFF, 16);
      const po = n === BLOCK ? 4 : 0, size = n >> po; // 16 Rice partitions
      w.put(0, 2); w.put(po, 4);
      for (let p = 0; p < 1 << po; p++) {
        const a = p ? p * size : order, b = (p + 1) * size;
        let sum = 0;
        for (let i = a; i < b; i++) sum += zigzag(best[i]);
        let k = 0;
        while (k < 14 && (b - a) * 2 ** (k + 1) < sum) k++;
        w.put(k, 4);
        for (let i = a; i < b; i++) {
          const u = zigzag(best[i]);
          for (let q = u >>> k; q > 0; q--) w.put(0, 1);
          w.put(1, 1);
          w.put(u & (1 << k) - 1, k);
        }
      }
      w.align();
      w.put(crc(w.done(), 16, 0x8005), 16);
      frames.push(w.done());
    }
    const info = new Bits(42);
    for (const c of 'fLaC') info.put(c.charCodeAt(0), 8);
    info.put(0x80, 8); info.put(34, 24); // STREAMINFO, the only metadata
    info.put(BLOCK, 16); info.put(BLOCK, 16);
    info.put(0, 24); info.put(0, 24); // frame sizes unknown
    info.put(rate, 20); info.put(0, 3); info.put(15, 5);
    info.put(0, 4); info.put(x.length, 32);
    for (let i = 0; i < 16; i++) info.put(0, 8); // no MD5
    return join([info.done(), ...frames]);
  }

  //--- MP3 and OGG: LAME and libvorbis (vendor/), loaded when first needed

  let vendor;
  function loadVendor() {
    if (globalThis.WasmMediaEncoder) return Promise.resolve();
    vendor ||= new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'vendor/wasm-media-encoders.js';
      s.onload = ok;
      s.onerror = () => { vendor = null; fail(new Error('Could not load vendor/wasm-media-encoders.js')); };
      document.head.append(s);
    });
    return vendor;
  }
  async function lossy(kind, samples, rate, quality) {
    await loadVendor();
    const W = globalThis.WasmMediaEncoder;
    const enc = await (kind === 'mp3' ? W.createMp3Encoder() : W.createOggEncoder());
    enc.configure(kind === 'mp3'
      ? { sampleRate: rate, channels: 1, bitrate: { low: 64, medium: 96, high: 160 }[quality] }
      : { sampleRate: rate, channels: 1, vbrQuality: { low: 2, medium: 5, high: 8 }[quality], oggSerialNo: 1 });
    const chunks = [];
    for (let i = 0; i < samples.length; i += 16384) chunks.push(enc.encode([samples.subarray(i, i + 16384)]).slice());
    chunks.push(enc.finalize().slice());
    return join(chunks);
  }

  //--- MIDI, to carry a tune on in other music software

  const PROGRAM = { 1: 82, 2: 32, 3: 24, 4: 14, 5: 12, 8: 80, 10: 89 };
  const DRUM = { 6: 36, 7: 42, 9: 38 };
  function midi(song) {
    const PPQ = 480, step = PPQ / song.beat, parts = new Map();
    for (const e of C.events(song)) {
      if (!parts.has(e.part)) parts.set(e.part, []);
      parts.get(e.part).push(e);
    }
    const chunk = (id, data) => join([new Bytes().str(id).be(data.length, 4).done(), data]);
    const order = bytes => (bytes[0] & 0xF0) === 0xC0 ? 0 : bytes[0] & 0xF0;
    const track = list => { // [tick, bytes]; at the same tick: instrument, note-offs, note-ons
      const b = new Bytes();
      let at = 0;
      list.sort((p, q) => p[0] - q[0] || order(p[1]) - order(q[1]));
      for (const [tick, bytes] of list) {
        const v = tick - at; at = tick;
        for (let s = 21; s > 0; s -= 7) if (v >> s) b.be(v >> s & 127 | 128, 1);
        b.be(v & 127, 1);
        b.b.push(...bytes);
      }
      b.b.push(0, 0xFF, 0x2F, 0);
      return chunk('MTrk', b.done());
    };
    const us = Math.round(6e7 / song.bpm);
    const title = [...new TextEncoder().encode(song.title)].slice(0, 100);
    const tracks = [track([[0, [0xFF, 3, title.length, ...title]], [0, [0xFF, 0x51, 3, us >> 16, us >> 8 & 255, us & 255]]])];
    let next = 0;
    for (const [part, list] of parts) {
      const ch = part === 'drums' ? 9 : next === 9 ? (next = 11, 10) : next++ % 16;
      const out = part === 'drums' ? [] : [[0, [0xC0 | ch, PROGRAM[list[0].inst]]]];
      for (const e of list) {
        const k = DRUM[e.inst] || e.k, vel = clamp(Math.round(40 + e.vol * 220), 1, 127);
        out.push([Math.round(e.s * step), [0x90 | ch, k, vel]], [Math.round((e.s + e.d) * step), [0x80 | ch, k, 0]]);
      }
      tracks.push(track(out));
    }
    return join([chunk('MThd', new Bytes().be(1, 2).be(tracks.length, 2).be(PPQ, 2).done()), ...tracks]);
  }

  //--- ZIP, not compressed

  function crc32(bytes) {
    let c = -1;
    for (const b of bytes) {
      c ^= b;
      for (let i = 0; i < 8; i++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1;
    }
    return ~c >>> 0;
  }
  function zip(files) { // [{ name, data }]
    const body = [], index = [];
    let at = 0;
    for (const { name, data } of files) {
      const utf = new TextEncoder().encode(name);
      const info = b => b.le(20, 2).le(0x800, 2).le(0, 2).le(0, 2).le(0x21, 2).le(crc32(data), 4)
        .le(data.length, 4).le(data.length, 4).le(utf.length, 2).le(0, 2);
      const local = info(new Bytes().le(0x04034b50, 4)).done();
      body.push(local, utf, data);
      index.push(info(new Bytes().le(0x02014b50, 4).le(20, 2)).le(0, 2).le(0, 2).le(0, 2).le(0, 4).le(at, 4).done(), utf);
      at += local.length + utf.length + data.length;
    }
    const dir = join(index);
    return join([...body, dir, new Bytes().le(0x06054b50, 4).le(0, 4).le(files.length, 2).le(files.length, 2)
      .le(dir.length, 4).le(at, 4).le(0, 2).done()]);
  }

  const FORMATS = {
    wav: { name: 'WAV, 16-bit', ext: 'wav', mime: 'audio/wav' },
    wav8: { name: 'WAV, 8-bit (half the size, hissier)', ext: 'wav', mime: 'audio/wav' },
    flac: { name: 'FLAC (lossless, smaller than WAV)', ext: 'flac', mime: 'audio/flac' },
    ogg: { name: 'OGG Vorbis (small, loops cleanly)', ext: 'ogg', mime: 'audio/ogg', lossy: true },
    mp3: { name: 'MP3 (small, short gap when looping)', ext: 'mp3', mime: 'audio/mpeg', lossy: true },
    mid: { name: 'MIDI (notes only, for other music software)', ext: 'mid', mime: 'audio/midi' },
  };
  // A song as the bytes of a file.
  async function encode(song, format, { rate = 22050, quality = 'medium' } = {}) {
    if (format === 'mid') return midi(song);
    const samples = C.render(song, rate);
    if (format === 'wav') return wav(samples, rate, 16);
    if (format === 'wav8') return wav(samples, rate, 8);
    if (format === 'flac') return flac(samples, rate);
    return lossy(format, samples, rate, quality);
  }

  globalThis.ChipFiles = { FORMATS, encode, wav, flac, midi, zip, toInt16 };
})();
