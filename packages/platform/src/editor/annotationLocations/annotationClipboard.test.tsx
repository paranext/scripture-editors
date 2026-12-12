/**
 * Clipboard and range gestures in an annotated document, in the full editor, with the oracle's
 * whole annotation set (`$planAnnotations`) and without it: a cut, a copy pasted back, a plain-text
 * paste or a range edit made at a caret the annotations change the tree at must leave the same
 * document, screen and caret reports as in the document no annotation holds, at each spelling of
 * the caret. The transparency oracle runs these gestures at every such caret; these are the shapes
 * it first found apart.
 */
import {
  $globalSite,
  $planAnnotations,
  $spellings,
  observables,
} from "./annotationTransparency.oracle.test-helpers";
import { $byteLoc, mountInView, ORACLE_TYPE } from "./annotationLocations.test-helpers";
import { copyEvent, pasteEvent } from "../markerEdit/markerEdit.test-helpers";
import { $textContaining } from "../positions/positions.test-helpers";
import {
  $editableTexts,
  COPY_PASTE_KEYSTROKES,
  CUT_KEYSTROKES,
  OracleKeystroke,
  oracleRows,
  pendingOracleView,
  PLAIN_PASTE_KEYSTROKES,
  runKeystrokeCase,
  TRANSPARENCY_RANGE_KEYSTROKES,
} from "../markerEdit/pendingSettledOracle.test-helpers";
import { drainNativeSelectionChange, TEST_MARK_TYPE } from "../editor-test.utils";
import {
  $copyWithoutAnnotations,
  $selectionToUsfmText,
} from "../markerEdit/whitespaceDisplay.plugin.utils";
import { Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $setSelection,
  COPY_COMMAND,
  LexicalEditor,
  NodeKey,
  PASTE_COMMAND,
  TextNode,
} from "lexical";
import {
  $isCharNode,
  $isMarkerNode,
  $isNoteNode,
  $isTypedMarkNode,
  $lastPiece,
  $logicalText,
  $pieces,
  $wrapSelectionInTypedMarkNode,
  MarkerNode,
  NBSP,
  ParaNode,
} from "shared";
import {
  $getRangeFromUsjSelection,
  $isSomeVerseNode,
  getViewOptions,
  PARAGRAPH_STRUCTURE_VIEW_MODE,
  ViewOptions,
} from "shared-react";
import { describe, expect, it, vi } from "vitest";

/** The closing glyph of the char span whose content `text` is. */
function $closerOf(text: TextNode): MarkerNode {
  const closer = text.getParentOrThrow().getLastChild();
  if (!$isMarkerNode(closer)) throw new Error("no closing glyph");
  return $pieces(closer)[0];
}

/**
 * Run `keystroke` at byte `at` of the editable text spelled `text` in the `row` document of
 * `view`: in the document as loaded (`spelling` undefined), or with the oracle's annotation set
 * applied, at the caret's `spelling`-th spelling there. What the run reads, and the `text/plain`
 * its gesture wrote to the clipboard.
 */
async function gestureCase(
  view: string,
  row: string,
  text: string,
  at: number,
  keystroke: OracleKeystroke,
  spelling?: number,
): Promise<{ [name: string]: unknown }> {
  const usj = oracleRows(view).find(([name]) => name.startsWith(`${row} (`))?.[1];
  if (!usj) throw new Error(`no row ${row}`);
  const viewOptions = pendingOracleView(view);
  const mounted = await mountInView(usj, viewOptions);
  const site = mounted.lexical.getEditorState().read(() => {
    const index = $editableTexts().findIndex((node) => $logicalText(node) === text);
    if (index < 0) throw new Error(`no text ${JSON.stringify(text)}`);
    return $globalSite(index, at, false);
  });
  if (spelling !== undefined) {
    const plan = mounted.lexical.getEditorState().read(() => $planAnnotations(viewOptions));
    for (const { id, range } of plan)
      await act(async () => {
        mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, id);
        await Promise.resolve();
      });
    await act(async () => {
      await drainNativeSelectionChange();
    });
  }
  const run = await runKeystrokeCase(
    mounted,
    view,
    () => $spellings(site)[spelling ?? 0],
    keystroke,
  );
  mounted.unmount();
  if (!run) return { applied: false };
  return {
    ...observables(run),
    clipboard: run.clipboard?.["text/plain"],
    clipboardNodes: nodesShape(run.clipboard?.["application/x-lexical-editor"]),
  };
}

/** A serialized clipboard node: its text, or its children. */
interface ClipboardNode {
  type: string;
  text?: string;
  children?: ClipboardNode[];
}

