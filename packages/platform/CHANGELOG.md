# Changelog

All notable changes to `@eten-tech-foundation/platform-editor` are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Entries under **Unreleased** describe changes that are committed but not yet released. Move them
under a version heading when that version of this package is released. (The `Publish` workflow
tags the release but does not edit this file; see the README's "Releasing" section.)

## [Unreleased]

Paratext 9's **Standard view** ported to Paratext 10: marker glyphs are rendered as editable text,
and typing, deleting, or picking a marker resolves through a marker-edit engine rather than being
refused. The public surface grew substantially; the deprecated `<Marginal />` component was
removed (see **Removed**).

### Added

- **Hosts:** `onUnstorableTextRemoved`'s `source` can be `"paste"`, `"drop"`, `"typing"`,
  `"deletion"` or `"move"` (exported as `UnstorableTextSource`), so a host that switches over
  `source` needs a case for each, and a fallback for values added later.
- **Annotation edge classes.** The first element an annotation paints, by document order, also
  gets `editor-typed-markStart-external-<type>` and its last `editor-typed-markEnd-external-<type>` (theme keys
  `typedMarkStart` / `typedMarkEnd`), so a host can draw one box over an annotation that spans
  several elements: block sides on the base class, inline sides and corners on the edge classes.
- **`data-piece-continuation`** on every piece of a display byte an annotation cuts after the
  first, so a style that boxes a marker glyph or verse number (padding, a border, a margin) can
  apply to the head piece alone with `:not([data-piece-continuation])`.
- `generateUsjFontCss` — the font part of `generateUsjCss`'s output only (the base font family and
  size, and each marker's font family), for a view that keeps its own marker layout.
- `EditorOptions.hasBuiltInContextMenu` (experimental) — set to `false` to stop the editor mounting its own
  right-click menu when the host shows its own; independent of `hasExternalUI`. Defaults to `true`.
- `STANDARD_VIEW_MODE`, plus `"standard"` in `getDefaultViewMode()` and `viewModeToViewNames`.
- `EditorRef` methods: `isFocused`, `commitPendingMarkerEdits`, `setTransientInput`,
  `getMarkerMenuContext`, `applyMarkerMenuSelection`, `splitParagraphWithMarker`,
  `commitTypedMarker`, `commitTypedCloser`.
- `EditorRef.getNoteIndex` — the document-order index of the note with the given key, the
  coordinate a USJ-built notes list (e.g. a footnotes pane) addresses notes by.
- `EditorRef.getNoteKey` — the inverse: the key of the note at a document-order index, so a host
  that addresses notes by index can hand the editor the key `replaceEmbedUpdate` needs.
- `EditorRef.getOpsAfterNote` — the operations for whatever follows a note in its paragraph. A host's
  own note editor holds the note alone, so text found after it there has left the note (a `\f*`
  typed mid-note in an unclosed note); passed after the note op to `replaceEmbedUpdate`, it lands
  after the note in the editor the note is applied to. `replaceEmbedUpdate` inserts any ops after
  the first right after the new embed, once the old one is deleted.
- `EditorRef.takeOpsAfterNote` — removes what follows a note in its paragraph and returns its
  operations, as part of the undo step that left it there, so one undo puts a typed closer and the
  text it moved back as they were. Both are safe to call from a host callback such as
  `onSelectionChange` or `onUsjChange`: a removal made from inside `onUsjChange` shows in `getUsj()`
  and is reported by its own `onUsjChange`.
- `EditorRef.highlightNote` — applies PT9's selected-caller style (class `caller_highlight`: a
  yellow fill with thin blue top and bottom borders) to one note's caller at a time, through
  `NoteCallerHighlightPlugin`; purely presentational, and `undefined` clears it. A host that
  vendors its own copy of `usj-nodes.css` needs that rule in it.
- `EditorRef.selectAfterNote` — puts the caret immediately after a note (past its caller in a
  collapsed note), where PT9 leaves it once the user is done with the note. Never pulls DOM focus
  into an editor that does not already hold it, so a host can park the Scripture caret while the
  user goes on typing in a note editor elsewhere.
- `EditorRef.selectNoteTextOffset` — puts the caret at an offset within a note's own text, counting
  the note's CONTENT only: marker glyphs, attribute display runs, NBSP spacers, an opening glyph's
  separator prefix, and an expanded editable note's caller are all skipped. That makes the offset
  origin the note's USJ text, so a host that captured a position over its own rendering of the same
  note resolves to the same character in any `markerMode`. An optional third argument addresses
  the note's `\cat` category value instead of its content (`field: "category"`), or puts the caret
  inside a marker glyph (`glyph: { index, offset }`: the glyph's order among those at that offset,
  and how far into its text) - a run's `\ft`, `\ft*` or `\+nd`, an unmatched marker, or `\cat` /
  `\cat*`.
- `generateUsjCss` — builds a project stylesheet from `StyleInfo`. A default or marker font size
  that is zero, negative or not finite is left out, as is the case in `generateUsjFontCss`.
- `getMarkerMenuItems` / `getEnterMenuItems` / `filterAndRankItems` — the marker-menu item source and
  ranking a host needs to build its own marker palette.
- `defaultStyleInfo` and the `StyleInfo` / `MarkerStyleInfo` / `StyleType` types.
- `EditorOptions.styleInfo`, `EditorOptions.markerSettleDelayMs`,
  `ViewOptions.showParaMarkerPrefixes`, and the caller/separator fields on `UsjNodeOptions`.
- `EditorOptions.copyLimit`: the most text one copy or cut may take, in UTF-16 code units
  (fractions round down, negative or `NaN` is `0`, `undefined` is no limit). A copy that fits is a
  normal copy. One over the limit is shortened silently, keeping its start and never splitting a
  character, marker, note or construct, so it may take less than the limit or nothing; Standard
  and Markers views fit the USFM they copy, and other views write plain text of what they show. A
  limited cut removes only what it copied, except that in Standard view a cut ending inside a
  character style also removes the style's closing marker, as any Standard-view cut does. The
  Select All shortcut is blocked, except in other text fields, and `0` blocks copy and cut.
- Dependency on `unicode-segmenter` (`^0.17.3`), which keeps a shortened copy on grapheme cluster
  boundaries whatever the runtime's own segmenter does. It is imported, not bundled.
- **Ctrl+Space removes character formatting from the selection.** On macOS this is ⌃Space rather than
  ⌘Space, which is Spotlight. It can collide with the macOS input-source switcher and with some IME
  on/off toggles; the handler declines while a composition is active.
- `EditorOptions.onHiddenContentDelete`, with the types `HiddenContentDeleteHandler`,
  `HiddenContentDeleteRequest`, `HiddenContentDeleteDecision`, `HiddenContentDeleteAction` and
  `HiddenContentItem`: asks before an edit removes content the view does not show (a figure, a
  sidebar, `\periph`, ...), which is hidden in every view whose `markerMode` is not `"editable"`.
  Left native, such an edit can empty a figure's caption, merge a paragraph into a hidden sidebar
  or dissolve the sidebar into it, all unseen. With the option set, a delete that reaches hidden
  content, and any edit over a selection holding some, waits for the answer. `"delete"` lets the
  edit remove it, and a delete that stops at a paragraph's edge never merges or dissolves a
  paragraph; `"keep"` moves a caret past it or cancels the edit, as the request's `canSkip` says,
  so a host can label its choice to match. Dragging a selection that holds such content is
  refused, and so is cutting one while `copyLimit` is set.
