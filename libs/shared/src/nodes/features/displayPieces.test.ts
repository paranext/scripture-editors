import { $chapterGlyphTextNode } from "../usj/attributeDisplay.utils.js";
import { $createChapterNode, $isChapterNode } from "../usj/ChapterNode.js";
import { $createCharNode, CharNode } from "../usj/CharNode.js";
import { usjBaseNodes } from "../usj/index.js";
import { getEditableCallerText, getVisibleOpenMarkerText } from "../usj/markerText.utils.js";
import { $createNoteNode, NoteNode } from "../usj/NoteNode.js";
import { NBSP } from "../usj/node-constants.js";
import { $createParaNode, ParaNode } from "../usj/ParaNode.js";
import { createBasicTestEnvironment } from "../usj/test.utils.js";
import { $createVerseNode, VerseNode } from "../usj/VerseNode.js";
import { textTypeState } from "../collab/delta.state.js";
import {
  $addDisplayAnnotation,
  $carrierHoldableRange,
  $displayAnnotationsOf,
  $removeDisplayAnnotation,
  registerDisplayAnnotationBasis,
} from "./displayAnnotations.utils.js";
import {
  $deferToPieceHead,
  $isPieceContinuation,
  $isPieceOf,
  $lastPiece,
  isSerializedPieceContinuation,
  joinSerializedPieces,
  $logicalChildren,
  $logicalNextSibling,
  $logicalOffset,
  $logicalPointOffset,
  $logicalPreviousSibling,
  $logicalText,
  $mergePieces,
  $pieceAtLogicalOffset,
  $pieceHead,
  $pieces,
  $pieceStart,
  $restatePastedPieces,
  $setLogicalText,
  $splitCarrierAt,
  DISPLAY_PIECES_CUT_TAG,
  displayPieceChainState,
} from "./displayPieces.state.js";
import { $createMarkerNode, $isCanonicalMarkerNode, MarkerNode } from "./MarkerNode.js";
import { TypedMarkNode } from "./TypedMarkNode.js";
import {
  $createRangeSelection,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $getState,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $parseSerializedNode,
  $setCompositionKey,
  $setSelection,
  $setState,
  HISTORY_MERGE_TAG,
  LexicalEditor,
  LexicalNode,
  NODE_STATE_KEY,
  NodeKey,
  SerializedLexicalNode,
  TextNode,
} from "lexical";
import { onTestFinished, vi } from "vitest";

function mount(): LexicalEditor {
  const { editor } = createBasicTestEnvironment([...usjBaseNodes, TypedMarkNode]);
  registerDisplayAnnotationBasis(editor);
  return editor;
}

/** `\w grace|lemma="grace" strong="G5485"\w*` as a char span's children; returns the span. */
function $span(): { char: CharNode; opener: MarkerNode; run: TextNode; closer: MarkerNode } {
  const opener = $createMarkerNode("w");
  const content = $createTextNode(`${NBSP}grace`);
  const run = $setState(
    $createTextNode('|lemma="grace" strong="G5485"'),
    textTypeState,
    "attribute",
  );
  const closer = $createMarkerNode("w", "closing");
  const char = $createCharNode("w");
  $getRoot().append($createParaNode().append(char.append(opener, content, run, closer)));
  return { char, opener, run, closer };
}

function texts(nodes: LexicalNode[]): string[] {
  return nodes.map((node) => node.getTextContent());
}

function $holdIds(node: LexicalNode): string[] {
  return $displayAnnotationsOf(node).map((a) => `${a.id}[${a.start},${a.end})`);
}