/** The nodes of a clipboard's `application/x-lexical-editor` flavor as their elements and text:
 * an element as `type(…)`, a text by its text, however a copy split the text into nodes. */
function nodesShape(lexical: string | undefined): string | undefined {
  if (lexical === undefined) return undefined;
  const parsed: { nodes: ClipboardNode[] } = JSON.parse(lexical);
  const shape = (nodes: ClipboardNode[]): string =>
    nodes
      .map((node) => (node.children ? `${node.type}(${shape(node.children)})` : (node.text ?? "")))
      .join("");
  return shape(parsed.nodes);
}

/** A copy of the three bytes either side of the caret, pasted at the caret: a copy holding part
 * of a glyph. */
const AROUND_PASTED: OracleKeystroke = {
  name: "copy three bytes either side of the caret, then paste them at the caret",
  copiesRange: { anchor: -3, focus: 3 },
  pastesOver: "site",
};

/** The keystroke of `keystrokes` called `name`. */
function named<T extends OracleKeystroke>(keystrokes: readonly T[], name: string): T {
  const found = keystrokes.find((keystroke) => keystroke.name === name);
  if (!found) throw new Error(`no keystroke ${name}`);
  return found;
}

describe("a copy pasted where an annotation mark starts", () => {
  it.each([
    // A copy holding a span's opener, pasted inside the span in front of a mark: Lexical splits
    // the span there, and its second half still holds the span's closer.
    [
      "standard",
      "closed char span",
      `${NBSP}grace`,
      1,
      "copy three bytes either side of the caret, then paste them at the caret",
    ],
    // A copy holding a whole span of the same marker, pasted in front of a mark inside the span:
    // the whole span lands between the two halves.
    [
      "standard",
      "closed char span",
      `${NBSP}grace`,
      5,
      "copy the whole block, then paste it at the caret",
    ],
    // The same, in a span nested in another: the inner span's halves sit in the outer one's.
    [
      "standard",
      "nested char span",
      `${NBSP}two`,
      1,
      "copy three bytes either side of the caret, then paste them at the caret",
    ],
    [
      "standard",
      "nested char span",
      `${NBSP}two`,
      3,
      "copy the whole block, then paste it at the caret",
    ],
    // The same, in a span with an attribute run before its closer: the run goes with the closer.
    [
      "standard",
      "char span with an attribute",
      `${NBSP}grace`,
      1,
      "copy three bytes either side of the caret, then paste them at the caret",
    ],
    [
      "standard",
      "char span with an attribute",
      `${NBSP}grace`,
      5,
      "copy the whole block, then paste it at the caret",
    ],
  ] as const)(
    "%s view, %s: %j at %i, %s",
    async (view, row, text, at, name) => {
      const keystroke = named([...COPY_PASTE_KEYSTROKES, AROUND_PASTED], name);
      const plain = await gestureCase(view, row, text, at, keystroke);
      expect(plain.applied, "the gesture applies in the document as loaded").not.toBe(false);
      for (const spelling of [0, 1])
        expect(
          await gestureCase(view, row, text, at, keystroke, spelling),
          `spelling ${spelling}`,
        ).toEqual(plain);
    },
    120_000,
  );
});

describe("a copy of two lines pasted over the first bytes of a closer right after a mark", () => {
  // In the Unformatted view a paste of several lines inside a span replays its lines; the range it
  // replaces ends inside the span's closer, which follows a mark, and the first line goes into the
  // closer, as with no mark there.
  it("puts the first line in the closer, as in the closer no annotation cuts", async () => {
    const keystroke = named(
      COPY_PASTE_KEYSTROKES,
      "copy the text at the caret and the text after it, then paste them over the byte either side of the caret",
    );
    const args = [
      "unformatted",
      "char span touching a following verse",
      "\\w*",
      1,
      keystroke,
    ] as const;
    const plain = await gestureCase(...args);
    expect(plain.applied, "the gesture applies in the document as loaded").not.toBe(false);
    for (const spelling of [0, 1])
      expect(await gestureCase(...args, spelling), `spelling ${spelling}`).toEqual(plain);
  }, 120_000);
});

describe("a copy pasted over a range from a mark's text into an attribute run", () => {
  it("replaces the range in place, and the content after the span stays after it", async () => {
    // The range is not at the caret, so it selects the same bytes from every spelling of it.
    const keystroke = named(
      COPY_PASTE_KEYSTROKES,
      "copy the text at the caret and the text after it, then paste them over the byte either side of the caret",
    );
    const args = ["standard", "char span with an attribute", `${NBSP}grace`, 6, keystroke] as const;
    const plain = await gestureCase(...args);
    expect(plain.applied, "the gesture applies in the document as loaded").not.toBe(false);
    expect(await gestureCase(...args, 0)).toEqual(plain);
  }, 120_000);
});

