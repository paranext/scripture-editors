import { CharNodePlugin } from "./CharNodePlugin";
import {
  baseTestEnvironment,
  countContinuationPieces,
  cutEveryCarrierIntoPieces,
} from "./react-test.utils";
import { act } from "@testing-library/react";
import {
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $getState,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  $setState,
  TextNode,
} from "lexical";
import {
  $caretHoldsRunSite,
  $createCharNode,
  $createMarkerNode,
  $createParaNode,
  $createTypedMarkNode,
  $isCharNode,
  $isMarkerNode,
  $isParaNode,
  authoredNbspState,
  charIdState,
  CharNode,
  displayRunDescriptor,
  NBSP,
  ParaNode,
  textTypeState,
} from "shared";

describe("CharNodePlugin", () => {
  it("should load an initialEditorState (sanity check)", async () => {
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode().append($createCharNode("add").append($createTextNode("add text "))),
      );
    });

    editor.getEditorState().read(() => {
      const root = $getRoot();
      expect(root.getTextContent()).toBe("add text ");
      expect(root.getChildrenSize()).toBe(1);

      const p = root.getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should combine adjacent CharNodes with same marker", async () => {
    const { editor } = await testEnvironmentAddedByUpdate(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("add").append($createTextNode("add text1 ")),
          $createCharNode("add").append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should not combine adjacent CharNodes with different markers", async () => {
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("add").append($createTextNode("add text ")),
          $createCharNode("nd").append($createTextNode("nd text ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(2);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should combine adjacent CharNodes with same marker and attributes", async () => {
    const { editor } = await testEnvironmentAddedByUpdate(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("add", { customAttr: "value" }).append($createTextNode("add text1 ")),
          $createCharNode("add", { customAttr: "value" }).append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should not combine adjacent CharNodes with same marker but different attributes", async () => {
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("add", { customAttr: "value1" }).append($createTextNode("add text1 ")),
          $createCharNode("add", { customAttr: "value2" }).append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(2);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should combine adjacent CharNodes with same marker and cid", async () => {
    const { editor } = await testEnvironmentAddedByUpdate(() => {
      const char1 = $createCharNode("add");
      $setState(char1, charIdState, "char-id");
      const char2 = $createCharNode("add");
      $setState(char2, charIdState, "char-id");
      $getRoot().append(
        $createParaNode().append(
          char1.append($createTextNode("add text1 ")),
          char2.append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should combine adjacent CharNodes with same marker and empty cids", async () => {
    const { editor } = await testEnvironmentAddedByUpdate(() => {
      const char1 = $createCharNode("add");
      $setState(char1, charIdState, "");
      const char2 = $createCharNode("add");
      $setState(char2, charIdState, "");
      $getRoot().append(
        $createParaNode().append(
          char1.append($createTextNode("add text1 ")),
          char2.append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should not combine adjacent CharNodes with same marker but different cids", async () => {
    const { editor } = await testEnvironment(() => {
      const char1 = $createCharNode("add");
      $setState(char1, charIdState, "char-id1");
      const char2 = $createCharNode("add");
      $setState(char2, charIdState, "char-id2");
      $getRoot().append(
        $createParaNode().append(
          char1.append($createTextNode("add text1 ")),
          char2.append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(2);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should combine adjacent CharNodes with same marker, attributes and cid", async () => {
    const { editor } = await testEnvironmentAddedByUpdate(() => {
      const char1 = $createCharNode("add", { customAttr: "value" });
      $setState(char1, charIdState, "char-id");
      const char2 = $createCharNode("add", { customAttr: "value" });
      $setState(char2, charIdState, "char-id");
      $getRoot().append(
        $createParaNode().append(
          char1.append($createTextNode("add text1 ")),
          char2.append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should not combine adjacent CharNodes with same marker and cids but different attributes", async () => {
    const { editor } = await testEnvironment(() => {
      const char1 = $createCharNode("add", { customAttr: "value1" });
      $setState(char1, charIdState, "char-id");
      const char2 = $createCharNode("add", { customAttr: "value2" });
      $setState(char2, charIdState, "char-id");
      $getRoot().append(
        $createParaNode().append(
          char1.append($createTextNode("add text1 ")),
          char2.append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(2);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should not combine adjacent CharNodes with same marker and attributes but different cids", async () => {
    const { editor } = await testEnvironment(() => {
      const char1 = $createCharNode("add", { customAttr: "value" });
      $setState(char1, charIdState, "char-id1");
      const char2 = $createCharNode("add", { customAttr: "value" });
      $setState(char2, charIdState, "char-id2");
      $getRoot().append(
        $createParaNode().append(
          char1.append($createTextNode("add text1 ")),
          char2.append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(2);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should not combine adjacent CharNodes with same marker but only one cid", async () => {
    const { editor } = await testEnvironment(() => {
      const char1 = $createCharNode("add");
      $setState(char1, charIdState, "char-id1");
      $getRoot().append(
        $createParaNode().append(
          char1.append($createTextNode("add text1 ")),
          $createCharNode("add").append($createTextNode("add text2 ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(2);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
    });
  });

  it("should combine nested adjacent CharNodes with same marker", async () => {
    const { editor } = await testEnvironmentAddedByUpdate(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("add").append(
            $createTextNode("add text before "),
            $createCharNode("nd").append($createTextNode("nd text1 ")),
            $createCharNode("nd").append($createTextNode("nd text2 ")),
            $createTextNode("add text after "),
          ),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getChildrenSize()).toBe(3);

      const textBefore = add.getChildAtIndex(0);
      if (!$isTextNode(textBefore)) throw new Error("Expected a TextNode");
      expect(textBefore.getTextContent()).toBe("add text before ");

      const nd = add.getChildAtIndex(1);
      if (!$isCharNode(nd)) throw new Error("Expected a CharNode");
      expect(nd.getMarker()).toBe("nd");
      expect(nd.getChildrenSize()).toBe(1);
      expect(nd.getTextContent()).toBe("nd text1 nd text2 ");
    });
  });

  it("should not combine nested adjacent CharNodes with different markers", async () => {
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("add").append(
            $createTextNode("add text before "),
            $createCharNode("nd").append($createTextNode("nd text ")),
            $createCharNode("w").append($createTextNode("w text ")),
            $createTextNode("add text after "),
          ),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getChildrenSize()).toBe(4);
    });
  });

  it("should NOT combine adjacent \\fp (footnote-paragraph) CharNodes", async () => {
    // Each `\fp` span IS a footnote-paragraph break: adjacency is the normal shape (Enter or a
    // multi-line paste inside a note makes consecutive `\fp` spans), and merging them destroys
    // the break in the serialized USJ (observed: two breaks collapsed into one
    // `\fp somethingsomething else`). Formatting chars merge as before — `fp` adjacency is
    // content structure, not equivalent formatting runs.
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("fp").append($createTextNode("first paragraph ")),
          $createCharNode("fp").append($createTextNode("second paragraph ")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(2);
      const [first, second] = p.getChildren();
      if (!$isCharNode(first) || !$isCharNode(second)) throw new Error("Expected CharNodes");
      expect(first.getMarker()).toBe("fp");
      expect(second.getMarker()).toBe("fp");
      expect(first.getTextContent()).toBe("first paragraph ");
      expect(second.getTextContent()).toBe("second paragraph ");
    });
  });

  it("should NOT combine adjacent CharNodes that render their own marker glyphs", async () => {
    // In the editable-marker views a span's glyphs ARE its displayed bytes. Combining two such
    // spans moves BOTH glyph pairs into the survivor, so one span displays `\nd a\nd*\nd b\nd*` —
    // bytes that re-tokenize straight back into two spans, which this transform merges again.
    // Neither side ever equals the other, so the Tier-2 rebuild's fixed-point refusal cannot fire
    // and the settle cascade spins the main thread forever (the live freeze: deleting the `*` from
    // a `\va*` closer re-tokenizes into exactly this adjacent-span shape). Glyph-less spans — every
    // other view mode, and the collab/structure-surgery paths this merge exists for — still merge.
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("nd").append(
            $createMarkerNode("nd"),
            $createTextNode(`${NBSP}Lord`),
            $createMarkerNode("nd", "closing"),
          ),
          $createCharNode("nd").append(
            $createMarkerNode("nd"),
            $createTextNode(`${NBSP}God`),
            $createMarkerNode("nd", "closing"),
          ),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(2);
      const [first, second] = p.getChildren();
      if (!$isCharNode(first) || !$isCharNode(second)) throw new Error("Expected CharNodes");
      expect(first.getTextContent()).toBe(`\\nd${NBSP}Lord\\nd*`);
      expect(second.getTextContent()).toBe(`\\nd${NBSP}God\\nd*`);
    });
  });

  it("merges a glyph-less span into the glyph-bearing span that follows it, inside the glyphs", async () => {
    // The marker-apply paths ($wrapRunInCharNode) build a deliberately glyph-less wrapper and
    // rely on this merge to reunite it with its glyph-bearing neighbor. A plain child move would
    // put the content OUTSIDE the glyph pair; the merge must splice it in after the opening
    // glyph, moving the NBSP display separator onto the new first content.
    const { editor } = await testEnvironmentAddedByUpdate(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("nd").append($createTextNode("and ")),
          $createCharNode("nd").append(
            $createMarkerNode("nd"),
            $createTextNode(`${NBSP}Lord`),
            $createMarkerNode("nd", "closing"),
          ),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);
      const merged = p.getFirstChild();
      if (!$isCharNode(merged)) throw new Error("Expected a CharNode");
      expect(merged.getTextContent()).toBe(`\\nd${NBSP}and Lord\\nd*`);
      const children = merged.getChildren();
      expect($isMarkerNode(children[0])).toBe(true);
      expect($isMarkerNode(children[children.length - 1])).toBe(true);
    });
  });

  it("merges a glyph-less span into the glyph-bearing span that precedes it, before the closer", async () => {
    const { editor } = await testEnvironmentAddedByUpdate(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("nd").append(
            $createMarkerNode("nd"),
            $createTextNode(`${NBSP}Lord`),
            $createMarkerNode("nd", "closing"),
          ),
          $createCharNode("nd").append($createTextNode(" God")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);
      const merged = p.getFirstChild();
      if (!$isCharNode(merged)) throw new Error("Expected a CharNode");
      expect(merged.getTextContent()).toBe(`\\nd${NBSP}Lord God\\nd*`);
      const children = merged.getChildren();
      expect($isMarkerNode(children[children.length - 1])).toBe(true);
    });
  });

  it("merges a glyph-less span inside the glyphs of a span whose glyphs are cut into pieces", async () => {
    for (const side of ["before", "after"] as const) {
      const { editor } = await testEnvironment(() => {
        $getRoot().append(
          $createParaNode().append(
            $createCharNode("nd").append(
              $createMarkerNode("nd"),
              $createTextNode(`${NBSP}Lord`),
              $createMarkerNode("nd", "closing"),
            ),
          ),
        );
      });
      await cutEveryCarrierIntoPieces(editor);
      expect(countContinuationPieces(editor)).toBeGreaterThan(1);
      await act(async () => {
        editor.update(() => {
          const span = ($getRoot().getFirstChildOrThrow() as ParaNode).getFirstChildOrThrow();
          if (side === "before")
            span.insertBefore($createCharNode("nd").append($createTextNode("and ")));
          else span.insertAfter($createCharNode("nd").append($createTextNode(" God")));
        });
      });

      editor.getEditorState().read(() => {
        const p = $getRoot().getFirstChild();
        if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
        expect(p.getChildrenSize()).toBe(1);
        expect(p.getTextContent()).toBe(
          side === "before" ? `\\nd${NBSP}and Lord\\nd*` : `\\nd${NBSP}Lord God\\nd*`,
        );
      });
    }
  });

  it("keeps the leading no-break space of span text a split moves into a new span", async () => {
    // Lexical splits a span by moving the children after the split point into a new span
    // (`insertNewAfter`). That text is not new to the document, so its leading NBSP — the author's
    // `~b` here, the opener's separator in the editable views — is never a placeholder.
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("w").append(
            $createTextNode("x").toggleFormat("bold"),
            $createTextNode(`${NBSP}b`),
          ),
        ),
      );
    });

    await act(async () => {
      editor.update(() => {
        const span = (
          $getRoot().getFirstChildOrThrow() as ParaNode
        ).getFirstChildOrThrow() as CharNode;
        const moved = span.getLastChildOrThrow();
        span.insertNewAfter($createRangeSelection(), false).append(moved);
      });
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChildOrThrow() as ParaNode;
      expect(p.getChildrenSize()).toBe(1);
      expect(p.getTextContent()).toBe(`x${NBSP}b`);
    });
  });

  it("keeps the author's leading no-break space when Enter splits a span right in front of it", async () => {
    // Enter splits the text at the caret, so the `~cd` it moves into the new paragraph's span is a
    // text node the update created — but nothing was typed into it.
    const { editor } = await testEnvironment(() => {
      $getRoot().append(
        $createParaNode().append($createCharNode("w").append($createTextNode(`ab${NBSP}cd`))),
      );
    });

    await act(async () => {
      editor.update(() => {
        (
          (
            ($getRoot().getFirstChildOrThrow() as ParaNode).getFirstChildOrThrow() as CharNode
          ).getFirstChildOrThrow() as TextNode
        ).select(2, 2);
      });
    });
    await act(async () => {
      editor.update(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("expected a range selection");
        selection.insertParagraph();
      });
    });

    editor.getEditorState().read(() => {
      expect(
        $getRoot()
          .getChildren()
          .map((p) => p.getTextContent()),
      ).toEqual(["ab", `${NBSP}cd`]);
    });
  });

  it("keeps the author's `~` that is a span's whole content when text is typed after it", async () => {
    let tilde!: TextNode;
    const { editor } = await testEnvironment(() => {
      tilde = $setState($createTextNode(NBSP), authoredNbspState, true);
      $getRoot().append($createParaNode().append($createCharNode("nd").append(tilde)));
    });

    await act(async () => {
      editor.update(() => tilde.select(1, 1));
    });
    await act(async () => {
      editor.update(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("expected a range selection");
        selection.insertText("xy");
      });
    });

    editor.getEditorState().read(() => {
      expect($getRoot().getTextContent()).toBe(`${NBSP}xy`);
    });
  });

  describe("a no-break space an edit leaves as a span's only text", () => {
    // Without glyphs, a span's lone NBSP is also what an EMPTY span holds as its placeholder, and
    // the save drops that one. A span whose other text was just removed is not empty: the NBSP that
    // is left is the author's, and it has to survive the save.
    async function $spanAfterRemoving(start: number, end: number) {
      let text!: TextNode;
      const { editor } = await testEnvironment(() => {
        text = $createTextNode(`trail${NBSP}`);
        $getRoot().append(
          $createParaNode().append(
            $createTextNode("Before "),
            $createCharNode("nd").append(text),
            $createTextNode(" after."),
          ),
        );
      });
      await act(async () => {
        editor.update(() => {
          const selection = $createRangeSelection();
          selection.anchor.set(text.getKey(), start, "text");
          selection.focus.set(text.getKey(), end, "text");
          $setSelection(selection);
          selection.removeText();
        });
      });
      return { editor, text };
    }

    it("marks the NBSP left after the text in front of it is removed as the author's", async () => {
      const { editor, text } = await $spanAfterRemoving(0, 5);

      editor.getEditorState().read(() => {
        const remaining = text.getLatest();
        expect(remaining.getTextContent()).toBe(NBSP);
        expect($getState(remaining, authoredNbspState)).toBe(true);
      });
    });

    it("leaves an empty span's own placeholder untagged", async () => {
      let placeholder!: TextNode;
      const { editor } = await testEnvironment(() => {
        placeholder = $createTextNode(NBSP);
        $getRoot().append($createParaNode().append($createCharNode("nd").append(placeholder)));
      });
      await act(async () => {
        editor.update(() => placeholder.markDirty());
      });

      editor.getEditorState().read(() => {
        expect($getState(placeholder.getLatest(), authoredNbspState)).toBe(false);
      });
    });
  });

  describe("an empty span's placeholder when same-attribute spans combine", () => {
    /** Each paragraph child's text, and for a span each of its children's. */
    function $shape(): unknown[] {
      return ($getRoot().getFirstChildOrThrow() as ParaNode)
        .getChildren()
        .map((child) =>
          $isCharNode(child)
            ? child.getChildren().map((grandchild) => grandchild.getTextContent())
            : child.getTextContent(),
        );
    }
    const $authored = () => $setState($createTextNode(NBSP), authoredNbspState, true);

    it.each([
      {
        name: "is dropped after a span ending in a nested span",
        $build: () => [
          $createCharNode("nd").append(
            $createTextNode("x "),
            $createCharNode("w").append($createTextNode("y")),
          ),
          $createCharNode("nd").append($createTextNode(NBSP)),
        ],
        expected: [["x ", "y"]],
      },
      {
        name: "is dropped after a span ending in text",
        $build: () => [
          $createCharNode("nd").append($createTextNode("x")),
          $createCharNode("nd").append($createTextNode(NBSP)),
        ],
        expected: [["x"]],
      },
      {
        name: "is dropped after the author's `~`",
        $build: () => [
          $createCharNode("nd").append($authored()),
          $createCharNode("nd").append($createTextNode(NBSP)),
        ],
        expected: [[NBSP]],
      },
      {
        name: "is dropped before the author's `~`",
        $build: () => [
          $createCharNode("nd").append($createTextNode(NBSP)),
          $createCharNode("nd").append($authored()),
        ],
        expected: [[NBSP]],
      },
      {
        name: "stays, once, when both spans are empty",
        $build: () => [
          $createCharNode("nd").append($createTextNode(NBSP)),
          $createCharNode("nd").append($createTextNode(NBSP)),
        ],
        expected: [[NBSP]],
      },
    ])("$name", async ({ $build, expected }) => {
      const { editor } = await testEnvironmentAddedByUpdate(() => {
        $getRoot().append($createParaNode().append(...$build()));
      });

      editor.getEditorState().read(() => {
        expect($shape()).toEqual(expected);
      });
    });

    it("moves a caret on the dropped placeholder to the end of the span it joins", async () => {
      let empty!: CharNode;
      const { editor } = await testEnvironment(() => {
        $getRoot().append(
          $createParaNode().append(
            $createCharNode("nd").append($createTextNode("x")),
            $createTextNode(" b"),
          ),
        );
      });

      await act(async () => {
        editor.update(() => {
          const placeholder = $createTextNode(NBSP);
          empty = $createCharNode("nd").append(placeholder);
          ($getRoot().getFirstChildOrThrow() as ParaNode).getFirstChildOrThrow().insertAfter(empty);
          placeholder.select(1, 1);
        });
      });
      await act(async () => {
        editor.update(() => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) throw new Error("expected a range selection");
          selection.insertText("z");
        });
      });

      editor.getEditorState().read(() => {
        expect($shape()).toEqual([["xz"], " b"]);
      });
    });
  });

  it("should combine 3 adjacent CharNodes with same marker on update", async () => {
    let ndCharNode: CharNode;
    const { editor } = await testEnvironment(() => {
      ndCharNode = $createCharNode("nd").append($createTextNode("nd text "));
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("add").append($createTextNode("add text1 ")),
          ndCharNode,
          $createCharNode("add").append($createTextNode("add text2 ")),
        ),
      );
    });
    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(3);
    });

    await act(async () => {
      editor.update(() => {
        ndCharNode.setMarker("add");
      });
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChild();
      if (!$isParaNode(p)) throw new Error("Expected a ParaNode");
      expect(p.getChildrenSize()).toBe(1);

      const add = p.getFirstChild();
      if (!$isCharNode(add)) throw new Error("Expected a CharNode");
      expect(add.getMarker()).toBe("add");
      expect(add.getTextContent()).toBe("add text1 nd text add text2 ");
    });
  });

  it("keeps two alike spans apart once what separated them is removed", async () => {
    // Two `\w` words with the same lemma are two words; Standard view keeps them apart too.
    let separator: TextNode;
    const { editor } = await testEnvironment(() => {
      separator = $createTextNode(" ");
      $getRoot().append(
        $createParaNode().append(
          $createCharNode("w", { lemma: "grace" }).append($createTextNode("one")),
          separator,
          $createCharNode("w", { lemma: "grace" }).append($createTextNode("two")),
        ),
      );
    });

    await act(async () => {
      editor.update(() => {
        separator.remove();
      });
    });

    editor.getEditorState().read(() => {
      const p = $getRoot().getFirstChildOrThrow() as ParaNode;
      expect(p.getChildren().map((child) => child.getTextContent())).toEqual(["one", "two"]);
    });
  });

  // Self-healing nested glyphs: the tree is the source of truth for nesting; each glyph's cached
  // `+` (MarkerNode.__text via the `nested` flag) must follow the span when structure changes.
  describe("nested glyph healing ($syncNestedGlyphs transform)", () => {
    /** A char span's own marker glyph texts, in order. */
    function glyphTexts(char: CharNode): string[] {
      return char
        .getChildren()
        .filter($isMarkerNode)
        .map((m) => m.getTextContent());
    }

    it("drops the + from a nested span's glyphs when the span moves to paragraph level", async () => {
      let ndChar: CharNode;
      let outerChar: CharNode;
      const { editor } = await testEnvironment(() => {
        outerChar = $createCharNode("add");
        ndChar = $createCharNode("nd");
        ndChar.append(
          $createMarkerNode("nd", "opening", true),
          $createTextNode("holy"),
          $createMarkerNode("nd", "closing", true),
        );
        outerChar.append(
          $createMarkerNode("add"),
          $createTextNode("before "),
          ndChar,
          $createMarkerNode("add", "closing"),
        );
        $getRoot().append($createParaNode().append(outerChar));
      });

      await act(async () => {
        editor.update(() => {
          // Structure surgery that forgets to refresh glyphs (the drift the transform heals):
          // the nested span moves OUT to the paragraph level with its `\+nd` glyphs intact.
          outerChar.insertAfter(ndChar);
        });
      });

      editor.getEditorState().read(() => {
        expect(glyphTexts(ndChar)).toEqual(["\\nd", "\\nd*"]);
      });
    });

    it("keeps the + on a nested span's glyphs when an annotation wrapper interposes", async () => {
      // An annotation TypedMarkNode is presentation-transparent in USJ: a span nested inside
      // another char span stays nested when a mark wraps it. A raw-parent read here stripped the
      // `+` from its glyphs, and the bare inner marker re-tokenized as closing the outer span.
      let ndChar: CharNode;
      const { editor } = await testEnvironment(() => {
        const outerChar = $createCharNode("add");
        ndChar = $createCharNode("nd");
        ndChar.append(
          $createMarkerNode("nd", "opening", true),
          $createTextNode(`${NBSP}holy`),
          $createMarkerNode("nd", "closing", true),
        );
        const mark = $createTypedMarkNode({ comment: ["c1"] });
        mark.append(ndChar);
        outerChar.append(
          $createMarkerNode("add"),
          $createTextNode(`${NBSP}before `),
          mark,
          $createMarkerNode("add", "closing"),
        );
        $getRoot().append($createParaNode().append(outerChar));
      });

      await act(async () => {
        editor.update(() => {
          // Any edit that dirties the span re-runs the glyph sync.
          ndChar.getWritable();
        });
      });

      editor.getEditorState().read(() => {
        expect(glyphTexts(ndChar)).toEqual(["\\+nd", "\\+nd*"]);
      });
    });

    it("adds the + to a bare span's glyphs when the span moves inside another char", async () => {
      let ndChar: CharNode;
      let outerChar: CharNode;
      const { editor } = await testEnvironment(() => {
        outerChar = $createCharNode("add");
        outerChar.append(
          $createMarkerNode("add"),
          $createTextNode("before "),
          $createMarkerNode("add", "closing"),
        );
        ndChar = $createCharNode("nd");
        ndChar.append(
          $createMarkerNode("nd"),
          $createTextNode("holy"),
          $createMarkerNode("nd", "closing"),
        );
        $getRoot().append($createParaNode().append(outerChar, ndChar));
      });

      await act(async () => {
        editor.update(() => {
          // The bare span moves INSIDE the other char (before its closer) — its glyphs must
          // gain the `+`.
          const closer = outerChar
            .getChildren()
            .find((c) => $isMarkerNode(c) && c.getMarkerSyntax() === "closing");
          if (!closer) throw new Error("outer closer missing");
          closer.insertBefore(ndChar);
        });
      });

      editor.getEditorState().read(() => {
        expect(glyphTexts(ndChar)).toEqual(["\\+nd", "\\+nd*"]);
      });
    });

    it("heals a missing display separator after an opener (text-first and element-first)", async () => {
      let textFirstChar: CharNode;
      let elementFirstChar: CharNode;
      const { editor } = await testEnvironment(() => {
        // Text-first span missing its structural NBSP prefix (`\ndone` instead of `\nd one`).
        textFirstChar = $createCharNode("nd");
        textFirstChar.append(
          $createMarkerNode("nd"),
          $createTextNode("one"),
          $createMarkerNode("nd", "closing"),
        );
        // Element-first span missing the spacer between its opener and the nested span.
        elementFirstChar = $createCharNode("add");
        const inner = $createCharNode("wj");
        inner.append(
          $createMarkerNode("wj", "opening", true),
          $createTextNode(`${NBSP}in`),
          $createMarkerNode("wj", "closing", true),
        );
        elementFirstChar.append(
          $createMarkerNode("add"),
          inner,
          $createMarkerNode("add", "closing"),
        );
        $getRoot().append($createParaNode().append(textFirstChar, elementFirstChar));
      });

      await act(async () => {
        editor.update(() => {
          textFirstChar.getWritable();
          elementFirstChar.getWritable();
        });
      });

      editor.getEditorState().read(() => {
        // Text-first: the content text gained the structural NBSP prefix.
        const content = textFirstChar
          .getChildren()
          .find((c) => $isTextNode(c) && !$isMarkerNode(c));
        expect(content?.getTextContent()).toBe(`${NBSP}one`);
        // Element-first: a standalone NBSP spacer sits between the opener and the nested span.
        const children = elementFirstChar.getChildren();
        expect($isMarkerNode(children[0]) && children[0].getTextContent()).toBe("\\add");
        expect($isTextNode(children[1]) && children[1].getTextContent()).toBe(NBSP);
        expect($isCharNode(children[2]) && children[2].getMarker()).toBe("wj");
      });
    });

    it("lets the user delete a separator spacer while the caret sits at the deletion point", async () => {
      // Deleting is always allowed: while the collapsed caret sits at the deletion point the
      // sync must NOT instantly re-add the spacer (mid-edit grace) — the marker-edit engine
      // settles it back canonically on caret departure.
      let outerChar: CharNode;
      let spacer: ReturnType<typeof $createTextNode>;
      let opener: ReturnType<typeof $createMarkerNode>;
      const { editor } = await testEnvironment(() => {
        outerChar = $createCharNode("nd");
        opener = $createMarkerNode("nd");
        spacer = $createTextNode(NBSP);
        const inner = $createCharNode("wj");
        inner.append(
          $createMarkerNode("wj", "opening", true),
          $createTextNode(`${NBSP}on`),
          $createMarkerNode("wj", "closing", true),
        );
        outerChar.append(opener, spacer, inner, $createMarkerNode("nd", "closing"));
        $getRoot().append($createParaNode().append(outerChar));
      });

      await act(async () => {
        editor.update(() => {
          // Simulate deleting the spacer: it is removed and the caret lands on the glyph end.
          spacer.remove();
          opener.select(opener.getTextContentSize(), opener.getTextContentSize());
        });
      });

      editor.getEditorState().read(() => {
        const children = outerChar.getChildren();
        // The deletion stuck: opener is directly followed by the nested span, no spacer.
        expect($isMarkerNode(children[0]) && children[0].getTextContent()).toBe("\\nd");
        expect($isCharNode(children[1]) && children[1].getMarker()).toBe("wj");
      });
    });

    it("leaves a milestone's glyph run inside a char span alone (no bogus +)", async () => {
      let outerChar: CharNode;
      let msOpening: ReturnType<typeof $createMarkerNode>;
      const { editor } = await testEnvironment(() => {
        outerChar = $createCharNode("wj");
        // The adaptor renders a milestone INSIDE a char span as sibling glyphs of the milestone
        // node: an opening `\qt-s` MarkerNode and a self-closing `\*`. They are direct MarkerNode
        // children of the char but do NOT describe a nested char span — no `+` belongs on them.
        msOpening = $createMarkerNode("qt-s");
        outerChar.append(
          $createMarkerNode("wj"),
          $createTextNode("words "),
          msOpening,
          $createMarkerNode("", "selfClosing"),
          $createMarkerNode("wj", "closing"),
        );
        $getRoot().append($createParaNode().append(outerChar));
      });

      await act(async () => {
        editor.update(() => {
          // Any edit that dirties the span re-runs the transform.
          outerChar.getWritable();
        });
      });

      editor.getEditorState().read(() => {
        expect(msOpening.getTextContent()).toBe("\\qt-s");
      });
    });
  });

  // Self-healing attribute display runs: node state (CharNode.__unknownAttributes) is the truth,
  // and the display run is a derived cache that must follow it — including remote collab updates
  // (delta-apply calls only setUnknownAttributes, never touches the run) and structure surgery.
  describe("attribute run healing ($syncDisplayRun transform, char descriptor)", () => {
    /** `char`'s direct-child display run — the TextNode tagged textType "attribute" — if any. */
    function attributeRun(char: CharNode): TextNode | undefined {
      return char
        .getChildren()
        .find((c): c is TextNode => $isTextNode(c) && $getState(c, textTypeState) === "attribute");
    }

    it("heals a missing run from unknownAttributes", async () => {
      let wChar: CharNode;
      const { editor } = await testEnvironment(() => {
        // "w" has a default attribute ("lemma"), exercising the wrapper's default-collapse wiring.
        wChar = $createCharNode("w", { lemma: "grace" });
        wChar.append(
          $createMarkerNode("w"),
          $createTextNode("word"),
          $createMarkerNode("w", "closing"),
        );
        $getRoot().append($createParaNode().append(wChar));
      });

      await act(async () => {
        editor.update(() => {
          // Force the transform to re-run on this already-constructed span.
          wChar.getWritable();
        });
      });

      editor.getEditorState().read(() => {
        const run = attributeRun(wChar);
        expect(run?.getTextContent()).toBe("|grace");
        // The run sits directly before the closing glyph.
        expect(run?.getNextSibling()?.getTextContent()).toBe("\\w*");
      });
    });

    it("heals stale run text after unknownAttributes change (remote update)", async () => {
      let ndChar: CharNode;
      const { editor } = await testEnvironment(() => {
        ndChar = $createCharNode("nd", { lemma: "grace" });
        const run = $createTextNode('|lemma="grace"');
        $setState(run, textTypeState, "attribute");
        ndChar.append(
          $createMarkerNode("nd"),
          $createTextNode("holy"),
          run,
          $createMarkerNode("nd", "closing"),
        );
        $getRoot().append($createParaNode().append(ndChar));
      });

      await act(async () => {
        editor.update(() => {
          // Remote collab update: delta-apply-update.utils.ts calls only setUnknownAttributes,
          // never touches the display run itself.
          ndChar.setUnknownAttributes({ lemma: "mercy" });
        });
      });

      editor.getEditorState().read(() => {
        expect(attributeRun(ndChar)?.getTextContent()).toBe('|lemma="mercy"');
      });
    });

    it("removes the run when attributes are cleared", async () => {
      let ndChar: CharNode;
      const { editor } = await testEnvironment(() => {
        ndChar = $createCharNode("nd", { lemma: "grace" });
        const run = $createTextNode('|lemma="grace"');
        $setState(run, textTypeState, "attribute");
        ndChar.append(
          $createMarkerNode("nd"),
          $createTextNode("holy"),
          run,
          $createMarkerNode("nd", "closing"),
        );
        $getRoot().append($createParaNode().append(ndChar));
      });

      await act(async () => {
        editor.update(() => {
          ndChar.setUnknownAttributes(undefined);
        });
      });

      editor.getEditorState().read(() => {
        expect(attributeRun(ndChar)).toBeUndefined();
        // The content text is untouched (the sibling separator sync owns the leading NBSP).
        expect(ndChar.getTextContent()).toContain("holy");
      });
    });

    it("leaves an edited run alone while the collapsed caret is inside it", async () => {
      let ndChar: CharNode;
      let run: ReturnType<typeof $createTextNode>;
      const { editor } = await testEnvironment(() => {
        ndChar = $createCharNode("nd", { lemma: "grace" });
        run = $createTextNode('|lemma="grace"');
        $setState(run, textTypeState, "attribute");
        ndChar.append(
          $createMarkerNode("nd"),
          $createTextNode("holy"),
          run,
          $createMarkerNode("nd", "closing"),
        );
        $getRoot().append($createParaNode().append(ndChar));
      });

      await act(async () => {
        editor.update(() => {
          // Mid-edit: the user has typed into the run (re-tokenized on caret departure),
          // so its text has drifted from canonical while the caret still sits inside it.
          run.setTextContent('|lemma="gra');
          run.select(run.getTextContentSize(), run.getTextContentSize());
          // Editing a child TextNode's content alone does not dirty its parent element; force
          // the CharNode transform to re-run, as the other spans in this span do.
          ndChar.getWritable();
        });
      });

      editor.getEditorState().read(() => {
        expect(attributeRun(ndChar)?.getTextContent()).toBe('|lemma="gra');
      });
    });

    it("leaves the insertion point alone while the caret sits where a deleted run used to be", async () => {
      let ndChar: CharNode;
      let content: ReturnType<typeof $createTextNode>;
      let run: ReturnType<typeof $createTextNode>;
      const { editor } = await testEnvironment(() => {
        ndChar = $createCharNode("nd", { lemma: "grace" });
        content = $createTextNode("holy");
        run = $createTextNode('|lemma="grace"');
        $setState(run, textTypeState, "attribute");
        ndChar.append($createMarkerNode("nd"), content, run, $createMarkerNode("nd", "closing"));
        $getRoot().append($createParaNode().append(ndChar));
      });

      await act(async () => {
        editor.update(() => {
          // Simulate deleting the whole run: it is removed and the caret lands at the end of the
          // content immediately before its slot — exactly where a re-inserted run would go.
          run.remove();
          content.select(content.getTextContentSize(), content.getTextContentSize());
        });
      });

      editor.getEditorState().read(() => {
        // The deletion stuck: no run reappeared while the caret still holds the insertion point.
        expect(attributeRun(ndChar)).toBeUndefined();
      });
    });

    it("leaves the gap alone while the caret sits on the closing glyph, and reports it caret-held", async () => {
      let ndChar: CharNode;
      let run: ReturnType<typeof $createTextNode>;
      let closer: ReturnType<typeof $createMarkerNode>;
      const { editor } = await testEnvironment(() => {
        ndChar = $createCharNode("nd", { lemma: "grace" });
        run = $createTextNode('|lemma="grace"');
        $setState(run, textTypeState, "attribute");
        closer = $createMarkerNode("nd", "closing");
        ndChar.append($createMarkerNode("nd"), $createTextNode(`${NBSP}holy`), run, closer);
        $getRoot().append($createParaNode().append(ndChar));
      });

      await act(async () => {
        editor.update(() => {
          // Deleting the run can also land the caret ON the closing glyph (e.g. a forward
          // delete): the other caret shape the insertion-point grace rule must honor.
          run.remove();
          closer.select(0, 0);
        });
      });

      editor.getEditorState().read(() => {
        // The deletion stuck: no run reappeared while the caret still holds the glyph.
        expect(attributeRun(ndChar)).toBeUndefined();
        // And the pend signal reports the held divergence for the settle path to pick up.
        expect($caretHoldsRunSite(displayRunDescriptor("char"), ndChar)).toBe(true);
      });
    });

    it("is idempotent on a canonical span", async () => {
      let ndChar: CharNode;
      let originalRun: ReturnType<typeof $createTextNode>;
      const { editor } = await testEnvironment(() => {
        ndChar = $createCharNode("nd", { lemma: "grace" });
        originalRun = $createTextNode('|lemma="grace"');
        $setState(originalRun, textTypeState, "attribute");
        ndChar.append(
          $createMarkerNode("nd"),
          $createTextNode("holy"),
          originalRun,
          $createMarkerNode("nd", "closing"),
        );
        $getRoot().append($createParaNode().append(ndChar));
      });

      await act(async () => {
        editor.update(() => {
          ndChar.getWritable();
        });
      });

      editor.getEditorState().read(() => {
        const run = attributeRun(ndChar);
        // Same node instance, untouched — proof the sync writes only on change.
        expect(run?.getKey()).toBe(originalRun.getKey());
        expect(run?.getTextContent()).toBe('|lemma="grace"');
      });
    });

    it("never inserts a run into a span whose closing glyph is skipped", async () => {
      // Implicitly-closed spans (e.g. footnote content markers) never render a closing glyph, so
      // the adaptor never builds a run for them (see addCharAttributes in the platform adaptor) —
      // the sync must not fabricate one either, no matter what unknownAttributes says.
      let frChar: CharNode;
      const { editor } = await testEnvironment(() => {
        frChar = $createCharNode("fr", { closed: "false" });
        frChar.append($createMarkerNode("fr"), $createTextNode("1.1 "));
        $getRoot().append($createParaNode().append(frChar));
      });

      await act(async () => {
        editor.update(() => {
          frChar.setUnknownAttributes({ closed: "false", lemma: "grace" });
        });
      });

      editor.getEditorState().read(() => {
        expect(attributeRun(frChar)).toBeUndefined();
      });
    });
  });
});

async function testEnvironment($initialEditorState: () => void) {
  return baseTestEnvironment($initialEditorState, <CharNodePlugin />);
}

/**
 * An editor whose content `$addContent` adds in an update once the plugin is running: spans an
 * update creates, as applying a marker or remote content makes them, rather than spans the
 * document already held.
 */
async function testEnvironmentAddedByUpdate($addContent: () => void) {
  const environment = await testEnvironment(() => undefined);
  await act(async () => {
    environment.editor.update($addContent);
  });
  return environment;
}