describe("carrier pieces", () => {
  it("cuts a glyph held in part at the hold's edges into pieces of its own class", () => {
    const editor = mount();
    let closer!: MarkerNode;
    editor.update(
      () => {
        closer = $span().closer;
        $addDisplayAnnotation(closer, "check", "a", 2, 3);
      },
      { discrete: true },
    );
    editor.read(() => {
      const pieces = $pieces(closer);
      expect(texts(pieces)).toEqual(["\\w", "*"]);
      expect(pieces.every((piece) => piece instanceof MarkerNode)).toBe(true);
      expect(pieces.map($isPieceContinuation)).toEqual([false, true]);
      expect(pieces.map($holdIds)).toEqual([[], ["a[0,1)"]]);
      expect($logicalText(closer)).toBe("\\w*");
      expect($isCanonicalMarkerNode(closer)).toBe(true);
      expect($isCanonicalMarkerNode(pieces[1])).toBe(true);
      expect($pieceHead(pieces[1])).toBe(closer);
      expect($lastPiece(closer)).toBe(pieces[1]);
    });
  });

  it("keeps a run's pieces as one logical child, sibling and text", () => {
    const editor = mount();
    editor.update(
      () => {
        const { run } = $span();
        $addDisplayAnnotation(run, "check", "a", 23, 28);
      },
      { discrete: true },
    );
    editor.read(() => {
      const para = $getRoot().getFirstChild();
      const char = $isElementNode(para) ? para.getFirstChild() : null;
      if (!(char instanceof CharNode)) throw new Error("no span");
      expect(texts(char.getChildren())).toEqual([
        "\\w",
        `${NBSP}grace`,
        '|lemma="grace" strong="',
        "G5485",
        '"',
        "\\w*",
      ]);
      const logical = $logicalChildren(char);
      expect(texts(logical)).toEqual(["\\w", `${NBSP}grace`, '|lemma="grace" strong="', "\\w*"]);
      const run = logical[2];
      expect($logicalText(run)).toBe('|lemma="grace" strong="G5485"');
      expect($logicalNextSibling(run)?.getTextContent()).toBe("\\w*");
      expect($logicalPreviousSibling(logical[3])).toBe(run);
      expect($pieces(run).map($holdIds)).toEqual([[], ["a[0,5)"], []]);
    });
  });

  it("maps an offset into a piece to the whole carrier's offset and back", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $span().run;
        $addDisplayAnnotation(run, "check", "a", 23, 28);
      },
      { discrete: true },
    );
    editor.read(() => {
      const [first, held, last] = $pieces(run);
      expect([$logicalOffset(first, 0), $logicalOffset(held, 0), $logicalOffset(last, 1)]).toEqual([
        0, 23, 29,
      ]);
      expect($pieceAtLogicalOffset(run, 0)).toEqual([first, 0]);
      // On a cut, the end of the piece before it.
      expect($pieceAtLogicalOffset(held, 23)).toEqual([first, 23]);
      expect($pieceAtLogicalOffset(run, 24)).toEqual([held, 1]);
      expect($pieceAtLogicalOffset(run, 29)).toEqual([last, 1]);
      expect($pieceAtLogicalOffset(run, 40)).toEqual([last, 1]);
    });
  });

  it("joins the pieces again once the hold is gone", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $span().run;
        $addDisplayAnnotation(run, "check", "a", 23, 28);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        for (const piece of $pieces(run)) $removeDisplayAnnotation(piece, "check", "a");
      },
      { discrete: true },
    );
    editor.read(() => {
      expect($pieces(run).length).toBe(1);
      expect(run.getTextContent()).toBe('|lemma="grace" strong="G5485"');
      expect(run.getNextSibling()?.getTextContent()).toBe("\\w*");
    });
  });

  it("moves an IME composition in a later piece onto the joined node", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $span().run;
        $addDisplayAnnotation(run, "check", "a", 23, 28);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        $setCompositionKey($pieces(run)[1].getKey());
        const joined = $mergePieces(run);
        expect(editor._compositionKey).toBe(joined.getKey());
        $setCompositionKey(null);
      },
      { discrete: true },
    );
  });

  it("cuts at every annotation's edges and holds each piece by the annotations covering it", () => {
    const editor = mount();
    let verse!: LexicalNode;
    editor.update(
      () => {
        verse = $createVerseNode("12", getVisibleOpenMarkerText("v", "12"));
        $getRoot().append($createParaNode().append(verse, $createTextNode("In the")));
        $addDisplayAnnotation(verse, "comment", "a", 0, 5);
        $addDisplayAnnotation(verse, "check", "b", 3, 5);
      },
      { discrete: true },
    );
    editor.read(() => {
      const pieces = $pieces(verse);
      expect(texts(pieces)).toEqual([`\\v${NBSP}`, "12", " "]);
      expect(pieces.map($holdIds)).toEqual([["a[0,3)"], ["a[0,2)", "b[0,2)"], []]);
      expect(pieces.map($pieceStart)).toEqual([0, 3, 5]);
      // The carrier's own edge whitespace is its trailing space; the separator inside it is
      // holdable, so the first piece is holdable whole.
      expect(pieces.map($carrierHoldableRange)).toEqual([
        [0, 3],
        [0, 2],
        [0, 0],
      ]);
    });
  });

  it("keeps a hold on its bytes when a byte is typed at a held piece's edge", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $span().run;
        $addDisplayAnnotation(run, "check", "a", 23, 28);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        const held = $pieces(run)[1];
        held.setTextContent("G5485x");
      },
      { discrete: true },
    );
    editor.read(() => {
      expect(texts($pieces(run))).toEqual(['|lemma="grace" strong="', "G5485", 'x"']);
      expect($pieces(run).map($holdIds)).toEqual([[], ["a[0,5)"], []]);
    });
  });

  it("respells a split glyph whole and keeps the hold on the bytes it respells", () => {
    const editor = mount();
    let closer!: MarkerNode;
    editor.update(
      () => {
        closer = $span().closer;
        $addDisplayAnnotation(closer, "check", "a", 2, 3);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        closer.setMarker("nd");
      },
      { discrete: true },
    );
    editor.read(() => {
      expect(texts($pieces(closer))).toEqual(["\\nd", "*"]);
      expect($pieces(closer).map($holdIds)).toEqual([[], ["a[0,1)"]]);
    });
  });

  it("moves a caret with its byte through a cut and a join", () => {
    const editor = mount();
    let closer!: MarkerNode;
    editor.update(
      () => {
        closer = $span().closer;
        const selection = $createRangeSelection();
        selection.anchor.set(closer.getKey(), 2, "text");
        selection.focus.set(closer.getKey(), 2, "text");
        $setSelection(selection);
        $addDisplayAnnotation(closer, "check", "a", 2, 3);
      },
      { discrete: true },
    );
    editor.read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("no range selection");
      expect(selection.anchor.key).toBe(closer.getKey());
      expect(selection.anchor.offset).toBe(2);
    });
    editor.update(
      () => {
        const [, star] = $pieces(closer);
        const selection = $createRangeSelection();
        selection.anchor.set(star.getKey(), 1, "text");
        selection.focus.set(star.getKey(), 1, "text");
        $setSelection(selection);
        $removeDisplayAnnotation(star, "check", "a");
      },
      { discrete: true },
    );
    editor.read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("no range selection");
      expect(selection.anchor.key).toBe(closer.getKey());
      expect(selection.anchor.offset).toBe(3);
    });
  });

  it("keeps a caret at a boundary of the parent on the same child through a cut and a join", () => {
    const editor = mount();
    let closer!: MarkerNode;
    let para!: LexicalNode;
    editor.update(
      () => {
        const span = $span();
        closer = span.closer;
        para = span.char;
        const after = $createMarkerNode("x");
        span.char.append(after);
        // The caret at the boundary in front of `after`, set while the closer is still one node.
        span.char.select(after.getIndexWithinParent(), after.getIndexWithinParent());
        $addDisplayAnnotation(closer, "check", "a", 2, 3);
      },
      { discrete: true },
    );
    const $caretChild = () => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || !$isElementNode(para)) throw new Error("no caret");
      expect(selection.anchor.type).toBe("element");
      expect(selection.anchor.key).toBe(para.getKey());
      return para.getChildAtIndex(selection.anchor.offset)?.getTextContent();
    };
    editor.read(() => {
      expect(texts($pieces(closer))).toEqual(["\\w", "*"]);
      expect($caretChild()).toBe("\\x");
    });
    editor.update(
      () => {
        if (!$isElementNode(para)) throw new Error("no span");
        para.select(para.getChildrenSize() - 1, para.getChildrenSize() - 1);
        $removeDisplayAnnotation($pieces(closer)[1], "check", "a");
      },
      { discrete: true },
    );
    editor.read(() => {
      expect($pieces(closer).length).toBe(1);
      expect($caretChild()).toBe("\\x");
    });
  });

  it("makes a continuation whose head is gone a carrier of its own", () => {
    const editor = mount();
    let closer!: MarkerNode;
    editor.update(
      () => {
        closer = $span().closer;
        $addDisplayAnnotation(closer, "check", "a", 2, 3);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        closer.remove();
      },
      { discrete: true },
    );
    editor.read(() => {
      const para = $getRoot().getFirstChild();
      const char = $isElementNode(para) ? para.getFirstChild() : null;
      if (!(char instanceof CharNode)) throw new Error("no span");
      const last = char.getLastChild();
      expect(last?.getTextContent()).toBe("*");
      expect($isPieceContinuation(last)).toBe(false);
    });
  });

  it("makes a continuation whose head is gone a carrier of its own beside a carrier of its class", () => {
    const editor = mount();
    let first!: VerseNode;
    let second!: VerseNode;
    editor.update(
      () => {
        first = $createVerseNode("1", getVisibleOpenMarkerText("v", "1"));
        second = $createVerseNode("2", getVisibleOpenMarkerText("v", "2"));
        $getRoot().append($createParaNode().append(first, second, $createTextNode("text")));
        $addDisplayAnnotation(second, "check", "a", 3, 4);
      },
      { discrete: true },
    );
    editor.read(() => expect(texts($pieces(second))).toEqual([`\\v${NBSP}`, "2", " "]));
    // The `\v ` piece of verse 2 is its head, the verse node itself.
    editor.update(() => second.remove(), { discrete: true });
    editor.read(() => {
      expect($logicalText(first)).toBe(getVisibleOpenMarkerText("v", "1"));
      expect(texts($pieces(first))).toEqual([getVisibleOpenMarkerText("v", "1")]);
      const orphan = $logicalNextSibling(first);
      if (!orphan) throw new Error("the rest of verse 2 is gone");
      expect(orphan.getTextContent()).toBe("2");
      expect($isPieceContinuation(orphan)).toBe(false);
      expect(texts($pieces(orphan))).toEqual(["2", " "]);
      expect($pieces(orphan).map($holdIds)).toEqual([["a[0,1)"], []]);
    });
  });

  it("keeps a carrier's pieces apart when its tree is read back from JSON", () => {
    const glyphText = getVisibleOpenMarkerText("c", "1") ?? "";
    const editor = mount();
    editor.update(
      () => {
        const glyph = $createTextNode(glyphText);
        $getRoot().append($createChapterNode("1").append(glyph));
        $addDisplayAnnotation(glyph, "check", "a", 3, 4);
      },
      { discrete: true },
    );
    const $glyphPieces = (): TextNode[] => {
      const chapter = $getRoot().getFirstChild();
      const glyph = $isChapterNode(chapter) ? $chapterGlyphTextNode(chapter) : undefined;
      if (!glyph) throw new Error("no chapter glyph");
      return $pieces(glyph);
    };
    editor.read(() => expect(texts($glyphPieces())).toEqual([`\\c${NBSP}`, "1", " "]));

    const imported = mount();
    imported.setEditorState(imported.parseEditorState(JSON.stringify(editor.getEditorState())));
    // Any update that touches the glyph's text lets Lexical join adjacent plain texts it may merge.
    imported.update(() => $glyphPieces().forEach((piece) => piece.markDirty()), {
      discrete: true,
    });
    imported.read(() => {
      expect(texts($glyphPieces())).toEqual([`\\c${NBSP}`, "1", " "]);
      expect($glyphPieces().map($holdIds)).toEqual([[], ["a[0,1)"], []]);
    });
  });

  it("restates pieces a paste reads from JSON in an editor that has not read their states", () => {
    // What a copy writes for a closing glyph cut into `\` (held) and `w*`.
    const copied: SerializedLexicalNode[] = [
      { text: "\\", holds: true, continues: false },
      { text: "w*", holds: false, continues: true },
    ].map(({ text, holds, continues }) => ({
      ...{ type: "marker", version: 1, text, detail: 0, format: 0, mode: "normal", style: "" },
      ...{ marker: "w", markerSyntax: "closing" },
      [NODE_STATE_KEY]: {
        displayPieceChain: "91",
        ...(continues ? { displayPieceContinuation: true } : {}),
        ...(holds
          ? {
              displayAnnotations: {
                basis: text,
                annotations: [{ type: "check", id: "a", start: 0, end: 1 }],
              },
            }
          : {}),
      },
    }));
    // A fresh editor: no glyph of it has had a piece state read yet.
    const editor = mount();
    let keys!: string[];
    editor.update(
      () => {
        const para = $createParaNode();
        $getRoot().append(para.append($createTextNode("a ")));
        for (const json of copied) {
          // Pasted alone, each is a carrier of its own.
          const node = $parseSerializedNode(json);
          $restatePastedPieces([node]);
          para.append(node);
        }
        keys = para.getChildren().map((node) => node.getKey());
      },
      { discrete: true },
    );
    editor.read(() => {
      const [, head, continuation] = keys.map((key) => $getNodeByKey(key));
      for (const node of [head, continuation]) {
        if (!node) throw new Error("a pasted glyph is gone");
        expect($getState(node, displayPieceChainState)).toBeUndefined();
        expect($isPieceContinuation(node)).toBe(false);
      }
    });
  });

  it("leaves a normalized carrier alone", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $span().run;
        $addDisplayAnnotation(run, "check", "a", 23, 28);
      },
      { discrete: true },
    );
    let keys: string[] = [];
    editor.read(() => {
      keys = $pieces(run).map((piece) => piece.getKey());
    });
    editor.update(
      () => {
        for (const piece of $pieces(run)) piece.markDirty();
      },
      { discrete: true },
    );
    editor.read(() => {
      expect($pieces(run).map((piece) => piece.getKey())).toEqual(keys);
    });
  });

  it("writes each chain as one node of a serialized tree, holds restated in its whole text", () => {
    const editor = mount();
    editor.update(
      () => {
        const { run, closer } = $span();
        $addDisplayAnnotation(run, "check", "a", 23, 28);
        $addDisplayAnnotation(closer, "check", "b", 2, 3);
        $getRoot().append($createParaNode().append($createTextNode("plain")));
      },
      { discrete: true },
    );
    const serialized = editor.getEditorState().toJSON();
    const before = JSON.stringify(serialized);
    const childrenOf = (
      node: SerializedLexicalNode | undefined,
    ): readonly SerializedLexicalNode[] =>
      node && "children" in node && Array.isArray(node.children) ? node.children : [];
    const textOf = (node: SerializedLexicalNode): string =>
      "text" in node && typeof node.text === "string" ? node.text : "";

    const joined = joinSerializedPieces(serialized.root.children);

    const char = childrenOf(childrenOf(joined[0])[0]);
    expect(char.map(textOf)).toEqual([
      "\\w",
      `${NBSP}grace`,
      '|lemma="grace" strong="G5485"',
      "\\w*",
    ]);
    expect(char.some(isSerializedPieceContinuation)).toBe(false);
    expect(char[2][NODE_STATE_KEY]?.displayAnnotations).toEqual({
      basis: '|lemma="grace" strong="G5485"',
      annotations: [{ type: "check", id: "a", start: 23, end: 28 }],
    });
    expect(char[3][NODE_STATE_KEY]?.displayAnnotations).toEqual({
      basis: "\\w*",
      annotations: [{ type: "check", id: "b", start: 2, end: 3 }],
    });
    // A subtree with no chain in it is the same object; the input is left as it was.
    expect(joined[1]).toBe(serialized.root.children[1]);
    expect(JSON.stringify(serialized)).toBe(before);
    expect(childrenOf(childrenOf(serialized.root.children[0])[0]).length).toBeGreaterThan(4);
  });
});