describe("a range with an end at a mark's edge beside a span", () => {
  it.each([
    // The range's start at the end of a mark, before a span: with no mark it starts inside the
    // span, and the cut takes the opener's byte only.
    ["standard", "closed char span", "In the ", 7, "cut the byte after the caret"],
    ["standard", "closed char span", "In the ", 7, 'Shift+Right, then type "x"'],
    ["standard", "closed char span", "In the ", 7, "Shift+Right, then Delete"],
    // The range's end at the start of a mark, after a paragraph marker's separator: with no mark
    // it ends in the separator.
    ["standard", "closed char span", "In the ", 0, 'Shift+Left, then type "x"'],
    // A range from the end of a paragraph into the next one's marker, its start at a mark's end:
    // with no mark the marker's remaining byte is pending under the caret, and becomes text.
    ["standard", "char span with an attribute", " b", 2, "Shift+Right, then Delete"],
    ["standard", "char span with an attribute", " b", 2, "Shift+Right, then Backspace"],
    // A range set by code is left as set, as Lexical leaves it: only one read from the screen is
    // resolved. Resolved early, the range over a collapsed note is written to the screen otherwise
    // and read back as part of the note.
    ["standard", "note", "a", 1, 'Shift+Right, then type "x"'],
    ["standard", "note", " b", 0, 'Shift+Left, then type "x"'],
    // Typing over a range that starts where a mark starts: the typed text goes where the range
    // was, as with no mark, not past the run before the mark.
    ["standard", "milestone", "b", 0, 'Shift+Right, then type "x"'],
    ["standard", "milestone", "b", 1, 'Shift+Left, then type "x"'],
    // The range's end at the start of a mark, after a span: with no mark it ends inside the span.
    ["standard", "closed char span", " of God", 0, "cut the byte before the caret"],
    // Typing over a range from a mark's end into an attribute run's separator: with no mark the
    // typed text ends the span's content, and the run's value joins it.
    ["standard", "char span with an attribute", `${NBSP}grace`, 6, 'Shift+Right, then type "x"'],
    // A range whose start is the start of a closer right after a mark: with no mark it starts in
    // the closer, and the typed text goes in it.
    ["standard", "\\ca span beside its chapter", "\\ca*", 1, 'Shift+Left, then type "x"'],
    ["unformatted", "\\ca span beside its chapter", "\\ca*", 1, 'Shift+Left, then type "x"'],
  ] as const)(
    "%s view, %s: %j at %i, %s",
    async (view, row, text, at, name) => {
      const keystroke = named([...CUT_KEYSTROKES, ...TRANSPARENCY_RANGE_KEYSTROKES], name);
      const plain = await gestureCase(view, row, text, at, keystroke);
      expect(plain.applied, "the gesture applies in the document as loaded").not.toBe(false);
      expect(await gestureCase(view, row, text, at, keystroke, 0)).toEqual(plain);
    },
    120_000,
  );
});

describe("a line break pasted in a cut glyph with no block around it", () => {
  it("splits the glyph's text as in the glyph no annotation cuts", async () => {
    const view = "standard";
    const row = "\\ca span beside its chapter";
    const keystroke = named(
      PLAIN_PASTE_KEYSTROKES,
      'paste "p", a line break and "q" as plain text',
    );
    const plain = await gestureCase(view, row, "\\ca*", 2, keystroke);
    expect(plain.applied, "the gesture applies in the document as loaded").not.toBe(false);
    expect(await gestureCase(view, row, "\\ca*", 2, keystroke, 0)).toEqual(plain);
  }, 120_000);
});

describe("a line break pasted between the pieces of a glyph", () => {
  it.each([
    // Enter in a glyph splits its text, as in any text: the bytes after the caret are content of
    // the next paragraph, however an annotation cut the glyph.
    ["standard", "closed char span", "\\w*", 2],
    ["standard", "closed char span", "\\w*", 1],
    ["standard", "closed char span", "\\w", 1],
    ["standard", "closed char span", "\\p", 1],
    // The same in a view whose paste is Lexical's own line insertion, which splits the text with
    // no Enter command.
    ["unformatted", "verse", `\\v${NBSP}1 `, 1],
    ["unformatted", "note", "\\f", 1],
    ["standard", "unclosed note", "\\f", 1],
  ] as const)(
    "%s view, %s: %j at %i",
    async (view, row, text, at) => {
      const keystroke = named(
        PLAIN_PASTE_KEYSTROKES,
        'paste "p", a line break and "q" as plain text',
      );
      const plain = await gestureCase(view, row, text, at, keystroke);
      expect(plain.applied, "the gesture applies in the document as loaded").not.toBe(false);
      for (const spelling of [0, 1])
        expect(
          await gestureCase(view, row, text, at, keystroke, spelling),
          `spelling ${spelling}`,
        ).toEqual(plain);
    },
    120_000,
  );
});

