' Chiptune Composer for QB64-PE (4.8 or later).
' A native version of the browser composer in the folder above. It reads and
' writes the same songs.chip files, and its example songs and code exports use
' the browser version's own sources, which are embedded when this is compiled.

Option _Explicit
$Resize:On
$ScreenHide
$Embed:'./../js/engine.js','engine'
$Embed:'./../js/qb-runtime.js','runtime'
$Embed:'./../js/examples.js','examples'

Const RATE22 = 22050
Const MAXTRACK = 63 ' melodies are 0 to MAXTRACK; these come after them:
Const BASSPART = 100, ARPPART = 101, DRUMPART = 102

Const MAXKEPT = 500 ' earlier versions on disk

Const KEYSW = 58, TOPKEY = 96, LOWKEY = 24, ROWH = 15, PROWH = 17 ' highest and lowest note, row heights
Const SIDEW = 190, PAD = 16, RULERH = 21, CHORDH = 40, PATSH = 233, BARH = 10

Const BGCOLOR = &HFF1D1714~&, PANELCOLOR = &HFF2B221D~&, RAISECOLOR = &HFF3B2F28~&, LINECOLOR = &HFF54443A~&
Const INKCOLOR = &HFFF7ECDF~&, SOFTCOLOR = &HFFC5B3A3~&
Const RED = &HFFE8533A~&, ORANGE = &HFFF08C2E~&, YELLOW = &HFFF3C13A~&, GREEN = &HFF6FBF73~&, BLUE = &HFF4C9BE0~&

$If WIN Then
$Else
    Declare Library
        Function getpid& ()
        Function getpgid& (ByVal pid As Long)
    End Declare
$End If

Type NoteT
    As Long trk, s, d, k, sel ' melody, start and length in steps, MIDI note, selected
End Type
Type EventT
    As Long s, d, k, inst, part
    vol As Double
End Type
Type MadeT ' a note kept in pool()
    As Long k, inst, d, rate, ofs, n
End Type

Type MidiNoteT ' for midi.bm: ticks, key, velocity, group, then steps and the next note of its melody
    As _Integer64 t, e
    As Long k, v, g, s, d, after
End Type
Type MidiGroupT ' the notes of one channel in one track
    As _Integer64 t
    As Long trk, ch, sum, n
End Type
Type MidiSetT
    As _Integer64 t
    As Long ch, kind, v
End Type

' the song being worked on
Dim Shared As String sTitle, sFile, sChord(0 To 127), pPat(0 To 2)
Dim Shared As Double sBpm, sGain, pVol(0 To 2), tVol(0 To MAXTRACK)
Dim Shared As Long sSteps, sBeat, sBars, sLoops, pInst(0 To 2), tInst(0 To MAXTRACK), nTracks, nCount, evCount
ReDim Shared nt(0 To 255) As NoteT, ev(0 To 1023) As EventT

' the project
ReDim Shared songText(0 To 15) As String, songName(0 To 15) As String
Dim Shared As Long nSongs, cur, track, solo, startStep, lastLen, muted(0 To DRUMPART)
Dim Shared As String saved, storeFolder, savePath
Dim Shared histText(0 To 1, 0 To 299) As String, histCur(0 To 1, 0 To 299) As Long, histN(0 To 1) As Long

' earlier versions of the project, and whether the last run crashed (history.bm)
ReDim Shared verFile(0 To 63) As String, verLabel(0 To 63) As String
Dim Shared As Long nVer, verSel, verListTop, verTop, crashed, ownMark, starting
Dim Shared As String verShown, nextWhat

' sound
ReDim Shared mix(0) As Single, pool(0 To 99999) As Single, made(0 To 255) As MadeT, pcm(0) As Integer
ReDim Shared bytes(0 To 99999) As _Unsigned _Byte
Dim Shared As Long mixLen, poolUsed, madeCount, byteN, bitN, bitAcc, tune, tuneLoops, refreshIn, previewAt, previews(0 To 7)
Dim Shared As Double tuneStep, tuneLen
Dim Shared noiseSeed As _Integer64

' exports
ReDim Shared picked(0) As Long, songBase(0) As String, wrapped(0) As String
Dim Shared As String exFolder, exWeb, exCode
Dim Shared As Long exKind, exFormat, exRate, exStale, exTop, exListTop, errNo

' input and widgets
Dim Shared As Long mx, my, mDown, rDown, mPress, mRelease, rPress, nKeys, keyQ(0 To 255), keyShift, keyMod
Dim Shared As Double wheelX, wheelY
Dim Shared As Long uiOn, clipL, clipR, dirty, blink, toastLeft, edAt, edFrom, edTop, edLeft, rows, rowWidth
Dim Shared As String active, focus, focusNext, focusWant, edText, toastText, cursorNow, cursorWant, scriptFile
Dim Shared As String popId, popItems, popDone, modal, textError
Dim Shared As Long popSel, popPick, popX, popY, popW, popH, popFont, popOpen, chordBar
ReDim Shared rowStart(0 To 99) As Long, rowEnd(0 To 99) As Long
Dim Shared As Long fSmall, fBody, fBold, fTitle, fMono

' the timeline
Dim Shared As Long scrW, scrH, cellW, scrollX, scrollY, stripX, songsTop, tool ' tool: 0 draw, 1 scroll, 2 select
Dim Shared As Long tlX, tlY, tlW, rollY, rollH, patY
Dim Shared As Long wasCount, dragNote, dragGrab, dragAt, dragKey, dragStart, dragLen, dragMoved, dragSized, dragLast, dragLastKey, brushRow, brushOn, panX, panY
Dim Shared As String dragMode
ReDim Shared was(0 To 255) As NoteT

' copied notes, and the step where they would be pasted
ReDim Shared clipNote(0) As NoteT
Dim Shared As Long clipN, clipBeat, pasteAt, placedAt, boxAdd

Dim As String cmd, e
Dim As Long i, canvas, old, w, h

On Error GoTo trap
ChDir _StartDir$
solo = -1: lastLen = 2: cellW = 24: exFolder = "sfx": exStale = -1
cmd = Command$(1)
If cmd = "--export" Then
    i = Val(Command$(4)): If i <> 44100 Then i = RATE22
    exportAll Command$(2), Command$(3), i
End If
If cmd = "--script" Then scriptFile = Command$(2): Open scriptFile For Input As #9

scrW = 1320: scrH = 860
If scriptFile = "" Then
    scrW = _Max(980, _Min(1500, _DesktopWidth - 80)): scrH = _Max(640, _Min(960, _DesktopHeight - 130))
End If
canvas = _NewImage(scrW, scrH, 32)
Screen canvas
_Title "Chiptune Composer"
_ScreenShow
_AcceptFileDrop On
loadFonts
openStore

Do
    If _Exit Then finishEdit: quit
    readInput
    If _Resize Then
        w = _Max(980, _ResizeWidth): h = _Max(640, _ResizeHeight)
        If w <> scrW Or h <> scrH Then
            old = canvas
            canvas = _NewImage(w, h, 32)
            Screen canvas
            _FreeImage old
            scrW = w: scrH = h
        End If
        dirty = -1
    End If
    If _TotalDroppedFiles Then
        cmd = _DroppedFile$(1)
        _FinishDrop
        If modal = "" Then openFile cmd
    End If
    If refreshIn Then
        refreshIn = refreshIn - 1
        If refreshIn = 0 And tune > 0 Then startPlay playStep#
    End If
    If tune > 0 Then
        If _SndPlaying(tune) = 0 Then stopPlay
        If active = "" Then followPlay
        dirty = -1
    End If
    If toastLeft Then toastLeft = toastLeft - 1: If toastLeft = 0 Then dirty = -1
    If Len(focus) Then
        blink = (blink + 1) Mod 60
        If blink = 0 Or blink = 30 Then dirty = -1
    End If
    If dirty Then
        dirty = 0
        frame
        _Display
        If starting Then started
    End If
    _Limit 60
Loop

trap:
errNo = Err
Resume Next

'--- starting

Sub loadFonts
    _PrintMode _KeepBackground
    fSmall = firstFont&(0, 15): fBody = firstFont&(0, 18): fBold = firstFont&(1, 18): fTitle = firstFont&(1, 25): fMono = firstFont&(2, 15)
End Sub

Function firstFont& (kind As Long, size As Long) ' 0 normal, 1 bold, 2 fixed width
    Dim names As String, i As Long, f As Long, p As String, face As Long
    Select Case kind
        Case 0: names = "/System/Library/Fonts/Avenir Next.ttc|C:/Windows/Fonts/segoeui.ttf|/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf|/usr/share/fonts/TTF/DejaVuSans.ttf|/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf": face = 7
        Case 1: names = "/System/Library/Fonts/Avenir Next.ttc|C:/Windows/Fonts/segoeuib.ttf|/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf|/usr/share/fonts/TTF/DejaVuSans-Bold.ttf|/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf": face = 2
        Case 2: names = "/System/Library/Fonts/Menlo.ttc|C:/Windows/Fonts/consola.ttf|/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf|/usr/share/fonts/TTF/DejaVuSansMono.ttf|/usr/share/fonts/dejavu-sans-mono-fonts/DejaVuSansMono.ttf"
    End Select
    firstFont& = 16 ' the built-in one
    Do
        p = itemOf$(names, i)
        If p = "" Then Exit Do
        If _FileExists(p) Then
            If Right$(p, 4) <> ".ttc" Then face = 0
            f = _LoadFont(p, size, , face)
            If f > 0 Then firstFont& = f: Exit Function
        End If
        i = i + 1
    Loop