describe("a carrier split where nodes are inserted", () => {
  it("splits a carrier in pieces at a cut as splitText splits it in one piece", () => {
    const editor = mount();
    let closer!: MarkerNode;
    let plain!: MarkerNode;
    editor.update(
      () => {
        closer = $span().closer;
        $addDisplayAnnotation(closer, "check", "a", 0, 1);
        $addDisplayAnnotation(closer, "check", "b", 1, 3);
        plain = $span().closer;
      },
      { discrete: true },
    );
    editor.read(() => expect(texts($pieces(closer))).toEqual(["\\", "w*"]));
    let split: [string, string][] = [];
    let expected: [string, string][] = [];
    editor.update(
      () => {
        // At the cut, where an insertion finds no text left to split.
        const before = $splitCarrierAt(closer, 1);
        const after = before?.getNextSibling();
        split = [before, after].map((part) => [
          part?.getType() ?? "",
          part?.getTextContent() ?? "",
        ]);
        const [left, right] = plain.splitText(1);
        expected = [left, right].map((part) => [part.getType(), part.getTextContent()]);
      },
      { discrete: true },
    );
    // The bytes after the caret are a text of their own, as `splitText` leaves them.
    expect(split).toEqual(expected);
    expect(split).toEqual([
      ["marker", "\\"],
      ["text", "w*"],
    ]);
    editor.read(() => {
      const before = closer.getLatest();
      expect($pieces(before)).toEqual([before]);
      expect($holdIds(before)).toEqual(["a[0,1)"]);
    });
  });

  it("splits inside a piece, each part keeping the holds over its own bytes", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $span().run;
        $addDisplayAnnotation(run, "check", "a", 1, 6);
      },
      { discrete: true },
    );
    // Something goes in between, as the insertion the split makes room for puts it.
    editor.update(() => void $splitCarrierAt(run, 3)?.insertAfter($createMarkerNode("x")), {
      discrete: true,
    });
    editor.read(() => {
      const before = run.getLatest();
      const after = $lastPiece(before).getNextSibling()?.getNextSibling();
      if (!after) throw new Error("no part after the split");
      expect($logicalText(before)).toBe("|le");
      expect($pieces(before).map($holdIds)).toEqual([[], ["a[0,2)"]]);
      // An attribute run's bytes stay an attribute run, holds and all.
      expect($logicalText(after)).toBe('mma="grace" strong="G5485"');
      expect($pieces(after).map($holdIds)).toEqual([["a[0,3)"], []]);
      expect($pieceHead(after)).toBe(after);
    });
  });

  it("leaves a carrier whole at its edges", () => {
    const editor = mount();
    editor.update(
      () => {
        const { closer } = $span();
        expect($splitCarrierAt(closer, 0)).toBeUndefined();
        expect($splitCarrierAt(closer, 3)).toBeUndefined();
      },
      { discrete: true },
    );
  });
});