describe("a line break pasted in a cut glyph outside a note", () => {
  it("reports the paste's ops as in the glyph no annotation cuts", async () => {
    // A paste that only meets a cut carrier may not join it unless it edits the carrier in the
    // same update: a join the piece transform undoes marks the whole commit as no change.
    const keystroke = named(
      PLAIN_PASTE_KEYSTROKES,
      'paste "p", a line break and "q" as plain text',
    );
    const opsOf = async (isAnnotated: boolean) => {
      const usj = oracleRows("standard").find(([name]) =>
        name.startsWith("closed char span ("),
      )?.[1];
      if (!usj) throw new Error("no row");
      const viewOptions = pendingOracleView("standard");
      const mounted = await mountInView(usj, viewOptions);
      const site = mounted.lexical.getEditorState().read(() => {
        const index = $editableTexts().findIndex((node) => $logicalText(node) === "\\w");
        return $globalSite(index, 1, false);
      });
      if (isAnnotated) {
        const plan = mounted.lexical.getEditorState().read(() => $planAnnotations(viewOptions));
        for (const { id, range } of plan)
          await act(async () => {
            mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, id);
            await Promise.resolve();
          });
        await act(async () => {
          await drainNativeSelectionChange();
        });
      }
      const before = mounted.ops.length;
      await runKeystrokeCase(
        mounted,
        "standard",
        () => $spellings(site)[isAnnotated ? 1 : 0],
        keystroke,
      );
      const ops = JSON.stringify(mounted.ops.slice(before));
      mounted.unmount();
      return ops;
    };
    const plain = await opsOf(false);
    expect(plain).not.toBe("[[]]");
    expect(await opsOf(true)).toBe(plain);
  }, 120_000);
});