End Function

Sub openStore ' the songs as they were left, or the examples
    Dim t As String, e As String, i As Long, failed As Long, other As Long, head As String
    starting = -1
    If Len(scriptFile) Then storeFolder = Command$(3) Else storeFolder = _Dir$("data") + "chiptune-composer"
    If Len(storeFolder) Then
        If _DirExists(storeFolder) = 0 Then MkDir storeFolder
        storeFolder = storeFolder + "/"
        listVersions
        failed = checkMark&
        If _FileExists(storeFolder + "song.txt") Then cur = Val(readAll$(storeFolder + "song.txt"))
        If _FileExists(storeFolder + "autosave.chip") Then t = readAll$(storeFolder + "autosave.chip")
        If Len(t) Then
            If failed = 0 Then e = addProject$(t) Else e = "it crashes"
            If Len(e) Then
                i = writeAll&(storeFolder + "unreadable.chip", t) ' never lose work
                other = -1
                For i = nVer - 1 - failed To 0 Step -1 ' the newest version that can be used
                    readVersion i, head, t
                    If Len(addProject$(t)) = 0 Then cur = Val(itemOf$(head, 1)): Exit For
                Next
            End If
        End If
    End If
    If nSongs = 0 Then e = addProject$(between$(_Embedded$("examples"), "ChipExamples = `", "`"))
    If cur < 0 Or cur >= nSongs Then cur = 0
    saved = projectText$
    t = ""
    If nVer Then readVersion nVer - 1, head, t
    If t <> saved Then keepVersion "As it was when opened"
    choose cur
    If other Then store
    If crashed Then openHistory
End Sub

'--- the project

Sub store
    Dim ok As Long
    If storeFolder = "" Then Exit Sub
    ok = writeAll&(storeFolder + "autosave.chip", saved) And writeAll&(storeFolder + "song.txt", num$(cur))
    If ok = 0 Then toast "Your work can't be kept in " + storeFolder + ". Use Save."
End Sub

Sub remember (which As Long) ' 0 undo, 1 redo
    Dim i As Long
    If histN(which) = 300 Then
        For i = 1 To 299: Swap histText(which, i - 1), histText(which, i): histCur(which, i - 1) = histCur(which, i): Next
        histN(which) = 299
    End If
    histText(which, histN(which)) = saved: histCur(which, histN(which)) = cur
    histN(which) = histN(which) + 1
End Sub

' Every change to the song ends here: undo, sound and autosave. The autosave is
' last, so that it isn't replaced by a song that crashes the program.
Sub commit
    Dim t As String, what As String, changed As Long
    what = nextWhat: nextWhat = ""
    If what = "" Then what = sTitle + ": " + changes$(songText(cur), formatSong$)
    songText(cur) = formatSong$: songName(cur) = sTitle
    t = projectText$
    If t <> saved Then
        remember 0
        histN(1) = 0
        saved = t
        keepVersion what
        changed = -1
    End If
    refresh
    If changed Then store
End Sub

Sub refresh
    track = _Max(0, _Min(track, nTracks - 1))
    If startStep >= sBars * sSteps Then startStep = 0
    buildEvents
    If tune > 0 Then refreshIn = 5
    dirty = -1
End Sub

Sub travel (from As Long) ' 0 undo, 1 redo
    Dim at As Long, e As String, k As Long
    If histN(from) = 0 Then Exit Sub
    remember 1 - from
    k = histN(from) - 1: histN(from) = k
    at = histCur(from, k): saved = histText(from, k)
    nSongs = 0
    e = addProject$(saved)
    If from Then keepVersion "Redo" Else keepVersion "Undo"
    at = _Min(at, nSongs - 1)
    If at <> cur Then
        choose at
    Else
        loadSong cur
        refresh
    End If
    store
End Sub

Sub choose (i As Long) ' shows a song
    Dim p As Long
    stopPlay
    cur = i: track = 0: startStep = 0: pasteAt = 0: solo = -1
    For p = 0 To DRUMPART: muted(p) = 0: Next
    loadSong cur
    refresh
    scrollToNotes
End Sub

Sub addSong (text As String)
    Dim e As String
    e = parseSong$(text)
    insertSong cur + 1, formatSong$, sTitle
    choose cur + 1
    nextWhat = "Added " + sTitle
    commit
End Sub

Function freeFileName$ ' musicN not used yet
    Dim n As Long, i As Long, used As Long
    Do
        used = 0
        For i = 0 To nSongs - 1
            If InStr(songText(i), Chr$(10) + "file music" + num$(n) + Chr$(10)) Then used = -1
        Next
        If used = 0 Then Exit Do
        n = n + 1
    Loop
    freeFileName$ = "music" + num$(n)
End Function