describe("a carrier beside a text Lexical would merge it with", () => {
  it("joins the text into the carrier, keeping each hold on its own bytes", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $span().run;
        $addDisplayAnnotation(run, "check", "a", 0, 1);
        // A copy of the run's state, as a paste of one of its bytes brings.
        run.insertAfter($setState($createTextNode("|"), textTypeState, "attribute"));
      },
      { discrete: true },
    );
    editor.read(() => {
      const head = run.getLatest();
      expect($logicalText(head)).toBe('|lemma="grace" strong="G5485"|');
      expect($pieces(head).map($holdIds)).toEqual([["a[0,1)"], []]);
      expect($logicalNextSibling(head)?.getTextContent()).toBe("\\w*");
    });
  });

  it("leaves a text of another kind beside it alone", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $span().run;
        $addDisplayAnnotation(run, "check", "a", 0, 1);
        run.insertAfter($createTextNode("content"));
      },
      { discrete: true },
    );
    editor.read(() => {
      expect($logicalText(run)).toBe('|lemma="grace" strong="G5485"');
      expect($logicalNextSibling(run)?.getTextContent()).toBe("content");
    });
  });
});

describe("which neighbouring texts a carrier joins", () => {
  /** A text's node state, by name: none ever set; a state set and then cleared, which leaves
   * Lexical a node state holding only defaults; an attribute run's text type. */
  type BaseState = "none" | "cleared" | "attribute";
  const BASE_STATES: BaseState[] = ["none", "cleared", "attribute"];

  function $text(text: string, state: BaseState): TextNode {
    const node = $createTextNode(text);
    if (state === "attribute") return $setState(node, textTypeState, "attribute");
    if (state === "cleared")
      $setState($setState(node, textTypeState, "attribute"), textTypeState, undefined);
    return node;
  }

  /** The paragraph's children once `a` + `b` (with `before`'s and `after`'s base states) are
   * committed side by side, each carrier read whole, with its text type: in an editor with no
   * transform of ours (`"lexical"`, Lexical's own normalization alone), or with the piece transform
   * and a hold on neither text, or on one of them. */
  function joined(
    before: BaseState,
    after: BaseState,
    held: "lexical" | "neither" | "before" | "after",
  ): string[] {
    const editor =
      held === "lexical"
        ? createBasicTestEnvironment([...usjBaseNodes, TypedMarkNode]).editor
        : mount();
    editor.update(
      () => {
        const a = $text("a", before);
        const b = $text("b", after);
        $getRoot().append($createParaNode().append(a, b));
        if (held === "before" || held === "after")
          $addDisplayAnnotation(held === "before" ? a : b, "check", "x", 0, 1);
      },
      { discrete: true },
    );
    return editor.read(() => {
      const para = $getRoot().getFirstChild();
      if (!$isElementNode(para)) throw new Error("no paragraph");
      return $logicalChildren(para).map(
        (node) => `${$logicalText(node)} ${$getState(node, textTypeState) ?? ""}`,
      );
    });
  }

  // Lexical's own normalization decides, in either order; neither the piece transform nor a hold
  // on either text may change what is joined.
  it.each(BASE_STATES.flatMap((before) => BASE_STATES.map((after) => [before, after] as const)))(
    "joins a %s text and a %s text after it as Lexical merges them, whichever one is held",
    (before, after) => {
      const lexical = joined(before, after, "lexical");
      expect(joined(before, after, "neither")).toEqual(lexical);
      expect(joined(before, after, "before")).toEqual(lexical);
      expect(joined(before, after, "after")).toEqual(lexical);
    },
  );

  it("keeps a pasted attribute byte apart from a held chapter glyph where it stays apart unheld", () => {
    /** The chapter's children after a copy of an attribute run's byte goes in at byte 3 of its
     * `\c 1` glyph text, as an insertion splits the glyph there, the glyph held over `held`. */
    function pasted(held?: [number, number]): string[] {
      const editor = mount();
      let glyph!: TextNode;
      editor.update(
        () => {
          glyph = $createTextNode(`\\c${NBSP}1 `);
          $getRoot().append($createChapterNode("1").append(glyph));
          if (held) $addDisplayAnnotation(glyph, "check", "a", ...held);
        },
        { discrete: true },
      );
      editor.update(
        () => {
          const copy = $setState($createTextNode("2"), textTypeState, "attribute");
          const before = held ? $splitCarrierAt(glyph, 3) : glyph.getLatest().splitText(3)[0];
          before?.insertAfter(copy);
        },
        { discrete: true },
      );
      return editor.read(() => {
        const chapter = $getRoot().getFirstChild();
        if (!$isElementNode(chapter)) throw new Error("no chapter");
        return $logicalChildren(chapter).map(
          (node) => `${$logicalText(node)} ${$getState(node, textTypeState) ?? ""}`,
        );
      });
    }
    const plain = pasted();
    expect(plain).toEqual([`\\c${NBSP} `, "2 attribute", "1  "]);
    expect(pasted([0, 3])).toEqual(plain);
    expect(pasted([3, 4])).toEqual(plain);
    expect(pasted([2, 4])).toEqual(plain);
  });
});