describe("a pasted copy of annotated bytes", () => {
  it.each([
    ["the annotated bytes", true],
    ["the whole paragraph", false],
  ] as const)(
    "is not the annotated place (copying %s)",
    async (_, range) => {
      const view = "standard";
      const usj = oracleRows(view).find(([name]) => name.startsWith("closed char span ("))?.[1];
      if (!usj) throw new Error("no row");
      const viewOptions = pendingOracleView(view);
      const mounted = await mountInView(usj, viewOptions);
      // `grace` and the closer after it: a mark over the content, a hold on the glyph's bytes; and a
      // second mark, `c1`, wrapped over the same range straight in the tree, overlapping the first.
      const annotated = mounted.lexical.getEditorState().read(() => {
        const text = $editableTexts().find((node) => $logicalText(node) === `${NBSP}grace`);
        if (!text) throw new Error("no span content");
        const closer = $closerOf(text);
        return {
          start: $byteLoc(text, 1, false, viewOptions),
          end: $byteLoc(closer, closer.getTextContentSize() - 1, true, viewOptions),
        };
      });
      const onRemove = vi.fn();
      await act(async () => {
        mounted.ref.current?.setAnnotation(annotated, ORACLE_TYPE, "a", undefined, onRemove);
        mounted.lexical.update(() => {
          const selection = $getRangeFromUsjSelection(annotated, viewOptions);
          if (!selection) throw new Error("the range did not resolve");
          $wrapSelectionInTypedMarkNode(selection, TEST_MARK_TYPE, "c1");
        });
        await Promise.resolve();
        await drainNativeSelectionChange();
      });
      const held = () =>
        (mounted.ref.current?.getAnnotationRanges(ORACLE_TYPE, "a") ?? [])
          .map((each) => each.toString())
          .join("|");
      const heldBefore = held();
      expect(heldBefore).toBe(`grace|\\w*`);
      /** What each mark carrying `c1` wraps, in document order. */
      const wrappedByC1 = () =>
        mounted.lexical.getEditorState().read(() =>
          $getRoot()
            .getAllTextNodes()
            .map((text) => text.getParent())
            .filter(
              (parent, index, parents) =>
                $isTypedMarkNode(parent) &&
                parents.indexOf(parent) === index &&
                parent.getTypedIDs()[TEST_MARK_TYPE]?.includes("c1"),
            )
            .map((mark) => mark?.getTextContent()),
        );
      const wrappedBefore = wrappedByC1();
      expect(wrappedBefore.join("")).toContain("grace");

      // Copy the bytes, or the paragraph, and paste the copy into the next paragraph.
      const { event, getData } = copyEvent({ native: true });
      await act(async () => {
        mounted.lexical.update(() => {
          const para = $getRoot().getChildren()[2];
          if (!$isElementNode(para)) throw new Error("no paragraph");
          if (!range) {
            para.select(0, para.getChildrenSize());
            return;
          }
          // From the mark's first text, the `g`, through the closer's last piece.
          const char = para.getChildren().find($isCharNode);
          const first = char?.getAllTextNodes().find((node) => $isTypedMarkNode(node.getParent()));
          const last = char?.getLastChild();
          if (!first || !$isMarkerNode(last)) throw new Error("no annotated span");
          const closer = $lastPiece(last);
          const selection = $createRangeSelection();
          selection.anchor.set(first.getKey(), 0, "text");
          selection.focus.set(closer.getKey(), closer.getTextContentSize(), "text");
          $setSelection(selection);
        });
        await drainNativeSelectionChange();
      });
      await act(async () => {
        mounted.lexical.dispatchCommand(COPY_COMMAND, event);
        await drainNativeSelectionChange();
      });
      const payload = Object.fromEntries(
        ["application/x-lexical-editor", "text/html", "text/plain"]
          .map((flavor) => [flavor, getData(flavor)])
          .filter(([, data]) => data !== ""),
      );
      expect(Object.keys(payload)).toContain("application/x-lexical-editor");
      await act(async () => {
        mounted.lexical.update(() => {
          $textContaining("depart here").select(3, 3);
        });
        await drainNativeSelectionChange();
      });
      await act(async () => {
        mounted.lexical.dispatchCommand(PASTE_COMMAND, pasteEvent(payload).event);
        await Promise.resolve();
        await drainNativeSelectionChange();
      });

      expect(held(), "the annotation holds only its own bytes").toBe(heldBefore);
      expect(onRemove).not.toHaveBeenCalled();
      // A paste of the editor's own copy in Standard view goes in as its USFM, which may rebuild
      // the paragraph it lands in or split it, so every paragraph after the edited one is read.
      const pasted = mounted.lexical
        .getEditorState()
        .read(() => $getRoot().getChildren().slice(3))
        .map((block) => mounted.lexical.getElementByKey(block.getKey()));
      expect(
        pasted.map((element) => element?.textContent ?? "").join(""),
        "the copy was pasted",
      ).toContain("grace");
      expect(
        pasted.flatMap((element) => [
          ...(element?.querySelectorAll(
            ".annotationId-a, .annotationId-c1, [data-annotation-keys]",
          ) ?? []),
        ]).length,
        "nothing pasted is painted",
      ).toBe(0);
      expect(wrappedByC1(), "the mark wraps only its own bytes").toEqual(wrappedBefore);
      mounted.unmount();
    },
    120_000,
  );
});

describe("a copy of carriers an annotation cut into pieces", () => {
  /** What a copy of the whole edited paragraph of `row` in `view` writes, with or without the
   * oracle's annotation set: its HTML's marker elements, each with the text it opens with (the
   * text between them is cut where a mark cut it, which pastes back as one text), its nodes
   * ({@link nodesShape}), its text, and its HTML and internal flavors as written. `viewOptions`
   * mounts `row` in another view than its own. */
  async function paragraphCopy(
    view: string,
    row: string,
    isAnnotated: boolean,
    viewOptions = pendingOracleView(view),
  ) {
    const usj = oracleRows(view).find(([name]) => name.startsWith(`${row} (`))?.[1];
    if (!usj) throw new Error(`no row ${row}`);
    const mounted = await mountInView(usj, viewOptions);
    if (isAnnotated) {
      const plan = mounted.lexical.getEditorState().read(() => $planAnnotations(viewOptions));
      for (const { id, range } of plan)
        await act(async () => {
          mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, id);
          await Promise.resolve();
        });
    }
    await act(async () => {
      mounted.lexical.update(() => {
        const para = $getRoot().getChildren()[2];
        if ($isElementNode(para)) para.select(0, para.getChildrenSize());
      });
      await drainNativeSelectionChange();
    });
    const { event, getData } = copyEvent({ native: true });
    await act(async () => {
      mounted.lexical.dispatchCommand(COPY_COMMAND, event);
      await drainNativeSelectionChange();
    });
    mounted.unmount();
    return {
      html: getData("text/html")
        .match(/<[^>]*data-marker="[^"]*"[^>]*>[^<]*/g)
        ?.map((element) => element.replace(/ class="[^"]*"/, "")),
      nodes: nodesShape(getData("application/x-lexical-editor")),
      text: getData("text/plain"),
      // Every flavor as written, but for the class names a node's theme puts on its element.
      written: [
        getData("text/html").replace(/ class="[^"]*"/g, ""),
        getData("application/x-lexical-editor"),
      ],
    };
  }

  it.each([
    ["unformatted", "verse"],
    ["unformatted", "closed char span"],
    ["standard", "closed char span"],
  ] as const)(
    "writes each carrier as one node (%s view, %s)",
    async (view, row) => {
      expect(await paragraphCopy(view, row, true)).toEqual(await paragraphCopy(view, row, false));
    },
    120_000,
  );
  // The hidden-marker views write their copy through their own plugin, which takes the `text/html`
  // and internal flavors from the same annotation-free tree.
  it.each(["verse", "closed char span"] as const)(
    "writes what it writes with no annotation in a hidden-marker view (paragraph structure, %s)",
    async (row) => {
      const view = getViewOptions(PARAGRAPH_STRUCTURE_VIEW_MODE);
      if (!view) throw new Error("no paragraph-structure view");
      expect(await paragraphCopy("unformatted", row, true, view)).toEqual(
        await paragraphCopy("unformatted", row, false, view),
      );
    },
    120_000,
  );
});