- **A paragraph's marker can be selected** in the paragraph-structure view (`hasGutterParaMarkers`):
  click it in the gutter, or reach it with ← or → (see the paragraph-edge stops below).
  - The row is highlighted (`psc-para-marker-selected`), and the editor root's
    `aria-activedescendant` names the marker, which carries `role="option"` and `aria-selected`.
  - Everywhere else a selected marker counts as a caret at the start of its paragraph's text. The
    scripture reference reports the verse that text starts in, and `insertMarker`, `insertNote`,
    `applyMarkerMenuSelection`, `splitParagraphWithMarker`, `commitTypedMarker` and
    `commitTypedCloser` act there.
  - A plain ← or → moves on to the next paragraph-edge stop. Any other arrow returns the caret to
    that position without moving further. Typing, dictation, pasting and the emoji picker insert
    there. A spellcheck replacement or a drop acts where it was aimed.
  - Enter with no modifier, a typed `\` (through AltGr or Option too; either from a virtual
    keyboard too) and Alt+↓ call `onParaMarkerMenuRequest` when it is set, to change the paragraph's marker.
    Without it, Enter and `\` act at that position, and Alt+↓ acts like any other arrow. A modified
    Enter (Shift+Enter, a host's Ctrl+Enter) always acts at that position, and a Ctrl or Cmd chord
    on `\` leaves the marker selected.
  - Backspace or Delete, or any other deletion such as macOS ⌃H/⌃D or a virtual keyboard's, merges
    the paragraph into the one before it in a single undo step, as removing a paragraph marker
    does. Nothing happens on the first paragraph of a book or chapter, and `"protected"`
    `structureProtectionMode` refuses the merge. Under `"guarded"`, the first press arms the merge
    and leaves the marker selected, and a second merges.
  - Cut, copy and drag are refused, since the marker is not content, unless the browser's selection
    has moved to other text (a right-click, say), which they then use.
- **Paragraph-edge stops for ← and →** in the paragraph-structure view. Walking backward from the
  start of a paragraph's text, a plain arrow stops before the leading verse number (a visible caret
  where text and markers can be typed in front of the verse), then on the paragraph's marker, then
  at the end of the previous paragraph. → from the end of a paragraph visits the same stops in the
  opposite order. A paragraph with no leading verse number has no first stop, and `"protected"`
  `structureProtectionMode` skips the marker stop. From the stop before the verse number, Shift+→
  selects the verse number and Shift+← extends the selection back to the previous paragraph's end.
  Inside an expanded note, the arrows move as they do anywhere in the note's text.
- **→ in an empty verse moves on to the next verse** when another verse number follows, instead of
  needing a second press. A word or line delete backward from the start of a paragraph's text acts
  as a character delete there, rather than reaching over the gutter glyph.
- **Gutter markers are right-aligned** (`hasGutterParaMarkers`): each marker's visible text ends a
  fixed gap before its paragraph's text, whatever the paragraph's font size, and the rest of each
  marker's gutter row stays part of its click target. The editor clips horizontally at the
  gutter's outer edge (`overflow-x: clip`), so neither that click target nor a marker too wide for
  the gutter reaches past it, and a right-to-left editor does not scroll sideways. The active text box
  (`hasActiveTextFocusBox`) reaches 3px past the end of the text column. A host that vendors
  its own copy of `usj-nodes.css` needs the new rules in it, including the `@property`
  registrations of `--psc-gutter-width` and `--psc-gutter-marker-gap`: unregistered, the gutter's
  width follows each paragraph's own font size.
- `ViewOptions.allowInvisibleCharacters`: a host passes the project's Paratext
  `AllowInvisibleChars` setting (Platform.Bible's `platformScripture.allowInvisibleCharacters`).
  Such a project stores a no-break space as U+00A0 itself and `~` as an ordinary character, so
  with the option on Standard view keeps `~` as `~`, shows a stored U+00A0 as a blank the width of
  a space (as a no-break space looks), and saves both as themselves — loaded, typed, pasted,
  dropped, copied, and through a marker settle. A U+00A0 typed or pasted is kept as one. The
  Markers view's copy and the Unformatted view's marker settle follow the same spelling. In views
  that hide markers the option decides only how a no-break space is typed and copied (see
  Changed), and it does not affect `getViewMode`. Off (the default) is unchanged: `~` is a
  no-break space. Standard view holds such a U+00A0 as an internal stand-in (U+001A), which
  never leaves the editor: `getUsj`, `onUsjChange` and its ops, `getNoteOps`, `getOpsAfterNote`,
  `takeOpsAfterNote`, the clipboard and drag data, annotation callbacks and note-caller previews
  all give U+00A0, and ops given to `applyUpdate`/`replaceEmbedUpdate` may carry U+00A0 for a
  no-break space. With the option on, the ops Standard view hands out carry a space, not U+00A0,
  where the view shows a space of a run as an NBSP.
- `toUsfmNbspSpelling(displayText, viewOptions)`: for a host that reads text from the editor's
  display (a DOM selection, an element's `textContent`) to copy or search it — turns the editor's
  internal stand-in for a stored no-break space back into U+00A0 (in body text when
  `ViewOptions.allowInvisibleCharacters` is on, and in an attribute value either way), and leaves a
  `~` as it is (the project's spelling of one in body text when the option is off). Experimental: expected to be removed once Standard view
  holds a stored no-break space as itself.
- The font family `PlatformEditorNbspStandIn` draws that stand-in as a blank. The editor adds its
  face (`unicode-range: U+1A`) to its document itself; a host stylesheet that sets its own
  Scripture `font-family` must name `PlatformEditorNbspStandIn` FIRST, since a browser draws a
  control character as a box unless the first family has a glyph for it. `generateUsjCss` already
  puts it first in every family it emits, and the `.usfm.formatted-font` rule in `usj-nodes.css`
  leads with it.
- `EditorRef.getSelectedParaMarker()` — the selected paragraph marker's name, or `undefined`.
- `EditorProps.onParaMarkerMenuRequest` — fired on unmodified Enter or Alt+↓ while a paragraph marker is
  selected, so the host can open its paragraph dropdown.
- `EditorRef.insertFirstChapter(verseCount?)` — starts chapter 1 in a book with no chapters: `\c 1`
  and optional empty verses after the book's front matter, the same place the `\` menu's `\c` puts
  it. The verses are left out when the chapter content already holds anything (text, a verse, a
  note, a milestone or a figure), which they would otherwise go above. A no-break space counts as
  whitespace in every view. An empty paragraph of verse text, such as `\p` or `\q1`, takes the
  verses inside it (`\c 1 \p \v 1 …`); an empty section heading, `\b` or `\d` keeps them above it.
  A book that is all front matter, as a new book is, gets them in a new `\p`, as does one whose
  content starts with blank text in no paragraph, such as an empty document. Returns `false`,
  changing nothing, outside chapter 1 or once the document has a chapter.
- `MarkerMenuContext.canInsertChapter` — set in chapter 1 of a document with no chapter yet, where
  `getMarkerMenuItems` offers `\c`.
- `EditorOptions.onUnstorableTextRemoved`, with the types `UnstorableTextRemovedHandler`,
  `UnstorableTextRemoved` and `UnstorableCharacter`: called once per paste, drop, keystroke, delete,
  transpose or drag-move in a view whose `markerMode` is `"hidden"` that removed or refused `\` or
  `//`, with its `source` and what was `removed`, so the host can tell the user why text is missing
  or why a delete or move did nothing. Never called in Standard or Markers view.

### Changed

- **Every annotation paints as CSS classes on a real element.** Display bytes an annotation holds
  in part (a marker glyph, a verse number, a note caller, an attribute run) are cut into sibling
  pieces of their own class and painted with the class names a `<mark>` gets, and a read-only glyph
  paints sub-spans of its rendered text. The CSS Custom Highlight painter and its translation of a
  host's class rules are gone, so `::selection`, borders and padding now apply to everything an
  annotation paints. `:hover` applies per element: hovering one piece lights only that piece.
- **Setting or removing an annotation adds no undo step**: it joins the current one. An undo
  or redo of that step reverts or replays the annotation change with it, silently: an annotation
  set or removed before the edit an undo reverts comes back or goes again, and a redo after a host
  changed an annotation puts back the annotations as they were when the step was recorded. A host
  re-applies its annotations on the next change.
- **A copy of annotated text carries no annotations** in `text/html` or
  `application/x-lexical-editor`, wherever those flavors are Lexical's own (Standard view's
  fallback and the hidden-marker views): they are written from the document with its marks and
  pieces taken out.