describe("a text that is no carrier", () => {
  it("holds no display annotation and is never cut", () => {
    const editor = mount();
    editor.update(
      () => {
        // A caller's bytes outside any note's caller slot are content.
        const text = $createTextNode(` +${NBSP}`);
        $getRoot().append($createParaNode().append($createTextNode("a"), text));
        $addDisplayAnnotation(text, "check", "a", 1, 2);
      },
      { discrete: true },
    );
    editor.read(() => {
      // Held by nothing, Lexical merges it with the text before it, as it does with no annotation.
      const para = $getRoot().getFirstChild();
      const children = $isElementNode(para) ? para.getChildren() : [];
      expect(texts(children)).toEqual([`a +${NBSP}`]);
      expect(children.map($displayAnnotationsOf)).toEqual([[]]);
    });
  });
});

describe("holds through a byte typed beside an identical one", () => {
  /** `\v 1 ` with its `\` held, so cut into `\` | `v 1 `; the caret at the front of the head. */
  function $heldBackslashVerse(): LexicalNode {
    const verse = $createVerseNode("1", getVisibleOpenMarkerText("v", "1"));
    $getRoot().append($createParaNode().append(verse, $createTextNode("In the")));
    $addDisplayAnnotation(verse, "check", "a", 0, 1);
    return verse;
  }

  function $caretAt(node: LexicalNode, offset: number): void {
    const selection = $createRangeSelection();
    selection.anchor.set(node.getKey(), offset, "text");
    selection.focus.set(node.getKey(), offset, "text");
    $setSelection(selection);
  }

  it("leaves the typed byte outside the hold, the way text typed beside a mark is", () => {
    const editor = mount();
    let verse!: LexicalNode;
    editor.update(() => void (verse = $heldBackslashVerse()), { discrete: true });
    editor.update(
      () => {
        $caretAt(verse, 0);
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        selection.insertText("\\");
      },
      { discrete: true },
    );
    editor.read(() => {
      expect($logicalText(verse)).toBe(`\\\\v${NBSP}1 `);
      expect(texts($pieces(verse))).toEqual(["\\", "\\", `v${NBSP}1 `]);
      expect($pieces(verse).map($holdIds)).toEqual([[], ["a[0,1)"], []]);
    });
  });

  it("keeps the hold on its byte when a rewrite then drops the typed duplicate", () => {
    const editor = mount();
    let verse!: LexicalNode;
    editor.update(() => void (verse = $heldBackslashVerse()), { discrete: true });
    editor.update(
      () => {
        $caretAt(verse, 0);
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        selection.insertText("\\");
      },
      { discrete: true },
    );
    editor.update(
      () => {
        // The caret is still in the carrier, right after the typed byte; the rewrite is not the
        // user's edit, so it must not be read as a deletion at the caret.
        $setLogicalText(verse, `\\v${NBSP}1 `);
      },
      { discrete: true },
    );
    editor.read(() => {
      expect($logicalText(verse)).toBe(`\\v${NBSP}1 `);
      expect($pieces(verse).map($holdIds)).toEqual([["a[0,1)"], []]);
    });
  });
});