describe("a copy the view's own writer leaves to the browser", () => {
  /** What a copy writes in `viewOptions`, with or without the oracle's annotation set: whether it
   * was claimed, and every flavor. `select` sets the editor's selection; with `isOutside` the
   * page's selection is moved outside the editor before the copy, as when a user selects across
   * the page. */
  async function copyCase(
    row: string,
    viewOptions: ViewOptions,
    isAnnotated: boolean,
    select: () => void,
    { copyLimit, isOutside = false }: { copyLimit?: number; isOutside?: boolean } = {},
  ) {
    const usj = oracleRows("unformatted").find(([name]) => name.startsWith(`${row} (`))?.[1];
    if (!usj) throw new Error(`no row ${row}`);
    const mounted = await mountInView(usj, viewOptions, { copyLimit });
    if (isAnnotated) {
      const plan = mounted.lexical.getEditorState().read(() => $planAnnotations(viewOptions));
      for (const { id, range } of plan)
        await act(async () => {
          mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, id);
          await Promise.resolve();
        });
    }
    await act(async () => {
      mounted.lexical.update(select);
      await drainNativeSelectionChange();
    });
    const outside = document.createElement("p");
    outside.textContent = "Outside the editor";
    document.body.append(outside);
    const { event, getData } = copyEvent({ native: true });
    try {
      if (isOutside) {
        const range = document.createRange();
        range.selectNodeContents(outside);
        document.getSelection()?.removeAllRanges();
        document.getSelection()?.addRange(range);
      }
      await act(async () => {
        mounted.lexical.dispatchCommand(COPY_COMMAND, event);
      });
    } finally {
      document.getSelection()?.removeAllRanges();
      outside.remove();
      mounted.unmount();
    }
    return {
      isClaimed: vi.mocked(event.preventDefault).mock.calls.length > 0,
      written: [
        getData("text/plain"),
        getData("text/html").replace(/ class="[^"]*"/g, ""),
        getData("application/x-lexical-editor"),
      ],
    };
  }

  const $selectParagraph = () => {
    const para = $getRoot().getChildren()[2];
    if ($isElementNode(para)) para.select(0, para.getChildrenSize());
  };

  it("leaves a copy whose page selection runs outside the editor to the browser, with a copy limit set", async () => {
    const view = pendingOracleView("standard");
    const options = { copyLimit: 100_000, isOutside: true };
    const plain = await copyCase("closed char span", view, false, $selectParagraph, options);
    expect(plain.isClaimed).toBe(false);
    expect(await copyCase("closed char span", view, true, $selectParagraph, options)).toEqual(
      plain,
    );
  }, 120_000);
});