- **`usj-nodes.css`:** the grey verse badge is drawn only in the views without editable markers
  (`.formatted-font:where(:not(.marker-editable)) .verse`), so an annotation's background shows on
  a Standard view verse number; `.note.collapsed mark` draws no box beside a collapsed note's
  caller; and every piece of a cut attribute run lifts together on hover. A host that vendors its
  own copy of `usj-nodes.css` needs these rules.
- **Paste as Plain Text pastes prose in Standard view and its footnote editors.** Ctrl+Shift+V, the
  context menu's Paste as Plain Text and `EditorRef.pastePlainText` convert USFM on the clipboard
  to the text a Formatted-view copy of it writes: a note's words go inline, and markers, verse
  numbers and figures leave no text (an optional break stays `//`). A copy with no prose, such as
  `\v 5 ` alone, pastes nothing. Paste (Ctrl+V) is unchanged, and so is Paste as Plain Text in the
  other views.
- **A paste over a range across a char span's edge replaces only the selected text**, in the views
  that hide markers, as typing over one already did. It used to pull the text after the range into
  the span, and with nested spans put it ahead of the text it followed.
- **Invisible characters are typed, pasted and copied as in Paratext 9, in every view.** A
  zero-width no-break space (U+FEFF) the user types, pastes or drops is dropped, whatever
  `ViewOptions.allowInvisibleCharacters` says, since Paratext 9 removes every one when it saves;
  one the document already holds is kept. With the option off, a no-break space (U+00A0) typed as a
  character goes in as a space outside Standard view too (the author's no-break space is typed as
  `~`), and a view that hides markers copies a stored no-break space as `~` in its plain text; its
  html and internal flavors keep U+00A0, which its own paste reads back as the no-break space. A
  pasted U+00A0 is still a no-break space, and with the option on a typed or copied one is still
  itself.
- **Delta ops carry a milestone under `ms`**, the key `OTEmbedTypes` declares and
  `isInsertEmbedOpOfType("ms", op)` finds (`{ insert: { ms: { style: "qt-s", sid: "q1" } } }`);
  they carried it under `milestone`. `applyUpdate` and `replaceEmbedUpdate` still accept
  `milestone`, so ops from earlier builds keep their milestones.
- **Standard view turns incoming control characters into spaces.** Every C0 control character but
  U+0000, tab, line feed and carriage return in a loaded document (text and attribute values) or
  applied delta ops becomes a space, so none can be saved as the stand-in for a no-break space.
  Paratext's reader (`ScrText.ProcessBookOrChapterText`) makes the same of every one of them, so a
  project's text never holds one.
- **Control characters the user types, pastes or drops go in as spaces, in every view.** Every C0
  control character but tab, line feed and carriage return (U+0000 included) becomes a space, as
  Paratext's reader reads it when the text is next opened; text the document already holds is never
  changed, and text an input method is composing is left alone. The editors keep two for
  themselves: Standard view's stand-in for a stored no-break space (U+001A) and a marker settle's
  display-only line break (U+000B).
- **A drop into Standard view goes in as a paste of the same data does** (`\c`/`\id` stripped,
  no-break spaces resolved positionally, lines replayed), instead of through Lexical's own
  insertion, and a drag out of Standard view carries the same USFM text and html a copy writes.
- **`generateUsjCss` names `PlatformEditorNbspStandIn` first in every `font-family` it emits.**
- **The editor hands back every document at the USJ `version` it was given.** `getUsj()`,
  `onUsjChange` and every settled read report the `version` of `defaultUsj` or of the latest
  `setUsj` document (`USJ_VERSION` when it has none), instead of always `USJ_VERSION`, so a host
  that writes the USJ back with `usjToUsxString` gets the version its source served. A `setUsj`
  whose document differs only in `version` reloads, as any other differing document does. Loading
  a document whose version is not `USJ_VERSION` no longer logs a warning.
- **A book with no chapters can start chapter 1 from the `\` menu.** In chapter 1 with no chapter
  yet, the menu offers `\c`; picking it, or `EditorRef.insertMarker("c")`, inserts `\c 1` after the
  book's front matter (the `\id` line, running header, table of contents, titles and introduction)
  and before the first paragraph that needs a chapter, such as a `\s1` or a `\p`, whatever the
  caret position. `\c` stays out of the Enter menu, and out of the `\` menu in every other chapter,
  which already has its marker. `insertMarker("c")` used to do nothing in the `\id` line.
- **Paragraphs the editor creates in the paragraph-structure view get their gutter marker.** An
  Enter split or a multi-line paste used to create a paragraph with no marker glyph, which the
  marker-prefix guard then reset to `\p`; the new paragraph now keeps its marker (an Enter in a `\li2`
  makes another `\li2`) and shows it in the gutter, where it can be selected. Like a split in any
  other view, it drops the space the split leaves at its start. A paragraph-style change made with
  the caret in the paragraph (not its selected marker) now drops that paragraph's leading spaces
  too, as the formatted and standard views already did.
- **Backspace at the start of a line with no verse number merges it into the paragraph before**, in
  the paragraph-structure view, as removing its selected marker does. It used to delete the line's
  gutter glyph and reset its marker to `\p`. `"guarded"` asks for a second press, and
  `"protected"` refuses it.
- **`"guarded"` refuses a keyboard delete of a chapter marker**, in the views that hide markers:
  Delete at the end of the block before `\c N` used to remove the chapter on one press, and now
  leaves the document as it was. So do Backspace at the start of a paragraph after a chapter that
  has nothing to merge into, Delete in the blank line between two chapters, and a word or line
  delete from those carets. An empty paragraph beside a chapter can still go where it could: see
  below. `"protected"` already refused these, and `"off"` and Standard view, where the chapter line
  is editable text, are unchanged. `data-verse-delete-kind` is never `chapter`.
- **`EditorRef.copy()` and `EditorRef.cut()` with nothing selected now leave the clipboard alone.**
  Previously either one, called at a collapsed caret or with no selection, still wrote to the system
  clipboard — it put a lone `#` there, because `@lexical/clipboard` synthesizes a copy event by
  appending a hidden placeholder element and declines to fill it in before suppressing the browser's
  own copy. A host calling `copy()` speculatively therefore destroyed whatever the user had on the
  clipboard. The signatures are unchanged, so this arrives with no compile-time signal: a host that
  worked around the old behavior (clearing the clipboard first, or reading it back and treating `#`
  as empty) should drop that workaround.
- **Standard view's `text/html` clipboard flavor now carries the same USFM bytes as `text/plain`.** It was
  Lexical's DOM export, which is lossy in two independent ways: `ImmutableNoteCallerNode.exportDOM` puts a
  collapsed note's caller in a `data-caller` attribute with no text, and `UnknownNode.exportDOM` returns a
  null element for every kind, which stops the html walk before the construct's own display children. A
  consumer that reads the fragment's text as USFM — Paratext 9 does — therefore received notes with an empty
  caller and no figures, sidebars, peripherals, refs or optbreaks at all. The flavor is now the selection's
  USFM, HTML-escaped, one `<p><span style="white-space: pre-wrap;">…</span></p>` per line, so both readable
  flavors decode to one document. `application/x-lexical-editor` is unchanged, so an internal paste keeps its
  node-tree fast path. A host that parsed the old export-shaped html (reading `data-caller`, `data-marker` or
  node class names out of it) must read the USFM text instead.
- **A structure-protected editor's pastes now get the same byte normalization as an unprotected one.**
  With `structureProtectionMode: "protected"` the Standard-view paste handler used to decline outright,
  handing every paste to `StructureKeyboardPlugin`'s html sanitizer — which reads `text/html` only. That
  made the protected mode strictly less safe than the unprotected one: a pasted `\c 7` was never
  stripped, so it created a second chapter node and every later save failed in the data provider; NBSPs
  were never normalized positionally; and a Paratext 9 clipboard's note was never decoded. The handler
  now owns a protected paste too. Two things still differ under protection: a selection
  `StructureKeyboardPlugin` refuses to replace (a range spanning a paragraph boundary, or containing a
  verse marker) is declined so that refusal keeps one owner, and a multi-line payload's newlines become
  single spaces instead of paragraph splits, so a protected document never gains a block from a paste.