describe("a rewrite in the update a byte was typed in", () => {
  it("reads the typed byte at the caret before re-measuring across the rewrite", () => {
    const editor = mount();
    let run!: TextNode;
    editor.update(
      () => {
        run = $setState($createTextNode("a"), textTypeState, "attribute");
        $getRoot().append($createParaNode().append(run));
        $addDisplayAnnotation(run, "check", "a", 0, 1);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        run.select(0, 0);
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("no range selection");
        selection.insertText("a");
        $setLogicalText(run, "aab");
      },
      { discrete: true },
    );
    editor.read(() => {
      expect($logicalText(run)).toBe("aab");
      expect($pieces(run).map($holdIds)).toEqual([[], ["a[0,1)"], []]);
    });
  });
});

describe("a token carrier cut into pieces", () => {
  /** A para of `a`, a token `\f` glyph cut into `\` | `f` by a hold on its `\`, and `b`. */
  function $tokenGlyph(): { para: LexicalNode; glyph: MarkerNode } {
    const glyph = $createMarkerNode("f").setMode("token");
    const para = $createParaNode();
    $getRoot().append(para.append($createTextNode("a"), glyph, $createTextNode("b")));
    $addDisplayAnnotation(glyph, "check", "a", 0, 1);
    return { para, glyph };
  }

  function childTexts(para: LexicalNode): string[] {
    return $isElementNode(para) ? texts(para.getChildren()) : [];
  }

  it.each([
    ["its first piece", 0],
    ["its last piece", 1],
  ])("goes whole when %s is removed, as the unsplit token does", (_, index) => {
    const editor = mount();
    let para!: LexicalNode;
    let glyph!: MarkerNode;
    editor.update(() => void ({ para, glyph } = $tokenGlyph()), { discrete: true });
    editor.read(() => expect(texts($pieces(glyph))).toEqual(["\\", "f"]));
    editor.update(() => $pieces(glyph)[index].remove(), { discrete: true });
    // Lexical joins the plain text left on either side, as it does around a removed token.
    editor.read(() => expect(childTexts(para)).toEqual(["ab"]));
  });

  it.each([
    ["its first piece", 0],
    ["its middle piece", 1],
    ["its last piece", 2],
  ])("goes whole when text is typed in place of %s, keeping the typed text", (_, index) => {
    const editor = mount();
    let note!: NoteNode;
    let caller!: TextNode;
    editor.update(
      () => {
        // A protected note shell's caller: a token in the note's caller slot.
        caller = $createTextNode(getEditableCallerText("+")).setMode("token");
        note = $createNoteNode("f", "+");
        $getRoot().append($createParaNode().append(note.append($createMarkerNode("f"), caller)));
        $addDisplayAnnotation(caller, "check", "a", 1, 2);
      },
      { discrete: true },
    );
    editor.read(() => expect(texts($pieces(caller))).toEqual([" ", "+", NBSP]));
    editor.update(() => $pieces(caller)[index].replace($createTextNode("x")), { discrete: true });
    editor.read(() => expect(childTexts(note)).toEqual(["\\f", "x"]));
  });

  it("stays whole and cut through a rewrite of its text", () => {
    const editor = mount();
    let glyph!: MarkerNode;
    editor.update(() => void ({ glyph } = $tokenGlyph()), { discrete: true });
    editor.update(() => void glyph.setMarker("fe"), { discrete: true });
    editor.read(() => {
      expect(texts($pieces(glyph))).toEqual(["\\", "fe"]);
      expect($pieces(glyph).map($holdIds)).toEqual([["a[0,1)"], []]);
    });
  });

  it("writes no piece bookkeeping into the joined serialized node", () => {
    const editor = mount();
    editor.update(() => void $tokenGlyph(), { discrete: true });
    const serialized = editor.getEditorState().toJSON();
    const [para] = joinSerializedPieces(serialized.root.children);
    const children = "children" in para && Array.isArray(para.children) ? para.children : [];
    const glyph: SerializedLexicalNode = children[1];
    expect(Object.keys(glyph[NODE_STATE_KEY] ?? {})).toEqual(["displayAnnotations"]);
  });
});