describe("a hidden-marker view's copy of a range with no text to write", () => {
  it("writes an annotated verse number as Lexical writes it with no annotation", async () => {
    const view = getViewOptions(PARAGRAPH_STRUCTURE_VIEW_MODE);
    if (!view) throw new Error("no paragraph-structure view");
    const usj = oracleRows("unformatted").find(([name]) => name.startsWith("verse ("))?.[1];
    if (!usj) throw new Error("no verse row");
    const copyVerse = async (isAnnotated: boolean) => {
      const mounted = await mountInView(usj, view);
      if (isAnnotated)
        await act(async () => {
          const number = "$.content[2].content[0]['number']";
          mounted.ref.current?.setAnnotation(
            {
              start: { jsonPath: number, propertyOffset: 0 },
              end: { jsonPath: number, propertyOffset: 1 },
            },
            ORACLE_TYPE,
            "number",
          );
          await Promise.resolve();
        });
      expect(document.querySelector(".annotationId-number")?.textContent).toBe(
        isAnnotated ? "1" : undefined,
      );
      await act(async () => {
        mounted.lexical.update(() => {
          const verse = $getRoot()
            .getChildren()
            .flatMap((block) => ($isElementNode(block) ? block.getChildren() : []))
            .find($isSomeVerseNode);
          if (!verse) throw new Error("no verse");
          const parentKey = verse.getParentOrThrow().getKey();
          const selection = $createRangeSelection();
          selection.anchor.set(parentKey, verse.getIndexWithinParent(), "element");
          selection.focus.set(parentKey, $lastPiece(verse).getIndexWithinParent() + 1, "element");
          $setSelection(selection);
        });
        await drainNativeSelectionChange();
      });
      const { event, getData } = copyEvent({ native: true });
      try {
        await act(async () => {
          mounted.lexical.dispatchCommand(COPY_COMMAND, event);
        });
      } finally {
        mounted.unmount();
      }
      return [getData("text/plain"), getData("text/html"), getData("application/x-lexical-editor")];
    };
    const plain = await copyVerse(false);
    expect(plain[2]).toContain('"marker":"v"');
    expect(await copyVerse(true)).toEqual(plain);
  }, 120_000);
});

describe("a copy of annotated text", () => {
  it.each([
    ["unformatted", "verse"],
    ["unformatted", "closed char span"],
    ["standard", "closed char span"],
  ] as const)(
    "leaves the editor's state untouched (%s view, %s)",
    async (view, row) => {
      for (const isAnnotated of [false, true]) {
        const usj = oracleRows(view).find(([name]) => name.startsWith(`${row} (`))?.[1];
        if (!usj) throw new Error(`no row ${row}`);
        const viewOptions = pendingOracleView(view);
        const mounted = await mountInView(usj, viewOptions);
        if (isAnnotated) {
          const plan = mounted.lexical.getEditorState().read(() => $planAnnotations(viewOptions));
          for (const { id, range } of plan)
            await act(async () => {
              mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, id);
              await Promise.resolve();
            });
        }
        await act(async () => {
          mounted.lexical.update(() => {
            const para = $getRoot().getChildren()[2];
            if ($isElementNode(para)) para.select(0, para.getChildrenSize());
          });
          await drainNativeSelectionChange();
        });
        const before = mounted.lexical.getEditorState();
        const opsBefore = mounted.ops.length;
        const dirty: string[] = [];
        const unregister = mounted.lexical.registerUpdateListener(
          ({ dirtyLeaves, dirtyElements }) => {
            dirty.push(...dirtyLeaves, ...dirtyElements.keys());
          },
        );
        const { event } = copyEvent({ native: true });
        await act(async () => {
          mounted.lexical.dispatchCommand(COPY_COMMAND, event);
          await drainNativeSelectionChange();
        });
        unregister();
        expect(mounted.lexical.getEditorState(), `annotated: ${isAnnotated}`).toBe(before);
        expect(dirty).toEqual([]);
        expect(mounted.ops.length).toBe(opsBefore);
        mounted.unmount();
      }
    },
    120_000,
  );

  it.each(["unformatted", "standard"] as const)(
    "is written from the blocks it touches only, and a plain copy is Lexical's own (%s view)",
    async (view) => {
      const row = oracleRows(view).find(([name]) => name.startsWith("closed char span ("))?.[1];
      if (!row) throw new Error("no row closed char span");
      const usj: Usj = {
        ...row,
        content: [...row.content, { type: "para", marker: "p", content: ["after"] }],
      };
      for (const isAnnotated of [false, true]) {
        const viewOptions = pendingOracleView(view);
        const mounted = await mountInView(usj, viewOptions);
        if (isAnnotated) {
          const plan = mounted.lexical.getEditorState().read(() => $planAnnotations(viewOptions));
          for (const { id, range } of plan)
            await act(async () => {
              mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, id);
              await Promise.resolve();
            });
        }
        const afterKey = mounted.lexical
          .getEditorState()
          .read(() => $getRoot().getLastChildOrThrow().getKey());
        const exported: NodeKey[] = [];
        const original = ParaNode.prototype.exportJSON;
        const spy = vi.spyOn(ParaNode.prototype, "exportJSON").mockImplementation(function (
          this: ParaNode,
        ) {
          exported.push(this.getKey());
          return original.call(this);
        });
        let isClaimed: boolean | undefined;
        try {
          mounted.lexical.update(
            () => {
              const para = $getRoot().getChildren()[2];
              if (!$isElementNode(para)) throw new Error("no edited block");
              para.select(0, para.getChildrenSize());
              isClaimed = $copyWithoutAnnotations(
                copyEvent({ native: true }).event,
                mounted.lexical,
                false,
              );
            },
            { discrete: true },
          );
        } finally {
          spy.mockRestore();
        }
        expect(isClaimed, `annotated: ${isAnnotated}`).toBe(isAnnotated);
        expect(exported, `annotated: ${isAnnotated}`).not.toContain(afterKey);
        mounted.unmount();
      }
    },
    120_000,
  );

  it.each(["unformatted", "standard"] as const)(
    "is the editor's own copy when the copy without annotations cannot be written (%s view)",
    async (view) => {
      const usj = oracleRows(view).find(([name]) => name.startsWith("closed char span ("))?.[1];
      if (!usj) throw new Error("no row closed char span");
      const viewOptions = pendingOracleView(view);
      const mounted = await mountInView(usj, viewOptions);
      const plan = mounted.lexical.getEditorState().read(() => $planAnnotations(viewOptions));
      for (const { id, range } of plan)
        await act(async () => {
          mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, id);
          await Promise.resolve();
        });
      await act(async () => {
        mounted.lexical.update(() => {
          const para = $getRoot().getChildren()[2];
          if ($isElementNode(para)) para.select(0, para.getChildrenSize());
        });
        await drainNativeSelectionChange();
      });
      const expectedText = mounted.lexical.getEditorState().read(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        return view === "standard" ? $selectionToUsfmText(selection) : selection.getTextContent();
      });
      const { event, getData } = copyEvent({ native: true });
      // Every editor's, the scratch editor the copy without annotations is written in among them.
      const editorPrototype: LexicalEditor = Object.getPrototypeOf(mounted.lexical);
      const parse = vi.spyOn(editorPrototype, "parseEditorState").mockImplementation(() => {
        throw new Error("the scratch document cannot be parsed");
      });
      try {
        await act(async () => {
          mounted.lexical.dispatchCommand(COPY_COMMAND, event);
          await drainNativeSelectionChange();
        });
      } finally {
        parse.mockRestore();
      }
      expect(mounted.logs.filter((log) => log.startsWith("E "))).toEqual([]);
      expect(
        mounted.logs.filter((log) => log.startsWith("W [uncutClipboard]")),
        "the fallback is reported as a warning",
      ).toHaveLength(1);
      expect(getData("text/plain")).toBe(expectedText);
      expect(getData("application/x-lexical-editor")).not.toBe("");
      mounted.unmount();
    },
    120_000,
  );
});