Sub openFile (path As String)
    Dim e As String, had As Long, name1 As String, n As Long, t As String, about As String
    If _FileExists(path) = 0 Then Exit Sub
    name1 = Mid$(path, _Max(_InStrRev(path, "/"), _InStrRev(path, "\")) + 1)
    had = nSongs
    t = songsIn$(path, about, e)
    If e = "" Then e = addProject$(t)
    If Len(e) Then
        loadSong cur
        toast "Can't open " + name1 + ": " + e
        Exit Sub
    End If
    n = nSongs - had
    choose had
    nextWhat = "Opened " + replaced$(name1, "|", " ")
    commit
    If Len(about) Then toast "Added " + name1 + ": " + about: Exit Sub
    If n = 1 Then toast "Added 1 song from " + name1 Else toast "Added " + num$(n) + " songs from " + name1
End Sub

Sub askOpen
    Dim p As String
    p = _OpenFileDialog$("Open songs", "", "*.chip|*.txt|*.mid|*.midi", "Songs and MIDI files")
    afterDialog
    If Len(p) Then openFile p
End Sub

Sub askSave (again As Long) ' again: to the same file as before
    Dim p As String
    p = savePath
    If again = 0 Or p = "" Then
        If p = "" Then p = "songs.chip"
        p = _SaveFileDialog$("Save every song", p, "*.chip", "Songs")
        afterDialog
        If p = "" Then Exit Sub
        If InStr(Mid$(p, _Max(_InStrRev(p, "/"), _InStrRev(p, "\")) + 1), ".") = 0 Then p = p + ".chip"
    End If
    If writeAll&(p, saved) Then
        savePath = p
        toast "Saved every song to " + p
    Else
        toast "Can't write " + p
    End If
End Sub

Sub afterDialog ' the mouse button was let go somewhere else
    Do While _MouseInput: Loop
    _KeyClear
    mDown = 0: rDown = 0: active = "": dirty = -1
End Sub

'--- one frame: draws everything and handles the mouse and keyboard

Sub frame
    Dim i As Long, k As Long
    Color INKCOLOR, 0
    _PrintMode _KeepBackground
    Cls , BGCOLOR
    cursorWant = "default"
    clipL = 0: clipR = scrW
    uiOn = popId = "" And modal = ""
    tlX = SIDEW + PAD: tlY = 80 + 192: tlW = scrW - tlX - PAD
    patY = scrH - 12 - PATSH: rollY = tlY + RULERH + CHORDH: rollH = patY - BARH - rollY
    limitScroll

    drawTimeline
    drawTracks
    fillRect scrW - PAD, 71, PAD, scrH, BGCOLOR
    fillRect SIDEW, 71, PAD - 2, scrH, BGCOLOR
    drawSide
    drawHeader
    drawSettings
    drawTools
    If uiOn Then timelineInput

    If Len(modal) Then
        fillRect 0, 0, scrW, scrH, _RGBA32(0, 0, 0, 150)
        uiOn = popId = ""
        Select Case modal
            Case "chord": chordDialog
            Case "text": textDialog
            Case "export": exportDialog
            Case "history": historyDialog
        End Select
    End If
    showPopup
    If toastLeft Then
        i = textWidth&(toastText, fBody) + 40
        roundRect (scrW - i) \ 2, scrH - 66, i, 40, 8, INKCOLOR
        textAt (scrW - i) \ 2 + 20, scrH - 46, toastText, fBody, BGCOLOR
    End If

    If modal = "" And popId = "" Then
        For i = 0 To nKeys - 1
            k = keyQ(i)
            If keyMod Then
                If k > 0 And k < 27 Then k = k + 96
                If k = 115 Then finishEdit: askSave -1: Exit For
                If k = 111 Then finishEdit: askOpen: Exit For
                If focus = "" Then
                    If (k = 122 Or k = 90) And keyShift = 0 Then travel 0
                    If (k = 122 Or k = 90) And keyShift Then travel 1
                    If k = 121 Then travel 1
                    If active = "" Then
                        If k = 97 Or k = 65 Then selectAll
                        If k = 99 Or k = 67 Then copyNotes 0
                        If k = 120 Or k = 88 Then copyNotes -1
                        If k = 118 Or k = 86 Then pasteNotes
                    End If
                End If
            ElseIf k = 32 And focus = "" Then
                togglePlay
            ElseIf (k = 8 Or k = 21248) And focus = "" And active = "" Then
                removeSelected
            ElseIf k = 27 And active = "" Then
                deselect
            End If
        Next
    End If
    If Len(focusNext) Then ' Tab
        Select Case focusNext
            Case "title": focusWant = "file"
            Case "file": focusWant = "bpm"
            Case "bpm": focusWant = "bars"
            Case "bars": focusWant = "gain"
            Case "gain": focusWant = "title"
            Case "folder": focusWant = "web"
            Case "web": focusWant = "folder"
        End Select
        focusNext = "": dirty = -1
    End If
    If mRelease Then active = "": dirty = -1
    setCursor cursorWant
End Sub

Sub finishEdit ' as if clicked elsewhere
    Dim was As Long
    If focus = "" Then Exit Sub
    was = mPress
    mPress = -1: mx = -1
    nKeys = 0
    drawSettings
    mPress = was
End Sub

Sub togglePlay
    If tune > 0 Then stopPlay Else startPlay startStep
End Sub

Function clock$ (t As Double)
    clock$ = num$(Int(t / 60)) + ":" + Right$("0" + num$(Int(t) Mod 60), 2)
End Function

Sub drawHeader
    Dim t As Double, w As Long, look As Long, cap As String, seconds As Double
    fillRect 0, 0, scrW, 56, BGCOLOR
    fillRect 0, 56, scrW, 3, RED
    fillRect 0, 59, scrW, 3, ORANGE
    fillRect 0, 62, scrW, 3, YELLOW
    fillRect 0, 65, scrW, 3, GREEN
    fillRect 0, 68, scrW, 3, BLUE
    textAt 16, 29, "Chiptune Composer", fTitle, INKCOLOR
    w = textWidth&("Chiptune Composer", fTitle) + 40
    cap = "Play": If tune > 0 Then cap = "Stop"
    If button&("play", w, 10, 86, 36, cap, 0, fBold) Then togglePlay
    seconds = stepSamples&(RATE22) / RATE22
    If tune > 0 Then t = _Min(_SndGetPos(tune), tuneLen) Else t = startStep * seconds
    textAt w + 98, 29, clock$(t) + " / " + clock$(sBars * sSteps * seconds), fBody, SOFTCOLOR
    look = 0: If histN(0) = 0 Then look = 4
    If button&("undo", w + 206, 10, 68, 36, "Undo", look, fBody) Then travel 0
    look = 0: If histN(1) = 0 Then look = 4
    If button&("redo", w + 280, 10, 68, 36, "Redo", look, fBody) Then travel 1
    If button&("history", scrW - 334, 10, 74, 36, "History", 0, fBody) Then crashed = 0: openHistory
    If button&("open", scrW - 254, 10, 72, 36, "Open", 0, fBody) Then askOpen
    If button&("save", scrW - 176, 10, 68, 36, "Save", 0, fBody) Then askSave 0
    If button&("export", scrW - 102, 10, 86, 36, "Export", 1, fBold) Then openExport
End Sub

Sub drawSide
    Dim i As Long, y As Long, h As Long, look As Long, t As String
    fillRect 0, 71, SIDEW, scrH - 71, PANELCOLOR
    h = scrH - 71 - 64
    If hot&(0, 71, SIDEW, h) Then songsTop = songsTop + wheelY * 40
    songsTop = _Max(0, _Min(songsTop, nSongs * 38 + 16 - h))
    For i = 0 To nSongs - 1
        y = 83 + i * 38 - songsTop
        If y > 40 And y < scrH - 60 Then
            look = 3: If i = cur Then look = 2
            If i = cur Then roundRect 10, y, SIDEW - 20, 34, 6, INKCOLOR
            If look = 2 Then
                textAt 22, y + 17, fitted$(songName(i), SIDEW - 44, fBold), fBold, BGCOLOR
            ElseIf button&("song" + num$(i), 10, y, SIDEW - 20, 34, songName(i), 3, fBody) And my < scrH - 58 Then
                choose i
                store
            End If
        End If
    Next
    fillRect 0, scrH - 56, SIDEW, 56, PANELCOLOR
    If button&("new", 5, scrH - 46, 44, 34, "New", 0, fSmall) Then
        t = "bpm 120|chords C Am F G|bass 2 .3 R---F---|arp 3 .11 0-1-2-1-|drums 1 K-H-K-H-|notes 1 .26"
        addSong "title New song|file " + freeFileName$ + "|" + t
    End If
    If button&("copy", 53, scrH - 46, 74, 34, "Duplicate", 0, fSmall) Then
        t = freeFileName$
        sTitle = sTitle + " copy": sFile = t
        addSong formatSong$
    End If
    look = 0: If nSongs < 2 Then look = 4
    If button&("remove", 131, scrH - 46, 54, 34, "Delete", look, fSmall) Then
        t = sTitle
        For i = cur To nSongs - 2: songText(i) = songText(i + 1): songName(i) = songName(i + 1): Next
        nSongs = nSongs - 1
        remember 0
        histN(1) = 0
        saved = projectText$
        cur = _Max(0, cur - 1)
        keepVersion "Deleted " + t
        choose cur
        store
        toast "Deleted " + Chr$(34) + t + Chr$(34) + ". Undo brings it back."
    End If
End Sub

Function gridSteps& (i As Long)
    gridSteps& = Val(Mid$("0816061212", i * 2 + 1, 2))
End Function
Function gridBeat& (i As Long)
    gridBeat& = Val(Mid$("24243", i + 1, 1))
End Function

Sub drawSettings
    Dim x As Long, y As Long, t As String, v As Double, i As Long, items As String, sel As Long, n As Long
    x = tlX: y = 98
    fillRect tlX, 71, tlW, 65, BGCOLOR
    textAt x, 88, "Title", fSmall, SOFTCOLOR
    t = sTitle
    If textBox&("title", x, y, 150, 34, t) Then
        i = 1: sTitle = "": t = replaced$(t, "|", " ")
        Do
            items = nextWord$(t, i)
            If items = "" Then Exit Do
            If Len(sTitle) Then sTitle = sTitle + " "
            sTitle = sTitle + items
        Loop
        If sTitle = "" Then sTitle = "Untitled"
        commit
    End If
    x = x + 160
    textAt x, 88, "File name", fSmall, SOFTCOLOR
    t = sFile
    If textBox&("file", x, y, 150, 34, t) Then
        t = _Trim$(t)
        For i = 0 To 3
            items = itemOf$(".wav|.mp3|.ogg|.flac", i)
            If LCase$(Right$(t, Len(items))) = items Then t = Left$(t, Len(t) - Len(items)): Exit For
        Next
        sFile = wordChars$(t)
        commit
    End If
    x = x + 160
    textAt x, 88, "Tempo", fSmall, SOFTCOLOR
    t = short$(sBpm)
    If textBox&("bpm", x, y, 76, 34, t) Then If typed&(t, 20, 400, v) Then sBpm = Int(v * 1000 + .5) / 1000: commit
    x = x + 86
    textAt x, 88, "Bars", fSmall, SOFTCOLOR
    t = num$(sBars)
    If textBox&("bars", x, y, 66, 34, t) Then
        If typed&(t, 1, 128, v) Then
            n = sBars: sBars = Int(v + .5)
            For i = n To sBars - 1: sChord(i) = sChord(i Mod n): Next
            trimNotes
            commit
        End If
    End If
    x = x + 76
    textAt x, 88, "Grid", fSmall, SOFTCOLOR
    items = "4/4, eighths|4/4, sixteenths|3/4, eighths|3/4, sixteenths|4/4, triplets"
    sel = 5
    For i = 0 To 4
        If gridSteps&(i) = sSteps And gridBeat&(i) = sBeat Then sel = i
    Next
    If sel = 5 Then items = items + "|" + num$(sSteps) + " steps, " + num$(sBeat) + " a beat"
    i = dropDown&("grid", x, y, 160, 34, items, sel, fBody)
    If i >= 0 And i <= 4 And i <> sel Then
        If tune > 0 Then tuneStep = tuneStep * sBeat / gridBeat&(i) ' keeps its place
        regrid gridSteps&(i), gridBeat&(i)
        startStep = 0: pasteAt = 0
        commit
    End If
    x = x + 170
    textAt x, 88, "Loudness %", fSmall, SOFTCOLOR
    t = short$(sGain * 100)
    If textBox&("gain", x, y, 76, 34, t) Then If typed&(t, 1, 100, v) Then sGain = v / 100: commit
    x = x + 92
    If checkBox&("loop", x, y + 5, 78, "Loops", sLoops) Then sLoops = Not sLoops: commit
    x = x + 88
    If button&("astext", x, y, 104, 34, "Edit as text", 0, fBody) Then
        startEdit "area", formatSong$
        edAt = 0: textError = "": modal = "text"
    End If
End Sub

Function typed& (t As String, lo As Double, hi As Double, v As Double) ' a number, kept between limits
    Dim w As String
    w = replaced$(_Trim$(t), ",", ".")
    If isNum&(w) = 0 Then Exit Function
    v = Val(w)
    If v < lo Then v = lo
    If v > hi Then v = hi
    typed& = -1
End Function

'--- tracks

Function partColor~& (part As Long)
    Select Case part
        Case BASSPART: partColor~& = BLUE
        Case ARPPART: partColor~& = GREEN
        Case DRUMPART: partColor~& = SOFTCOLOR
        Case Else
            Select Case part Mod 6
                Case 0: partColor~& = ORANGE
                Case 1: partColor~& = YELLOW
                Case 2: partColor~& = RED
                Case 3: partColor~& = &HFFE58FB0~&
                Case 4: partColor~& = &HFFB9D66B~&
                Case 5: partColor~& = &HFFD9A07A~&
            End Select
    End Select
End Function

Sub drawTracks ' one row that scrolls sideways when it doesn't fit
    Dim x As Long, i As Long, total As Long, y As Long
    y = 142
    total = nTracks * 230 + 98 + 274 + 274 + 254
    clipL = tlX: clipR = tlX + tlW
    If hot&(tlX, y, tlW, 84) Then stripX = stripX + (wheelX + wheelY) * 40
    If hot&(tlX, y + 77, tlW, 9) And mPress And total > tlW Then active = "strip"
    If active = "strip" Then stripX = (mx - tlX) / tlW * total - tlW / 2
    stripX = _Max(0, _Min(stripX, total - tlW))
    x = tlX - stripX
    For i = 0 To nTracks - 1
        If trackCard&(i, "Melody " + num$(i + 1), x, y, 222) Then Exit For ' it was deleted
        x = x + 230
    Next
    If button&("addtrack", x, y + 18, 90, 36, "+ Melody", 0, fSmall) Then
        If nTracks > MAXTRACK Then
            toast "At most" + Str$(MAXTRACK + 1) + " melodies fit in a song"
        Else
            deselect
            tInst(nTracks) = 1: tVol(nTracks) = .2
            nTracks = nTracks + 1: track = nTracks - 1
            commit
        End If
    End If
    x = x + 98
    i = trackCard&(BASSPART, "Bass", x, y, 266)
    i = trackCard&(ARPPART, "Arpeggio", x + 274, y, 266)
    i = trackCard&(DRUMPART, "Drums", x + 548, y, 254)
    If total > tlW Then
        roundRect tlX, y + 79, tlW, 5, 2, PANELCOLOR
        roundRect tlX + tlW * stripX / total, y + 79, tlW * tlW / total, 5, 2, LINECOLOR
    End If
    clipL = 0: clipR = scrW
End Sub

Function trackCard& (part As Long, cap As String, x As Long, y As Long, w As Long) ' true if deleted
    Dim id As String, i As Long, look As Long, items As String, sel As Long, vol As Double, inst As Long, hi As Double, bars As Long, p As Long, bx As Long
    If x > tlX + tlW Or x + w < tlX Then Exit Function
    id = "part" + num$(part): p = part - BASSPART
    If part = track Then roundRect x - 2, y - 2, w + 4, 80, 8, ORANGE
    roundRect x, y, w, 76, 6, PANELCOLOR
    fillRect x, y + 4, 6, 68, partColor~&(part)
    If p < 0 Then
        vol = tVol(part): inst = tInst(part)
        If hot&(x, y, 94, 38) Then
            cursorWant = "link"
            If mPress And track <> part Then deselect: track = part: dirty = -1
        End If
    Else
        vol = pVol(p): inst = pInst(p)
    End If
    textAt x + 14, y + 22, cap, fBold, INKCOLOR

    If part <> DRUMPART Then
        For i = 0 To 6
            If i Then items = items + "|"
            items = items + instName$(pitched&(i))
            If pitched&(i) = inst Then sel = i
        Next
        i = dropDown&(id + "inst", x + 98, y + 7, w - 106, 28, items, sel, fSmall)
        If i >= 0 Then
            If p < 0 Then tInst(part) = pitched&(i) Else pInst(p) = pitched&(i)
            commit
            If tune = 0 Then preview 60, pitched&(i), .3
        End If
    End If
    hi = .6: If part = DRUMPART Then hi = 2
    If slider&(id + "vol", x + 20, y + 55, 58, hi, vol) Then
        If p < 0 Then tVol(part) = vol Else pVol(p) = vol
        commit
    End If
    bx = x + 98: If part = DRUMPART Then bx = x + 88
    look = 0: If muted(part) Then look = 2
    If button&(id + "mute", bx, y + 42, 44, 27, "Mute", look, fSmall) Then muted(part) = Not muted(part): refresh
    look = 0: If solo = part Then look = 2
    If button&(id + "solo", bx + 48, y + 42, 42, 27, "Solo", look, fSmall) Then
        If solo = part Then solo = -1 Else solo = part
        refresh
    End If
    If p < 0 Then
        If button&(id + "x", bx + 94, y + 42, 26, 27, "X", 0, fSmall) Then
            deselect
            For i = nCount - 1 To 0 Step -1
                If nt(i).trk = part Then removeNote i Else If nt(i).trk > part Then nt(i).trk = nt(i).trk - 1
            Next
            For i = part To nTracks - 2: tInst(i) = tInst(i + 1): tVol(i) = tVol(i + 1): Next
            nTracks = nTracks - 1
            For i = 0 To DRUMPART: muted(i) = 0: Next
            solo = -1
            commit
            trackCard& = -1
        End If
        Exit Function
    End If
    items = "1 bar|2 bars|4 bars|8 bars": bars = Len(pPat(p)) \ sSteps: sel = 4
    For i = 0 To 3
        If 2 ^ i = bars Then sel = i
    Next
    If sel = 4 Then items = items + "|" + num$(bars) + " bars"
    i = dropDown&(id + "len", bx + 94, y + 42, x + w - bx - 100, 27, items, sel, fSmall)
    If i >= 0 And i < 4 And i <> sel Then
        bars = 2 ^ i
        pPat(p) = Left$(repeated$(pPat(p), 8) + String$(bars * sSteps, "-"), bars * sSteps)
        commit
    End If
End Function

Sub transpose (by As Long)
    Dim i As Long, found As Long, all As Long
    all = selCount& = 0
    For i = 0 To nCount - 1
        If nt(i).trk = track And (all Or nt(i).sel) Then
            found = -1
            If nt(i).k + by > TOPKEY Or nt(i).k + by < LOWKEY Then toast "That would go off the keyboard": Exit Sub
        End If
    Next
    If found = 0 Then Exit Sub
    For i = 0 To nCount - 1
        If nt(i).trk = track And (all Or nt(i).sel) Then nt(i).k = nt(i).k + by
    Next
    commit
End Sub

'--- selected notes: only the current melody has any

Function selCount&
    Dim i As Long, n As Long
    For i = 0 To nCount - 1
        If nt(i).sel Then n = n + 1
    Next
    selCount& = n
End Function

Sub deselect
    Dim i As Long
    For i = 0 To nCount - 1: nt(i).sel = 0: Next
    dirty = -1
End Sub

Sub selectAll
    Dim i As Long
    For i = 0 To nCount - 1: nt(i).sel = nt(i).trk = track: Next
    dirty = -1
End Sub

Sub removeSelected
    Dim i As Long
    If selCount& = 0 Then Exit Sub
    For i = nCount - 1 To 0 Step -1
        If nt(i).sel Then removeNote i
    Next
    commit
End Sub

Function wholeBars& (n As Long)
    wholeBars& = ((n + sSteps - 1) \ sSteps) * sSteps ' * goes before \
End Function

Sub copyNotes (cut As Long)
    Dim i As Long, from As Long
    If selCount& = 0 Then Exit Sub
    ReDim clipNote(0 To nCount) As NoteT
    clipN = 0: clipBeat = sBeat
    For i = 0 To nCount - 1
        If nt(i).sel Then clipNote(clipN) = nt(i): clipN = clipN + 1
    Next
    from = clipNote(0).s
    For i = 0 To clipN - 1: clipNote(i).s = clipNote(i).s - from: Next
    pasteAt = from ' and after a copy, the same place in a later bar
    If cut Then removeSelected Else pasteAt = from + wholeBars&(clipNote(clipN - 1).s + clipNote(clipN - 1).d)
    dirty = -1
End Sub

Sub pasteNotes
    Dim i As Long, s As Long, d As Long, songEnd As Long, f As Double, left As Long, from As Long
    If clipN = 0 Then Exit Sub
    songEnd = sBars * sSteps: from = pasteAt
    If from >= songEnd Then toast "No room to paste there. Add bars, or click the ruler to choose a place.": Exit Sub
    deselect
    needMelody
    f = sBeat / clipBeat ' the other song's grid may be finer
    For i = 0 To clipN - 1
        s = from + Int(clipNote(i).s * f + .5): d = _Max(1, Int(clipNote(i).d * f + .5))
        If s < songEnd Then
            placeNote track, s, _Min(d, songEnd - s), clipNote(i).k
            nt(placedAt).sel = -1
        Else
            left = left + 1
        End If
    Next
    pasteAt = from + wholeBars&(s + d - from)
    commit
    If from * cellW < scrollX Or from * cellW > scrollX + tlW - KEYSW - 60 Then scrollX = from * cellW - 20
    If left Then toast "The song ends before the last of those notes. Add bars to fit them all."
End Sub

Sub needMelody
    If nTracks = 0 Then nTracks = 1: tInst(0) = 1: tVol(0) = .26: track = 0
End Sub

Sub drawTools
    Dim x As Long, y As Long, by As Long, t As String, look As Long
    x = tlX: y = 232
    by = 1: If keyShift Then by = 12
    fillRect tlX, y, tlW, tlY - y, BGCOLOR
    If button&("draw", x, y, 56, 32, "Draw", -2 * (tool = 0), fBody) Then tool = 0
    If button&("select", x + 62, y, 60, 32, "Select", -2 * (tool = 2), fBody) Then tool = 2
    If button&("pan", x + 128, y, 60, 32, "Scroll", -2 * (tool = 1), fBody) Then tool = 1
    look = 0: If selCount& = 0 Then look = 4
    If button&("cut", x + 202, y, 46, 32, "Cut", look, fBody) Then copyNotes -1
    If button&("copynotes", x + 254, y, 54, 32, "Copy", look, fBody) Then copyNotes 0
    look = 0: If clipN = 0 Then look = 4
    If button&("paste", x + 314, y, 56, 32, "Paste", look, fBody) Then pasteNotes
    If button&("up", x + 384, y, 66, 32, "Pitch +", 0, fBody) Then transpose by
    If button&("down", x + 456, y, 66, 32, "Pitch -", 0, fBody) Then transpose -by
    If button&("zoomout", x + 536, y, 32, 32, "-", 0, fBody) Then zoom 1 / 1.3
    textAt x + 576, y + 16, "Zoom", fBody, INKCOLOR
    If button&("zoomin", x + 628, y, 32, 32, "+", 0, fBody) Then zoom 1.3
    If tlW < 850 Then Exit Sub ' no room for hints
    Select Case tool
        Case 0: t = "Drag to draw or resize a note, click it to remove it.|Shift and drag selects. Brighter rows fit the chord."
        Case 1: t = "Drag to scroll.|Switch to Draw to edit."
        Case 2: t = "Drag around notes to select, drag one to move them.|Paste goes after the copy, or where you click the ruler."
    End Select
    textAt x + 670, y + 7, fitted$(itemOf$(t, 0), tlW - 670, fSmall), fSmall, SOFTCOLOR
    textAt x + 670, y + 24, fitted$(itemOf$(t, 1), tlW - 670, fSmall), fSmall, SOFTCOLOR
End Sub

Sub zoom (by As Double)
    Dim at As Double
    at = (scrollX + (tlW - KEYSW) / 2) / cellW
    cellW = _Max(8, _Min(64, Int(cellW * by + .5)))
    scrollX = at * cellW - (tlW - KEYSW) / 2
    dirty = -1
End Sub

'--- drawing the timeline

Sub limitScroll
    scrollX = _Max(0, _Min(scrollX, sBars * sSteps * cellW - (tlW - KEYSW - BARH)))
    scrollY = _Max(0, _Min(scrollY, (TOPKEY - LOWKEY + 1) * ROWH - rollH))
End Sub

Sub scrollToNotes
    Dim i As Long, lo As Long, hi As Long
    lo = 69: hi = 69
    For i = 0 To nCount - 1
        If i = 0 Then lo = nt(i).k: hi = nt(i).k
        lo = _Min(lo, nt(i).k): hi = _Max(hi, nt(i).k)
    Next
    scrollX = 0
    scrollY = (TOPKEY - (lo + hi) / 2) * ROWH - (scrH - 12 - PATSH - BARH - (272 + RULERH + CHORDH)) / 2
    dirty = -1
End Sub

Sub followPlay ' keeps the playhead in view
    Dim x As Long, vw As Long
    If playStep# >= sBars * sSteps Then Exit Sub
    x = playStep# * cellW: vw = scrW - SIDEW - 2 * PAD - KEYSW
    If x < scrollX Or x > scrollX + vw Then scrollX = x - 20
End Sub

Function stepX& (at As Double) ' the left edge of a step on the screen
    stepX& = tlX + KEYSW + Int(at * cellW) - scrollX
End Function

Sub barLines (y As Long, h As Long)
    Dim i As Long, x As Long, c As _Unsigned Long
    For i = scrollX \ cellW To sBars * sSteps
        x = stepX&(i)
        If x > tlX + tlW Then Exit For
        c = &HFF3D312A~&
        If i Mod sSteps Mod sBeat = 0 Then c = &HFF5D4C41~&
        If i Mod sSteps = 0 Then c = &HFF9C8877~&
        If x >= tlX + KEYSW Then fillRect x, y, 1, h, c
    Next
End Sub

' A box that is cut where the timeline ends.
Sub noteBox (at As Long, d As Long, y As Long, h As Long, c As _Unsigned Long, a As Single)
    Dim x1 As Long, x2 As Long
    x1 = _Max(stepX&(at) + 1, tlX + KEYSW - 6)
    x2 = _Min(stepX&(at + d) - 1, tlX + tlW)
    roundRect x1, y, x2 - x1, h, 3, fade~&(c, a)
End Sub

Function patRowY& (r As Long)
    patRowY& = patY + r * PROWH - 6 * (r > 4) - 6 * (r > 9)
End Function
Function patRowPart& (r As Long)
    patRowPart& = -(r > 4) - (r > 9)
End Function
Function patRowLetter$ (r As Long)
    patRowLetter$ = Mid$("OFTR.3210.SHK", r + 1, 1)
End Function

Sub drawTimeline
    Dim i As Long, k As Long, y As Long, b As Long, x As Long, w As Long, x2 As Long, c As _Unsigned Long, chord As String
    Dim songRight As Long, a As Single, r As Long, p As Long, letter As String, at As Long, d As Long, isBlack As Long, tones(0 To 11) As Long, n As Long, sounds As Long
    w = sSteps * cellW
    songRight = _Min(stepX&(sBars * sSteps), tlX + tlW)

    ' piano roll
    For k = TOPKEY To LOWKEY Step -1
        y = rollY + (TOPKEY - k) * ROWH - scrollY
        If y > rollY + rollH Or y < rollY - ROWH Then _Continue
        c = &HFF2B221D~&: If Len(pitchName$(k)) > 1 Then c = &HFF241C18~&
        fillRect tlX + KEYSW, y, songRight - tlX - KEYSW, ROWH, c
    Next
    For b = scrollX \ w To sBars - 1 ' notes of the bar's chord stand out
        x = _Max(stepX&(b * sSteps), tlX + KEYSW): x2 = _Min(stepX&((b + 1) * sSteps), songRight)
        If x > songRight Then Exit For
        chord = sChord(b)
        If chord = "x" Then _Continue
        For i = 0 To 11: tones(i) = 0: Next
        For i = 0 To 3: tones((semitone&(chord) + chordTone&(chord, i)) Mod 12) = 1: Next
        tones(semitone&(chord)) = 2
        For k = TOPKEY To LOWKEY Step -1
            y = rollY + (TOPKEY - k) * ROWH - scrollY
            If tones(k Mod 12) = 0 Or y > rollY + rollH Or y < rollY - ROWH Then _Continue
            c = &HFF423428~&: If tones(k Mod 12) = 2 Then c = &HFF51402F~&
            fillRect x, y, x2 - x, ROWH - 1, c
        Next
    Next
    For k = TOPKEY To LOWKEY Step -12 ' a line under every C
        y = rollY + (TOPKEY - k) * ROWH - scrollY
        If y >= rollY - ROWH And y < rollY + rollH Then fillRect tlX + KEYSW, y + ROWH - 1, songRight - tlX - KEYSW, 1, &HFF6B584B~&
    Next
    barLines rollY, rollH
    For i = 0 To evCount - 1
        If ev(i).part = DRUMPART Or ev(i).part = track Then _Continue
        If stepX&(ev(i).s) > tlX + tlW Or stepX&(ev(i).s + ev(i).d) < tlX + KEYSW Then _Continue
        y = rollY + (TOPKEY - ev(i).k) * ROWH - scrollY
        If y < rollY - ROWH Or y > rollY + rollH Then _Continue
        a = .5: If isSilent&(ev(i).part) Then a = .15
        noteBox ev(i).s, ev(i).d, y + 3, ROWH - 6, partColor~&(ev(i).part), a
    Next
    For i = 0 To nCount - 1
        If nt(i).trk <> track Then _Continue
        x = stepX&(nt(i).s): x2 = stepX&(nt(i).s + nt(i).d)
        y = rollY + (TOPKEY - nt(i).k) * ROWH - scrollY
        If x > tlX + tlW Or x2 < tlX + KEYSW Or y < rollY - ROWH Or y > rollY + rollH Then _Continue
        a = 1: If isSilent&(track) Then a = .45
        If nt(i).sel Then roundRect _Max(x - 1, tlX + KEYSW - 6), y - 1, _Min(x2 + 1, tlX + tlW) - _Max(x - 1, tlX + KEYSW - 6), ROWH + 2, 4, &HFFFFFFFF~&
        noteBox nt(i).s, nt(i).d, y + 1, ROWH - 2, partColor~&(track), a
        If x2 < tlX + tlW Then fillRect x2 - 6, y + 3, 2, ROWH - 6, _RGBA32(0, 0, 0, 85) ' resize edge
        If x2 - x > 30 And x + 28 < tlX + tlW Then textAt x + 5, y + ROWH \ 2 + 1, noteName$(nt(i).k), fSmall, BGCOLOR
    Next
    If active = "box" Then
        x = _Max(stepX&(_Min(dragAt, dragLast)), tlX + KEYSW - 6): x2 = _Min(stepX&(_Max(dragAt, dragLast) + 1), tlX + tlW)
        y = rollY + (TOPKEY - _Max(dragKey, dragLastKey)) * ROWH - scrollY
        i = (Abs(dragKey - dragLastKey) + 1) * ROWH
        fillRect x, y, x2 - x, i, _RGBA32(255, 255, 255, 34)
        If x2 > x Then Line (x, y)-(x2 - 1, y + i - 1), &HFFFFFFFF~&, B
    End If

    ' patterns: each repeats through the song, the repeats are paler
    fillRect tlX, rollY + rollH, tlW, scrH - rollY - rollH, BGCOLOR
    For r = 0 To 12
        fillRect tlX + KEYSW, patRowY&(r), songRight - tlX - KEYSW, PROWH - 1, &HFF241C18~&
    Next
    barLines patY, PATSH
    For r = 0 To 12
        p = patRowPart&(r): letter = patRowLetter$(r): y = patRowY&(r)
        For at = scrollX \ cellW To sBars * sSteps - 1
            If stepX&(at) > tlX + tlW Then Exit For
            If p = 2 Then sounds = drumIn&(cell$(2, at), letter) Else sounds = cell$(p, at) = letter
            If sounds = 0 Then _Continue
            a = 1: If isSilent&(BASSPART + p) Then a = .35
            If at >= Len(pPat(p)) Then a = a * .5
            c = partColor~&(BASSPART + p): If letter = "." Then c = &HFF8A7565~&
            d = 1: If p < 2 And letter <> "." Then d = held&(p, at)
            If d > 1 Then noteBox at, d, y + 5, PROWH - 11, c, a * .5
            noteBox at, 1, y + 1, PROWH - 3, c, a
        Next
    Next

    ' ruler and chords
    fillRect tlX, tlY, tlW, RULERH + CHORDH, PANELCOLOR
    barLines tlY, RULERH
    For b = scrollX \ w To sBars - 1
        x = stepX&(b * sSteps)
        If x > tlX + tlW - 20 Then Exit For
        textAt x + 5, tlY + RULERH \ 2, num$(b + 1), fSmall, SOFTCOLOR
        x = _Max(x, tlX + KEYSW - 1): x2 = _Min(stepX&((b + 1) * sSteps), tlX + tlW)
        chord = sChord(b): If chord = "x" Then chord = "-"
        If x2 - x > 8 Then If button&("chord" + num$(b), x + 1, tlY + RULERH + 2, x2 - x - 2, CHORDH - 5, chord, 0, fBold) Then chordBar = b: modal = "chord"
    Next

    ' playhead
    If tune > 0 Then x = stepX&(playStep#): c = &HFFFFFFFF~& Else x = stepX&(startStep): c = YELLOW
    If x >= tlX + KEYSW And x < tlX + tlW Then
        fillRect x - 1, tlY, 2, RULERH, c
        fillRect x - 1, rollY, 2, rollH, c
        fillRect x - 1, patY, 2, PATSH, c
    End If

    ' names on the left
    fillRect 0, tlY, tlX + KEYSW, RULERH + CHORDH, BGCOLOR
    fillRect tlX, tlY, KEYSW, RULERH - 1, PANELCOLOR
    fillRect tlX, tlY + RULERH, KEYSW, CHORDH - 1, PANELCOLOR
    textAt tlX + 6, tlY + RULERH \ 2, "Start", fSmall, SOFTCOLOR
    textAt tlX + 6, tlY + RULERH + CHORDH \ 2, "Chords", fSmall, SOFTCOLOR
    fillRect tlX, rollY, KEYSW, rollH, BGCOLOR
    For k = TOPKEY To LOWKEY Step -1
        y = rollY + (TOPKEY - k) * ROWH - scrollY
        If y + ROWH \ 2 >= rollY + rollH Or y + ROWH \ 2 < rollY Then _Continue
        isBlack = Len(pitchName$(k)) > 1
        If isBlack = 0 Then fillRect tlX, _Max(y, rollY), KEYSW - 2, _Min(y + ROWH - 1, rollY + rollH) - _Max(y, rollY), INKCOLOR
        If isBlack Then c = SOFTCOLOR Else c = BGCOLOR
        textAt tlX + 8, y + ROWH \ 2, noteName$(k), fSmall, c
    Next
    fillRect tlX, patY, KEYSW, PATSH, PANELCOLOR
    For r = 0 To 12
        y = patRowY&(r)
        fillRect tlX, y, 4, PROWH - 1, partColor~&(BASSPART + patRowPart&(r))
        textAt tlX + 9, y + PROWH \ 2, _Trim$(Mid$("OctaveFifth Third Root  Stop  Top   Fifth Third Root  Stop  Snare Hat   Kick  ", r * 6 + 1, 6)), fSmall, SOFTCOLOR
    Next

    ' scroll bars
    n = sBars * sSteps * cellW: w = tlW - KEYSW - BARH
    If n > w Then roundRect tlX + KEYSW + (tlW - KEYSW) * scrollX / n, rollY + rollH + 2, (tlW - KEYSW) * w / n, BARH - 4, 3, LINECOLOR
    n = (TOPKEY - LOWKEY + 1) * ROWH
    If n > rollH Then roundRect tlX + tlW - BARH + 2, rollY + rollH * scrollY / n, BARH - 4, rollH * rollH / n, 3, fade~&(SOFTCOLOR, .6)
End Sub

Function drumIn& (c As String, drum As String)
    Select Case drum
        Case "K": drumIn& = InStr("KBZA", c)
        Case "H": drumIn& = InStr("HBXA", c)
        Case "S": drumIn& = InStr("SXZA", c)
    End Select
End Function

'--- the mouse on the timeline

Sub keepNotes ' for redoing a drag from the notes as they were
    Dim i As Long
    ReDim was(0 To nCount) As NoteT
    For i = 0 To nCount - 1: was(i) = nt(i): Next
    wasCount = nCount
End Sub

Sub restoreNotes
    Dim i As Long
    For i = 0 To wasCount - 1: nt(i) = was(i): Next
    nCount = wasCount
End Sub

Function onEdge& (n As Long, px As Long) ' the part of a note that resizes it
    Dim d As Long
    d = stepX&(nt(n).s + nt(n).d) - px
    onEdge& = d < 9 And d < cellW * .4
End Function

Sub timelineInput
    Dim at As Long, k As Long, hit As Long, r As Long, inRoll As Long, inPat As Long, n As Long, w As Long, songEnd As Long
    songEnd = sBars * sSteps
    at = Int((mx - tlX - KEYSW + scrollX) / cellW)
    k = TOPKEY - Int((my - rollY + scrollY) / ROWH)
    inRoll = inside&(tlX, rollY, tlW - BARH, rollH)
    inPat = inside&(tlX + KEYSW, patY, tlW - KEYSW, PATSH)

    If inside&(tlX, tlY, tlW, scrH - tlY) Then
        If wheelX Or (keyShift And wheelY <> 0) Then scrollX = scrollX + (wheelX - keyShift * wheelY) * 40: dirty = -1
        If wheelY <> 0 And keyShift = 0 And my < patY Then scrollY = scrollY + wheelY * 30: dirty = -1
    End If

    If inRoll And active = "" Then
        If tool = 1 Then
            cursorWant = "move"
        ElseIf mx < tlX + KEYSW Then
            cursorWant = "link"
        ElseIf at < songEnd Then
            cursorWant = "crosshair"
            hit = noteAt&(track, at, k)
            If hit >= 0 Then If tool = 0 And onEdge&(hit, mx) Then cursorWant = "horizontal" Else cursorWant = "move"
        End If
    End If

    If mPress And active = "" Then
        If inside&(tlX + KEYSW, tlY, tlW - KEYSW, RULERH) Then
            active = "ruler"
        ElseIf inside&(tlX + tlW - BARH, rollY, BARH, rollH) Then
            active = "vbar"
        ElseIf inside&(tlX + KEYSW, rollY + rollH, tlW - KEYSW, BARH) Then
            active = "hbar"
        ElseIf inRoll And mx < tlX + KEYSW Then
            active = "keys"
            n = 1: If nTracks Then n = tInst(track)
            If k >= LOWKEY And k <= TOPKEY Then preview k, n, .3
        ElseIf tool = 1 And (inRoll Or inPat) Then
            active = "pan": panX = mx: panY = my
        ElseIf inRoll And at >= 0 And at < songEnd And k >= LOWKEY And k <= TOPKEY Then
            startDrag at, k
        ElseIf inPat And at < songEnd Then
            For r = 0 To 12
                If my >= patRowY&(r) And my < patRowY&(r) + PROWH Then active = "brush": brushRow = r: brushOn = 1: dragLast = -1
            Next
        End If
    End If
    If rPress And active = "" And inRoll And tool <> 1 And mx >= tlX + KEYSW Then
        hit = noteAt&(track, at, k)
        If hit >= 0 Then removeNote hit: commit
    End If

    Select Case active
        Case "ruler"
            startStep = _Max(0, _Min(songEnd - 1, at)): pasteAt = startStep: dirty = -1
            If mRelease And tune > 0 Then startPlay startStep
        Case "vbar"
            scrollY = (my - rollY) / rollH * (TOPKEY - LOWKEY + 1) * ROWH - rollH / 2: dirty = -1
        Case "hbar"
            w = tlW - KEYSW
            scrollX = (mx - tlX - KEYSW) / w * songEnd * cellW - w / 2: dirty = -1
        Case "pan"
            scrollX = scrollX + panX - mx: scrollY = scrollY + panY - my
            panX = mx: panY = my: dirty = -1
        Case "box" ' selects what it touches, on top of what Shift kept
            dragLast = _Max(0, _Min(songEnd - 1, at)): dragLastKey = _Max(LOWKEY, _Min(TOPKEY, k))
            For r = 0 To nCount - 1
                hit = nt(r).trk = track And nt(r).s <= _Max(dragAt, dragLast) And nt(r).s + nt(r).d > _Min(dragAt, dragLast)
                hit = hit And nt(r).k >= _Min(dragKey, dragLastKey) And nt(r).k <= _Max(dragKey, dragLastKey)
                nt(r).sel = hit Or (boxAdd And was(r).sel)
            Next
            dirty = -1
        Case "drag"
            moveDrag _Max(0, _Min(songEnd - 1, at)), k
            If mRelease Then
                If dragMoved = 0 And tool = 2 Then
                    deselect: nt(dragNote).sel = -1
                ElseIf dragMoved = 0 Then
                    If dragMode = "move" Then restoreNotes: removeNote dragNote ' a plain click removes it
                ElseIf dragMode <> "move" Then
                    lastLen = dragLen
                End If
                commit
            End If
        Case "brush"
            If at >= 0 And at < songEnd And at <> dragLast Then dragLast = at: dab at
            If mRelease Then commit
    End Select
End Sub

Sub startDrag (at As Long, k As Long)
    Dim picking As Long
    picking = tool = 2 Or keyShift
    dragNote = noteAt&(track, at, k)
    If dragNote >= 0 Then
        If keyShift Then nt(dragNote).sel = Not nt(dragNote).sel: active = "swallow": dirty = -1: Exit Sub
        If nt(dragNote).sel = 0 Then deselect: nt(dragNote).sel = tool = 2
    ElseIf picking Then
        keepNotes
        active = "box": boxAdd = keyShift
        dragAt = at: dragKey = k: dragLast = at: dragLastKey = k
        Exit Sub
    Else
        deselect
    End If
    needMelody
    active = "drag"
    keepNotes
    dragAt = at: dragKey = k: dragLast = at: dragLastKey = k: dragSized = 0: dragMoved = 0
    If dragNote >= 0 Then
        dragGrab = at - nt(dragNote).s
        If tool = 0 And onEdge&(dragNote, mx) Then dragMode = "size" Else dragMode = "move"
        dragLen = nt(dragNote).d
    Else
        dragMode = "new": dragStart = at: dragMoved = -1
        dragLen = _Min(lastLen, sBars * sSteps - at)
        applyDrag at, k
        preview k, tInst(track), tVol(track)
    End If
End Sub

Sub moveDrag (at As Long, k As Long)
    If at = dragLast And k = dragLastKey Then Exit Sub
    dragMoved = -1
    If dragMode = "move" And k <> dragLastKey And k >= LOWKEY And k <= TOPKEY Then preview k, tInst(track), tVol(track)
    dragLast = at: dragLastKey = k
    applyDrag at, k
End Sub

Sub applyDrag (at As Long, k As Long)
    Dim s As Long, d As Long, kk As Long, songEnd As Long, r As Long
    songEnd = sBars * sSteps
    restoreNotes
    If dragMode = "move" Then
        moveNotes at - dragGrab - nt(dragNote).s, k - nt(dragNote).k
        buildEvents
        dirty = -1
        Exit Sub
    End If
    If dragMode = "new" Then
        If at <> dragAt Then dragSized = -1
        s = dragStart: kk = dragKey
        If dragSized Then d = _Max(1, at - s + 1) Else d = dragLen
    Else
        s = nt(dragNote).s: d = nt(dragNote).d: kk = nt(dragNote).k
        r = nt(dragNote).sel
        removeNote dragNote
        d = _Max(1, at - s + 1)
    End If
    d = _Min(d, songEnd - s)
    placeNote track, s, d, kk
    nt(placedAt).sel = r
    dragLen = d
    buildEvents
    dirty = -1
End Sub

Sub moveNotes (byS As Long, byK As Long) ' the dragged note and the selected ones, as far as all of them can go
    Dim i As Long, s As Long, k As Long, loS As Long, hiS As Long, loK As Long, hiK As Long
    loS = -was(dragNote).s: hiS = sBars * sSteps - was(dragNote).s - was(dragNote).d
    loK = LOWKEY - was(dragNote).k: hiK = TOPKEY - was(dragNote).k
    For i = wasCount - 1 To 0 Step -1
        If i = dragNote Or was(i).sel Then
            loS = _Max(loS, -was(i).s): hiS = _Min(hiS, sBars * sSteps - was(i).s - was(i).d)
            loK = _Max(loK, LOWKEY - was(i).k): hiK = _Min(hiK, TOPKEY - was(i).k)
            removeNote i
        End If
    Next
    s = _Max(loS, _Min(hiS, byS))
    k = _Max(_Min(0, loK), _Min(_Max(0, hiK), byK))
    For i = 0 To wasCount - 1
        If i = dragNote Or was(i).sel Then
            placeNote track, was(i).s + s, was(i).d, was(i).k + k
            nt(placedAt).sel = was(i).sel
        End If
    Next
End Sub

Sub dab (at As Long) ' the first dab decides whether the brush draws or erases
    Dim p As Long, letter As String, i As Long, had As Long, bit As Long
    p = patRowPart&(brushRow): letter = patRowLetter$(brushRow)
    i = at Mod Len(pPat(p)) + 1
    If p = 2 Then
        had = InStr("-KHBSZXA", Mid$(pPat(2), i, 1)) - 1 ' kick 1 + hat 2 + snare 4
        bit = InStr("KH S", letter)
        If brushOn = 1 Then brushOn = (had And bit) = 0
        If brushOn Then had = had Or bit Else had = had And Not bit
        Mid$(pPat(2), i, 1) = Mid$("-KHBSZXA", had + 1, 1)
    Else
        If brushOn = 1 Then brushOn = Mid$(pPat(p), i, 1) <> letter
        If brushOn Then
            Mid$(pPat(p), i, 1) = letter
        ElseIf Mid$(pPat(p), i, 1) = letter Then
            Mid$(pPat(p), i, 1) = "-"
        End If
    End If
    buildEvents
    dirty = -1
End Sub

'--- dialogs

Sub dialogBox (w As Long, h As Long, title As String, x As Long, y As Long)
    Dim i As Long
    x = (scrW - w) \ 2: y = (scrH - h) \ 2
    roundRect x - 1, y - 1, w + 2, h + 2, 11, LINECOLOR
    roundRect x, y, w, h, 10, PANELCOLOR
    textAt x + 20, y + 30, title, fTitle, INKCOLOR
    If popId = "" Then
        For i = 0 To nKeys - 1
            If keyQ(i) = 27 And (focus = "" Or focus = "area") Then modal = "": focus = "": dirty = -1
        Next
    End If
End Sub

Sub setChord (chord As String)
    Dim i As Long
    sChord(chordBar) = chord
    commit
    If chord <> "x" And tune = 0 Then
        For i = 0 To 2: preview 60 + semitone&(chord) + chordTone&(chord, i), 3, .2: Next
    End If
End Sub

Sub chordDialog
    Dim x As Long, y As Long, i As Long, now1 As String, root As String, kind As String, r As String, look As Long, t As String
    now1 = sChord(chordBar): t = now1
    If now1 = "x" Then t = "no chord"
    dialogBox 500, 306, "Bar " + num$(chordBar + 1) + ": " + t, x, y
    root = "C"
    If now1 <> "x" Then root = chordRoot$(now1): kind = chordType$(now1)
    For i = 0 To 11
        r = itemOf$("C|C#|D|Eb|E|F|F#|G|G#|A|Bb|B", i)
        look = 0: If now1 <> "x" And semitone&(r) = semitone&(root) Then look = 2
        If button&("root" + r, x + 20 + (i Mod 6) * 78, y + 60 + (i \ 6) * 42, 70, 36, r, look, fBody) Then setChord r + kind
    Next
    For i = 0 To 8
        r = itemOf$("|m|7|m7|maj7|dim|aug|sus2|sus4", i)
        t = r: If i = 0 Then t = "major"
        If i = 1 Then t = "minor"
        look = 0: If now1 <> "x" And r = kind Then look = 2
        If button&("kind" + t, x + 20 + (i Mod 5) * 94, y + 156 + (i \ 5) * 42, 84, 36, t, look, fBody) Then setChord root + r
    Next
    If button&("nochord", x + 20, y + 252, 100, 36, "No chord", 0, fBody) Then setChord "x"
    If button&("chorddone", x + 394, y + 252, 86, 36, "Done", 1, fBold) Then modal = ""
    For i = 0 To nKeys - 1
        If keyQ(i) = 13 Then modal = ""
    Next
End Sub

Sub textDialog
    Dim x As Long, y As Long, w As Long, h As Long, e As String
    w = _Min(scrW - 60, 900): h = _Min(scrH - 60, 620)
    dialogBox w, h, "Song as text", x, y
    If modal = "" Then Exit Sub
    textAt x + 20, y + 60, "Patterns repeat, R is a rest and the number after : is a length in steps.", fSmall, SOFTCOLOR
    textArea x + 20, y + 78, w - 40, h - 148, edText, -1, edTop
    textAt x + 20, y + h - 36, fitted$(textError, w - 240, fSmall), fSmall, RED
    If button&("textcancel", x + w - 204, y + h - 54, 86, 36, "Cancel", 0, fBody) Then modal = "": focus = ""
    If button&("textok", x + w - 108, y + h - 54, 88, 36, "Apply", 1, fBold) Then
        e = parseSong$(edText)
        If Len(e) Then
            textError = e
            loadSong cur
        Else
            modal = "": focus = ""
            commit
        End If
    End If
End Sub

Sub openExport
    Dim i As Long
    modal = "export": exStale = -1: exTop = 0: exListTop = 0
    ReDim picked(0 To nSongs) As Long
    picked(cur) = -1
End Sub

Sub exportDialog
    Dim x As Long, y As Long, w As Long, h As Long, i As Long, n As Long, rx As Long, rw As Long, look As Long, t As String, about As String, listH As Long, ly As Long
    w = _Min(scrW - 60, 980): h = _Min(scrH - 60, 640)
    dialogBox w, h, "Export", x, y
    If modal = "" Then Exit Sub
    rx = x + 250: rw = w - 270

    ' songs
    textAt x + 20, y + 66, "Songs", fSmall, SOFTCOLOR
    listH = h - 160
    If hot&(x, y + 80, 230, listH) Then exListTop = exListTop + Sgn(wheelY)
    exListTop = _Max(0, _Min(exListTop, nSongs - listH \ 30))
    For i = 0 To nSongs - 1
        If picked(i) Then n = n + 1
        If i >= exListTop And i < exListTop + listH \ 30 Then
            If checkBox&("pick" + num$(i), x + 20, y + 82 + (i - exListTop) * 30, 205, songName(i), picked(i)) Then picked(i) = Not picked(i): exStale = -1
        End If
    Next

    ' what as
    textAt rx, y + 66, "As", fSmall, SOFTCOLOR
    i = dropDown&("exkind", rx, y + 80, _Min(rw, 420), 34, "Audio files|QB64-PE / QBJS code that makes the files|Leap Line Case blocks|JavaScript module that makes the sound", exKind, fBody)
    If i >= 0 Then exKind = i: exStale = -1: exTop = 0
    ly = y + 130
    Select Case exKind
        Case 0
            textAt rx, ly, "Format", fSmall, SOFTCOLOR
            i = dropDown&("exformat", rx, ly + 14, 340, 34, "WAV, 16-bit|WAV, 8-bit (half the size, hissier)|FLAC (lossless, smaller than WAV)|MIDI (notes only, for other music software)", exFormat, fBody)
            If i >= 0 Then exFormat = i
            If exFormat < 3 Then
                textAt rx + 352, ly, "Sample rate", fSmall, SOFTCOLOR
                i = dropDown&("exrate", rx + 352, ly + 14, _Min(rw - 352, 300), 34, "22,050 Hz (as the generated code)|44,100 Hz", exRate, fBody)
                If i >= 0 Then exRate = i
            End If
            about = "More than one song goes into a folder. For OGG and MP3, use the browser version."
        Case 1
            textAt rx, ly, "Folder for the WAVs", fSmall, SOFTCOLOR
            If textBox&("folder", rx, ly + 14, 150, 34, exFolder) Then exStale = -1
            textAt rx + 164, ly, "Web address of that folder's parent, for QBJS (optional)", fSmall, SOFTCOLOR
            If textBox&("web", rx + 164, ly + 14, rw - 164, 34, exWeb) Then exStale = -1
            about = "The songs and the synthesizer that makes their WAVs. Call chipOpen&(n) to get a sound handle."
        Case 2: about = "For makeMusicIfMissing in mrJumpS.bas. File names music0 to music4 decide the Case number.": ly = ly - 60
        Case 3: about = "For browser games that aren't made with QBJS. The sound is made in memory.": ly = ly - 60
    End Select
    textAt rx, ly + 66, fitted$(about, rw, fSmall), fSmall, SOFTCOLOR

    If exKind > 0 Then
        If exStale Then
            exCode = ""
            If n Then
                If exKind = 1 Then exCode = qbCode$(exFolder, exWeb)
                If exKind = 2 Then exCode = leapCode$
                If exKind = 3 Then exCode = jsCode$
                loadSong cur
                buildEvents
            End If
            exStale = 0
        End If
        textArea rx, ly + 82, rw, y + h - 70 - (ly + 82), exCode, 0, exTop
    End If

    If button&("exclose", x + w - 290, y + h - 54, 80, 36, "Close", 0, fBody) Then modal = "": focus = ""
    look = 0: If n = 0 Then look = 4
    If exKind > 0 Then If button&("excopy", x + w - 202, y + h - 54, 80, 36, "Copy", look, fBody) Then _Clipboard$ = exCode: toast "Copied"
    look = 1: If n = 0 Then look = 4
    If button&("exsave", x + w - 114, y + h - 54, 94, 36, "Save", look, fBold) Then
        If exKind = 0 Then
            saveAudio n
        Else
            t = _SaveFileDialog$("Export", itemOf$("|chipmusic.bm|leapline-cases.txt|chipmusic.js", exKind), "", "")
            afterDialog
            If Len(t) Then If writeAll&(t, exCode) Then toast "Saved " + t Else toast "Can't write " + t
        End If
    End If
End Sub

Sub saveAudio (n As Long)
    Dim i As Long, folder As String, ext As String, path As String, rate As Long, there As Long, failed As String
    ext = itemOf$(".wav|.wav|.flac|.mid", exFormat)
    rate = RATE22: If exRate Then rate = 44100
    nameFiles
    If n = 1 Then
        For i = 0 To nSongs - 1
            If picked(i) Then path = _SaveFileDialog$("Export", songBase(i) + ext, "*" + ext, "Sound"): Exit For
        Next
        If Len(path) > 0 And LCase$(Right$(path, Len(ext))) <> ext Then path = path + ext
    Else
        folder = _SelectFolderDialog$("Folder for the files", "")
        If Len(folder) Then
            path = folder
            For i = 0 To nSongs - 1
                If picked(i) Then If _FileExists(folder + "/" + songBase(i) + ext) Then there = there + 1
            Next
            If there Then If _MessageBox("Export", "Replace the" + Str$(there) + " files that are already in that folder?", "yesno", "question") <> 1 Then path = ""
        End If
    End If
    afterDialog
    If Len(path) Then
        For i = 0 To nSongs - 1
            If picked(i) Then
                loadSong i
                If n > 1 Then path = folder + "/" + songBase(i) + ext
                If writeAll&(path, songFile$(exFormat, rate)) = 0 Then failed = path
            End If
        Next
        If Len(failed) Then
            toast "Can't write " + failed
        ElseIf n = 1 Then
            toast "Saved " + path
        Else
            toast "Saved" + Str$(n) + " files in " + folder
        End If
    End If
    loadSong cur
    buildEvents
End Sub

'$Include:'ui.bm'
'$Include:'song.bm'
'$Include:'sound.bm'
'$Include:'export.bm'
'$Include:'midi.bm'
'$Include:'history.bm'
