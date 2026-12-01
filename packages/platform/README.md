# Scripture Editor for [Platform](https://platform.bible) using USJ

<div align="center">

[![Build Status][github-actions-status]][github-actions-url]
[![CodeQL][gitghub-codeql-status]][gitghub-codeql-url]
[![Github Tag][npm-version-image]][npm-version-url]

</div>

A Scripture editor React component that works on USJ Scripture data. A utility that converts USX to USJ is also included. It is expected that data conforms to [USJ v3.1](https://docs.usfm.bible/usfm/3.1/).

```mermaid
---
title: Scripture Data — Editor flow
---
graph TB
  DB[(DB)] <-- USX --> C
  C[USX-USJ converter] <-- USJ --> A
  A[USJ-Editor adapter] <-- Editor State --> Editor
```

## Install

```sh
npm install @eten-tech-foundation/platform-editor
```

## Usage

> [!NOTE]
> This is an [uncontrolled React component](https://react.dev/learn/sharing-state-between-components#controlled-and-uncontrolled-components).

> [!NOTE]
>
> - Use the `<Editorial />` component for an editor without commenting features.
> - Use the `<Marginal />` component (DEPRECATED) for an editor with comments (comments appear in the margin).

> [!IMPORTANT]
> `<Marginal />` is deprecated and will be removed in a future release.

```ts
import { EditorOptions, Editorial, EditorRef, usxStringToUsj, UsjNodeOptions } from "@eten-tech-foundation/platform-editor";
import { BookChapterControl } from "platform-bible-react";

const emptyUsx = '<usx version="3.1" />';
const usx = `<?xml version="1.0" encoding="utf-8"?>
<usx version="3.1">
  <book code="PSA" style="id">World English Bible (WEB)</book>
  <para style="mt1">The Psalms</para>
  <chapter number="1" style="c" sid="PSA 1" />
  <para style="q1">
    <verse number="1" style="v" sid="PSA 1:1" />Blessed is the man who doesn’t walk in the counsel of the wicked,</para>
  <para style="q2" vid="PSA 1:1">nor stand on the path of sinners,</para>
  <para style="q2" vid="PSA 1:1">nor sit in the seat of scoffers;<verse eid="PSA 1:1" /></para>
</usx>
`;
const defaultUsj = usxStringToUsj(emptyUsx);
const defaultScrRef = { book: "PSA", chapterNum: 1, verseNum: 1 };
const nodeOptions: UsjNodeOptions = { noteCallerOnClick: () => console.log("Note was clicked!") };
const options: EditorOptions = { isReadonly: false, textDirection: "ltr", nodes: nodeOptions };
// Word "man" inside first q1 of PSA 1:1.
const annotationRange1 = {
  start: { jsonPath: "$.content[3].content[1]", offset: 15 },
  end: { jsonPath: "$.content[3].content[1]", offset: 18 },
};
// Phrase "man who" inside first q1 of PSA 1:1.
const annotationRange2 = {
  start: { jsonPath: "$.content[3].content[1]", offset: 15 },
  end: { jsonPath: "$.content[3].content[1]", offset: 22 },
};
const cursorLocation = { start: { jsonPath: "$.content[3].content[1]", offset: 15 } };

export default function App() {
  const editorialRef = useRef<EditorRef | null>(null);
  const [scrRef, setScrRef] = useState(defaultScrRef);

  const handleUsjChange = useCallback((usj: Usj, comments: Comments | undefined) => console.log({ usj, comments }), []);

  // Simulate USJ updating after the editor is loaded.
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      editorialRef.current?.setUsj(usxStringToUsj(usx));
    }, 1000);
    return () => clearTimeout(timeoutId);
  }, []);

  // Add and remove annotations after USJ is loaded, and set cursor location.
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      editorialRef.current?.setAnnotation(annotationRange1, "spelling", "annotationId");
      editorialRef.current?.setAnnotation(annotationRange2, "grammar", "abc123");
      editorialRef.current?.removeAnnotation("spelling", "annotationId");
      editorialRef.current?.setSelection(cursorLocation);
    }, 3000);
    return () => clearTimeout(timeoutId);
  }, []);

  return (
    <>
      <div className="controls">
        <BookChapterControl scrRef={scrRef} handleSubmit={setScrRef} />
      </div>
      <Editorial
        ref={editorialRef}
        defaultUsj={defaultUsj}
        scrRef={scrRef}
        onScrRefChange={setScrRef}
        onUsjChange={handleUsjChange}
        options={options}
        logger={console}
      />
    </>
  );
}
```

## Features

- USJ editor with USX support
- Read-only and edit mode
- History - undo & redo
- Cut, copy, paste, paste as plain text - context menu and keyboard shortcuts. In Standard view (markers are editable text), paste as plain text converts USFM on the clipboard to prose: a note's words go inline, and markers and verse numbers leave no text.
- Format block type - change `<para>` markers. The current implementation is a proof-of-concept and doesn't have all the markers available yet.
- Insert markers - type '\\' (backslash - configurable to another key) for a marker menu. If text is selected first the marker will apply to the selection if possible, e.g. use '\\wj' to "red-letter" selected text.
- Add comments to selected text, reply in comment threads, delete comments and threads (deprecated).
  - To enable comments use the `<Marginal />` editor component (comments appear in the margin).
  - To use the editor without comments use the `<Editorial />` component.
- Add and remove different types of annotations. Style the different annotations types with CSS, e.g. style a spelling annotation with a red squiggly underline.
- Get and set the cursor location or selection range.
- Specify `textDirection` as `"ltr"`, `"rtl"`, or `"auto"` (`"auto"` is unlikely to be useful for minority languages).
- Insert note at selection, e.g. footnote, cross-reference. If text is selected it will be used as the quote in a footnote.
- BCV linkage - change the book/chapter/verse externally and the cursor moves; move the cursor and it updates the external book/chapter/verse
- Nodes supported `<book>`, `<chapter>`, `<verse>`, `<para>`, `<char>`, `<note>`, `<ms>`
- Nodes not yet supported `<table>`, `<row>`, `<cell>`, `<sidebar>`, `<periph>`, `<figure>`, `<optbreak>`, `<ref>`
- Node options:
  - callback for when a `<note>` link is clicked
  - customize possible note callers list
- Apply [Delta Operation](https://github.com/slab/delta) changes to the editor and see Delta Operations when changes are made in the editor. For use with realtime collaborative editing.

## Styling

This npm package does not include styling so you need to style the editor component to suit your application. A good place to start is to copy the **CSS** from this repo:

- Scripture Nodes [/packages/platform/src/usj-nodes.css](/packages/platform/src/usj-nodes.css)
- Editor [/packages/platform/src/editor/editor.css](/packages/platform/src/editor/editor.css)
- Marker Menu [/libs/shared/styles/nodes-menu.css](/libs/shared/styles/nodes-menu.css)

For **icon assets** for the editor referenced in `editor.css` (the license file is included):

- [/packages/platform/assets](/packages/platform/assets)

If using the **commenting features** in the `<Marginal />` component:

- [/packages/platform/src/marginal/comments/ui/Button.css](/packages/platform/src/marginal/comments/ui/Button.css)
- [/packages/platform/src/marginal/comments/ui/ContentEditable.css](/packages/platform/src/marginal/comments/ui/ContentEditable.css)
- [/packages/platform/src/marginal/comments/ui/Modal.css](/packages/platform/src/marginal/comments/ui/Modal.css)
- [/packages/platform/src/marginal/comments/ui/Placeholder.css](/packages/platform/src/marginal/comments/ui/Placeholder.css)
- [/packages/platform/src/marginal/comments/comment-editor.theme.css](/packages/platform/src/marginal/comments/comment-editor.theme.css)
- [/packages/platform/src/marginal/comments/CommentPlugin.css](/packages/platform/src/marginal/comments/CommentPlugin.css)

### Annotation Styles

Annotations are added with a specific `type` via the editor's reference API (see [Editorial Ref](#editorial-ref)). This `type` can then be used to apply custom CSS styles (e.g., a green squiggly underline for a _"grammar"_ type annotation). The CSS classname for an annotation takes the form of `.${annotationPrefix}-external-${type}`, where `type` is the string you pass to the `setAnnotation()` method and `annotationPrefix` is set by `config.theme.typedMark` (defaults to _"editor-typed-mark"_). If annotations overlap with each other an additional CSS classname is added where `annotationPrefix` is set by `config.theme.typedMarkOverlap` (defaults to _"editor-typed-markOverlap"_).

For example, if an annotation of type _"grammar"_ is overlapping it will have both CSS classnames `editor-typed-mark-external-grammar` and `editor-typed-markOverlap-external-grammar`. If it's not overlapping it still has the first classname. Annotations and comments are the same when considering if it's overlapping.

An annotation can paint several elements — a verse number and the text after it, text on both sides
of a char span's edge, a run across paragraphs — so a box style on its class (a border, a radius,
horizontal padding or margin) would draw one box per element. The first element an annotation
paints, in document order, therefore also has `${typedMarkStart}-external-${type}` and its last
`${typedMarkEnd}-external-${type}`, where `typedMarkStart` and `typedMarkEnd` are the editor theme's
_"editor-typed-markStart"_ and _"editor-typed-markEnd"_; an annotation painting one element has
both. A paragraph marker drawn in the gutter and a collapsed note's hidden content are left out
when finding the first and last element, since neither is beside the rest of the box. They are per annotation, so
two overlapping annotations of one type each have their own. Put the block sides on the base class
and the inline sides and corners on these to draw one box, with logical properties so it is right in
right-to-left text too:

```css
.editor-typed-mark-external-grammar {
  border-block: 1px solid red;
}
.editor-typed-markStart-external-grammar {
  border-inline-start: 1px solid red;
  border-start-start-radius: 4px;
  border-end-start-radius: 4px;
}
.editor-typed-markEnd-external-grammar {
  border-inline-end: 1px solid red;
  border-start-end-radius: 4px;
  border-end-end-radius: 4px;
}
```

An annotation paints exactly the bytes it covers, including display bytes — a marker glyph, a
verse or chapter number, a note caller, an attribute run such as `|lemma="grace"` — plus the
whitespace the editor shows between two of its bytes in one paragraph (a marker's separator, the
space after a verse number); never whitespace at its edges. Every painted element gets the same class
names: a display-byte element gets `display-annotation` too. An editable display byte covered in
part is cut at the covered part's edges into pieces of its own kind, so the covered part is an
element of its own; every piece after the first carries `data-piece-continuation`, so a rule that
boxes a carrier (padding, a border, a margin) can apply to its first piece alone with
`:not([data-piece-continuation])`. A read-only glyph covered in part paints a sub-span of its text.
So style annotations by class (never by the `mark` element name): every class rule — background,
border, padding, font, `::selection` — applies to everything an annotation paints. `:hover` applies
per element, so hovering one piece lights only that piece. The
overlap class marks only the text two annotations of one type share. To measure or scroll to an
annotation, use `getAnnotationRanges(type, id)`, which lists every element it paints. An
annotation on display bytes follows the bytes it holds through an edit (a
collaborator renumbering a verse) and is dropped, with `onRemove` reporting `"destroyed"`, once none
of them is left; a change only in how the same bytes are drawn (a note caller while its note is
collapsed) keeps it.

### Comment Styles

These follow a similar patter to [Annotation Styles](#annotation-styles). If a comment is overlapping it will have both CSS classnames `editor-typed-mark-internal-comment` and `editor-typed-markOverlap-internal-comment`. If it's not overlapping it still has the first classname. Annotations and comments are the same when considering if it's overlapping.

## `<Editorial />` API

### Editorial Properties

Controls initial data, BCV linkage, and change callbacks. Self-evident props (`options`,
`onSelectionChange`, `logger`) are omitted — see the full reference below.

| Prop                        | Note                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `defaultUsj`                | Uncontrolled: only sets initial value; external changes after mount are ignored                         |
| `scrRef` + `onScrRefChange` | Both required together for BCV linkage; cursor moves when ref changes and ref updates when cursor moves |
| `onUsjChange`               | Optionally receives delta ops for collaborative editing                                                 |
| `onStateChange`             | Yields `canUndo`, `canRedo`, current `blockMarker` and `contextMarker`                                  |

> Full API reference: [platform-editor.api.md](etc/platform-editor.api.md)

### Editorial Ref

Programmatic control over the editor. Self-evident methods (`focus`, `undo`, `redo`, `cut`, `copy`,
`paste`, `pastePlainText`, `getUsj`, `setUsj`, `formatPara`, `getElementByKey`, `selectNote`,
`getNoteOps`) are omitted — see the full reference below.

| Method                               | Note                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getSelection` / `setSelection`      | Uses json-path; assumes no comment Milestone nodes in the USJ                                                                                                                                                                                                                                                                                                                                                                                       |
| `setAnnotation` / `removeAnnotation` | Ephemeral — not persisted; same json-path caveat                                                                                                                                                                                                                                                                                                                                                                                                    |
| `applyUpdate` / `replaceEmbedUpdate` | EXPERIMENTAL: real-time collaborative editing                                                                                                                                                                                                                                                                                                                                                                                                       |
| `insertMarker`                       | Replicates marker menu; throws if readonly, `scrRef` not provided, or marker is unsupported                                                                                                                                                                                                                                                                                                                                                         |
| `removeCharacterMarker`              | Removes a character marker, keeping its text. Returns `false` and changes nothing when no marker matches, the selection is in a note, or removal can't be confined to the selection; throws if readonly or marker is unsupported                                                                                                                                                                                                                    |
| `replaceCharacterMarker`             | Changes a character marker, keeping its text. Returns `false` and changes nothing when no marker matches, the marker is already the target, the selection is in a note, or the change can't be confined to the selection; throws if readonly or a marker is unsupported                                                                                                                                                                             |
| `extendCharacterMarker`              | Extends a character marker over the whole selection, wrapping only the parts not already covered so no nested identical markers are produced. Optionally takes `conflictingMarkers`, which are removed from the selection first. Returns `false` and changes nothing when the selection is collapsed, resolves to no editable text, or is already fully covered and no conflicting marker is present; throws if readonly or a marker is unsupported |
| `insertNote`                         | Deprecated — use `insertMarker`                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `toolbarEndRef`                      | Internal use only: for dynamically adding toolbar controls                                                                                                                                                                                                                                                                                                                                                                                          |

> Full API reference: [platform-editor.api.md](etc/platform-editor.api.md)

### Editorial Options

Self-evident options (`isReadonly`, `hasSpellCheck`, `textDirection`, `nodes`) are omitted — see
the full reference below.

| Option                  | Note                                                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hasExternalUI`         | Disables the built-in toolbar and marker menu                                                                                                               |
| `markerMenuTrigger`     | Defaults to `\`; has no effect when `hasExternalUI` is set                                                                                                  |
| `contextMenu`           | Append custom items to the built-in context menu; ignored when `hasBuiltInContextMenu` is `false`                                                           |
| `hasBuiltInContextMenu` | EXPERIMENTAL: `false` stops the editor mounting its own right-click menu, for a host that shows its own; independent of `hasExternalUI`. Defaults to `true` |
| `view`                  | EXPERIMENTAL: only formatted view is functional                                                                                                             |
| `debug`                 | Shows Lexical TreeView                                                                                                                                      |

> Full API reference: [platform-editor.api.md](etc/platform-editor.api.md)

### Node Options

Set in `EditorOptions.nodes`. Self-evident options are omitted — see the full reference below.

| Option              | Note                                                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `noteCallers`       | Defaults to `["a"…"z"]`; override for vernacular scripts                                                                      |
| `noteCallerOnClick` | Callback receives `getCaller`/`setCaller`; use `GENERATOR_NOTE_CALLER` / `HIDDEN_NOTE_CALLER` constants to toggle caller type |

> Full API reference: [platform-editor.api.md](etc/platform-editor.api.md)

## `<Marginal />` API (DEPRECATED)

These are the same as Editorial except where noted below. See [Editorial API](#editorial--api).

## Marginal deprecation and migration

`<Marginal />` is in maintenance mode. The component continues to ship for backwards compatibility, but it will be removed in a future release. Prefer `<Editorial />` or an alternative commenting
workflow if you can.

If you must continue using `<Marginal />`, watch release notes for the removal timeline and plan a migration away from the margin-based commenting experience.

### Marginal Properties

Inherits all [Editorial Properties](#editorial-properties). Non-obvious additions:

| Prop                       | Note                                                                |
| -------------------------- | ------------------------------------------------------------------- |
| `onCommentChange`          | Fires when comments change independently of USJ                     |
| `onUsjChange`              | Re-declared: adds `comments: Comments \| undefined` as 2nd argument |
| `showCommentsContainerRef` | Overrides where the "show comments" button renders                  |

> Full API reference: [platform-editor.api.md](etc/platform-editor.api.md)

### Marginal Ref

Inherits all [Editorial Ref](#editorial-ref) methods. Non-obvious additions:

| Method        | Note                                                |
| ------------- | --------------------------------------------------- |
| `setComments` | Programmatically load comments without a USJ change |

> Full API reference: [platform-editor.api.md](etc/platform-editor.api.md)

## Demo and Collaborative Web Development Environment

Thanks to [CodeSandbox](https://codesandbox.io/) for the instant dev environment: https://codesandbox.io/p/github/paranext/scripture-editors/main

This package is the third tab (`dev:platform:5175`).

OR

To run the demo app locally, first follow the [Developer Quick Start](/README.md#developer-quick-start), but instead of running the last step, instead run:

```sh
nx dev platform
```

## Develop in App

paranext-core consumes this package by staging a built copy out of a checkout of this repo, so
developing against a live app means restaging that copy — nothing is published.

1. Give core a checkout to stage from: clone this repo as a sibling of `paranext-core`, or into
   `paranext-core/dev-packages/`.
2. Make your changes here.
3. In `paranext-core`, restage them:
   ```bash
   npm run build:editor
   ```

`build:editor` stages your working tree as it stands, uncommitted changes included, and marks what
it produces so the next ordinary `npm install` replaces it with the pinned revision.

## License

[MIT][github-license] © [ETEN Tech Foundation](https://missionmutual.org)

<!-- define variables used above -->

[github-actions-status]: https://github.com/paranext/scripture-editors/actions/workflows/test.yml/badge.svg
[github-actions-url]: https://github.com/paranext/scripture-editors/actions
[gitghub-codeql-status]: https://github.com/paranext/scripture-editors/actions/workflows/codeql.yml/badge.svg
[gitghub-codeql-url]: https://github.com/paranext/scripture-editors/actions/workflows/codeql.yml
[npm-version-image]: https://img.shields.io/github/v/tag/paranext/scripture-editors
[npm-version-url]: https://github.com/paranext/scripture-editors/releases
[github-license]: https://github.com/paranext/scripture-editors/blob/main/packages/platform/LICENSE
