# Chiptune Composer

Visual music composer for games. Exports audio files, plus QB64-PE/QBJS code
that regenerates the tunes from note lists.

![The composer with a tune open: chords along the top, the melody on a piano roll, and bass, arpeggio and drum patterns below](docs/screenshot.png)

It grew out of the music in [Leap Line](https://github.com/FellippeHeitor/Platform),
whose tunes are included as examples.

## Run it

Open `index.html` in a browser. There is nothing to install or build, and it
works offline. Work is kept in the browser as you go; **Save** writes every
song to a `songs.chip` text file you can commit with your game.

`node tools/bundle.js` packs everything into one file,
`dist/chiptune-composer.html`.

### As a native program

`qb64/` is the same composer written in QB64-PE (4.8 or later). Open
`qb64/chiptune-composer.bas` in the IDE and run it, or:

```
cd ~/git/QB64pe
./qb64pe -x -f:OptimizeCppProgram=true ~/git/chiptune-composer/qb64/chiptune-composer.bas -o ~/chiptune-composer
```

It reads and writes the same `songs.chip` files and exports the same code. It
has no OGG or MP3 export, and exporting several songs fills a folder instead of a
ZIP.

Every change is kept on disk, up to the last 500: **History** lists them and goes
back to any of them. After a crash the list opens by itself.

For build scripts, this writes every song in every format, with no window:

```
chiptune-composer --export songs.chip folder [22050 or 44100]
```

**Open** also takes MIDI files. Each becomes a new song: chords are spread over
several melodies, channel 10 becomes the drum pattern, and notes snap to the
grid that fits best. A song has one tempo and at most 128 bars; the rest is left
out. The chords row starts empty.

## Composing

- **Chords:** one per bar. The bass and arpeggio follow them, and the piano
  roll highlights the notes that fit.
- **Melodies:** drag to draw a note, drag its right edge to resize it, click it
  to remove it. A melody plays one note at a time; add more melodies for harmony.
- **Select, copy and paste:** with **Select**, or holding Shift while drawing,
  drag around notes of the melody. Drag one to move them all; Pitch + and −
  change only them. Ctrl (Cmd on a Mac) with C, X, V and A copies, cuts, pastes
  and selects all; Delete removes. Paste goes after what you copied, in the same
  place in the bar, or where you click the ruler. It works across melodies and
  songs.
- **Bass, arpeggio and drums:** patterns of 1, 2, 4 or 8 bars that repeat
  through the song. A note lasts until the next one in the bar, or until Stop.
- **Ruler:** click to choose where Play starts. Space plays and stops.
- **Mute and Solo** only affect listening. Exports always have every part.

## Exporting

| Export | For |
|---|---|
| WAV (16 or 8-bit), FLAC, OGG, MP3 | any game or engine. MP3 leaves a short gap when it loops |
| MIDI | carrying on in other music software (notes only) |
| QB64-PE / QBJS code | games that make their own music files |
| Leap Line Case blocks | pasting into `makeMusicIfMissing` in `mrJumpS.bas` |
| JavaScript module | browser games; the sound is made in memory |

### QB64-PE and QBJS

Paste the exported `chipmusic.bm` at the end of your program, or `$Include` it
there. Then:

```vb
Dim tune As Long
tune = chipOpen&(0)
_SndLoop tune
```

`chipOpen&` writes the song's WAV if it is missing, then opens it. After
changing a song, delete its WAV. Every name starts with `chip`, so it won't
clash with yours.

QBJS can't write files, so there `chipOpen&` loads the WAVs: export them too,
and add them to the project or give their web address in the export window.

## Song format

The same text is saved, edited with **Edit as text**, and put in exported code
(with `|` between lines):

```
title Meadow
file music0
bpm 132
grid 8 2                  steps per bar, steps per beat
bars 8
loop 1
gain .17                  loudness of the loudest moment, 0 to 1
chords C G Am F           one per bar, repeats if short; x = none
bass 2 .3 R-F-O-F-        instrument, volume, pattern
arp 3 .11 0121-121
drums 1 K-H-K-H-          volume, pattern
notes 1 .26 E5:2 R:2 ...  instrument, volume, note:steps; one line per melody
```

(The explanations on the right aren't part of the format.)

- Chords: major, `m`, `7`, `m7`, `maj7`, `dim`, `aug`, `sus2`, `sus4`
- Bass: `R` root, `T` third, `F` fifth, `O` octave, `.` stop, `-` hold
- Arpeggio: `0` root, `1` third, `2` fifth, `3` top (the seventh, or the octave)
- Drums: `K` kick, `H` hat, `S` snare, `B` K+H, `Z` K+S, `X` H+S, `A` all three
- Instruments: 1 soft lead, 2 round bass, 3 pluck, 4 bell, 5 marimba, 8 square, 10 pad

## Code

| File | What it does |
|---|---|
| `js/engine.js` | synthesizer and song format; also shipped in the JavaScript export |
| `js/qb-runtime.js` | the same synthesizer in BASIC; **change both together**, and `qb64/sound.bm` |
| `js/codegen.js` | the code exports |
| `js/encoders.js` | WAV, FLAC, MIDI and ZIP writers, and the MP3/OGG wrapper |
| `js/midi.js` | reads MIDI files; **change it together with** `qb64/midi.bm` |
| `js/player.js`, `js/app.js` | playback and the editor |
| `qb64/chiptune-composer.bas` | the native version: the editor. It embeds `engine.js`, `qb-runtime.js` and `examples.js` when compiled |
| `qb64/song.bm`, `sound.bm`, `export.bm`, `ui.bm`, `history.bm` | its song format, synthesizer and audio files, code exports, widgets, and earlier versions and crash recovery |

Tests:

```
node test/run.js
QB64PE=~/git/QB64pe QBJS=~/git/qbjs node test/qb64.js
QB64PE=~/git/QB64pe node test/qb64-app.js
```

The second compiles the exported BASIC with the real compilers and checks that
QB64-PE's WAVs match the composer's. QBJS's compiler needs node 23 or later.
The third compiles the native version, compares its exports with the browser's,
and plays a script of clicks and keys through its editor.

## Third-party

`vendor/wasm-media-encoders.js` is
[wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) 0.7.0
(MIT), which contains LAME (LGPL) and libvorbis (BSD). It is only loaded for
MP3 and OGG exports.