describe("carrier offsets and per-node passes", () => {
  /** `\v 12 ` cut into `\v `, `12` and ` ` by a hold on its number. */
  function $cutVerse(): LexicalNode {
    const verse = $createVerseNode("12", getVisibleOpenMarkerText("v", "12"));
    $getRoot().append($createParaNode().append(verse, $createTextNode("In the")));
    $addDisplayAnnotation(verse, "check", "a", 3, 5);
    return verse;
  }

  it("maps whole-carrier offsets to pieces and back, ending a boundary on the piece before it", () => {
    const editor = mount();
    let verse!: LexicalNode;
    editor.update(() => void (verse = $cutVerse()), { discrete: true });
    editor.read(() => {
      const pieces = $pieces(verse);
      expect(texts(pieces)).toEqual([`\\v${NBSP}`, "12", " "]);
      expect(pieces.map($pieceStart)).toEqual([0, 3, 5]);
      expect(pieces.map((piece) => $isPieceOf(piece, pieces[2]))).toEqual([true, true, true]);
      expect($isPieceOf($logicalNextSibling(verse), verse)).toBe(false);
      expect($logicalPointOffset(verse, pieces[1].getKey(), 1)).toBe(4);
      expect($logicalPointOffset(pieces[2], pieces[0].getKey(), 2)).toBe(2);
      expect($logicalPointOffset(verse, "not-a-piece", 0)).toBeUndefined();
      const at = (offset: number) => {
        const [piece, into] = $pieceAtLogicalOffset(verse, offset);
        return [piece.getTextContent(), into];
      };
      expect([0, 3, 4, 5, 6, 9].map(at)).toEqual([
        [`\\v${NBSP}`, 0],
        [`\\v${NBSP}`, 3],
        ["12", 1],
        ["12", 2],
        [" ", 1],
        [" ", 1],
      ]);
    });
  });

  it.each([
    [1, 3],
    [2, 5],
  ])(
    "maps a caret between the pieces of the parent, at child %i, to byte %i of the joined text",
    (child, byte) => {
      const editor = mount();
      let para!: ParaNode;
      editor.update(
        () => {
          $cutVerse();
          para = $getRoot().getFirstChildOrThrow() as ParaNode;
        },
        { discrete: true },
      );
      editor.update(
        () => {
          const [first] = para.getChildren();
          para.select(child, child);
          const head = $mergePieces(first);
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) throw new Error("no range selection");
          expect(head.getTextContent()).toBe(`\\v${NBSP}12 `);
          expect(selection.anchor.type).toBe("text");
          expect(selection.anchor.key).toBe(head.getKey());
          expect(selection.anchor.offset).toBe(byte);
        },
        { discrete: true },
      );
    },
  );

  it.each([
    ["is kept", false],
    ["is removed first", true],
  ])(
    "makes the last piece of a carrier a text when an element split moves it off its head, which %s",
    (_name, removeHeadFirst) => {
      const editor = mount();
      let verse!: LexicalNode;
      let para!: ParaNode;
      editor.update(
        () => {
          verse = $cutVerse();
          para = $getRoot().getFirstChildOrThrow() as ParaNode;
        },
        { discrete: true },
      );
      let moved!: LexicalNode;
      let kept!: LexicalNode;
      if (removeHeadFirst) {
        editor.update(
          () => {
            const [head, second, third] = $pieces(verse);
            [kept, moved] = [second, third];
            head.remove();
          },
          { discrete: true },
        );
      } else {
        editor.read(() => {
          const [head, , third] = $pieces(verse);
          [kept, moved] = [head, third];
        });
      }
      editor.update(
        () => {
          const next = $createParaNode();
          para.insertAfter(next);
          next.append(moved);
        },
        { discrete: true },
      );
      editor.read(() => {
        const text = $getNodeByKey(moved.getKey()) ?? undefined;
        // The pieces split off are a plain text, not a carrier of the verse's class.
        const block = $getRoot().getChildAtIndex(1);
        if (!$isElementNode(block)) throw new Error("no second block");
        const [replaced] = block.getChildren();
        expect(replaced.getType()).toBe("text");
        expect(replaced.getTextContent()).toBe(" ");
        expect(text === undefined || text.getType() === "text").toBe(true);
        expect(kept.isAttached()).toBe(true);
      });
    },
  );

  it("hands a continuation's per-node pass to its head", () => {
    const editor = mount();
    let verse!: LexicalNode;
    editor.update(() => void (verse = $cutVerse()), { discrete: true });
    const visited: string[] = [];
    const unregister = editor.registerNodeTransform(VerseNode, (node) => {
      if ($deferToPieceHead(node)) return;
      visited.push(node.getKey());
    });
    editor.update(
      () => {
        $pieces(verse)[2].markDirty();
      },
      { discrete: true },
    );
    unregister();
    // Only the head is visited, though the dirty node was the last continuation.
    expect(visited.length).toBeGreaterThan(0);
    expect(visited.every((key) => key === verse.getKey())).toBe(true);
  });

  it("leaves a continuation whose head is gone to its own pass", () => {
    const editor = mount();
    let verse!: LexicalNode;
    editor.update(() => void (verse = $cutVerse()), { discrete: true });
    editor.update(
      () => {
        const [head, ...continuations] = $pieces(verse);
        head.remove();
        // Before the piece transform makes the orphan a carrier of its own.
        expect($isPieceContinuation(continuations[0])).toBe(true);
        expect($deferToPieceHead(continuations[0])).toBe(false);
      },
      { discrete: true },
    );
  });
});

