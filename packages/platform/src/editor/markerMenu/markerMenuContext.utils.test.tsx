/**
 * Marker-menu context — selection-derived snapshot feeding the `\`/Enter marker
 * menus. Port of PT9's `MarkerDropdownEditHandler.HandleBackslash` selection-shape rule,
 * adapted to the Lexical tree.
 */
import { $getMarkerMenuContext, $isAtParagraphContentStart } from "./markerMenuContext.utils";
// Reaching inside only for tests.
// eslint-disable-next-line @nx/enforce-module-boundaries
import { createBasicTestEnvironment } from "../../../../../libs/shared/src/nodes/usj/test.utils";
import {
  $buildBookLine,
  $noteContentText,
  findOnlyNote,
  renderStandardEditorWithUnclosedNote,
  testEnvironment,
} from "../markerEdit/markerEdit.test-helpers";
import { act } from "@testing-library/react";
import { $createTextNode, $getRoot, $setState, TextNode } from "lexical";
import { usjReactNodes } from "shared-react";
import {
  $addDisplayAnnotation,
  $createBookNode,
  $createChapterNode,
  $createCharNode,
  $createImmutableChapterNode,
  $createMarkerNode,
  $createParaNode,
  BookNode,
  getVisibleOpenMarkerText,
  MarkerNode,
  NBSP,
  ParaNode,
  $pieces,
  registerDisplayAnnotationBasis,
  textTypeState,
} from "shared";

