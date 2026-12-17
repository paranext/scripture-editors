import { $createNoteNode } from "../usj/NoteNode.js";
import { $createParaNode } from "../usj/ParaNode.js";
import { usjBaseNodes } from "../usj/index.js";
import { createBasicTestEnvironment } from "../usj/test.utils.js";
import { $createVerseNode } from "../usj/VerseNode.js";
import { $createMarkerNode } from "./MarkerNode.js";
import {
  $isPlainTextNode,
  $isRangeSplitByMarks,
  $nextSiblingThroughMarks,
  $nodeAfterBoundaryThroughMarks,
  $nodeBeforeBoundaryThroughMarks,
  $previousSiblingThroughMarks,
  $removeRangeHeldByMarks,
  $resolveRangeEndsThroughMarks,
  $restCaretPastMarkInText,
  $restoreCaretAtMarkEnd,
  $textRunThroughMarks,
} from "./throughMarks.utils.js";
import { $createTypedMarkNode, TypedMarkNode } from "./TypedMarkNode.js";
import { displayPieceContinuationState } from "./displayPieces.state.js";
import {
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $setState,
  ElementNode,
  LexicalNode,
  TextNode,
} from "lexical";
import { $createCharNode } from "../usj/CharNode.js";
import { textTypeState } from "../collab/delta.state.js";

const nodes = [TypedMarkNode, ...usjBaseNodes];

/** What a node is, for comparing answers: its text, or its type when it has none of its own. */
function name(node: LexicalNode | null): string {
  if (!node) return "null";
  return node instanceof ElementNode ? node.getType() : node.getTextContent();
}

