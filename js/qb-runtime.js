// The BASIC version of the synthesizer in engine.js, for the QB64-PE export.
// Everything is prefixed with "chip" so it can be pasted into any program.
// Keep the sounds in step with engine.js; test/qb64.js compares the two.
globalThis.ChipQBRuntime = String.raw`
' Renders a song (see chipSong$) to a 16-bit mono WAV.
Sub chipMakeWav (song As String, fileName As String)
    ReDim buf(0) As Single
    Dim bpm As Single, steps As Long, beat As Long, bars As Long, looped As Long, gain As Single
    Dim stepLen As Long, total As Long, bar As Long, st As Long, at As Long, d As Long, k As Long
    Dim chords As String, chord As String, root As Long, cp As Long, p As Long, nth As Long
    Dim bassInst As Long, bassVol As Single, bassPat As String
    Dim arpInst As Long, arpVol As Single, arpPat As String
    Dim drumVol As Single, drumPat As String, s As String, ch As String, q As Long
    Dim inst As Long, vol As Single, seed As Long, i As Long, peak As Single
    Const CHIPRATE = 22050

    bpm = Val(chipField$(song, "bpm", 1))
    s = chipField$(song, "grid", 1): p = 1
    steps = Val(chipWord$(s, p)): beat = Val(chipWord$(s, p))
    bars = Val(chipField$(song, "bars", 1))
    looped = Val(chipField$(song, "loop", 1))
    gain = Val(chipField$(song, "gain", 1))
    chords = chipField$(song, "chords", 1)
    s = chipField$(song, "bass", 1): p = 1
    bassInst = Val(chipWord$(s, p)): bassVol = Val(chipWord$(s, p)): bassPat = chipWord$(s, p)
    s = chipField$(song, "arp", 1): p = 1
    arpInst = Val(chipWord$(s, p)): arpVol = Val(chipWord$(s, p)): arpPat = chipWord$(s, p)
    s = chipField$(song, "drums", 1): p = 1
    drumVol = Val(chipWord$(s, p)): drumPat = chipWord$(s, p)

    stepLen = Int(60 / bpm / beat * CHIPRATE) ' samples per step
    total = bars * steps * stepLen
    If looped = 0 Then total = total + Int(1.7 * CHIPRATE) ' room for the last notes to ring
    ReDim buf(0 To total - 1) As Single
    seed = 327680

    cp = 1
    For bar = 0 To bars - 1
        chord = chipWord$(chords, cp)
        If chord = "" Then cp = 1: chord = chipWord$(chords, cp) ' a short list repeats
        root = chipSemi&(chord)
        For st = 0 To steps - 1
            at = (bar * steps + st) * stepLen
            If chord <> "x" Then
                ch = chipCell$(bassPat, bar, st, steps)
                If InStr("RTFO", ch) > 0 Then
                    k = 36 + root
                    If ch = "T" Then k = k + chipTone&(chord, 1)
                    If ch = "F" Then k = k + chipTone&(chord, 2)
                    If ch = "O" Then k = k + 12
                    d = chipHeld&(bassPat, bar, st, steps)
                    chipNote buf(), at, k, d * stepLen, bassVol, bassInst, looped, seed
                End If
                ch = chipCell$(arpPat, bar, st, steps)
                If InStr("0123", ch) > 0 Then
                    k = 60 + root + chipTone&(chord, Val(ch))
                    d = chipHeld&(arpPat, bar, st, steps)
                    chipNote buf(), at, k, d * stepLen, arpVol, arpInst, looped, seed
                End If
            End If
            ch = chipCell$(drumPat, bar, st, steps)
            If InStr("KBZA", ch) > 0 Then chipNote buf(), at, 0, stepLen, .32 * drumVol, 6, looped, seed
            If InStr("HBXA", ch) > 0 Then chipNote buf(), at, 0, stepLen, .05 * drumVol, 7, looped, seed
            If InStr("SXZA", ch) > 0 Then chipNote buf(), at, 0, stepLen, .16 * drumVol, 9, looped, seed
        Next
    Next

    nth = 1
    Do
        s = chipField$(song, "notes", nth)
        If s = "" Then Exit Do
        p = 1: at = 0
        inst = Val(chipWord$(s, p)): vol = Val(chipWord$(s, p))
        Do
            ch = chipWord$(s, p)
            If ch = "" Then Exit Do
            q = InStr(ch, ":")
            d = Val(Mid$(ch, q + 1))
            If Left$(ch, 1) <> "R" Then
                k = chipSemi&(ch) + 12 * (Val(Mid$(ch, q - 1, 1)) + 1)
                chipNote buf(), at * stepLen, k, d * stepLen, vol, inst, looped, seed
            End If
            at = at + d
        Loop
        nth = nth + 1
    Loop

    For i = 0 To total - 1
        If Abs(buf(i)) > peak Then peak = Abs(buf(i))
    Next
    If peak > 0 Then
        For i = 0 To total - 1: buf(i) = buf(i) * gain / peak: Next
    End If
    chipSaveWav buf(), fileName, CHIPRATE
End Sub

' What follows a keyword in a song ("bpm 132|bars 8|..."), "" if it isn't there.
Function chipField$ (song As String, keyword As String, nth As Long)
    Dim a As Long, b As Long, n As Long, s As String
    s = "|" + song
    For n = 1 To nth
        a = InStr(a + 1, s, "|" + keyword + " ")
        If a = 0 Then Exit Function
    Next
    a = a + Len(keyword) + 2
    b = InStr(a, s, "|")
    If b = 0 Then b = Len(s) + 1
    chipField$ = Mid$(s, a, b - a)
End Function

' The word at position p of a space-separated list, moving p past it.
Function chipWord$ (s As String, p As Long)
    Dim b As Long
    If p > Len(s) Then Exit Function
    b = InStr(p, s, " ")
    If b = 0 Then b = Len(s) + 1
    chipWord$ = Mid$(s, p, b - p)
    p = b + 1
End Function

' The letter of a pattern at a step; patterns repeat through the song.
Function chipCell$ (pat As String, bar As Long, st As Long, steps As Long)
    chipCell$ = "-"
    If Len(pat) > 0 Then chipCell$ = Mid$(pat, ((bar * steps + st) Mod Len(pat)) + 1, 1)
End Function

' Steps until the next letter in this bar that isn't "-".
Function chipHeld& (pat As String, bar As Long, st As Long, steps As Long)
    Dim d As Long
    d = 1
    Do While st + d < steps
        If chipCell$(pat, bar, st + d, steps) <> "-" Then Exit Do
        d = d + 1
    Loop
    chipHeld& = d
End Function

' Semitone of a note or chord name above C: "C" 0, "F#" 6, "Bb" 10.
Function chipSemi& (s As String)
    Dim k As Long
    k = InStr("C D EF G A B", Left$(s, 1)) - 1
    If Mid$(s, 2, 1) = "#" Then k = k + 1
    If Mid$(s, 2, 1) = "b" Then k = k - 1
    chipSemi& = (k + 12) Mod 12
End Function

' Chord tone in semitones above the root: 0 root, 1 third, 2 fifth, 3 top.
Function chipTone& (chord As String, tone As Long)
    Dim t As String, a As String
    t = Mid$(chord, 2)
    If Left$(t, 1) = "#" Or Left$(t, 1) = "b" Then t = Mid$(t, 2)
    Select Case t
        Case "m": a = "00030712"
        Case "7": a = "00040710"
        Case "m7": a = "00030710"
        Case "maj7": a = "00040711"
        Case "dim": a = "00030612"
        Case "aug": a = "00040812"
        Case "sus2": a = "00020712"
        Case "sus4": a = "00050712"
        Case Else: a = "00040712"
    End Select
    chipTone& = Val(Mid$(a, tone * 2 + 1, 2))
End Function

' One note added to buf, starting at sample st and held for dur samples
' (plucked sounds ring on regardless). k is a MIDI note number. In a loop,
' what rings past the end wraps round to the start.
' Instruments: 1 soft lead, 2 round bass, 3 pluck, 4 bell, 5 marimba,
' 6 kick, 7 hat, 8 square, 9 snare, 10 pad.
Sub chipNote (buf() As Single, st As Long, k As Long, dur As Long, vol As Single, inst As Long, looped As Long, seed As Long)
    Dim i As Long, n As Long, total As Long, t As Single, env As Single, v As Single
    Dim hz As Single, ph As Double, rel As Long, attack As Long, held As Long
    Dim nz As Single, prev As Single, h5 As Single, h7 As Single, at As Long
    Const CHIPRATE = 22050
    Const CHIPTAU = 6.283185307
    total = UBound(buf) + 1
    hz = 440 * 2 ^ ((k - 69) / 12)
    rel = Int(.08 * CHIPRATE)
    Select Case inst
        Case 1: held = -1: attack = 300
        Case 2: held = -1: attack = 200
        Case 3: n = Int(.5 * CHIPRATE): attack = 80
        Case 4: n = Int(1.6 * CHIPRATE): attack = 120
        Case 5: n = Int(.6 * CHIPRATE): attack = 60
        Case 6: n = Int(.16 * CHIPRATE): attack = 40
        Case 7: n = Int(.05 * CHIPRATE)
        Case 8: held = -1: attack = 60
        Case 9: n = Int(.2 * CHIPRATE): attack = 20
        Case 10: held = -1: attack = 2600: rel = Int(.3 * CHIPRATE)
    End Select
    If held Then n = dur + rel
    If hz * 5 < CHIPRATE / 2 Then h5 = 1 / 5
    If hz * 7 < CHIPRATE / 2 Then h7 = 1 / 7
    For i = 0 To n - 1
        t = i / CHIPRATE
        Select Case inst
            Case 1
                v = 0
                If t > .15 Then v = t - .15
                ph = ph + CHIPTAU * hz * (1 + .004 * Sin(t * 31) * v) / CHIPRATE
                v = Sin(ph) + .3 * Sin(2 * ph) + .12 * Sin(3 * ph)
                env = .6 + .4 * Exp(-t * 6)
            Case 2
                ph = ph + CHIPTAU * hz / CHIPRATE
                v = Sin(ph) - Sin(3 * ph) / 9 + Sin(5 * ph) / 25
                env = .5 + .5 * Exp(-t * 5)
            Case 3
                ph = ph + CHIPTAU * hz / CHIPRATE
                v = Sin(ph) + .25 * Sin(2 * ph) * Exp(-t * 12)
                env = Exp(-t * 7)
            Case 4
                ph = ph + CHIPTAU * hz / CHIPRATE
                v = Sin(ph) + .3 * Sin(2.76 * ph) * Exp(-t * 4) + .12 * Sin(5.4 * ph) * Exp(-t * 9)
                env = Exp(-t * 2.4)
            Case 5
                ph = ph + CHIPTAU * hz / CHIPRATE
                v = Sin(ph) + .35 * Sin(4 * ph) * Exp(-t * 30)
                env = Exp(-t * 7)
            Case 6
                ph = ph + CHIPTAU * (45 + 75 * Exp(-t * 30)) / CHIPRATE
                v = Sin(ph)
                env = Exp(-t * 18)
            Case 7
                nz = chipNoise!(seed) * 2 - 1
                v = nz - prev: prev = nz
                env = Exp(-t * 70)
            Case 8
                ph = ph + CHIPTAU * hz / CHIPRATE
                v = .7 * (Sin(ph) + Sin(3 * ph) / 3 + h5 * Sin(5 * ph) + h7 * Sin(7 * ph))
                env = .6 + .4 * Exp(-t * 9)
            Case 9
                nz = chipNoise!(seed) * 2 - 1
                ph = ph + CHIPTAU * (170 + 90 * Exp(-t * 40)) / CHIPRATE
                v = .8 * nz + .7 * Sin(ph) * Exp(-t * 12)
                env = Exp(-t * 22)
            Case 10
                ph = ph + CHIPTAU * hz / CHIPRATE
                v = .5 * (Sin(ph * .997) + Sin(ph * 1.003)) + .15 * Sin(2 * ph)
                env = 1
        End Select
        If i < attack Then env = env * i / attack
        If held And i > dur Then env = env * (1 - (i - dur) / rel)
        env = env * (1 - i / n) ' always fade to silence, no clicks
        at = st + i
        If at >= total Then
            If looped = 0 Then Exit For
            at = at Mod total
        End If
        buf(at) = buf(at) + v * env * vol
    Next
End Sub

' Random number from 0 to 1. Not Rnd, so that a tune comes out the same every
' time and your game's own random numbers aren't disturbed.
Function chipNoise! (seed As Long)
    Dim x As _Integer64
    x = seed
    x = (x * 16598013 + 12820163) Mod 16777216
    seed = x
    chipNoise! = x / 16777216
End Function

' 16-bit mono WAV.
Sub chipSaveWav (buf() As Single, fileName As String, rate As Long)
    Dim i As Long, v As Long, d As String, h As String, two As String, ff As Long
    d = Space$((UBound(buf) + 1) * 2)
    For i = 0 To UBound(buf)
        v = buf(i) * 32767
        If v > 32767 Then v = 32767
        If v < -32768 Then v = -32768
        two = MKI$(v)
        Mid$(d, i * 2 + 1, 2) = two
    Next
    h = "RIFF" + MKL$(36 + Len(d)) + "WAVE"
    h = h + "fmt " + MKL$(16) + MKI$(1) + MKI$(1) + MKL$(rate) + MKL$(rate * 2) + MKI$(2) + MKI$(16)
    h = h + "data" + MKL$(Len(d))
    ff = FreeFile
    Open fileName For Binary As #ff
    Put #ff, , h
    Put #ff, , d
    Close #ff
End Sub
`.trimStart();