describe("$getMarkerMenuContext", () => {
  it("returns undefined when there is no range selection", async () => {
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode("p").append($createMarkerNode("p"), $createTextNode("text")),
      );
    });

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context).toBeUndefined();
  });

  it("reports CHARACTER source (with previousParaMarkers) for a caret at a paragraph's content start in a [id, c, p, q1] doc", async () => {
    let qContent: TextNode;
    const { editor } = await testEnvironment(() => {
      const book = $createBookNode("RUT");
      const chapter = $createChapterNode("1");
      const chapterText = $createTextNode(getVisibleOpenMarkerText("c", "1"));
      const pPara = $createParaNode("p");
      const pPrefix = $createMarkerNode("p");
      const pTrailing = $createTextNode(NBSP);
      $setState(pTrailing, textTypeState, "marker-trailing-space");
      const qPara = $createParaNode("q1");
      const qPrefix = $createMarkerNode("q1");
      const qTrailing = $createTextNode(NBSP);
      $setState(qTrailing, textTypeState, "marker-trailing-space");
      qContent = $createTextNode("Blessed");
      $getRoot().append(
        book,
        chapter.append(chapterText),
        pPara.append(pPrefix, pTrailing, $createTextNode("Text of p")),
        qPara.append(qPrefix, qTrailing, qContent),
      );
    });

    await act(async () => editor.update(() => qContent.select(0, 0)));

    // Content start is where CONTENT goes: `\` there opens the inline (character) palette. The
    // paragraph palette belongs to the marker glyph itself — the rows below pin that boundary.
    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.source).toBe("character");
    expect(context?.paraMarker).toBe("q1");
    expect(context?.previousParaMarkers).toEqual(["id", "c", "p"]);
    // jsdom's Range has no getBoundingClientRect - the documented headless fallback.
    expect(context?.anchorRect).toBeUndefined();
  });

  it("reports paragraph source for a caret inside, at the edges of, or directly right of the marker glyph", async () => {
    let prefix: MarkerNode;
    let trailing: TextNode;
    const { editor } = await testEnvironment(() => {
      const qPara = $createParaNode("q1");
      prefix = $createMarkerNode("q1");
      trailing = $createTextNode(NBSP);
      $setState(trailing, textTypeState, "marker-trailing-space");
      $getRoot().append(qPara.append(prefix, trailing, $createTextNode("Blessed")));
    });

    // Inside the glyph text.
    await act(async () => editor.update(() => prefix.select(1, 1)));
    expect(editor.getEditorState().read(() => $getMarkerMenuContext())?.source).toBe("paragraph");
    // The glyph's leading edge.
    await act(async () => editor.update(() => prefix.select(0, 0)));
    expect(editor.getEditorState().read(() => $getMarkerMenuContext())?.source).toBe("paragraph");
    // The glyph's trailing edge.
    await act(async () =>
      editor.update(() => prefix.select(prefix.getTextContentSize(), prefix.getTextContentSize())),
    );
    expect(editor.getEditorState().read(() => $getMarkerMenuContext())?.source).toBe("paragraph");
    // Directly right of the glyph, BEFORE the separator space.
    await act(async () => editor.update(() => trailing.select(0, 0)));
    expect(editor.getEditorState().read(() => $getMarkerMenuContext())?.source).toBe("paragraph");
  });

  it("reports character source for a caret directly after the separator space (content start)", async () => {
    let trailing: TextNode;
    const { editor } = await testEnvironment(() => {
      const qPara = $createParaNode("q1");
      const prefix = $createMarkerNode("q1");
      trailing = $createTextNode(NBSP);
      $setState(trailing, textTypeState, "marker-trailing-space");
      $getRoot().append(qPara.append(prefix, trailing, $createTextNode("Blessed")));
    });

    // After the separator — where content starts. `\` here must open the INLINE palette.
    await act(async () => editor.update(() => trailing.select(1, 1)));
    expect(editor.getEditorState().read(() => $getMarkerMenuContext())?.source).toBe("character");
  });

  it("includes 'c' in previousParaMarkers when the preceding chapter is an ImmutableChapterNode", async () => {
    let content: TextNode;
    const { editor } = await testEnvironment(() => {
      const pPara = $createParaNode("p");
      const pPrefix = $createMarkerNode("p");
      const pTrailing = $createTextNode(NBSP);
      $setState(pTrailing, textTypeState, "marker-trailing-space");
      content = $createTextNode("In the days");
      // Decorator chapter variant (non-editable chapter rendering) — it carries the same \c
      // marker as the mutable ChapterNode and must count in the paragraph-stack replay.
      $getRoot().append(
        $createBookNode("RUT"),
        $createImmutableChapterNode("1"),
        pPara.append(pPrefix, pTrailing, content),
      );
    });

    await act(async () => editor.update(() => content.select(3, 3)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.previousParaMarkers).toEqual(["id", "c"]);
  });

  it("reports CHARACTER source with paraMarker 'id' for a caret in the book region", async () => {
    // `\id` is a BookNode at document root, not a ParaNode, but its text is CONTENT like any
    // paragraph's: PT9 offers the inline palette there (character styles valid under `id`, plus
    // every note style). The `\id 2SA ` prefix is an immutable decorator with no interior caret
    // position, so every caret in the line is a content position and none is "on the glyph".
    let idText: TextNode;
    const { editor } = await testEnvironment(() => {
      const book = $createBookNode("2SA");
      idText = $createTextNode("2 Samuel");
      $getRoot().append(book.append(idText));
    });

    await act(async () => editor.update(() => idText.select(3, 3)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.source).toBe("character");
    expect(context?.paraMarker).toBe("id");
  });

  it("reports CHARACTER source with paraMarker 'id' at an ELEMENT point on the book itself", async () => {
    // The caret lands on the BookNode itself (an element point) whenever the line's content is a
    // decorator or the caret is parked at a child boundary - the book arm must recognize the
    // focus node being the book, not only a descendant of it.
    let book: BookNode;
    const { editor } = await testEnvironment(() => {
      book = $createBookNode("2SA");
      $getRoot().append(book.append($createTextNode("2 Samuel")));
    });

    await act(async () => editor.update(() => book.select(1, 1)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.source).toBe("character");
    expect(context?.paraMarker).toBe("id");
  });

  it("includes the book's own 'id' marker in previousParaMarkers for a caret in the book region", async () => {
    // $collectPreviousParaMarkers walks root children collecting the markers that come BEFORE the
    // caret's own top-level element, then stops at that element without recording it — correct
    // when the caret's block is a paragraph (its own marker isn't "before itself" either), but for
    // the \id line the caret's own top-level element IS the book, so the loop must record the
    // book's marker before breaking or the line's own "id" context is missing from the stack,
    // exactly the gap $validateDocument's stack build does not have (it always joins the book's
    // tag into an empty stack before checking what follows it).
    let idText: TextNode;
    const { editor } = await testEnvironment(() => {
      const book = $createBookNode("RUT");
      idText = $createTextNode("Ruth");
      $getRoot().append(book.append(idText));
    });

    await act(async () => editor.update(() => idText.select(2, 2)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.previousParaMarkers).toEqual(["id"]);
  });

  it("keeps character source for a text SELECTION in the book region (wrapping is a char action)", async () => {
    let idText: TextNode;
    const { editor } = await testEnvironment(() => {
      const book = $createBookNode("2SA");
      idText = $createTextNode("2 Samuel");
      $getRoot().append(book.append(idText));
    });

    await act(async () => editor.update(() => idText.select(0, 8)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.hasTextSelection).toBe(true);
    expect(context?.source).toBe("character");
    expect(context?.paraMarker).toBe("id");
  });

  it("reports character source for a mid-text caret", async () => {
    let qContent: TextNode;
    const { editor } = await testEnvironment(() => {
      const qPara = $createParaNode("q1");
      const qPrefix = $createMarkerNode("q1");
      const qTrailing = $createTextNode(NBSP);
      $setState(qTrailing, textTypeState, "marker-trailing-space");
      qContent = $createTextNode("Blessed");
      $getRoot().append(qPara.append(qPrefix, qTrailing, qContent));
    });

    await act(async () => editor.update(() => qContent.select(3, 3)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.source).toBe("character");
    expect(context?.paraMarker).toBe("q1");
  });

  it("reports openCharMarkers: [wj] for a caret inside a \\wj span inside \\p", async () => {
    let wjContent: TextNode;
    const { editor } = await testEnvironment(() => {
      const para = $createParaNode("p");
      const prefix = $createMarkerNode("p");
      const trailing = $createTextNode(NBSP);
      $setState(trailing, textTypeState, "marker-trailing-space");
      const wj = $createCharNode("wj");
      const wjOpen = $createMarkerNode("wj");
      wjContent = $createTextNode("holy words");
      const wjClose = $createMarkerNode("wj", "closing");
      $getRoot().append(para.append(prefix, trailing, wj.append(wjOpen, wjContent, wjClose)));
    });

    await act(async () => editor.update(() => wjContent.select(2, 2)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.openCharMarkers).toEqual(["wj"]);
    expect(context?.paraMarker).toBe("p");
    expect(context?.source).toBe("character");
  });

  it("reports character source at the visible start of a leading \\wj span (red-letter shape)", async () => {
    let wjOpen: MarkerNode;
    const { editor } = await testEnvironment(() => {
      const para = $createParaNode("p");
      const prefix = $createMarkerNode("p");
      const trailing = $createTextNode(NBSP);
      $setState(trailing, textTypeState, "marker-trailing-space");
      const wj = $createCharNode("wj");
      wjOpen = $createMarkerNode("wj");
      $getRoot().append(
        para.append(
          prefix,
          trailing,
          wj.append(wjOpen, $createTextNode("Then Jesus said"), $createMarkerNode("wj", "closing")),
        ),
      );
    });

    // The paragraph's visible content starts inside the char span: its first leaf is the
    // opener MarkerNode glyph, and a caret at its offset 0 is the content start — AFTER the
    // paragraph prefix's separator, so `\` there is a character action. The paragraph palette
    // belongs to the `\p` glyph itself (the rows above), not to where content begins.
    await act(async () => editor.update(() => wjOpen.select(0, 0)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.source).toBe("character");
  });

  it("reports character source for a caret past the opener glyph of a leading \\wj span", async () => {
    let wjContent: TextNode;
    const { editor } = await testEnvironment(() => {
      const para = $createParaNode("p");
      const prefix = $createMarkerNode("p");
      const trailing = $createTextNode(NBSP);
      $setState(trailing, textTypeState, "marker-trailing-space");
      const wj = $createCharNode("wj");
      wjContent = $createTextNode("Then Jesus said");
      $getRoot().append(
        para.append(
          prefix,
          trailing,
          wj.append($createMarkerNode("wj"), wjContent, $createMarkerNode("wj", "closing")),
        ),
      );
    });

    // Offset 0 of the span's content TEXT is already past the visible content start (the
    // opener glyph leaf) - mid-span, so character source.
    await act(async () => editor.update(() => wjContent.select(0, 0)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.source).toBe("character");
  });

  it("reports noteMarker: f for a caret in an expanded note's \\ft content", async () => {
    const { editor } = await renderStandardEditorWithUnclosedNote();
    let ftContent: TextNode;
    editor.getEditorState().read(() => {
      ftContent = $noteContentText(findOnlyNote($getRoot()));
    });

    await act(async () => editor.update(() => ftContent.select(1, 1)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.noteMarker).toBe("f");
  });

  it("reports hasTextSelection: true and character source for a non-collapsed selection", async () => {
    let content: TextNode;
    const { editor } = await testEnvironment(() => {
      const para = $createParaNode("p");
      const prefix = $createMarkerNode("p");
      const trailing = $createTextNode(NBSP);
      $setState(trailing, textTypeState, "marker-trailing-space");
      content = $createTextNode("selected text");
      $getRoot().append(para.append(prefix, trailing, content));
    });

    await act(async () => editor.update(() => content.select(0, 8)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.hasTextSelection).toBe(true);
    expect(context?.source).toBe("character");
  });

  it("reports inMarkerText: true for a caret inside a MarkerNode glyph", async () => {
    let prefix: MarkerNode;
    const { editor } = await testEnvironment(() => {
      const para = $createParaNode("q1");
      prefix = $createMarkerNode("q1");
      const trailing = $createTextNode(NBSP);
      $setState(trailing, textTypeState, "marker-trailing-space");
      $getRoot().append(para.append(prefix, trailing, $createTextNode("content")));
    });

    await act(async () => editor.update(() => prefix.select(1, 1)));

    const context = editor.getEditorState().read(() => $getMarkerMenuContext());
    expect(context?.inMarkerText).toBe(true);
  });

  describe("canInsertChapter", () => {
    /** An empty book, `\id` line only, with the caret at the end of the line's text. */
    async function emptyBookEditor($appendAfterBook?: () => void) {
      let text: TextNode;
      const { editor } = await testEnvironment(() => {
        text = $buildBookLine("empty book");
        $appendAfterBook?.();
      });
      await act(async () => editor.update(() => text.select(10, 10)));
      return editor;
    }

    it("is set in chapter 1 of a book with no chapters", async () => {
      const editor = await emptyBookEditor();
      const context = editor.getEditorState().read(() => $getMarkerMenuContext(undefined, 1));
      expect(context?.canInsertChapter).toBe(true);
    });

    it("is not set once the document has a chapter, mutable or not", async () => {
      const withChapter = await emptyBookEditor(() =>
        $getRoot().append(
          $createChapterNode("1").append($createTextNode(getVisibleOpenMarkerText("c", "1"))),
        ),
      );
      const withImmutableChapter = await emptyBookEditor(() =>
        $getRoot().append($createImmutableChapterNode("1")),
      );
      for (const editor of [withChapter, withImmutableChapter]) {
        const context = editor.getEditorState().read(() => $getMarkerMenuContext(undefined, 1));
        expect(context?.canInsertChapter).toBe(false);
      }
    });

    it("is not set over a text selection, since a chapter does not wrap text", async () => {
      const editor = await emptyBookEditor();
      await act(async () =>
        editor.update(() => {
          const book = $getRoot().getFirstChild() as BookNode | null;
          (book?.getLastChild() as TextNode | null)?.select(0, 10);
        }),
      );
      const context = editor.getEditorState().read(() => $getMarkerMenuContext(undefined, 1));
      expect(context?.hasTextSelection).toBe(true);
      expect(context?.canInsertChapter).toBe(false);
    });

    it("is not set outside chapter 1, or with no chapter number to insert", async () => {
      // Front matter (chapter 0) never holds a chapter, and a later chapter with no `\c` is adding
      // chapters to a book, which this menu does not do.
      const editor = await emptyBookEditor();
      for (const chapterNum of [0, 2, undefined]) {
        const context = editor
          .getEditorState()
          .read(() => $getMarkerMenuContext(undefined, chapterNum));
        expect(context?.canInsertChapter).toBe(false);
      }
    });
  });
});

describe("a paragraph marker glyph an annotation cuts into pieces", () => {
  /** `\q1 Blessed`, its glyph cut between `\` and `q1`. */
  function cutPrefix() {
    let para!: ParaNode;
    let prefix!: MarkerNode;
    let content!: TextNode;
    const { editor } = createBasicTestEnvironment(usjReactNodes, () => {
      para = $createParaNode("q1");
      prefix = $createMarkerNode("q1");
      const trailing = $createTextNode(NBSP);
      $setState(trailing, textTypeState, "marker-trailing-space");
      content = $createTextNode("Blessed");
      $getRoot().append(para.append(prefix, trailing, content));
    });
    registerDisplayAnnotationBasis(editor);
    editor.update(() => $addDisplayAnnotation(prefix, "test", "a", 1, 3), { discrete: true });
    const $last = () => {
      const pieces = $pieces(prefix);
      expect(pieces.length).toBe(2);
      return pieces[1];
    };
    return { editor, para, prefix, content, $last };
  }

  it("offers the paragraph palette for a caret in any piece of the glyph", () => {
    const { editor, $last } = cutPrefix();
    for (const offset of [0, 1, 2]) {
      editor.update(() => $last().select(offset, offset), { discrete: true });
      expect(editor.getEditorState().read(() => $getMarkerMenuContext())?.source).toBe("paragraph");
    }
  });

  it("offers the paragraph palette directly right of the whole glyph, before its separator", () => {
    const { editor, $last } = cutPrefix();
    editor.update(
      () => {
        const separator = $last().getNextSibling();
        if (!(separator instanceof TextNode)) throw new Error("expected the separator");
        separator.select(0, 0);
      },
      { discrete: true },
    );
    expect(editor.getEditorState().read(() => $getMarkerMenuContext())?.source).toBe("paragraph");
  });

  it("reads a caret in any piece of the glyph, or at content start, as the paragraph's content start", () => {
    const { editor, para, content, $last } = cutPrefix();
    editor.getEditorState().read(() => {
      expect($isAtParagraphContentStart(para, $last(), 1)).toBe(true);
      expect($isAtParagraphContentStart(para, content, 0)).toBe(true);
      expect($isAtParagraphContentStart(para, content, 1)).toBe(false);
    });
  });
});