describe("an update that only re-cuts a carrier", () => {
  /** The tags each commit after mounting carried. */
  function $mountWithTags(): { editor: LexicalEditor; tags: string[][] } {
    const editor = mount();
    const tags: string[][] = [];
    editor.registerUpdateListener(({ tags: committed }) => void tags.push([...committed]));
    return { editor, tags };
  }

  it("joins the current undo step, as an edit a transform reverts in one node does", () => {
    const { editor, tags } = $mountWithTags();
    let verse!: LexicalNode;
    editor.update(
      () => {
        verse = $createVerseNode("1", getVisibleOpenMarkerText("v", "1"));
        $getRoot().append($createParaNode().append(verse, $createTextNode("In the")));
        $addDisplayAnnotation(verse, "check", "a", 3, 4);
      },
      { discrete: true },
    );
    tags.length = 0;
    // A rewrite and its reversal in one update: the document is as it was, but the pieces were
    // joined and cut again.
    editor.update(
      () => {
        $setLogicalText(verse, `\\v${NBSP}1  `);
        $setLogicalText(verse, `\\v${NBSP}1 `);
      },
      { discrete: true },
    );
    expect(tags.at(-1)).toContain(HISTORY_MERGE_TAG);
  });

  it("leaves an update that changes a byte to the history's own rules", () => {
    const { editor, tags } = $mountWithTags();
    let verse!: LexicalNode;
    editor.update(
      () => {
        verse = $createVerseNode("1", getVisibleOpenMarkerText("v", "1"));
        $getRoot().append($createParaNode().append(verse, $createTextNode("In the")));
        $addDisplayAnnotation(verse, "check", "a", 3, 4);
      },
      { discrete: true },
    );
    tags.length = 0;
    editor.update(() => void $setLogicalText(verse, `\\v${NBSP}2 `), { discrete: true });
    expect(tags.at(-1)).not.toContain(HISTORY_MERGE_TAG);
  });

  // The finalizer reads which nodes an update wrote from Lexical's private `_cloneNotNeeded`. This
  // fails first if a Lexical upgrade stops keeping that record as the finalizer reads it.
  it("finds the nodes an update wrote in Lexical's per-update record", () => {
    const editor = mount();
    let text!: LexicalNode;
    editor.update(
      () => {
        text = $createTextNode("In the");
        $getRoot().append($createParaNode().append(text));
      },
      { discrete: true },
    );
    let written: NodeKey[] = [];
    editor.update(
      () => {
        if ($isTextNode(text)) text.setTextContent("In the end");
        written = [...editor._cloneNotNeeded.keys()];
      },
      { discrete: true },
    );
    expect(written).toContain(text.getKey());
    expect(editor._cloneNotNeeded.size).toBe(0);
  });

  it("keeps its own undo step when Lexical's record of written nodes is empty", () => {
    const { editor, tags } = $mountWithTags();
    let verse!: LexicalNode;
    editor.update(
      () => {
        verse = $createVerseNode("1", getVisibleOpenMarkerText("v", "1"));
        $getRoot().append($createParaNode().append(verse, $createTextNode("In the")));
        $addDisplayAnnotation(verse, "check", "a", 3, 4);
      },
      { discrete: true },
    );
    tags.length = 0;
    // A Lexical that no longer fills the record: the finalizer cannot tell what changed, so it
    // must not fold the update into the previous step.
    const record = editor._cloneNotNeeded;
    Object.defineProperty(record, "size", { configurable: true, get: () => 0 });
    onTestFinished(() => void Reflect.deleteProperty(record, "size"));
    editor.update(
      () => {
        $setLogicalText(verse, `\\v${NBSP}1  `);
        $setLogicalText(verse, `\\v${NBSP}1 `);
      },
      { discrete: true },
    );
    expect(tags.at(-1)).toContain(DISPLAY_PIECES_CUT_TAG);
    expect(tags.at(-1)).not.toContain(HISTORY_MERGE_TAG);
  });
});

describe("the cost of judging a re-cut update", () => {
  /** 200 paragraphs, each a verse and some text; returns the verses. */
  function $bigDocument(): LexicalNode[] {
    const verses: LexicalNode[] = [];
    for (let index = 1; index <= 200; index++) {
      const verse = $createVerseNode(`${index}`, getVisibleOpenMarkerText("v", `${index}`));
      verses.push(verse);
      $getRoot().append($createParaNode().append(verse, $createTextNode("In the beginning")));
    }
    return verses;
  }

  it("serializes only the paragraphs the update changed", () => {
    const editor = mount();
    let verses: LexicalNode[] = [];
    editor.update(() => void (verses = $bigDocument()), { discrete: true });
    const serialized: string[] = [];
    const exportJSON = ParaNode.prototype.exportJSON;
    const spy = vi.spyOn(ParaNode.prototype, "exportJSON").mockImplementation(function (
      this: ParaNode,
    ) {
      serialized.push(this.getKey());
      return exportJSON.call(this);
    });
    onTestFinished(() => spy.mockRestore());
    const touched = [10, 100, 190].map((index) => verses[index]);
    for (const verse of touched)
      editor.update(() => $addDisplayAnnotation(verse, "check", verse.getKey(), 3, 4), {
        discrete: true,
      });
    const touchedParas = editor
      .getEditorState()
      .read(() => new Set(touched.map((verse) => verse.getParentOrThrow().getKey())));
    expect(serialized.length).toBeGreaterThan(0);
    expect(serialized.every((key) => touchedParas.has(key))).toBe(true);
  });

  it("does not join an update that also changed a paragraph its cuts did not touch", () => {
    const editor = mount();
    const tags: string[][] = [];
    let verses: LexicalNode[] = [];
    editor.update(() => void (verses = $bigDocument()), { discrete: true });
    editor.update(() => $addDisplayAnnotation(verses[0], "check", "a", 3, 4), { discrete: true });
    editor.registerUpdateListener(({ tags: committed }) => void tags.push([...committed]));
    editor.update(
      () => {
        // A rewrite reverted in this update re-cuts verse 1; paragraph 2's text really changes.
        $setLogicalText(verses[0], `\\v${NBSP}1  `);
        $setLogicalText(verses[0], `\\v${NBSP}1 `);
        const text = verses[1].getNextSibling();
        if ($isTextNode(text)) text.setTextContent("In the end");
      },
      { discrete: true },
    );
    expect(tags.at(-1)).not.toContain(HISTORY_MERGE_TAG);
  });
});