describe("a Standard-view copy whose range ends just past a collapsed note", () => {
  it("copies the note whole, from either spelling of its end, with and without annotations", async () => {
    const usj = oracleRows("standard").find(([name]) => name.startsWith("note ("))?.[1];
    if (!usj) throw new Error("no row note");
    const viewOptions = pendingOracleView("standard");
    for (const isAnnotated of [false, true]) {
      const mounted = await mountInView(usj, viewOptions);
      if (isAnnotated) {
        const plan = mounted.lexical.getEditorState().read(() => $planAnnotations(viewOptions));
        for (const { id, range } of plan)
          await act(async () => {
            mounted.ref.current?.setAnnotation(range, ORACLE_TYPE, id);
            await Promise.resolve();
          });
      }
      const copied = mounted.lexical.getEditorState().read(() =>
        (["past the note", "end of the note"] as const).map((end) => {
          const para = $getRoot().getChildren()[2];
          const note = $isElementNode(para) ? para.getChildren().find($isNoteNode) : undefined;
          if (!note) throw new Error("no note");
          const start = $textContaining("a");
          const selection = $createRangeSelection();
          selection.anchor.set(start.getKey(), start.getTextContentSize(), "text");
          if (end === "past the note")
            selection.focus.set(
              note.getParentOrThrow().getKey(),
              note.getIndexWithinParent() + 1,
              "element",
            );
          else selection.focus.set(note.getKey(), note.getChildrenSize(), "element");
          return $selectionToUsfmText(selection);
        }),
      );
      expect(copied, `annotated: ${isAnnotated}`).toEqual([
        "\\f + \\ft note text\\ft*\\f*",
        "\\f + \\ft note text\\ft*\\f*",
      ]);
      mounted.unmount();
    }
  }, 120_000);
});