- **A Paratext 9 clipboard's `text/html` is now decoded to USFM on paste, and wins over that clipboard's own
  `text/plain`.** P9 writes `text/plain` as the selection's visible text and keeps the USFM its own paste
  reads in `CF_HTML`, as escaped `<!--usfm:…-->` comments, so pasting a P9 footnote inserted the caller glyph
  alone and lost the note. Every other source's `text/plain` still wins whenever present: the decoder
  recognizes P9's html by signature (a `usfm:` comment, or an element carrying both a `usfm_<name>` class and
  `usfmopen`/`usfmclosed`) and declines everything else, this editor's own html included.
- `EditorRef.insertMarker` returns `string | undefined` (was `void`) — the created node's key.
- `NoteCallerOnClick` takes a 7th parameter, `getNoteIndex: () => number | undefined`.
- **Marker menu descriptions no longer carry the `(basic)` token.** `usfm.sty` marks commonly-used
  markers by appending `(basic)` to the description; that token is metadata, and hosts render
  `description` as the visible label, so it was reaching users as "Introduction prose paragraph
  (basic)". `MarkerMenuItem.description` is now the description without it. **The information is not
  lost — read `MarkerMenuItem.isBasic`**, which is still derived from the original description.
- `getUsj()` returns the settled document in editable marker modes. When nothing is pending and no
  transient input is declared it short-circuits to the previous behavior, so the other view modes are
  unaffected.
- A click on a paragraph's gutter marker selects the marker instead of moving the caret to the
  paragraph's text. Book (`\id`) and table markers still move the caret, and so does any click in a
  read-only editor, which puts it past the paragraph's leading verse number.