describe("reading through annotation marks", () => {
  it("steps out of the marks a node ends and into the marks that start after it", () => {
    let a: TextNode;
    let b: TextNode;
    let c: TextNode;
    const { editor } = createBasicTestEnvironment(nodes, () => {
      a = $createTextNode("a");
      b = $createTextNode("b");
      c = $createTextNode("c");
      $getRoot().append(
        $createParaNode().append(
          $createTypedMarkNode({ t: ["1"] }).append($createTypedMarkNode({ t: ["2"] }).append(a)),
          $createTypedMarkNode({ t: ["3"] }).append(b),
          c,
          $createNoteNode("f", "+"),
        ),
      );
    });

    editor.getEditorState().read(() => {
      expect(name($nextSiblingThroughMarks(a))).toBe("b");
      expect(name($nextSiblingThroughMarks(b))).toBe("c");
      expect(name($nextSiblingThroughMarks(c))).toBe("note");
      expect(name($previousSiblingThroughMarks(b))).toBe("a");
      expect(name($previousSiblingThroughMarks(c))).toBe("b");
      expect(name($previousSiblingThroughMarks(a))).toBe("null");
    });
  });

  it("never leaves a parent that is not a mark", () => {
    let inner: TextNode;
    const { editor } = createBasicTestEnvironment(nodes, () => {
      inner = $createTextNode("in");
      $getRoot().append(
        $createParaNode().append(
          $createTextNode("before"),
          $createNoteNode("f", "+").append($createTypedMarkNode({ t: ["1"] }).append(inner)),
          $createTextNode("after"),
        ),
      );
    });

    editor.getEditorState().read(() => {
      expect($nextSiblingThroughMarks(inner)).toBeNull();
      expect($previousSiblingThroughMarks(inner)).toBeNull();
    });
  });

  it("reads a boundary of a mark or its parent as the unmarked tree does", () => {
    const { editor } = createBasicTestEnvironment(nodes, () => {
      $getRoot().append(
        $createParaNode().append(
          $createTextNode("x"),
          $createTypedMarkNode({ t: ["1"] }),
          $createTypedMarkNode({ t: ["2"] }).append($createTextNode("y")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const para = $getRoot().getFirstChildOrThrow() as ElementNode;
      const [, empty, mark] = para.getChildren() as ElementNode[];
      // An empty mark holds nothing to stop at.
      expect(name($nodeAfterBoundaryThroughMarks(para, 1))).toBe("y");
      expect(name($nodeBeforeBoundaryThroughMarks(para, 2))).toBe("x");
      expect(name($nodeAfterBoundaryThroughMarks(empty, 0))).toBe("y");
      expect(name($nodeAfterBoundaryThroughMarks(mark, 1))).toBe("null");
      expect(name($nodeBeforeBoundaryThroughMarks(mark, 0))).toBe("x");
    });
  });

  it("reads a carrier cut into pieces as one node", () => {
    const { editor } = createBasicTestEnvironment(nodes, () => {
      const piece = $createVerseNode("1");
      $setState(piece, displayPieceContinuationState, true);
      $getRoot().append(
        $createParaNode().append(
          $createMarkerNode("p"),
          $createVerseNode("1"),
          piece,
          $createTypedMarkNode({ t: ["1"] }).append($createTextNode("text")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const [glyph, head, continuation, mark] = (
        $getRoot().getFirstChildOrThrow() as ElementNode
      ).getChildren();
      const text = (mark as ElementNode).getFirstChildOrThrow();
      expect($previousSiblingThroughMarks(text)?.is(head)).toBe(true);
      expect($nextSiblingThroughMarks(head)?.is(text)).toBe(true);
      expect($nextSiblingThroughMarks(glyph)?.is(head)).toBe(true);
      expect($previousSiblingThroughMarks(continuation)?.is(glyph)).toBe(true);
    });
  });

  it("collects the run of text a mark cut a text into", () => {
    let middle: TextNode;
    const { editor } = createBasicTestEnvironment(nodes, () => {
      middle = $createTextNode(" o");
      $getRoot().append(
        $createParaNode().append(
          $createMarkerNode("w", "closing"),
          $createTextNode(" "),
          $createTypedMarkNode({ t: ["1"] }).append(middle),
          $createTextNode("f God"),
          $createNoteNode("f", "+"),
          $createTextNode("after the note"),
        ),
      );
    });

    editor.getEditorState().read(() => {
      expect($textRunThroughMarks(middle, $isPlainTextNode).map(name)).toEqual([
        " ",
        " o",
        "f God",
      ]);
    });
  });

  it("collects a long paragraph's run in time linear in its length", () => {
    // Every other text is marked, so a step from a bare text has no mark to leave. Stepping by
    // child index costs the child's position, which makes this walk quadratic: about a second here
    // on a fast machine, against a few milliseconds for stepping by sibling links. The bound is far
    // above the linear cost, so only the quadratic walk can reach it.
    const length = 6000;
    let middle: TextNode;
    const { editor } = createBasicTestEnvironment(nodes, () => {
      const para = $createParaNode();
      for (let index = 0; index < length; index += 1) {
        const text = $createTextNode(`t${index}`);
        if (index === length / 2) middle = text;
        para.append(index % 2 ? $createTypedMarkNode({ t: [`${index}`] }).append(text) : text);
      }
      $getRoot().append(para);
    });

    editor.getEditorState().read(() => {
      const start = performance.now();
      const run = $textRunThroughMarks(middle, $isPlainTextNode);
      const elapsed = performance.now() - start;
      expect(run).toHaveLength(length);
      expect(elapsed).toBeLessThan(300);
    });
  });

  it("tells a range a mark splits from one that reaches across elements", () => {
    const { editor } = createBasicTestEnvironment(nodes, () => {
      $getRoot().append(
        $createParaNode().append(
          $createTextNode("before"),
          $createCharNode("w").append(
            $createMarkerNode("w"),
            $createTextNode("a"),
            $createTypedMarkNode({ t: ["1"] }).append($createTextNode("marked")),
            $createTextNode("b"),
          ),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const text = (content: string) => {
        const found = $getRoot()
          .getAllTextNodes()
          .find((node) => node.getTextContent() === content);
        if (!found) throw new Error(content);
        return found;
      };
      const range = (from: TextNode, to: TextNode) => {
        const selection = $createRangeSelection();
        selection.anchor.set(from.getKey(), 0, "text");
        selection.focus.set(to.getKey(), to.getTextContentSize(), "text");
        return selection;
      };
      expect($isRangeSplitByMarks(range(text("marked"), text("b")))).toBe(true);
      expect($isRangeSplitByMarks(range(text("a"), text("marked")))).toBe(true);
      expect($isRangeSplitByMarks(range(text("a"), text("b")))).toBe(false);
      expect($isRangeSplitByMarks(range(text("before"), text("marked")))).toBe(false);
    });
  });
});

describe("walking the text a mark cuts", () => {
  const $mark = () => $createTypedMarkNode({ test: ["1"] });

  /** Every node reached from `start` stepping to `side` until `null`, as its text. */
  function $walk(start: LexicalNode, side: "previous" | "next"): string[] {
    const step = side === "next" ? $nextSiblingThroughMarks : $previousSiblingThroughMarks;
    const out: string[] = [];
    for (let node = step(start); node; node = step(node)) out.push(node.getTextContent());
    return out;
  }

  it("reads text a mark cuts as the one run it is without the mark", () => {
    const { editor } = createBasicTestEnvironment(nodes);
    editor.update(
      () => {
        // `In the beginning` with `I` and `e b` marked, and an empty mark between.
        const first = $createTextNode("I");
        const last = $createTextNode("eginning");
        $getRoot().append(
          $createParaNode().append(
            $mark().append(first),
            $createTextNode("n th"),
            $mark(),
            $mark().append($mark().append($createTextNode("e ")), $createTextNode("b")),
            last,
          ),
        );
        expect($walk(first, "next")).toEqual(["n th", "e ", "b", "eginning"]);
        expect($walk(last, "previous")).toEqual(["b", "e ", "n th", "I"]);
      },
      { discrete: true },
    );
  });

  it("stops at the edge of the element the marks sit in", () => {
    const { editor } = createBasicTestEnvironment(nodes);
    editor.update(
      () => {
        const inner = $createTextNode("grace");
        const before = $createTextNode("In the ");
        $getRoot().append(
          $createParaNode().append(
            before,
            $createCharNode("w").append($mark().append(inner)),
            $createTextNode(" of God"),
          ),
        );
        expect($previousSiblingThroughMarks(inner)).toBeNull();
        expect($nextSiblingThroughMarks(inner)).toBeNull();
        expect($nextSiblingThroughMarks(before)?.getType()).toBe("char");
      },
      { discrete: true },
    );
  });
});

describe("restoring a caret Lexical read past a mark's end", () => {
  /** Where `$restoreCaretAtMarkEnd` puts a caret at the start of `after`, the node right after a
   * mark holding `grace`'s last byte inside `\w grace…\w*`: the caret's node and offset, and
   * whether it moved. */
  function restoredFrom(after: () => TextNode): string {
    const { editor } = createBasicTestEnvironment(nodes);
    let out = "";
    editor.update(
      () => {
        const node = after();
        $getRoot().append(
          $createParaNode().append(
            $createCharNode("w").append(
              $createMarkerNode("w"),
              $createTextNode("grac"),
              $createTypedMarkNode({ t: ["1"] }).append($createTextNode("e")),
              node,
              $createMarkerNode("w", "closing"),
            ),
          ),
        );
        node.select(0, 0);
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        const moved = $restoreCaretAtMarkEnd(selection);
        out = `${moved} ${selection.anchor.getNode().getTextContent()}@${selection.anchor.offset}`;
      },
      { discrete: true },
    );
    return out;
  }

  it("puts it at the end of the mark's content, whatever node follows the mark", () => {
    // With no mark, Lexical reads a caret at the start of each of these onto the end of `grace`.
    expect(restoredFrom(() => $createMarkerNode("w", "closing"))).toBe("true e@1");
    expect(
      restoredFrom(() => {
        const run = $createTextNode("|g");
        $setState(run, textTypeState, "attribute");
        return run;
      }),
    ).toBe("true e@1");
    expect(restoredFrom(() => $createTextNode(" more"))).toBe("true e@1");
  });

  it("leaves a caret alone that is not at the start of the node after a mark", () => {
    const { editor } = createBasicTestEnvironment(nodes);
    editor.update(
      () => {
        const run = $createTextNode("|g");
        $setState(run, textTypeState, "attribute");
        $getRoot().append(
          $createParaNode().append(
            $createCharNode("w").append($createTextNode("grace"), run, $createMarkerNode("w")),
          ),
        );
        run.select(0, 0);
        let selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        expect($restoreCaretAtMarkEnd(selection)).toBe(false);
        run.select(1, 1);
        selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        expect($restoreCaretAtMarkEnd(selection)).toBe(false);
        expect(selection.anchor.getNode().is(run)).toBe(true);
      },
      { discrete: true },
    );
  });
});

describe("resting a caret past a mark in the mark's text", () => {
  /**
   * Where `$restCaretPastMarkInText` puts a caret at child boundary `offset` of a paragraph holding
   * `firs`, a mark over `$last()`, and `after` (or nothing): the caret's node and offset, and whether
   * it moved. With `isRange`, a range from the paragraph's start to that boundary instead.
   */
  function restedFrom(
    offset: number,
    $last: () => LexicalNode = () => $createTextNode("t"),
    isRange = false,
  ): string {
    const { editor } = createBasicTestEnvironment(nodes);
    let out = "";
    editor.update(
      () => {
        const para = $createParaNode().append(
          $createTextNode("firs"),
          $createTypedMarkNode({ t: ["1"] }).append($last()),
        );
        $getRoot().append(para);
        para.select(isRange ? 0 : offset, offset);
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        const moved = $restCaretPastMarkInText(selection);
        const { anchor } = selection;
        out = `${moved} ${name(anchor.getNode())}@${anchor.offset}`;
      },
      { discrete: true },
    );
    return out;
  }

  it("puts a caret at the boundary just past a mark at the end of the mark's text", () => {
    expect(restedFrom(2)).toBe("true t@1");
  });

  it("leaves a caret alone that no mark is just before", () => {
    expect(restedFrom(1)).toBe("false para@1");
    expect(restedFrom(0)).toBe("false para@0");
  });

  it("leaves a range alone", () => {
    expect(restedFrom(2, undefined, true)).toBe("false para@0");
  });

  it("leaves a caret alone past a mark whose content ends in no text", () => {
    expect(restedFrom(2, () => $createNoteNode("f", "+"))).toBe("false para@2");
  });
});

describe("restating a range's ends Lexical read beside a mark", () => {
  /**
   * Where `$resolveRangeEndsThroughMarks` puts the ends of a range from `anchor` to `focus`, each a
   * text spelled `[text, offset]`, in `In th` + a mark holding `e ` + `\w grace\w*` + a mark holding
   * ` o` + `f God`, or (with `isUnmarked`) the same paragraph with no mark, or (with `lead`) `lead`
   * in place of `In th`: each end's node (an element by its type) and offset, and whether either
   * moved.
   */
  function resolved(
    anchor: [string, number],
    focus: [string, number],
    isUnmarked = false,
    lead?: string,
  ): string {
    const { editor } = createBasicTestEnvironment(nodes);
    let out = "";
    editor.update(
      () => {
        const texts = lead
          ? [
              $createTextNode(lead),
              $createTypedMarkNode({ t: ["1"] }).append($createTextNode("e ")),
            ]
          : isUnmarked
            ? [$createTextNode("In the ")]
            : [
                $createTextNode("In th"),
                $createTypedMarkNode({ t: ["1"] }).append($createTextNode("e ")),
              ];
        const after = isUnmarked
          ? [$createTextNode(" of God")]
          : [
              $createTypedMarkNode({ t: ["1"] }).append($createTextNode(" o")),
              $createTextNode("f God"),
            ];
        $getRoot().append(
          $createParaNode().append(
            ...texts,
            $createCharNode("w").append(
              $createMarkerNode("w"),
              $createTextNode(" grace"),
              $createMarkerNode("w", "closing"),
            ),
            ...after,
          ),
        );
        const find = (text: string): TextNode => {
          const found = $getRoot()
            .getAllTextNodes()
            .find((node) => node.getTextContent() === text);
          if (!found) throw new Error(`no text ${text}`);
          return found;
        };
        const selection = $createRangeSelection();
        selection.anchor.set(find(anchor[0]).getKey(), anchor[1], "text");
        selection.focus.set(find(focus[0]).getKey(), focus[1], "text");
        const moved = $resolveRangeEndsThroughMarks(selection);
        const spell = (point: typeof selection.anchor): string =>
          `${name(point.getNode())}@${point.offset}`;
        out = `${moved} ${spell(selection.anchor)} ${spell(selection.focus)}`;
      },
      { discrete: true },
    );
    return out;
  }

  it("moves a range's start at a mark's end into the span after the mark", () => {
    // Lexical moves the start at the end of `In the ` into the span it is followed by.
    expect(resolved(["e ", 2], ["\\w", 1])).toBe("true char@0 \\w@1");
    expect(resolved(["\\w", 1], ["e ", 2])).toBe("true \\w@1 char@0");
  });

  it("moves a range's end at a mark's start into the span before the mark", () => {
    // Lexical moves the end at the start of ` of God` into the span it follows.
    expect(resolved(["\\w*", 2], [" o", 0])).toBe("true \\w*@2 char@3");
    expect(resolved([" o", 0], ["\\w*", 2])).toBe("true char@3 \\w*@2");
  });

  it("moves a range's end at a mark's start onto the end of the text before the mark", () => {
    // Lexical moves the end at the start of `In the ` onto the end of the text before it.
    expect(resolved(["P ", 0], ["e ", 0], false, "P ")).toBe("true P @0 P @2");
  });

  it("puts a range's start Lexical read past a mark's end back at the mark's content end", () => {
    // Lexical reads a start at the end of a mark's content onto the start of the text after it.
    expect(resolved(["f God", 0], ["f God", 3])).toBe("true  o@2 f God@3");
  });

  it("leaves ends alone that no mark keeps from Lexical's own reading", () => {
    expect(resolved(["In the ", 7], ["\\w", 1], true)).toBe("false In the @7 \\w@1");
    expect(resolved(["In th", 2], [" o", 1])).toBe("false In th@2  o@1");
    // A range's start at the start of a text, and its end at the end of one, stay.
    expect(resolved(["e ", 0], ["f God", 5])).toBe("false e @0 f God@5");
  });
});

describe("removing a range that starts at a mark's edge", () => {
  it("leaves the caret where the range was, outside the mark", () => {
    const { editor } = createBasicTestEnvironment(nodes);
    let out = "";
    editor.update(
      () => {
        const held = $createTextNode("b");
        const para = $createParaNode();
        $getRoot().append(
          para.append(
            $createTextNode("a "),
            $createMarkerNode("w"),
            $createTypedMarkNode({ t: ["1"] }).append(held),
          ),
        );
        held.select(0, 1);
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        const removed = $removeRangeHeldByMarks(selection);
        selection.insertText("x");
        out = `${removed} ${para
          .getChildren()
          .map((child) => `${child.getType()}:${child.getTextContent()}`)
          .join(",")}`;
      },
      { discrete: true },
    );
    // With no mark, "x" replaces "b" after the glyph; it does not join the glyph.
    expect(out).toBe("true text:a ,marker:\\w,text:x");
  });
});

describe("removing part of a mark's text from the mark's edge", () => {
  /**
   * The caret left once `held`'s `[start, end)` is removed, and the paragraph's texts after typing
   * "x" there, marks read through.
   */
  function typedOver(start: number, end: number, isMarked: boolean): string {
    const { editor } = createBasicTestEnvironment(nodes);
    let out = "";
    editor.update(
      () => {
        const held = $createTextNode("bc");
        const para = $createParaNode();
        $getRoot().append(
          para.append(
            $createTextNode("a "),
            $createMarkerNode("w"),
            isMarked ? $createTypedMarkNode({ t: ["1"] }).append(held) : held,
          ),
        );
        held.select(start, end);
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        if (!isMarked || !$removeRangeHeldByMarks(selection)) selection.removeText();
        const { anchor } = selection;
        const caret = `${anchor.type} ${anchor.getNode().getTextContent()}@${anchor.offset}`;
        selection.insertText("x");
        const texts = para
          .getChildren()
          .flatMap((child) => (child instanceof TypedMarkNode ? child.getChildren() : [child]));
        // Adjacent texts read as one run, as the mark's cut is not a boundary of the document.
        const runs: string[] = [];
        for (const text of texts) {
          const last = runs.length - 1;
          if (text.getType() === "text" && runs[last]?.startsWith("text:"))
            runs[last] += text.getTextContent();
          else runs.push(`${text.getType()}:${text.getTextContent()}`);
        }
        out = `${caret} ${runs.join(",")}`;
      },
      { discrete: true },
    );
    return out;
  }

  it.each([
    [0, 1],
    [1, 2],
  ])("leaves the caret on the rest of the text, as with no mark, over [%i, %i)", (start, end) => {
    expect(typedOver(start, end, true)).toBe(typedOver(start, end, false));
  });
});