- **While a paragraph marker is selected there is no text range.** Every marker selection fires
  `onSelectionChange(undefined)`, and `EditorRef.getSelection()` returns `undefined` where it used to
  return a caret. A host that derives the current paragraph from them must also read
  `EditorRef.getSelectedParaMarker()` (or `onStateChange`'s `blockMarker`), or its paragraph controls
  will act on a stale caret. `getSelectedParaMarker()` reads the committed state, so call it after
  `onSelectionChange` returns rather than inside it.
- `EditorRef.focus()` returns keyboard focus to the editor while a paragraph marker is selected;
  Lexical's own focus handling did so only for a text range.
- `EditorRef.formatPara` accepts a selected paragraph marker: it retags that paragraph in place —
  keeping its attributes and identity — and keeps the marker selected.
- **A Standard-view copy whose selection cuts through an opaque construct — a figure, sidebar,
  periph, ref, table or optbreak — no longer writes the private `application/x-lexical-editor`
  flavor.** That flavor carries a construct WHOLE and cannot carry part of one: a construct's text is
  token-mode, which `@lexical/selection` refuses to slice, so a caption selected from its third
  character to its seventh went on the clipboard as a COMPLETE figure — wrapper, attributes and the
  whole caption — while the two readable flavors carried the four selected characters. Pasting that
  through a native paste event inserted a second figure, and a save persisted it. `text/plain` and
  `text/html` are unchanged and still carry exactly the selected bytes. A host that reads the private
  flavor off the clipboard must handle its absence for such a selection; a host pasting through
  `navigator.clipboard.read()` (the editor's own Ctrl+V and context-menu Paste) sees no change, since
  that API never exposed the flavor.
- **A Standard-view copy whose selection touches a book or chapter line no longer writes the private
  `application/x-lexical-editor` flavor either.** A native paste event rebuilt the copied
  `ChapterNode`/`BookNode` from it verbatim, past the `\c`/`\id` strip every text paste gets, and a
  second chapter node made every later save of that chapter fail. The readable flavors are unchanged.
- **The read-only Markers view (`markerMode: "visible"`) now copies USFM.** Its copy used to be the
  display text — no note caller, no space after a char marker, no verse or chapter numbers, no
  figure markers, and a note layout's spacer NBSPs — so pasting it anywhere produced broken USFM.
  It now writes the same bytes a Standard-view copy of the same range writes, in `text/plain` and
  `text/html`, and no `application/x-lexical-editor` flavor. A cut in a read-only editor copies and
  removes nothing.
- **A structure-protected editor's cut of a selection `StructureKeyboardPlugin` refuses to replace is
  now refused whole.** With `structureProtectionMode: "protected"`, the Standard-view cut handler
  claimed the cut ahead of that refusal and removed the range — a paragraph boundary or a verse
  marker included. It now declines, as the paste handler already did, so nothing is copied or
  removed.
- **The views that hide markers leave `\` and `//` out of a paste, drop or typing, and keep the
  rest.** A paste or drop holding any `\` or `/` was refused whole, so a URL or "and/or" could not
  be pasted. Now each `\` is removed, then each `//`, then a `/` that would touch a `/` already in
  the document; a lone `/` stays (`https://example.org` goes in as `https:example.org`). A typed
  `\` or a `/` beside a `/` is refused at the keystroke. Marker glyphs in pasted html are left out.
  The Markers view still refuses `\` and `/`; Standard view is unchanged. See `docs/clipboard-semantics.md`.
- **The views that hide markers refuse a delete or cut that would join two `/` into `//`.**
  Deleting `b` from `a/b/c` saved `a//c`, which USFM reads as an optional line break, so the view
  showed `ac` after the next load. Such a delete (Backspace, Delete and their word and line chords,
  a selection delete, a cut, a paragraph join, the removal half of a drag-move) now does nothing and
  reports `source: "deletion"`. An optional line break counts as the `//` the file stores; a `//`
  already in the text is left alone. Standard view is unchanged. See `docs/clipboard-semantics.md`.
- **A drag-move within the editor, in the views that hide markers, lands where it was dropped, or
  is refused if it would lose a `/`.** Dragging the lone `/` out of `a/b` to just after `c/` saved
  `ab c/`, and a move within one line landed at the start of its text node. Such a move now goes in
  at the drop point as one undo step, and one that would lose a `/` where it lands does nothing and
  reports `source: "move"`. A copy-drop and a drop from another program keep the filter. See
  `docs/clipboard-semantics.md`.
- **The views that hide markers refuse a transpose that would join two `/` into `//`.** macOS
  Ctrl+T in `/x/` with the caret before the second `/` would have saved `//x`. Such a transpose now
  does nothing, keeps the caret, and reports `source: "typing"`; any other transpose goes ahead.
- **A copy in the views that hide markers is read back only by those views.** Its node copy
  (`application/x-lexical-editor`) is tagged with the namespace `"platformEditor/hidden-markers"`,
  so a copy from Standard view pasted into one of them, or the reverse, goes in by its html or plain
  text. It is not written for a selection with an end inside a construct the view hides (a figure,
  an optional break, a table). Where written, `text/html` also carries it, in the attribute
  `data-platform-editor-node-copy` of a `<span>` around the html's own content; what the html shows
  is unchanged. A node copy a view that hides markers would not write — a node it never holds, or
  holds elsewhere (a note caller outside its note), a field it never holds (a marker with a space, a
  verse number holding `\v`, a styled text, an attribute named for a field the save writes or for `style`, a node state the editor does not define or a value it would not keep as it is), or nesting deeper than 32 levels — goes in by its html
  or plain text instead, since any web page can put one in its html. See
  `docs/clipboard-semantics.md`.
- **Standard view's and the Markers view's `text/html` carries one new attribute**, the empty
  `data-platform-editor-marker-text` on its first `<p>`, which tells a view that hides markers that
  the text is USFM. The text a consumer reads is unchanged.

### Removed

- **`<Marginal />`**, deprecated in favor of `<Editorial />`, and everything only it used: the
  `MarginalProps`, `MarginalRef`, `Comments`, `CommentBase` and `Thread` types, the comments panel
  and its stylesheets, and the deprecated `UsjNodeOptions.addMissingComments` option with its
  `AddMissingComments` type. Migrate to `<Editorial />`, which takes the same props and ref without
  the comment additions (`onCommentChange`, `showCommentsContainerRef`, `setComments`, and the
  `comments` argument to `onUsjChange`). `zmsc-s` / `zmsc-e` milestones are no longer turned into
  comment marks: they load and save as ordinary milestones, so JSON paths count them like any other
  node.
- The optional `yjs` peer dependency, and the `@lexical/yjs` and `@lexical/text` dependencies.

### Fixed

- **Problems found while loading a document are logged once, not once per occurrence.** An
  unknown or unexpected marker, a marker with no type, and verses the block verse layout cannot
  group were each reported to the `logger` every time they appeared, so a resource that repeats one
  (a UBS Handbook repeats some thousands of times a book) buried everything else in the host's log.
  Each distinct message is now logged once for as long as the editor's module is loaded; in
  Platform.Bible that is once per web view. The message text is unchanged.
- **The editor's clipboard shortcuts work on keyboard layouts whose letters are not Latin.** On a
  Russian, Greek or Arabic layout, Ctrl+C, Ctrl+X, Ctrl+V and Ctrl+Shift+V (Cmd on macOS) were not
  taken by the editor, because the key reports its own letter; the browser handled them instead,
  so Ctrl+Shift+V pasted without the editor's plain-text handling. They are now matched by the
  physical key, as Latin layouts type that letter on it.
- **A marker settle keeps the Unicode line separators (U+2028) a paragraph holds.** Typing a marker
  into such a paragraph, or any edit whose settle re-reads its text, dropped each U+2028, in
  Standard view and the Unformatted view. They stay characters, as in Paratext 9.
- **A Standard-view copy whose selection ends on the editor root between two paragraphs copies
  that last paragraph.** It wrote none of the paragraph's text, so a cut and paste back left it
  empty. No gesture in Standard view is known to end a selection there; code that sets one can.
- **A paste the browser delivers itself pastes as Ctrl+V does in the views that show markers**
  (Standard, the Footnotes pane's row editor, Unformatted, Markers). macOS's Edit > Paste,
  Shift+Insert and a `PASTE_COMMAND` carrying the editor's node copy took Lexical's node-tree path,
  which threw on a cut collapsed footnote, put a paste meant inside a note after it, and showed a
  pasted marker it did not save. They now take the html and plain text, as Ctrl+V does; the views
  that hide markers still read their own node copy.
- **Select All, then copy, cut or paste, keeps one book line and one chapter line in the views that
  hide markers.** Under `"off"` and `"guarded"` structure a copy of Select All pasted at the end
  added a second chapter, so every later save of the chapter failed, and a paste over Select All or
  a cut and its paste back lost the chapter line, the book line's text and every pasted note's
  `\cat`. No paste or drop there inserts a book or chapter line now, and a cut or a paste over a
  selection keeps the ones it runs across. Select All, cut, then paste back restores the document,
  front matter included, and typing, Enter or a drag-move over Select All keeps both lines. A copy
  starting partway into a front matter line joins the line before the chapter line. Standard view
  is unchanged. See `docs/clipboard-semantics.md`.
- **A copy from the block-verse layout pastes as normal paragraphs.** Its node copy carried one
  fragment per verse, so a paste into paragraph-structure started a paragraph at each verse and
  could leave an empty `\p`. The fragments of one paragraph are rejoined; what the column shows,
  and its plain text and html, are unchanged.
- **A copy from a view that shows markers pastes into a view that hides them without its markers.**
  Standard view, the Markers view and the Footnotes pane's row editor write USFM as html and plain
  text, so a copy of `1 \ft TR and ` saved as `1 ft TR and `, a marker's name as a word of
  Scripture. Such a paste now loses its marker tokens (`1 TR and `), with no
  `onUnstorableTextRemoved` report for them, and its book line and chapter tokens go whole, so a
  whole-chapter copy adds no book code, chapter number or empty paragraph. Another program's paste
  is unchanged.
- **A copy or cut of only a paragraph's gutter marker glyph writes nothing** in the views that hide
  markers, and the cut removes nothing. Double-clicking the glyph and copying or cutting wrote its
  text, such as `\q1 `.
- **A copy or cut of a range inside a collapsed note takes the whole note.** Such a range copied
  part of the note (`\f - \cat things\cat*`) while the cut removed all of it, so a cut pasted back
  lost the rest of the note. A copy leaves the selection where it was.
- **Under protected structure, a drop lands where it is dropped.** It went in at the selection,
  which at a drop is still what was dragged, so a drag-move within the editor moved nothing and a
  copy-drop or a drop from another program replaced the selection. A move within the editor is now
  made as in the unlocked views, and a drop point that would replace structure is refused.
- **Under protected structure, a paste whose paragraphs are all filtered out inserts nothing**, as
  it does where structure is not protected. A paste of paragraphs each holding only `\` over a
  figure replaced the figure with the space put between the paragraphs, without calling
  `onHiddenContentDelete`.
- **A line with no paragraph marker keeps the breaks Enter and a paste put in it.** In the blank
  line after a chapter line, or in text USFM holds with no marker, typing `one`, Enter, `two`, or
  pasting those two lines, showed two lines but saved `onetwo`. A split there now starts a `\p`
  paragraph, in every view, and a marker picked from the Enter menu there (`splitParagraphWithMarker`)
  starts a paragraph of that marker. Under `"protected"` structure Enter there is refused and a
  paste's lines join with one space, as before.
- **Shift+Enter is Enter, and a line break is never saved as nothing.** Shift+Enter in `one|two`
  showed two lines and saved `onetwo`, in every view. A line break requested any way (Shift+Enter,
  macOS Ctrl+O, a `beforeinput` `insertLineBreak`, a typed `\n`) now runs Enter, as in Paratext 9,
  and is refused where Enter is refused. A line break a paste or drop brings in splits the
  paragraph, or, where it cannot be split (`"protected"` structure, a note, the `\id` line), is a
  space (nothing beside whitespace). In the views that hide markers a pasted lone carriage return is
  a line break too. A view without spacing (`hasSpacing: false`) keeps the line breaks that are its
  layout. See `docs/clipboard-semantics.md`.
- **Text inserted as one string holding a line break no longer keeps it as a character.**
  Dictation, autocorrect, a yank or an extension's insertion could leave `\n`, `\r\n` or a lone
  `\r` in the text, shown as two lines and saved as a space. Each such line break now goes in as a
  pasted one does (a paragraph split, or a space where it cannot split). Text an input method is
  composing is left alone. U+2028 and U+2029 are not line breaks and stay characters, as in
  Paratext 9.
- **Ctrl+V, Ctrl+Shift+V, the context menu's Paste items and `EditorRef.paste`/`pastePlainText`
  handle a failed clipboard read.** A refused or failed read was an unhandled promise rejection; it
  is now logged at `warn` to the `Editor`'s `logger`. An empty clipboard pastes nothing, and nothing
  is pasted into an editor that became read-only during the read. The `alert` for a denied
  clipboard permission, which never showed, is gone. Paste as Plain Text reads the clipboard once.
- Under `"guarded"` structure protection, Delete at the end of a paragraph right before a sidebar
  (`\esb`) is refused, as it is before a chapter. It used to merge the sidebar's first paragraph
  into the paragraph before it, out of the sidebar.
- In Standard view, Delete just before a figure or sidebar, or Backspace just after one, does
  nothing, in every structure protection mode, as it already did in front of a table. The second
  press used to delete a figure's caption, or (without structure protection) pull a sidebar's
  first paragraph out of the sidebar.
- `onStateChange` now fires when the caret moves into text outside any paragraph marker (an
  implied paragraph), with `blockMarker` set to `p`. It used to stay silent there, so a host kept
  the previous block's marker, often `id`, and scoped its character-marker menu to `\id`.
- `EditorRef.formatPara` with a selection from the `\id` line into verses outside any paragraph
  marker now retags those verses too. It used to split the `\id` line and leave the verses with no
  paragraph marker.
- `EditorRef.setAnnotation` and `removeAnnotation` no longer drop an annotation requested while a
  document load is pending — at mount, after `setUsj`, or once the editor re-renders with a new
  `options.view` or `logger`. Both wait until the load finishes, keep their order with each other,
  and run after any other ref call made alongside them; only the last of several calls for one
  annotation runs, and a removal that replaces a waiting set still reports it through `onRemove`.
- Undoing an edit that restores a char span's separator (its no-break space after the glyph) sends
  the separator to the host as U+00A0, not a space, so the span gains no leading content space.
- A delta applied in Standard view places the ops after an inserted char span correctly. An insert
  that merged into a nested span measured the whole span, so later ops landed too far along; and an
  empty char insert counted its placeholder no-break space twice, shifting later ops by one.
- `EditorRef.getOpsAfterNote` reports an empty char span after a note as one empty-span op, not two.
- Applying a character style to a selection that is exactly one stored no-break space keeps that
  `~` inside the new span in the views that render no marker glyphs; it saved an empty span and lost
  the `~`.
- Removing the paragraph after a blank line (`\b`) with an applied update, e.g. a host or remote
  delete, leaves the blank line's marker as it is; it took the removed paragraph's marker. Joining
  the two paragraphs by editing still keeps the second paragraph's marker.
- Ctrl+V and Ctrl+Shift+V no longer paste into a read-only editor (`isReadonly`, e.g. a preview or a
  resource text). `ClipboardPlugin` listens for its shortcuts on the editor root itself, outside
  Lexical's read-only gate, so the clipboard was inserted and reported through `onUsjChange`. A
  read-only editor still copies on Ctrl+C; Ctrl+X no longer dispatches a cut there.
- In Standard view, a no-break space in an attribute value (a char span's `|lemma`, a milestone's
  `who`, a figure's `src`, a note's `\cat`, a verse's `\va`/`\vp`, a chapter's `\ca`/`\cp`) shows
  as a blank the width of a space, whatever `ViewOptions.allowInvisibleCharacters` says, and stays
  a no-break space through a settle of its paragraph and an edit to the value; it was saved as a
  plain space. A `~` in an attribute value stays a `~` under either setting, as Paratext 9 keeps
  it: Paratext reads `~` as a no-break space only in body text. With the option off, a settle of
  the value's paragraph saved the author's `~` as U+00A0. Unformatted view's settle keeps both too.
  A copy writes an attribute value's no-break space as U+00A0 under either setting; a paste reads
  it the way it reads any pasted U+00A0, with the caret inside the value too, so with the option off
  it comes back as `~`, as Paratext 9 pastes one. The bytes an unwrapped span leaves behind are body text, and spell a no-break space
  as body text does.
- An input method or dead key composing over a selection that crosses a char span's edge or a
  collapsed note, in a view that hides markers, now takes only the selected text, as typing does:
  the text after the selection stays where it was instead of landing in the span or the note.
- Pressing Enter just before a space that a no-break, ideographic or zero-width no-break space
  follows no longer removes that character along with the space; Paratext 9 keeps it after a marker.
- A newly inserted verse number now gets the caret at the start of the new verse's content, the
  same place verse navigation puts it, so typing starts the new verse. At the end of a paragraph,
  for example after the last verse of a chapter, typing used to extend the verse before it; right
  before a footnote, the caret went into the footnote, and in Standard view the typed text was lost
  from the saved document.
- In views that hide markers, an empty paragraph right after a chapter can now be deleted with
  Backspace or Delete. When it is the only paragraph in its chapter, it leaves a blank line with no
  marker, where a marker can be picked with the `\` menu or `formatPara`. A blank line left empty
  saves as nothing, and a chapter with no line after it now loads with the same blank line, so a
  click below the chapter number no longer puts the caret before the chapter. Deleting an empty
  paragraph next to another paragraph, by Delete inside it or by Backspace from the start of the
  paragraph after it, now removes the empty one instead of moving the other paragraph's text under
  its marker. None of this applies in Standard view, where markers are editable text.
- Copying or cutting text in a hidden-marker view (Formatted, Paragraph Structure, Block verse) no
  longer puts the NBSP spacers it shows around a collapsed note, or an empty span's placeholder,
  into `text/plain`, so a footnote pasted with Paste as Plain Text no longer has two spaces at each
  end. One ordinary space now separates a note's text from the text around it, where neither side
  already has whitespace. A stored no-break space is still written as `~` when invisible characters
  are not allowed. `text/html` and the internal flavor still hold the spacers, as the editor's own
  paste reads them back, and are written without annotations (as under Changed). These views'
  copies and cuts are now written by the editor rather than by Lexical's rich-text handler.
  Lexical's handler still takes a range with no text to copy (a lone verse number, or only spacers
  or placeholders), and writes it as before.
- A text node holding only zero-width spaces that the author typed (a line-break opportunity in
  Thai, Khmer and Lao), which an annotation or other split leaves in a node of its own, is now kept
  by `getUsj()`, sent in delta ops, and counted in annotation and OT positions. It used to be taken
  for the editor's caret placeholder and dropped, which put every later op one unit early relative
  to the saved document. Only the editor's own marked caret host is left out now.
- Placing the caret in an empty verse no longer moves the next verse number onto a new line, and the
  caret is drawn right after the empty verse's number. The verse holding the caret now carries
  `psc-empty-text-active` instead of no class, and its caret host carries `data-caret-host`. A host
  that vendors its own copy of `usj-nodes.css` needs the `psc-empty-text-active` and
  `[data-caret-host]` rules and the `--psc-empty-verse-ellipsis-width` variable in it, or it keeps
  the old reflow.
- A paragraph that `applyUpdate` creates keeps a space at the start of its text. The editor used to
  drop it as it does for an Enter split, without reporting the change, so the document fell one
  character out of step with the ops applied.
- Changing the paragraph style with the caret at the end of a paragraph whose text starts with a
  space no longer throws. Dropping that space left the caret past the end of the shortened text.
- The caller of an unclosed note (which renders expanded, its caller as text) can be deleted; the
  note keeps an empty caller and shows both separators (`\f  \fr …`), as Paratext 9 does.
- Typing a note's own closer (`\f*`) into an unclosed note closes it there; what followed the
  closer moves after the note. The note stays the same node, so `onUsjChange` does not report it as
  an inserted note.
- After typing an undeclared marker (`\df `) the caret stays where it was typed instead of landing
  in the next closing glyph.
- A drag across a protected note shell that is typed or deleted over leaves the shell intact.
- In a note editor that protects the note's shell (`isNoteShellEditable: false`), a forward Delete
  with the caret just before the note no longer removes its opening glyph and unwraps the note;
  a forward Delete with the caret right after the caller deletes the content that follows it; and a
  forward line delete in content that wraps onto more lines stops at the end of the visual line
  rather than at the note's closer.
- Typing a note's own closer (`\f*`) in a view that shows the note expanded (Unformatted) leaves the
  caret after the note, so what is typed next joins the paragraph instead of the note's last run.
- `selectAfterNote` on a note that ends an unclosed char span (`\wj … \f + …\f*` with no `\wj*`)
  leaves the caret after the note instead of inside its hidden content.
- Text typed right after a note's closing glyph (`\f*Z`) moves after the note as it is typed, the
  way text typed after a char span's closer already did, instead of going into the glyph and being
  lost on save. A browser puts the caret there when it reads back a caret at the end of a line a
  note ends: clicking at the end of such a line in Unformatted view, or typing after closing a note
  that ends an unclosed char span.
- A selection that reaches into a collapsed note (select to the end of the document from a paragraph
  that a footnote ends) takes the whole note, since only its caller is on screen. Copying it
  carried `\f + ` with the note's content missing, and cutting or typing over it left half a note.
- End, Ctrl+End and Cmd+Down in a block that a collapsed note ends leave the caret past the note.
  The browser selected the note instead, so the next typing, paste or deletion replaced it.
- `getNoteOps`, `getOpsAfterNote` and `takeOpsAfterNote` no longer break an update in progress when
  a host calls them from a callback that runs during one.
- Standard view saves spaces at the start of a note's content as part of the caller's separator
  (`\f +  text` saves as `\f + text`, as Paratext 9 reformats it), so a space typed after an
  expanded note's caller no longer becomes note content. A note with a category keeps a space after
  its `\cat*`, and a no-break space (`~`) stays.
- A forward Delete through an opening glyph removes one character at a time: the press that
  removes the glyph's last character keeps its separator as the text's own space and leaves the
  caret where it was, instead of also removing the separator and jumping to the end of the span.
- Backspace, a word delete or a line delete with the caret at a protected note shell's trailing
  edge (`isNoteShellEditable: false`) no longer removes the caller; such a delete is refused or
  stops at the shell's edge.
- A note's closing glyph is protected where its shell is (`isNoteShellEditable: false`): a caret
  in, on or past the closer moves to the end of the note's content, and Backspace, forward Delete
  and typing over a range can no longer remove or prepend to it.
- An undeclared marker typed in a note that has a `\cat` run stays a sibling of the run it ends,
  instead of being spliced back inside the open `\ft` (shown as `\+df`) with the caret landing on
  the `\cat`.
- `onUsjChange` reports `insertedNodeKey` only for a node the change added. An edit inside an
  existing note (an unclosed note, which renders expanded) was reported as inserting that note.
- Applying a note to an editor that shows it collapsed keeps text written directly in the note
  (`\f + x\ft a\f*`); it was replaced by the collapsed layout's spacer.
- A selection reaching into a protected note shell (`ViewOptions.isNoteShellEditable: false`) is
  narrowed to the note's content, so typing or deleting over it can no longer remove the shell.
- Clicking or arrowing past a collapsed note that ends an unclosed char span leaves a visible caret
  after the note instead of losing it.
- Deleting the backslash of a char marker the stylesheet does not declare turns it back into text,
  as it does for a declared marker.
- Typing into an EXPANDED note that holds no content at all (`\f + \f*`) makes what is typed the
  note's content (`\f + text\f*`, no run marker added), where the note's caller is protected from
  typing (`isNoteShellEditable: false`, as in a host's note editor). The keystroke used to land in
  the closing glyph's bytes: shown, but never saved. `selectNote` on such a note puts the caret
  there, instead of leaving it wherever it happened to be.
- A caret-guard repair (an empty verse or note given a caret host, a caret moved past a trailing
  note) no longer leaves its cursor-change tag pending, which made the next keystroke read as a
  caret move and never reach `onUsjChange`.
- In the paragraph-structure view, a guarded two-step paragraph merge no longer leaves the merged
  paragraph's gutter marker in the middle of the paragraph it joined.
- In the paragraph-structure view, Undo after a guarded two-step delete removes an empty paragraph
  (an empty `\b`) brings the paragraph back. It used to fold the removal into the undo step before
  it, so Undo either did nothing or also took back the edit before.
- Redo works after an Undo leaves the caret beside an empty verse or a trailing note. The invisible
  caret host the editor gives such a caret no longer becomes an undo step of its own, which cleared
  the redo history.
- In the paragraph-structure view, Enter at a word break (`In| the`) no longer leaves the break's
  space at the start of the new paragraph: `getUsj()` reports `the`, as the other views do, where it
  reported ` the`.

- In Standard view, the USJ positions the editor reports and accepts (selections, annotations)
  after a milestone, a verse's `\va`/`\vp`, or a chapter's `\ca` were one content item too far:
  the wrapper that carries the attribute display run was counted as content.
- The attribute-run hover color resolves against the host's `--foreground` instead of a fixed
  near-black, which was all but invisible against a dark theme.
- The in-editor marker menu no longer swallows modifier chords: a keystroke carrying Ctrl/Cmd/Alt
  while the menu is open closes the menu and reaches its normal handler instead of being appended to
  the filter.
- A marker flagged as unknown or invalid now carries an accessible description and a tooltip naming
  the problem, rather than communicating it through color alone.
- `applyUpdate` (and `replaceEmbedUpdate`, which goes through it) no longer pulls DOM focus into an
  editor that does not hold focus. Lexical reconciles the DOM selection after every commit, and
  setting a DOM selection inside a `contenteditable` focuses it, so a host editing a note in a
  separate editor lost its caret to the main editor on each apply. A focused editor still
  reconciles, and the explicit caret APIs (`focus`, `setSelection`, `selectNote`) are unchanged.
- A caret parked by `selectAfterNote` while the editor was unfocused is where a later `focus()`
  lands. The parking commit's skip-DOM-selection tag no longer outlives it (Lexical keeps a
  selection-only commit's tags for the next commit, so `focus()` focused nothing), and the stale
  DOM selection it left inside the editor is cleared rather than read back over the parked caret.
- `commitPendingMarkerEdits` follows `applyUpdate`'s focus rule: called while another element holds
  focus (a host settling this editor as the user leaves it), it no longer writes the DOM selection,
  and with it focus, back into this editor.
- `selectAfterNote` reports the parked caret through `onSelectionChange` when it writes no DOM
  selection, so a host acting "at the selection" (inserting a comment) uses where the caret now is.
- A caret before a verse number reports the verse the chapter actually has before it: `\v 1-2`
  before `\v 3`, `\v 2a` before `\v 2b`, `\v 20` before `\v 22`, rather than the number minus
  one. A scroll-reference navigation to the verse the caret already reports - including verse 0 for
  a heading before verse 1 - no longer moves it.
- `selectNote` on an expanded note whose last run is explicitly closed (`\ft a\ft*`) lands ahead
  of the run's closing glyph, where typing extends the run.
- `selectNoteTextOffset` counts text written directly in a note (outside any `\ft`-style run) and
  never lands inside an unmatched closer's glyph.
- `highlightNote` highlights the caller of a note built expanded (an unclosed note) too.
- `getNoteIndex`, `getNoteKey` and `highlightNote` are safe to call from a callback that runs
  inside one of the editor's own updates, such as `onSelectionChange`.
- A scrRef-driven caret placement (an external navigation, or the caret's own mount-time placement)
  no longer leaves its cursor-change tag pending on the next commit, which could make a marker
  inserted (or a character typed) right after navigating to a new reference read as a caret move
  and never reach `onUsjChange`.
- `commitPendingMarkerEdits`, `applyUpdate`, and `selectAfterNote` no longer leave a stale
  tag-release listener armed when their own update commits nothing at all (nothing pending to
  settle, an empty `ops`, or a stale note key) - it stayed registered and could later strip a tag
  from an unrelated commit.
- A remote `applyUpdate` (while the editor is unfocused) no longer clears a DOM selection that
  already matches what Lexical committed - a selection the user made just before the update lands
  is left alone instead of being wiped with nothing to restore it.
- `selectAfterNote`, called while unfocused, reports the new reference through `onScrRefChange` the
  same way a live caret move would; parking the caret writes no DOM selection to drive that report
  on its own.
- `isFocused()` agrees with the internal focus check every other method here uses: a focused
  decorator inside the editor (a collapsed note's caller button) counts as the user being in this
  editor, not just the root element itself.
- `selectNote` lands at the end of a closed run that holds a nested span, in a note loaded through
  `applyUpdate`, instead of before the span or inside it.
- The right-click menu claims the Escape that closes it (`preventDefault`), so a host listening
  for Escape further along can tell it was spent closing the menu.
- Typing right after an expanded note's editable caller (`\f + `, shell left editable — Standard
  view's Markers view, or any unclosed note) saves what was typed as the note's own content,
  instead of the whole diverged caller slot leaking into content while the caller itself stayed
  `+` in the saved USJ.
- `applyUpdate` keeps a nested char span that opens a run (`\ft \+nd LORD\+nd* said`): it builds
  the nested span with its glyphs inside it, as it already did for one mid-run, and no longer
  loses it. Text continuing a closed run lands inside the run, ahead of its closing glyph.
- The note-shell and trailing-note caret guards release their cursor-change tag after a
  correction, so the keystroke right after it reaches `onUsjChange`.
- Enter inside an expanded note does nothing in a view whose `markerMode` is not `"editable"`. It
  split the paragraph holding the note and left the caret outside it, so what was typed next was
  lost on save.
- Standard view saves no space typed right after a char span's opener (`\nd  things\nd*` saves as
  `\nd things\nd*`), and a span holding only spaces saves empty, as Paratext 9 saves both. The
  screen keeps the typed spaces; a no-break space (`~`) after the opener stays.
- A nameless character marker (`\f + \ft \ b\f*`, which ParatextData reads as `<char style="">`)
  keeps `marker: ""` in `getUsj()` instead of losing its marker, so the USX written from it is the
  USX loaded.
- In the views without a span separator (those that hide markers, and the read-only Markers view),
  an author's no-break space left alone in a char span, after the rest of `\nd ~x\nd*` is deleted
  or typed into an empty span, is saved instead of being dropped as the empty span's placeholder,
  and a note's `\ft ~x` keeps its `~`.
- In the views that hide markers, typing over or deleting a range that crosses a char span's edge
  or a collapsed note takes only the selected text: the text after the span stays outside it, and
  a range starting just before a collapsed note no longer loses the typed text and the rest of the
  range into the note.
- In the views that hide markers, joining a paragraph into an empty `\b` before it (Backspace at
  the paragraph's start, Delete in the blank line, or typing over a range across the break) keeps
  the paragraph, with its own marker, and drops the blank line, as Paratext 9 does. It kept `\b`
  on the joined text, and in the formatted view could delete that text.
- Undo takes back an Enter typed in front of a char span or a note in the formatted view, instead
  of folding it into the step before.
- Delete just before a collapsed note in the views that hide markers removes the note and keeps
  the text around it, instead of throwing and discarding the edit.
- Two alike char spans (same marker and attributes) that a deletion leaves side by side stay two
  spans in the views that hide markers, as in Standard view and Paratext 9. Deleting the space
  between `\w one|x\w*` and `\w two|x\w*`, or joining the paragraphs they end and start, made them
  one word. A span that Enter cut in two is still one span again when Backspace joins the
  paragraphs back.
- Plain text pasted inside a char span or a note stays inside it. Lexical's own paste split the
  span around the text, or put the text after the note.
- Marking the text right after a char span with the span's own marker makes a second span in the
  views that hide markers, as in Standard view and Paratext 9: `\nd` on "God" after `\nd Lord\nd*`
  saved `\nd LordGod\nd*`. A selection that reaches into part of such a span and past it extends
  the span over the selection instead of nesting a copy inside it (Paratext 9 mangles the line
  there).
- Applying a character marker to a selection that starts or ends inside a char span, or holds a
  whole span from the text around it, no longer freezes the editor. A span the selection holds
  whole moves into the new span (`\wj \+nd Lord\+nd* \wj*`), including one selected from its
  opening glyph to its closing glyph in Standard view, which lost the span (`\wj Lord\wj**`).
- Standard view refuses to apply a character marker across a marker border — a selection whose two
  ends sit in different spans, so it holds part of a span's glyphs, or with an end inside a closing
  marker — and logs a warning instead of changing anything. It nested a copy of the span, left an empty span, an unmatched closer or the
  glyph's bytes as text, or lost the span. Marking text beside a span, inside one, or a whole span
  from the text around it still works, and so does applying a footnote or cross-reference content
  marker across a nested span, which closes and reopens the spans it crosses.
- Standard view refuses to apply a character marker to a selection lying inside one marker glyph,
  which holds none of the text, and logs a warning. The glyph's bytes became the new span's text,
  and for a footnote content marker (`\fq` over part of `\ft`) the edit looped until Lexical
  aborted it.
- Applying a character marker to a selection holding a whole note (`\wj` over a verse with a
  footnote in it) moves the note into the new span, its content untouched. It marked the note's
  content instead, and in Standard view replaced the note's `\ft`.
- Marking a whole span together with the text after it keeps the space between them; it moved to
  before the new span, and in Standard view was lost. A selection that starts with a space leaves
  the space outside the new span, where Standard view keeps it; it was dropped from the file there,
  joining the words either side.
- In the unformatted view, a note's `\ft ~\ft*` or `\fk ~\+wj x\+wj*\fk*` keeps its `~` in
  `getNoteOps` and `getEditorDelta`, and through the footnote popover's save and the footnotes
  pane's round trip, which lost it.
- Delta-doc positions after a char span whose whole text is an author's no-break space
  (`\nd ~\nd*`) count that `~`, as the ops stream does; in the views without a separator after the
  opener they were one short, so a keystroke after such a span went out with a retain one too
  small.
- In the views that hide markers, removing or replacing a character marker over a whole span
  selected up to the start of the text after it — where a double-click or drag over the span ends
  — acts on the whole span. Lexical records that end as a child index on the span, which was read
  as a text offset, so `removeCharacterMarker()` over `\add God\add*` left `G\add od\add*`, and removing `\nd`
  from a span holding a nested one changed nothing.
- A copy in the views that hide markers no longer carries text the view does not show: the
  paragraph-structure view's gutter markers (`\q1 `) and a hidden figure's caption. A collapsed
  note's text stays in `text/plain`; a copy over `copyLimit` still writes plain text alone.
- A multi-line plain-text paste or drop under `"protected"` structure in the views that hide
  markers stays in the paragraph at the caret, as an html paste's paragraphs do, instead of making a
  paragraph per line. Its lines join with one space: each run of line breaks becomes one space, or
  nothing next to whitespace, so `x` and a line break pasted before `verse` no longer saves
  `xverse` or a doubled space. Wherever the paragraph cannot be split (the `\id` line, inside a
  note) its lines join the same way under every structure protection, as a pasted html line break
  does there. Each tab in it becomes a space.
- A copy and paste within the views that hide markers reproduces the copied Scripture exactly:
  character and note attributes, note details, milestones, alternate and published verse numbers,
  optional breaks and figures all survive, under every structure protection (`"protected"` still
  joins paragraphs and drops verses and chapters). A cut and paste back of a caption-less figure or
  an optional break restores it. A pasted optional break against a `/` is left out and reported
  through `onUnstorableTextRemoved` as a `//`, since the file stores it as a bare `//`. Html from
  another program is pasted as before.
- A note pasted in the editor opens like the one copied: clicking its caller calls
  `nodes.noteCallerOnClick`, in every view.
- A tab a paste inserts as Lexical's tab node is saved as a space, in every view, as a paste that
  reads the clipboard itself already saved it; it was saved as nothing, joining the words either
  side. A tab inside pasted text stays a tab, as Standard view's own paste stores it.
- In the views that hide markers, an edit that arrives with no keydown (an input method composing,
  macOS Ctrl+H) over a range holding a verse marker no longer bypasses structure protection. Under
  `"protected"` it is refused instead of removing the verse; under `"guarded"` a delete arms the
  two-step confirm, as Backspace does.
- In the views that show a marker glyph on a blank line (`\b`), deleting the empty paragraph after
  it, with Delete or Backspace, leaves the blank line a `\b`. It had taken that paragraph's marker,
  so `\b`, `\q1`, `\p` saved as `\q1`, `\p`.
- In Standard view, the gray box drawn around content the editor does not edit directly (`\fig`,
  sidebars, `\periph`, ...) starts at its opening marker. It had inherited its paragraph's
  first-line indent, so in a `\q` line the opening glyph was drawn past the box's left edge, and in
  an indented line such as `\p` it started after an extra gap.

### Security

- Bundled DOMPurify updated from 3.4.13 to 3.5.1, past its published security advisories
  GHSA-hrxw-jjj6-2g2j (high), GHSA-qm7q-q8h9-jg8q (moderate), and GHSA-cg2g-xh64-v4q7,
  GHSA-mrv2-3pqr-j5jr, GHSA-c6gr-qvv4-5v3f, GHSA-6688-9rhm-gjv2 and GHSA-p98j-92pf-mc4p (low).
