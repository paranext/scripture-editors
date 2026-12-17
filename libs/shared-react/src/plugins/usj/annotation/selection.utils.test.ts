// Reaching inside only for tests.
// eslint-disable-next-line @nx/enforce-module-boundaries
import {
  createBasicTestEnvironment,
  updateSelection,
} from "../../../../../../libs/shared/src/nodes/usj/test.utils";
import {
  $createImmutableVerseNode,
  ImmutableVerseNode,
} from "../../../nodes/usj/ImmutableVerseNode";
import { SelectionRange, AnnotationRange } from "./selection.model";
import type {
  UsjDocumentLocation,
  UsjPropertyValueLocation,
} from "@eten-tech-foundation/scripture-utilities";
import { $createImmutableNoteCallerNode } from "../../../nodes/usj/ImmutableNoteCallerNode";
import { usjReactNodes } from "../../../nodes/usj";
import { STANDARD_VIEW_MODE, UNFORMATTED_VIEW_MODE } from "../../../views/view-mode.model";
import { getViewOptions } from "../../../views/view-options.utils";
import {
  $getLocationFromNode,
  $getNodeFromLocation,
  $getRangeFromUsjSelection,
  $getUsjSelectionFromEditor,
} from "./selection.utils";
import {
  $createLineBreakNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $setState,
  ElementNode,
  LexicalNode,
  LineBreakNode,
  TextNode,
} from "lexical";
import {
  $createBookNode,
  $createChapterNode,
  $createCharNode,
  $createImmutableChapterNode,
  $createImmutableTypedTextNode,
  $createImmutableUnmatchedNode,
  $createAttributeRunNode,
  $isAttributeRunNode,
  AttributeRunNode,
  $createImpliedParaNode,
  $createMarkerTrailingSeparator,
  $createMarkerNode,
  $createMilestoneNode,
  $createNoteNode,
  $createParaNode,
  $createTypedMarkNode,
  $createUnknownNode,
  $createVerseBlockNode,
  $createVerseNode,
  ChapterNode,
  CharNode,
  closingMarkerText,
  ImmutableChapterNode,
  ImmutableTypedTextNode,
  ImmutableUnmatchedNode,
  ImpliedParaNode,
  MarkerNode,
  MilestoneNode,
  NBSP,
  NoteNode,
  openingMarkerText,
  ParaNode,
  textTypeState,
  TypedMarkNode,
  VerseBlockNode,
  VerseNode,
} from "shared";

describe("$getRangeFromUsjSelection", () => {
  describe("UsjTextContentLocation", () => {
    it("should convert a collapsed USJ selection to an editor selection", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("Hello world");
        $getRoot().append($createParaNode().append(t1));
      });

      editor.getEditorState().read(() => {
        // caret at the end of "Hello"
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].content[0]", offset: 5 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t1.getKey());
        expect(editorSelection.anchor.offset).toBe(5);
        expect(editorSelection.focus.key).toBe(t1.getKey());
        expect(editorSelection.focus.offset).toBe(5);
      });
    });

    it("should convert a USJ selection with start and end to an editor selection", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("Hello world");
        $getRoot().append($createParaNode().append(t1));
      });

      editor.getEditorState().read(() => {
        // select "Hello" from "Hello world"
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].content[0]", offset: 0 },
          end: { jsonPath: "$.content[0].content[0]", offset: 5 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t1.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.focus.key).toBe(t1.getKey());
        expect(editorSelection.focus.offset).toBe(5);
      });
    });

    it("should convert a USJ selection at end of para to an editor usjSelection", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("Hello world");
        $getRoot().append($createParaNode().append(t1));
      });

      editor.getEditorState().read(() => {
        // select "world" from "Hello world"
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].content[0]", offset: 6 },
          end: { jsonPath: "$.content[0].content[0]", offset: 11 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t1.getKey());
        expect(editorSelection.anchor.offset).toBe(6);
        expect(editorSelection.focus.key).toBe(t1.getKey());
        expect(editorSelection.focus.offset).toBe(11);
      });
    });

    it("should convert an AnnotationRange spanning multiple nodes", () => {
      let t1: TextNode;
      let t2: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("First paragraph");
        t2 = $createTextNode("Second paragraph");
        $getRoot().append($createParaNode().append(t1), $createParaNode().append(t2));
      });

      editor.getEditorState().read(() => {
        const annotation: AnnotationRange = {
          start: { jsonPath: "$.content[0].content[0]", offset: 5 },
          end: { jsonPath: "$.content[1].content[0]", offset: 6 },
        };
        const editorSelection = $getRangeFromUsjSelection(annotation, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t1.getKey());
        expect(editorSelection.anchor.offset).toBe(5);
        expect(editorSelection.focus.key).toBe(t2.getKey());
        expect(editorSelection.focus.offset).toBe(6);
      });
    });

    it("should return undefined when location points to non-existent node", () => {
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        $getRoot().append($createParaNode().append($createTextNode("Hello")));
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[99].content[0]", offset: 0 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        expect(editorSelection).toBeUndefined();
      });
    });

    it("should handle text inside TypedMarkNode", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, TypedMarkNode], () => {
        t1 = $createTextNode("Marked text");
        $getRoot().append(
          $createParaNode().append($createTypedMarkNode({ testType: ["testId"] }).append(t1)),
        );
      });

      editor.getEditorState().read(() => {
        // Coalesced-USJ coordinates: the TypedMarkNode is invisible in exported USJ, so the
        // marked text is the para's first (and only) content string — not a nested content item.
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].content[0]", offset: 7 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t1.getKey());
        expect(editorSelection.anchor.offset).toBe(7);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });
  });

  describe("UsjMarkerLocation", () => {
    it("should position in front of an element that has no glyph and no children", () => {
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        $getRoot().append($createParaNode());
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = { start: { jsonPath: "$.content[0]" } };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe($getRoot().getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at para opening MarkerNode (editable markers)", () => {
      let markerNode: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
        markerNode = $createMarkerNode("p", "opening");
        $getRoot().append($createParaNode().append(markerNode, $createTextNode("Hello")));
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = { start: { jsonPath: "$.content[0]" } };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(markerNode.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at para opening ImmutableTypedTextNode marker (visible markers)", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableTypedTextNode], () => {
        para = $createParaNode();
        $getRoot().append(
          para.append(
            $createImmutableTypedTextNode("marker", openingMarkerText("p")),
            $createTextNode("Hello"),
          ),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = { start: { jsonPath: "$.content[0]" } };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        // Visible markers normalize to the parent element at the marker's index.
        expect(editorSelection.anchor.key).toBe(para.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should fall back to start of para (hidden markers)", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("Hello");
        $getRoot().append($createParaNode().append(t1));
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = { start: { jsonPath: "$.content[0]" } };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t1.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at character opening MarkerNode (editable markers)", () => {
      let markerNode: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, CharNode, MarkerNode], () => {
        markerNode = $createMarkerNode("wj", "opening");
        $getRoot().append(
          $createParaNode().append(
            $createMarkerNode("p", "opening"),
            $createTextNode("Jesus said "),
            $createCharNode("wj").append(
              markerNode,
              $createTextNode('"Follow me."'),
              $createMarkerNode("wj", "closing"),
            ),
          ),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = { start: { jsonPath: "$.content[0].content[1]" } };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(markerNode.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at character opening ImmutableTypedTextNode marker (visible markers)", () => {
      let char: CharNode;
      const { editor } = createBasicTestEnvironment(
        [ParaNode, CharNode, ImmutableTypedTextNode, MarkerNode],
        () => {
          char = $createCharNode("wj");
          $getRoot().append(
            $createParaNode().append(
              $createMarkerNode("p", "opening"),
              $createTextNode("Jesus said "),
              char.append(
                $createImmutableTypedTextNode("marker", openingMarkerText("wj")),
                $createTextNode('"Follow me."'),
                $createImmutableTypedTextNode("marker", closingMarkerText("wj")),
              ),
            ),
          );
        },
      );

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = { start: { jsonPath: "$.content[0].content[1]" } };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        // Visible markers normalize to the parent element at the marker's index.
        expect(editorSelection.anchor.key).toBe(char.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should fall back to start of character text (hidden markers)", () => {
      let t2: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, CharNode], () => {
        t2 = $createTextNode('"Follow me."');
        $getRoot().append(
          $createParaNode().append(
            $createTextNode("Jesus said "),
            $createCharNode("wj").append(t2),
          ),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = { start: { jsonPath: "$.content[0].content[1]" } };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t2.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });
  });

  describe("UsjClosingMarkerLocation", () => {
    it("should position within character closing MarkerNode (editable markers)", () => {
      let closingMarker: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, CharNode, MarkerNode], () => {
        closingMarker = $createMarkerNode("wj", "closing");
        $getRoot().append(
          $createParaNode().append(
            $createMarkerNode("p", "opening"),
            $createTextNode("Jesus said "),
            $createCharNode("wj").append(
              $createMarkerNode("wj", "opening"),
              $createTextNode('"Follow me."'),
              closingMarker,
            ),
          ),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].content[1]", closingMarkerOffset: 2 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(closingMarker.getKey());
        expect(editorSelection.anchor.offset).toBe(2);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position within character closing ImmutableTypedTextNode marker (visible markers)", () => {
      let char: CharNode;
      const { editor } = createBasicTestEnvironment(
        [ParaNode, CharNode, ImmutableTypedTextNode, MarkerNode],
        () => {
          char = $createCharNode("wj");
          $getRoot().append(
            $createParaNode().append(
              $createMarkerNode("p", "opening"),
              $createTextNode("Jesus said "),
              char.append(
                $createImmutableTypedTextNode("marker", openingMarkerText("wj")),
                $createTextNode('"Follow me."'),
                $createImmutableTypedTextNode("marker", closingMarkerText("wj")),
              ),
            ),
          );
        },
      );

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].content[1]", closingMarkerOffset: 2 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        // Visible markers normalize to the parent element at the marker's index.
        expect(editorSelection.anchor.key).toBe(char.getKey());
        expect(editorSelection.anchor.offset).toBe(2);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should fall back to end of character text (hidden markers)", () => {
      let t2: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, CharNode], () => {
        t2 = $createTextNode('"Follow me."');
        $getRoot().append(
          $createParaNode().append(
            $createTextNode("Jesus said "),
            $createCharNode("wj").append(t2),
          ),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].content[1]", closingMarkerOffset: 2 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t2.getKey());
        expect(editorSelection.anchor.offset).toBe(12);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });
  });

  describe("UsjPropertyValueLocation", () => {
    it("should position within para opening MarkerNode (editable markers)", () => {
      let markerNode: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
        markerNode = $createMarkerNode("toc1", "opening");
        $getRoot().append($createParaNode().append(markerNode, $createTextNode("Hello")));
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].marker", propertyOffset: 2 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(markerNode.getKey());
        expect(editorSelection.anchor.offset).toBe(3);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position within para opening ImmutableTypedTextNode marker (visible markers)", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableTypedTextNode], () => {
        para = $createParaNode();
        $getRoot().append(
          para.append(
            // ImmutableTypedTextNode text is "\toc1" (backslash + marker name)
            $createImmutableTypedTextNode("marker", openingMarkerText("toc1")),
            $createTextNode("Hello"),
          ),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].marker", propertyOffset: 2 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        // Visible markers normalize to the parent element at the marker's index.
        expect(editorSelection.anchor.key).toBe(para.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should fall back to start of para (hidden markers)", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("Hello");
        $getRoot().append($createParaNode().append(t1));
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0].marker", propertyOffset: 1 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t1.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });
  });

  describe("UsjAttributeKeyLocation", () => {
    it("should position at end of chapter (since ca not yet rendered with editable markers)", () => {
      let chText: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ChapterNode], () => {
        chText = $createTextNode(String.raw`\c${NBSP}1 `);
        $getRoot().append(
          $createChapterNode("1", "2SA 1", "1 ca", "1 cp").append(chText),
          $createParaNode().append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
            keyOffset: 0,
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(chText.getKey());
        expect(editorSelection.anchor.offset).toBe(5);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at end of chapter (since ca not yet rendered with visible markers)", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableChapterNode], () => {
        para = $createParaNode();
        $getRoot().append(
          $createImmutableChapterNode("1", true, "2SA 1", "1 ca", "1 cp"),
          para.append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
            keyOffset: 0,
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(para.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at end of chapter (since ca never visible with hidden markers)", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableChapterNode], () => {
        para = $createParaNode();
        $getRoot().append(
          $createImmutableChapterNode("1", false, "2SA 1", "1 ca", "1 cp"),
          para.append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
            keyOffset: 0,
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(para.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });
  });

  describe("UsjAttributeMarkerLocation", () => {
    it("should position at end of chapter (since ca not yet rendered with editable markers)", () => {
      let chText: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ChapterNode], () => {
        chText = $createTextNode(String.raw`\c${NBSP}1 `);
        $getRoot().append(
          $createChapterNode("1", "2SA 1", "1 ca", "1 cp").append(chText),
          $createParaNode().append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(chText.getKey());
        expect(editorSelection.anchor.offset).toBe(5);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at end of chapter (since ca not yet rendered with visible markers)", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableChapterNode], () => {
        para = $createParaNode();
        $getRoot().append(
          $createImmutableChapterNode("1", true, "2SA 1", "1 ca", "1 cp"),
          para.append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(para.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at end of chapter (since ca never visible with hidden markers)", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableChapterNode], () => {
        para = $createParaNode();
        $getRoot().append(
          $createImmutableChapterNode("1", false, "2SA 1", "1 ca", "1 cp"),
          para.append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(para.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });
  });

  describe("UsjClosingAttributeMarkerLocation", () => {
    it("should position at end of chapter (since ca not yet rendered with editable markers)", () => {
      let chText: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ChapterNode], () => {
        chText = $createTextNode(String.raw`\c${NBSP}1 `);
        $getRoot().append(
          $createChapterNode("1", "2SA 1", "1 ca", "1 cp").append(chText),
          $createParaNode().append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
            keyClosingMarkerOffset: 2,
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(chText.getKey());
        expect(editorSelection.anchor.offset).toBe(5);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at end of chapter (since ca not yet rendered with visible markers)", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableChapterNode], () => {
        para = $createParaNode();
        $getRoot().append(
          $createImmutableChapterNode("1", true, "2SA 1", "1 ca", "1 cp"),
          para.append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
            keyClosingMarkerOffset: 2,
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(para.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });

    it("should position at end of chapter (since ca never visible with hidden markers)", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableChapterNode], () => {
        para = $createParaNode();
        $getRoot().append(
          $createImmutableChapterNode("1", false, "2SA 1", "1 ca", "1 cp"),
          para.append($createTextNode("hello")),
        );
      });

      editor.getEditorState().read(() => {
        const usjSelection: SelectionRange = {
          start: {
            jsonPath: "$.content[0]",
            keyName: "altnumber",
            keyClosingMarkerOffset: 2,
          },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(para.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.isCollapsed()).toBe(true);
      });
    });
  });

  describe("Edge cases for annotation ranges", () => {
    it("should handle selection spanning from marker to text (visible markers)", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableTypedTextNode], () => {
        t1 = $createTextNode("nor sit in the seat");
        $getRoot().append(
          $createParaNode().append(
            $createImmutableTypedTextNode("marker", openingMarkerText("q2")),
            t1,
          ),
        );
      });

      editor.getEditorState().read(() => {
        // Selection from marker location to start of text content
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0]" },
          end: { jsonPath: "$.content[0].content[0]", offset: 0 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        // Start with para jsonPath should position at beginning of paragraph
        const para = t1.getParent();
        expect(editorSelection.anchor.key).toBe(para?.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.focus.key).toBe(t1.getKey());
        expect(editorSelection.focus.offset).toBe(0);
      });
    });

    it("should resolve the older container-and-index start past the marker glyph (visible markers)", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableTypedTextNode], () => {
        t1 = $createTextNode("nor sit in the seat");
        $getRoot().append(
          $createParaNode().append(
            $createImmutableTypedTextNode("marker", openingMarkerText("q2")),
            t1,
          ),
        );
      });

      editor.getEditorState().read(() => {
        // The older container-and-index spelling of a gap: index 0 is the gap in front of the
        // paragraph's first content item, which is past the "\q2 " glyph.
        const usjSelection: SelectionRange = {
          start: { jsonPath: "$.content[0]", offset: 0 },
          end: { jsonPath: "$.content[0].content[0]", offset: 0 },
        };
        const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

        if (!editorSelection) throw new Error("Expected editorSelection to be defined");
        expect(editorSelection.anchor.key).toBe(t1.getKey());
        expect(editorSelection.anchor.offset).toBe(0);
        expect(editorSelection.focus.key).toBe(t1.getKey());
        expect(editorSelection.focus.offset).toBe(0);
      });
    });
  });
});

describe("$getNodeFromLocation for bytes the view does not display", () => {
  it("resolves a milestone's closer to beside the milestone when no glyph displays it", () => {
    let para: ParaNode;
    const { editor } = createBasicTestEnvironment([ParaNode, MilestoneNode], () => {
      para = $createParaNode();
      $getRoot().append(
        para.append(
          $createTextNode("said"),
          $createMilestoneNode("qt-e", undefined, "q1"),
          $createTextNode(" done"),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const closer = { jsonPath: "$.content[0].content[1]" } as const;
      expect($getNodeFromLocation({ ...closer, closingMarkerOffset: 0 }, undefined)).toEqual([
        para,
        1,
      ]);
      expect($getNodeFromLocation({ ...closer, closingMarkerOffset: 2 }, undefined)).toEqual([
        para,
        2,
      ]);
    });
  });

  it("resolves an undisplayed attribute value at the end of the element's content", () => {
    let grace: TextNode;
    const { editor } = createBasicTestEnvironment([ParaNode, CharNode], () => {
      grace = $createTextNode("grace");
      $getRoot().append(
        $createParaNode().append($createTextNode("In the "), $createCharNode("w").append(grace)),
      );
    });

    editor.getEditorState().read(() => {
      expect(
        $getNodeFromLocation(
          { jsonPath: "$.content[0].content[1]['lemma']", propertyOffset: 0 },
          undefined,
        ),
      ).toEqual([grace, 5]);
    });
  });

  /** `\p In the \w grace<run>\w*` with editable markers; `run` is the attribute run's text, if any. */
  function createWordSpan(run?: string) {
    const nodes: { grace?: TextNode; run?: TextNode } = {};
    const { editor } = createBasicTestEnvironment([ParaNode, CharNode, MarkerNode], () => {
      nodes.grace = $createTextNode("grace");
      const char = $createCharNode("w").append($createMarkerNode("w", "opening"), nodes.grace);
      if (run !== undefined) {
        nodes.run = $createTextNode(run);
        $setState(nodes.run, textTypeState, "attribute");
        char.append(nodes.run);
      }
      char.append($createMarkerNode("w", "closing"));
      $getRoot().append(
        $createParaNode().append(
          $createMarkerNode("p", "opening"),
          $createTextNode("In the "),
          char,
        ),
      );
    });
    return { editor, nodes };
  }

  it.each<[string, string | undefined]>([
    ["the closer", undefined],
    ["the attribute run and the closer", "|grace"],
  ])("resolves an attribute key no byte spells in front of %s", (_name, run) => {
    const { editor, nodes } = createWordSpan(run);

    editor.getEditorState().read(() => {
      expect(
        $getNodeFromLocation(
          { jsonPath: "$.content[0].content[1]", keyName: "strong", keyOffset: 0 },
          undefined,
        ),
      ).toEqual([nodes.grace, 5]);
    });
  });

  it("resolves an undisplayed attribute of an empty span in front of its placeholder", () => {
    let placeholder: TextNode;
    const { editor } = createBasicTestEnvironment([...usjReactNodes], () => {
      placeholder = $createTextNode(NBSP);
      $getRoot().append(
        $createParaNode().append(
          $createTextNode("see "),
          $createCharNode("jmp").append(
            $createImmutableTypedTextNode("marker", "\\jmp "),
            placeholder,
            $createImmutableTypedTextNode("attribute", '|link-href="x"'),
            $createImmutableTypedTextNode("marker", "\\jmp*"),
          ),
        ),
      );
    });

    editor.getEditorState().read(() => {
      expect(
        $getNodeFromLocation(
          { jsonPath: "$.content[0].content[1]['link-href']", propertyOffset: 1 },
          undefined,
        ),
      ).toEqual([placeholder, 0]);
    });
  });

  it("resolves a default attribute's unspelled key at its value's start in the run", () => {
    const { editor, nodes } = createWordSpan("|grace");

    editor.getEditorState().read(() => {
      expect(
        $getNodeFromLocation(
          { jsonPath: "$.content[0].content[1]", keyName: "lemma", keyOffset: 0 },
          undefined,
        ),
      ).toEqual([nodes.run, 1]);
    });
  });
});

/** The live node an environment's setup callback created, by the key it recorded. */
function $requireNode<T extends LexicalNode>(key: string): T {
  const node = $getNodeByKey(key) as T | null;
  if (!node) throw new Error(`no node with key ${key}`);
  return node;
}

describe("$getLocationFromNode behind a verse's trailing separator", () => {
  /** `\p <before>\v N <after>`, the verse wrapped in an annotation mark that ends with it when
   * `marked`; returns the verse's key. */
  function createVerse(
    number: string,
    before: string,
    after: string,
    { marked = false, nextParagraph = false } = {},
  ) {
    let verseKey = "";
    const { editor } = createBasicTestEnvironment(
      [TypedMarkNode, ParaNode, VerseNode, MarkerNode],
      () => {
        const verse = $createVerseNode(number, `\\v ${number} `);
        verseKey = verse.getKey();
        const para = $createParaNode("p").append($createMarkerNode("p", "opening"));
        if (before) para.append($createTextNode(before));
        para.append(marked ? $createTypedMarkNode({ spelling: ["s1"] }).append(verse) : verse);
        if (after) para.append($createTextNode(after));
        $getRoot().append(para);
        if (nextParagraph)
          $getRoot().append(
            $createParaNode("q1").append($createMarkerNode("q1", "opening"), $createTextNode("y")),
          );
      },
    );
    return { editor, verseKey };
  }

  it.each([
    ["with nothing around the verse", false],
    ["when an annotation mark ends with the verse", true],
  ])("reports the verse text's first byte %s", (_name, marked) => {
    const { editor, verseKey } = createVerse("1", "", "God said", { marked });

    editor.getEditorState().read(() => {
      const verse = $requireNode<VerseNode>(verseKey);
      expect($getLocationFromNode(verse, verse.getTextContentSize(), undefined)).toEqual({
        jsonPath: "$.content[0].content[1]",
        offset: 0,
      });
    });
  });

  it("reports a verse ending a paragraph that is not the last as that paragraph's newline", () => {
    const { editor, verseKey } = createVerse("2", "x", "", { nextParagraph: true });

    editor.getEditorState().read(() => {
      const verse = $requireNode<VerseNode>(verseKey);
      expect($getLocationFromNode(verse, verse.getTextContentSize(), undefined)).toEqual({
        jsonPath: "$.content[0].content[1]['number']",
        propertyOffset: 1,
      });
    });
  });

  // USFM writes no separator after the last line's number either, only the final newline.
  it("reports the number's end for a verse ending the document", () => {
    const { editor, verseKey } = createVerse("2", "x", "");

    editor.getEditorState().read(() => {
      const verse = $requireNode<VerseNode>(verseKey);
      expect($getLocationFromNode(verse, verse.getTextContentSize(), undefined)).toEqual({
        jsonPath: "$.content[0].content[1]['number']",
        propertyOffset: 1,
      });
    });
  });
});

describe("$getLocationFromNode in front of an attribute display run", () => {
  /** `\p \v 1 \va 1a\va* In the`, the verse and its `\va` run inside an annotation mark when
   * `marked`; returns the key of the element whose child the run is. */
  function createVerseAltnumber(marked: boolean) {
    let containerKey = "";
    const { editor } = createBasicTestEnvironment(
      [TypedMarkNode, ParaNode, VerseNode, MarkerNode, AttributeRunNode],
      () => {
        const value = $createTextNode(" 1a");
        $setState(value, textTypeState, "attribute");
        const run = $createAttributeRunNode("va").append(
          $createMarkerNode("va", "opening"),
          value,
          $createMarkerNode("va", "closing"),
        );
        const verse = $createVerseNode("1", "\\v 1 ");
        const para = $createParaNode("p").append($createMarkerNode("p", "opening"));
        if (marked) {
          const mark = $createTypedMarkNode({ spelling: ["s1"] }).append(verse, run);
          containerKey = mark.getKey();
          para.append(mark);
        } else {
          containerKey = para.getKey();
          para.append(verse, run);
        }
        $getRoot().append(para.append($createTextNode("In the")));
      },
    );
    return { editor, containerKey };
  }

  it.each([
    ["an element point", false],
    ["a boundary between an annotation mark's children", true],
  ])("reports %s in front of a verse's \\va run as the run's first byte", (_name, marked) => {
    const { editor, containerKey } = createVerseAltnumber(marked);

    editor.getEditorState().read(() => {
      const container = $requireNode<ElementNode>(containerKey);
      const run = container.getChildren().find($isAttributeRunNode);
      if (!run) throw new Error("expected the \\va run");
      expect($getLocationFromNode(container, run.getIndexWithinParent(), undefined)).toEqual({
        jsonPath: "$.content[0].content[0]",
        keyName: "altnumber",
      });
    });
  });
});

describe("an unmatched marker's bytes", () => {
  /** `\p x \* y` with editable markers; returns the unmatched marker's key. */
  function createUnmatched() {
    let unmatchedKey = "";
    const { editor } = createBasicTestEnvironment(
      [ParaNode, MarkerNode, ImmutableUnmatchedNode],
      () => {
        const unmatched = $createImmutableUnmatchedNode("*");
        unmatchedKey = unmatched.getKey();
        $getRoot().append(
          $createParaNode("p").append(
            $createMarkerNode("p", "opening"),
            $createTextNode("x "),
            unmatched,
            $createTextNode(" y"),
          ),
        );
      },
    );
    return { editor, unmatchedKey };
  }

  it.each<[number, UsjDocumentLocation]>([
    [0, { jsonPath: "$.content[0].content[1]" }],
    [1, { jsonPath: "$.content[0].content[1]['marker']", propertyOffset: 0 }],
  ])("reports a caret at offset %i as the byte it is in front of", (offset, location) => {
    const { editor, unmatchedKey } = createUnmatched();

    editor.getEditorState().read(() => {
      expect($getLocationFromNode($requireNode(unmatchedKey), offset, undefined)).toEqual(location);
    });
  });

  it.each<[UsjDocumentLocation, number]>([
    [{ jsonPath: "$.content[0].content[1]" }, 0],
    [{ jsonPath: "$.content[0].content[1]['marker']", propertyOffset: 0 }, 1],
  ])("resolves %j into the unmatched marker's own text", (location, offset) => {
    const { editor, unmatchedKey } = createUnmatched();

    editor.getEditorState().read(() => {
      expect($getNodeFromLocation(location, undefined)).toEqual([
        $requireNode(unmatchedKey),
        offset,
      ]);
    });
  });
});

describe("$getNodeFromLocation for the properties USFM spells before the content", () => {
  it.each<[string, UsjPropertyValueLocation]>([
    ["a book's code", { jsonPath: "$.content[0]['code']", propertyOffset: 1 }],
    ["a note's caller", { jsonPath: "$.content[1].content[0]['caller']", propertyOffset: 1 }],
    ["a note's category", { jsonPath: "$.content[1].content[0]['category']", propertyOffset: 1 }],
  ])("resolves %s the view does not display at the element's start", (_name, location) => {
    const nodes: { book?: TextNode; note?: NoteNode } = {};
    const { editor } = createBasicTestEnvironment([...usjReactNodes], () => {
      nodes.book = $createTextNode("Genesis");
      nodes.note = $createNoteNode("f", "+", false, "things").append(
        $createCharNode("ft").append($createTextNode("body")),
      );
      $getRoot().append(
        $createBookNode("GEN").append(nodes.book),
        $createParaNode().append(nodes.note, $createTextNode(" after")),
      );
    });

    editor.getEditorState().read(() => {
      const expected = location.jsonPath.startsWith("$.content[0]")
        ? [nodes.book, 0]
        : [nodes.note, 0];
      expect($getNodeFromLocation(location, undefined)).toEqual(expected);
    });
  });

  it("resolves a caller offset past what a collapsed caller shows to the end of it", () => {
    let caller: LexicalNode;
    const { editor } = createBasicTestEnvironment([...usjReactNodes], () => {
      caller = $createImmutableNoteCallerNode("+", "body");
      $getRoot().append(
        $createParaNode().append(
          $createNoteNode("f", "+", true).append(
            caller,
            $createCharNode("ft").append($createTextNode("body")),
          ),
        ),
      );
    });

    editor.getEditorState().read(() => {
      expect(
        $getNodeFromLocation(
          { jsonPath: "$.content[0].content[0]['caller']", propertyOffset: 2 },
          undefined,
        ),
      ).toEqual([caller, 1]);
    });
  });

  it("resolves a milestone's undisplayed attribute key in front of it, where its value resolves", () => {
    let para: ParaNode;
    const { editor } = createBasicTestEnvironment([ParaNode, MilestoneNode], () => {
      para = $createParaNode();
      $getRoot().append(
        para.append(
          $createTextNode("Then "),
          $createMilestoneNode("qt-s", "q1", undefined, { who: "Pilate" }),
          $createTextNode("said"),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const milestone = "$.content[0].content[1]";
      expect(
        $getNodeFromLocation({ jsonPath: milestone, keyName: "who", keyOffset: 0 }, undefined),
      ).toEqual([para, 1]);
      const range = $getRangeFromUsjSelection(
        {
          start: { jsonPath: milestone, keyName: "who", keyOffset: 0 },
          end: { jsonPath: `${milestone}['who']`, propertyOffset: 0 },
        },
        undefined,
        { forAnnotation: true },
      );
      expect(range?.isBackward()).toBe(false);
      expect(range?.isCollapsed()).toBe(true);
    });
  });
});

describe("$getRangeFromUsjSelection for an annotation", () => {
  /** `\p See \fig cap|src="a b.jpg" size="col"\fig* after` with the figure's attribute bytes read-only. */
  function createFigure() {
    const nodes: { figure?: ElementNode; attributes?: LexicalNode; after?: TextNode } = {};
    const { editor } = createBasicTestEnvironment([...usjReactNodes], () => {
      nodes.attributes = $createImmutableTypedTextNode("attribute", '|src="a b.jpg" size="col"');
      nodes.figure = $createUnknownNode("figure", "fig", { file: "a b.jpg", size: "col" }).append(
        $createImmutableTypedTextNode("marker", "\\fig "),
        $createTextNode("cap"),
        nodes.attributes,
        $createImmutableTypedTextNode("marker", "\\fig*"),
      );
      nodes.after = $createTextNode(" after");
      $getRoot().append(
        $createParaNode().append(
          $createMarkerNode("p", "opening"),
          $createTextNode("See "),
          nodes.figure,
          nodes.after,
        ),
      );
    });
    return { editor, nodes };
  }
  const file = "$.content[0].content[1]['file']";

  it("holds a read-only decorator for a range naming only a space inside it", () => {
    const { editor, nodes } = createFigure();

    editor.getEditorState().read(() => {
      const range = $getRangeFromUsjSelection(
        {
          start: { jsonPath: file, propertyOffset: 1 },
          end: { jsonPath: file, propertyOffset: 2 },
        },
        undefined,
        { forAnnotation: true },
      );
      const index = nodes.attributes?.getIndexWithinParent();
      expect(range?.anchor.key).toBe(nodes.figure?.getKey());
      expect(range?.anchor.offset).toBe(index);
      expect(range?.focus.key).toBe(nodes.figure?.getKey());
      expect(range?.focus.offset).toBe((index ?? 0) + 1);
    });
  });

  it("keeps a reversed range's direction and takes the decorator its earlier end is inside", () => {
    const { editor, nodes } = createFigure();

    editor.getEditorState().read(() => {
      const range = $getRangeFromUsjSelection(
        {
          start: { jsonPath: "$.content[0].content[2]", offset: 2 },
          end: { jsonPath: file, propertyOffset: 1 },
        },
        undefined,
        { forAnnotation: true },
      );
      expect(range?.isBackward()).toBe(true);
      expect(range?.anchor.key).toBe(nodes.after?.getKey());
      expect(range?.anchor.offset).toBe(2);
      expect(range?.focus.key).toBe(nodes.figure?.getKey());
      expect(range?.focus.offset).toBe(nodes.attributes?.getIndexWithinParent());
    });
  });
});

describe("$getRangeFromUsjSelection for a range ending at a closer", () => {
  it("ends in front of an empty span's placeholder when read-only glyphs frame it", () => {
    let char: CharNode;
    const { editor } = createBasicTestEnvironment([...usjReactNodes], () => {
      char = $createCharNode("wj").append(
        $createImmutableTypedTextNode("marker", "\\wj "),
        $createTextNode(NBSP),
        $createImmutableTypedTextNode("marker", "\\wj*"),
      );
      $getRoot().append($createParaNode().append($createTextNode("here: "), char));
    });

    editor.getEditorState().read(() => {
      const range = $getRangeFromUsjSelection(
        {
          start: { jsonPath: "$.content[0].content[0]", offset: 5 },
          end: { jsonPath: "$.content[0].content[1]", closingMarkerOffset: 0 },
        },
        undefined,
      );
      expect(range?.focus.key).toBe(char.getKey());
      expect(range?.focus.offset).toBe(1);
    });
  });
});

describe("$getRangeFromUsjSelection with annotations (PT-3835)", () => {
  it("resolves coalesced offsets across the annotation into the right text nodes", () => {
    const { editor, t1, t3 } = buildAnnotatedEnvironment(); // "the " |man| " who stands"

    editor.getEditorState().read(() => {
      const usjSelection: SelectionRange = {
        start: { jsonPath: "$.content[0].content[0]", offset: 2 }, // in "the "
        end: { jsonPath: "$.content[0].content[0]", offset: 9 }, // in " who stands"
      };
      const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);

      if (!editorSelection) throw new Error("Expected editorSelection to be defined");
      expect(editorSelection.anchor.key).toBe(t1.getKey());
      expect(editorSelection.anchor.offset).toBe(2);
      expect(editorSelection.focus.key).toBe(t3.getKey());
      expect(editorSelection.focus.offset).toBe(2); // 9 - 4 - 3
    });
  });

  it("resolves an offset inside the annotation", () => {
    const { editor, t2 } = buildAnnotatedEnvironment();

    editor.getEditorState().read(() => {
      const editorSelection = $getRangeFromUsjSelection(
        {
          start: { jsonPath: "$.content[0].content[0]", offset: 5 },
        },
        undefined,
      );

      if (!editorSelection) throw new Error("Expected editorSelection to be defined");
      expect(editorSelection.anchor.key).toBe(t2.getKey());
      expect(editorSelection.anchor.offset).toBe(1);
    });
  });

  it("resolves elements positioned after an annotated run", () => {
    // USJ content: [0]="aaa bb cc ", [1]=char("LORD"), [2]="dd"
    let charText: TextNode;
    let tailText: TextNode;
    const { editor } = createBasicTestEnvironment([TypedMarkNode, ParaNode, CharNode], () => {
      charText = $createTextNode("LORD");
      tailText = $createTextNode("dd");
      $getRoot().append(
        $createParaNode().append(
          $createTextNode("aaa "),
          $createTypedMarkNode({ t: ["1"] }).append($createTextNode("bb")),
          $createTextNode(" cc "),
          $createCharNode("nd").append(charText),
          tailText,
        ),
      );
    });

    editor.getEditorState().read(() => {
      // The char's inner text: index 1 must NOT be shifted by the annotation.
      const charSelection = $getRangeFromUsjSelection(
        {
          start: { jsonPath: "$.content[0].content[1].content[0]", offset: 2 },
        },
        undefined,
      );
      if (!charSelection) throw new Error("Expected charSelection to be defined");
      // Non-null assertion is safe: charText is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      expect(charSelection.anchor.key).toBe(charText!.getKey());
      expect(charSelection.anchor.offset).toBe(2);

      // Trailing text at logical index 2.
      const tailSelection = $getRangeFromUsjSelection(
        {
          start: { jsonPath: "$.content[0].content[2]", offset: 1 },
        },
        undefined,
      );
      if (!tailSelection) throw new Error("Expected tailSelection to be defined");
      // Non-null assertion is safe: tailText is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      expect(tailSelection.anchor.key).toBe(tailText!.getKey());
      expect(tailSelection.anchor.offset).toBe(1);
    });
  });

  it("resolves offsets across adjacent overlapping-annotation marks", () => {
    // Overlapping annotations resolve to FLAT adjacent sibling marks with merged typed IDs
    // (AnnotationPlugin's nested-element resolver squashes any transient nesting).
    let overlapText: TextNode;
    const { editor } = createBasicTestEnvironment([TypedMarkNode, ParaNode], () => {
      overlapText = $createTextNode("cd");
      $getRoot().append(
        $createParaNode().append(
          $createTextNode("ab"),
          $createTypedMarkNode({ outer: ["o1"] }).append($createTextNode("")),
          $createTypedMarkNode({ outer: ["o1"], inner: ["i1"] }).append(overlapText),
          $createTypedMarkNode({ outer: ["o1"] }).append($createTextNode("ef")),
        ),
      );
    });

    editor.getEditorState().read(() => {
      const editorSelection = $getRangeFromUsjSelection(
        {
          start: { jsonPath: "$.content[0].content[0]", offset: 3 }, // "abcdef" → in "cd"
        },
        undefined,
      );
      if (!editorSelection) throw new Error("Expected editorSelection to be defined");
      // Non-null assertion is safe: overlapText is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      expect(editorSelection.anchor.key).toBe(overlapText!.getKey());
      expect(editorSelection.anchor.offset).toBe(1);
    });
  });
});

describe("$getUsjSelectionFromEditor", () => {
  describe("UsjTextContentLocation", () => {
    it("should return undefined when there is no selection", () => {
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        $getRoot().append($createParaNode().append($createTextNode("Hello world")));
      });

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        expect(usjSelection).toBeUndefined();
      });
    });

    it("should return USJ selection with start only for collapsed editor selection", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("Hello world");
        $getRoot().append($createParaNode().append(t1));
      });
      // Non-null assertion is safe: t1 is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, t1!, 5);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 5,
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should return USJ selection with start only for collapsed editor selection after editable marker", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
        t1 = $createTextNode("Hello world");
        const markerTrailingSpace = $createTextNode(NBSP);
        $setState(markerTrailingSpace, textTypeState, "marker-trailing-space");
        $getRoot().append(
          $createParaNode("h").append($createMarkerNode("h", "opening"), markerTrailingSpace, t1),
        );
      });
      // Non-null assertion is safe: t1 is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, t1!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 0,
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should return USJ selection with start and end for forward editor selection", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("Hello world");
        $getRoot().append($createParaNode().append(t1));
      });
      // Non-null assertions are safe: t1 is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, t1!, 0, t1!, 5);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 0,
        });
        expect(usjSelection.end).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 5,
        });
      });
    });

    it("should ignore non-content nodes when counting content indexes for editable para marker", () => {
      let verseText: TextNode;
      const { editor } = createBasicTestEnvironment(
        [ParaNode, VerseNode, MarkerNode, LineBreakNode],
        () => {
          const markerTrailingSpace = $createTextNode(NBSP);
          $setState(markerTrailingSpace, textTypeState, "marker-trailing-space");
          verseText = $createTextNode("In the beginning");
          $getRoot().append(
            $createParaNode("p").append(
              $createMarkerNode("p", "opening"),
              markerTrailingSpace,
              $createLineBreakNode(),
              $createVerseNode("1", `\v${NBSP}1 `),
              verseText,
            ),
          );
        },
      );
      // Non-null assertion is safe: verseText is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, verseText!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[1]",
          offset: 0,
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should ignore non-content nodes when counting content indexes for text in editable ms", () => {
      let milestoneText: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode, MilestoneNode], () => {
        const markerTrailingSpace = $createTextNode(NBSP);
        $setState(markerTrailingSpace, textTypeState, "marker-trailing-space");
        const msMarkerAttributes = $createTextNode(`${NBSP}|sid="ts.PSA.tree"`);
        $setState(msMarkerAttributes, textTypeState, "attribute");
        milestoneText = $createTextNode("tree");
        $getRoot().append(
          $createParaNode("p").append(
            $createMarkerNode("p", "opening"),
            markerTrailingSpace,
            $createTextNode("He will be like a"),
            $createMilestoneNode("ts-s", "ts.PSA.tree"),
            $createMarkerNode("ts-s", "opening"),
            msMarkerAttributes,
            $createMarkerNode("ts-s", "selfClosing"),
            milestoneText,
          ),
        );
      });
      // Non-null assertion is safe: milestoneText is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, milestoneText!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[2]",
          offset: 0,
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should normalize backward editor selection to start before end", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("Hello world");
        $getRoot().append($createParaNode().append(t1));
      });
      // Non-null assertions are safe: t1 is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, t1!, 8, t1!, 3);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 3,
        });
        expect(usjSelection.end).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 8,
        });
      });
    });

    it("should return correct jsonPath for editor selection spanning multiple paragraphs", () => {
      let t1: TextNode;
      let t2: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode], () => {
        t1 = $createTextNode("First paragraph");
        t2 = $createTextNode("Second paragraph");
        $getRoot().append($createParaNode().append(t1), $createParaNode().append(t2));
      });
      // Non-null assertions are safe: t1 and t2 are assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, t1!, 5, t2!, 6);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 5,
        });
        expect(usjSelection.end).toEqual({
          jsonPath: "$.content[1].content[0]",
          offset: 6,
        });
      });
    });

    it("should return correct jsonPath for editor selection inside TypedMarkNode", () => {
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, TypedMarkNode], () => {
        t1 = $createTextNode("Marked text");
        $getRoot().append(
          $createParaNode().append($createTypedMarkNode({ testType: ["testId"] }).append(t1)),
        );
      });
      // Non-null assertions are safe: t1 is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, t1!, 3, t1!, 9);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        // Coalesced-USJ coordinates: the TypedMarkNode is invisible in exported USJ, so the
        // marked text is the para's first (and only) content string.
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 3,
        });
        expect(usjSelection.end).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: 9,
        });
      });
    });

    it("should anchor an element point on a mark's non-text child at the mark's logical position", () => {
      // The mark wraps a CharNode (e.g. from wrapping a partial CharNode selection in an
      // annotation) rather than plain text, so the offset-0 element point on the mark must not
      // be resolved as if the mark itself were the logical parent (which would drop the mark's
      // own content index and produce offset 0 instead of 1).
      let markNode: TypedMarkNode;
      const { editor } = createBasicTestEnvironment([ParaNode, TypedMarkNode, CharNode], () => {
        markNode = $createTypedMarkNode({ testType: ["testId"] }).append(
          $createCharNode("nd").append($createTextNode("LORD")),
        );
        $getRoot().append(
          $createParaNode().append($createTextNode("ab"), markNode, $createTextNode("cd")),
        );
      });
      // Non-null assertion is safe: markNode is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, markNode!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        // USJ content: [0]="ab", [1]=char, [2]="cd" — the boundary before the mark's content is
        // the gap in front of the char, which is the char's own location.
        expect(usjSelection.start).toEqual({ jsonPath: "$.content[0].content[1]" });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should anchor an element point after a mark's non-text child at the boundary past it", () => {
      let markNode: TypedMarkNode;
      const { editor } = createBasicTestEnvironment([ParaNode, TypedMarkNode, CharNode], () => {
        markNode = $createTypedMarkNode({ testType: ["testId"] }).append(
          $createCharNode("nd").append($createTextNode("LORD")),
        );
        $getRoot().append(
          $createParaNode().append($createTextNode("ab"), markNode, $createTextNode("cd")),
        );
      });
      // Non-null assertion is safe: markNode is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, markNode!, 1);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        // The boundary after the mark's content is the start of "cd".
        expect(usjSelection.start).toEqual({ jsonPath: "$.content[0].content[2]", offset: 0 });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should report an element point inside a mark at the non-text child it names", () => {
      // The mark spans a verse, so the verse sits between two of the mark's children rather than at
      // either edge: the point in front of it is the verse's own location, not the mark's edge.
      let markNode: TypedMarkNode;
      const { editor } = createBasicTestEnvironment(
        [ParaNode, TypedMarkNode, ImmutableVerseNode],
        () => {
          markNode = $createTypedMarkNode({ testType: ["testId"] }).append(
            $createTextNode("commented start "),
            $createImmutableVerseNode("3"),
            $createTextNode("commented end"),
          );
          $getRoot().append(
            $createParaNode().append(
              $createImmutableVerseNode("2"),
              $createTextNode("In the beginning "),
              markNode,
              $createTextNode(" rest of three"),
            ),
          );
        },
      );
      // Non-null assertion is safe: markNode is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, markNode!, 1);

      editor.getEditorState().read(() => {
        // USJ content: [0]=verse 2, [1]="In the beginning commented start ", [2]=verse 3,
        // [3]="commented end rest of three".
        expect($getUsjSelectionFromEditor(undefined)?.start).toEqual({
          jsonPath: "$.content[0].content[2]",
        });
      });
    });

    it("should report an element point inside a mark at the start of the text child it names", () => {
      let markNode: TypedMarkNode;
      const { editor } = createBasicTestEnvironment(
        [ParaNode, TypedMarkNode, ImmutableVerseNode],
        () => {
          markNode = $createTypedMarkNode({ testType: ["testId"] }).append(
            $createTextNode("commented start "),
            $createImmutableVerseNode("3"),
            $createTextNode("commented end"),
          );
          $getRoot().append(
            $createParaNode().append($createTextNode("In the beginning "), markNode),
          );
        },
      );
      // Non-null assertion is safe: markNode is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, markNode!, 2);

      editor.getEditorState().read(() => {
        // USJ content: [0]="In the beginning commented start ", [1]=verse 3, [2]="commented end".
        expect($getUsjSelectionFromEditor(undefined)?.start).toEqual({
          jsonPath: "$.content[0].content[2]",
          offset: 0,
        });
      });
    });

    it("should report an interior mark point with no content after it at the mark's back edge", () => {
      let markNode: TypedMarkNode;
      const { editor } = createBasicTestEnvironment([ParaNode, TypedMarkNode], () => {
        markNode = $createTypedMarkNode({ testType: ["testId"] }).append(
          $createTextNode("abc"),
          $createLineBreakNode(),
        );
        $getRoot().append($createParaNode().append(markNode, $createTextNode("def")));
      });
      // Non-null assertion is safe: markNode is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, markNode!, 1);

      editor.getEditorState().read(() => {
        // The line break is presentation, so the point is past "abc": the para's one text item is
        // "abcdef".
        expect($getUsjSelectionFromEditor(undefined)?.start).toEqual({
          jsonPath: "$.content[0].content[0]",
          offset: "abc".length,
        });
      });
    });

    it("should skip a nested mark holding only presentation when naming an interior mark point", () => {
      let markNode: TypedMarkNode;
      const { editor } = createBasicTestEnvironment(
        [ParaNode, TypedMarkNode, ImmutableVerseNode],
        () => {
          markNode = $createTypedMarkNode({ testType: ["testId"] }).append(
            $createTextNode("abc"),
            $createTypedMarkNode({ testType: ["otherId"] }).append(
              $createMarkerTrailingSeparator(),
            ),
            $createImmutableVerseNode("3"),
          );
          $getRoot().append($createParaNode().append(markNode, $createTextNode("def")));
        },
      );
      // Non-null assertion is safe: markNode is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, markNode!, 1);

      editor.getEditorState().read(() => {
        // USJ content: [0]="abc", [1]=verse 3, [2]="def".
        expect($getUsjSelectionFromEditor(undefined)?.start).toEqual({
          jsonPath: "$.content[0].content[1]",
        });
      });
    });

    it("should report both ends of a backward selection from a mark that opens on presentation text", () => {
      // A mark whose first child is display-only text (a marker's trailing separator): the point
      // in front of that text is the point in front of the mark, never the mark's own front again.
      let separator: TextNode;
      let first: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, TypedMarkNode], () => {
        first = $createTextNode("alpha charlie");
        separator = $createMarkerTrailingSeparator();
        $getRoot().append(
          $createParaNode().append(first),
          $createParaNode().append(
            $createTypedMarkNode({ testType: ["testId"] }).append(
              separator,
              $createTextNode("depart"),
            ),
            $createTextNode(" here"),
          ),
        );
      });
      // Anchor in the second paragraph, focus in the first: the selection runs backward.
      // Non-null assertions are safe: both nodes are assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, separator!, 0, first!, "alpha ".length);

      editor.getEditorState().read(() => {
        expect($getUsjSelectionFromEditor(undefined)).toEqual({
          start: { jsonPath: "$.content[0].content[0]", offset: "alpha ".length },
          end: { jsonPath: "$.content[1].content[0]", offset: 0 },
        });
      });
    });

    it("should return USJ selection of ImmutableVerseNode as an atomic unit", () => {
      let paraNode: ParaNode;
      let textNode: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableVerseNode], () => {
        paraNode = $createParaNode();
        textNode = $createTextNode("In the beginning");
        $getRoot().append(paraNode.append($createImmutableVerseNode("16"), textNode));
      });
      // Select the first child (verse node) using element-based editor selection on parent
      // offset 0 = before first child, across the verse node to the start of the following text.
      // Non-null assertions are safe: paraNode and textNode are assigned during setup.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, paraNode!, 0, textNode!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        // The gap in front of the verse is the verse's own location.
        expect(usjSelection.start).toEqual({ jsonPath: "$.content[0].content[0]" });
        expect(usjSelection.end).toEqual({
          jsonPath: "$.content[0].content[1]",
          offset: 0,
        });
      });
    });

    it("should return USJ selection of ImmutableVerseNode as an atomic unit with visible markers", () => {
      let paraNode: ParaNode;
      let textNode: TextNode;
      const { editor } = createBasicTestEnvironment(
        [ParaNode, ImmutableTypedTextNode, ImmutableVerseNode],
        () => {
          paraNode = $createParaNode();
          textNode = $createTextNode("In the beginning");
          $getRoot().append(
            paraNode.append(
              $createImmutableTypedTextNode("marker", openingMarkerText("p")),
              $createImmutableVerseNode("16"),
              textNode,
            ),
          );
        },
      );
      // Select the first child (verse node) using element-based editor selection on parent
      // offset 0 = before first child, across the verse node to the start of the following text.
      // Non-null assertions are safe: paraNode and textNode are assigned during setup.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, paraNode!, 1, textNode!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        // The gap in front of the verse is the verse's own location.
        expect(usjSelection.start).toEqual({ jsonPath: "$.content[0].content[0]" });
        expect(usjSelection.end).toEqual({
          jsonPath: "$.content[0].content[1]",
          offset: 0,
        });
      });
    });

    it("should tell the closing visible marker apart from the opening one (a span framed by its own glyphs)", () => {
      // Both ends are element points on the same CharNode, differing only in which glyph they sit
      // before. Keyed on the parent alone they collapsed to one location, and everything that maps
      // the range back — the Markers view's USFM copy among them — saw an empty selection.
      let char: CharNode;
      const { editor } = createBasicTestEnvironment(
        [ParaNode, CharNode, ImmutableTypedTextNode],
        () => {
          char = $createCharNode("nd");
          $getRoot().append(
            $createParaNode().append(
              char.append(
                $createImmutableTypedTextNode("marker", openingMarkerText("nd")),
                $createTextNode("David"),
                $createImmutableTypedTextNode("marker", closingMarkerText("nd")),
              ),
            ),
          );
        },
      );
      // Non-null assertion is safe: char is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, char!, 0, char!, 2);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({ jsonPath: "$.content[0].content[0]" });
        expect(usjSelection.end).toEqual({
          jsonPath: "$.content[0].content[0]",
          closingMarkerOffset: 0,
        });
      });
    });

    it("should emit element jsonPath + offset when cursor is at start of para with visible marker", () => {
      let para: ParaNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableTypedTextNode], () => {
        para = $createParaNode();
        $getRoot().append(
          para.append(
            $createImmutableTypedTextNode("marker", openingMarkerText("q2")),
            $createTextNode("nor sit in the seat"),
          ),
        );
      });
      // Non-null assertion is safe: para is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, para!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({ jsonPath: "$.content[0]" });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should emit selection spanning from para start to text when para has visible marker", () => {
      let para: ParaNode;
      let t1: TextNode;
      const { editor } = createBasicTestEnvironment([ParaNode, ImmutableTypedTextNode], () => {
        para = $createParaNode();
        t1 = $createTextNode("nor sit in the seat");
        $getRoot().append(
          para.append($createImmutableTypedTextNode("marker", openingMarkerText("q2")), t1),
        );
      });
      // Non-null assertions are safe: para and t1 are assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, para!, 0, t1!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({ jsonPath: "$.content[0]" });
        expect(usjSelection.end).toEqual({ jsonPath: "$.content[0].content[0]", offset: 0 });
      });
    });
  });

  describe("UsjMarkerLocation", () => {
    it("should emit UsjMarkerLocation when cursor is at offset 0 in editable opening marker", () => {
      let markerNode: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
        markerNode = $createMarkerNode("p", "opening");
        $getRoot().append($createParaNode().append(markerNode, $createTextNode("Hello")));
      });
      // Non-null assertion is safe: markerNode is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, markerNode!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0]",
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should ignore non-content nodes when counting content indexes for editable marker in ms", () => {
      let msOpeningMarker: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode, MilestoneNode], () => {
        const markerTrailingSpace = $createTextNode(NBSP);
        $setState(markerTrailingSpace, textTypeState, "marker-trailing-space");
        const msMarkerAttributes = $createTextNode(`${NBSP}|sid="ts.PSA.tree"`);
        $setState(msMarkerAttributes, textTypeState, "attribute");
        msOpeningMarker = $createMarkerNode("ts-s", "opening");
        $getRoot().append(
          $createParaNode("p").append(
            $createMarkerNode("p", "opening"),
            markerTrailingSpace,
            $createTextNode("He will be like a"),
            $createMilestoneNode("ts-s", "ts.PSA.tree"),
            msOpeningMarker,
            msMarkerAttributes,
            $createMarkerNode("ts-s", "selfClosing"),
            $createTextNode("tree"),
          ),
        );
      });
      // Non-null assertion is safe: msOpeningMarker is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, msOpeningMarker!, 0);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[1]",
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });
  });

  describe("UsjPropertyValueLocation", () => {
    it("should emit UsjPropertyValueLocation when cursor is after backslash in editable opening marker", () => {
      let markerNode: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
        markerNode = $createMarkerNode("p", "opening");
        $getRoot().append($createParaNode().append(markerNode, $createTextNode("Hello")));
      });
      // Non-null assertion is safe: markerNode is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, markerNode!, 1);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0]['marker']",
          propertyOffset: 0,
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it.each([
      ["p", 1],
      ["", 0],
    ])(
      "should emit the marker's end after an empty paragraph's glyph and separator (marker %j)",
      (marker, propertyOffset) => {
        let separator: TextNode;
        const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
          separator = $createTextNode(NBSP);
          $setState(separator, textTypeState, "marker-trailing-space");
          $getRoot().append(
            $createParaNode(marker).append($createMarkerNode(marker, "opening"), separator),
            $createParaNode().append($createMarkerNode("p", "opening"), $createTextNode("Hi")),
          );
        });
        // Non-null assertion is safe: separator is assigned during the test setup callback.
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        updateSelection(editor, separator!, 1);

        editor.getEditorState().read(() => {
          // A nameless paragraph's `\` still spells its (empty) marker, so the place after it is
          // that marker's end, as it is for any other empty paragraph.
          expect($getUsjSelectionFromEditor(undefined)?.start).toEqual({
            jsonPath: "$.content[0]['marker']",
            propertyOffset,
          });
        });
      },
    );

    it("should ignore non-content nodes when counting content indexes for property in editable ms", () => {
      let msOpeningMarker: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode, MilestoneNode], () => {
        const markerTrailingSpace = $createTextNode(NBSP);
        $setState(markerTrailingSpace, textTypeState, "marker-trailing-space");
        const msMarkerAttributes = $createTextNode(`${NBSP}|sid="ts.PSA.tree"`);
        $setState(msMarkerAttributes, textTypeState, "attribute");
        msOpeningMarker = $createMarkerNode("ts-s", "opening");
        $getRoot().append(
          $createParaNode("p").append(
            $createMarkerNode("p", "opening"),
            markerTrailingSpace,
            $createTextNode("He will be like a"),
            $createMilestoneNode("ts-s", "ts.PSA.tree"),
            msOpeningMarker,
            msMarkerAttributes,
            $createMarkerNode("ts-s", "selfClosing"),
            $createTextNode("tree"),
          ),
        );
      });
      // Non-null assertion is safe: msOpeningMarker is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, msOpeningMarker!, 1);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[1]['marker']",
          propertyOffset: 0,
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });
  });

  describe("UsjClosingMarkerLocation", () => {
    it("should emit UsjClosingMarkerLocation when cursor is in editable closing marker", () => {
      let closingMarker: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
        closingMarker = $createMarkerNode("nd", "closing");
        $getRoot().append(
          $createParaNode().append(
            $createMarkerNode("nd", "opening"),
            $createTextNode("name"),
            closingMarker,
          ),
        );
      });
      // Non-null assertion is safe: closingMarker is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, closingMarker!, 1);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0]",
          closingMarkerOffset: 1,
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });

    it("should ignore non-content nodes when counting content indexes for editable closing marker in ms", () => {
      let msClosingMarker: MarkerNode;
      const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode, MilestoneNode], () => {
        const markerTrailingSpace = $createTextNode(NBSP);
        $setState(markerTrailingSpace, textTypeState, "marker-trailing-space");
        const msMarkerAttributes = $createTextNode(`${NBSP}|sid="ts.PSA.tree"`);
        $setState(msMarkerAttributes, textTypeState, "attribute");
        msClosingMarker = $createMarkerNode("ts-s", "selfClosing");
        $getRoot().append(
          $createParaNode("p").append(
            $createMarkerNode("p", "opening"),
            markerTrailingSpace,
            $createTextNode("He will be like a"),
            $createMilestoneNode("ts-s", "ts.PSA.tree"),
            $createMarkerNode("ts-s", "opening"),
            msMarkerAttributes,
            msClosingMarker,
            $createTextNode("tree"),
          ),
        );
      });
      // Non-null assertion is safe: msClosingMarker is assigned during the test setup callback.
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      updateSelection(editor, msClosingMarker!, 1);

      editor.getEditorState().read(() => {
        const usjSelection = $getUsjSelectionFromEditor(undefined);

        if (!usjSelection) throw new Error("Expected usjSelection to be defined");
        expect(usjSelection.start).toEqual({
          jsonPath: "$.content[0].content[1]",
          closingMarkerOffset: 1,
        });
        expect(usjSelection.end).toBeUndefined();
      });
    });
  });
});

describe("$getUsjSelectionFromEditor with annotations (PT-3835)", () => {
  // Para text: "the man who stands" — "man" is annotated (see buildAnnotatedEnvironment,
  // placed after the tests). USJ has ONE string: content[0].content[0], so all offsets are
  // absolute within that string.
  it("reports coalesced USJ coordinates for text after the annotation", () => {
    const { editor, t3 } = buildAnnotatedEnvironment();
    updateSelection(editor, t3, 1, t3, 4); // "who" within " who stands"

    editor.getEditorState().read(() => {
      expect($getUsjSelectionFromEditor(undefined)).toEqual({
        start: { jsonPath: "$.content[0].content[0]", offset: 8 },
        end: { jsonPath: "$.content[0].content[0]", offset: 11 },
      });
    });
  });

  it("reports coalesced USJ coordinates for text inside the annotation", () => {
    const { editor, t2 } = buildAnnotatedEnvironment();
    updateSelection(editor, t2, 0, t2, 3); // "man"

    editor.getEditorState().read(() => {
      expect($getUsjSelectionFromEditor(undefined)).toEqual({
        start: { jsonPath: "$.content[0].content[0]", offset: 4 },
        end: { jsonPath: "$.content[0].content[0]", offset: 7 },
      });
    });
  });

  it("reports the same location as an unannotated document", () => {
    // Unannotated equivalent: one text node "the man who stands".
    let plain: TextNode;
    const { editor: plainEditor } = createBasicTestEnvironment([TypedMarkNode, ParaNode], () => {
      plain = $createTextNode("the man who stands");
      $getRoot().append($createParaNode().append(plain));
    });
    // Non-null assertions are safe: plain is assigned during the test setup callback.
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    updateSelection(plainEditor, plain!, 8, plain!, 11);
    let expected: SelectionRange | undefined;
    plainEditor.getEditorState().read(() => {
      expected = $getUsjSelectionFromEditor(undefined);
    });

    const { editor, t3 } = buildAnnotatedEnvironment();
    updateSelection(editor, t3, 1, t3, 4); // same "who" range
    editor.getEditorState().read(() => {
      expect($getUsjSelectionFromEditor(undefined)).toEqual(expected);
    });
  });
});

/** Build "the " |man| " who stands" where "man" is annotated. */
function buildAnnotatedEnvironment() {
  let t1: TextNode;
  let t2: TextNode;
  let t3: TextNode;
  const { editor } = createBasicTestEnvironment([TypedMarkNode, ParaNode], () => {
    t1 = $createTextNode("the ");
    t2 = $createTextNode("man");
    t3 = $createTextNode(" who stands");
    $getRoot().append(
      $createParaNode().append(t1, $createTypedMarkNode({ spelling: ["s1"] }).append(t2), t3),
    );
  });
  // Non-null assertions are safe: the initial state callback ran synchronously.
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  return { editor, t1: t1!, t2: t2!, t3: t3! };
}

describe("round-trip conversion", () => {
  it("should round-trip UsjTextContentLocation selection", () => {
    let t1: TextNode;
    const { editor } = createBasicTestEnvironment([ParaNode], () => {
      t1 = $createTextNode("Hello world");
      $getRoot().append($createParaNode().append(t1));
    });
    // Non-null assertions are safe: t1 is assigned during the test setup callback.
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    updateSelection(editor, t1!, 2, t1!, 8);

    editor.getEditorState().read(() => {
      // Get the USJ selection from the editor
      const usjSelection = $getUsjSelectionFromEditor(undefined);
      if (!usjSelection) throw new Error("Expected usjSelection to be defined");

      // Convert back to an editor selection
      const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);
      if (!editorSelection) throw new Error("Expected editorSelection to be defined");

      // Verify it matches the original
      expect(editorSelection.anchor.key).toBe(t1.getKey());
      expect(editorSelection.anchor.offset).toBe(2);
      expect(editorSelection.focus.key).toBe(t1.getKey());
      expect(editorSelection.focus.offset).toBe(8);
    });
  });

  it("should round-trip UsjMarkerLocation selection with editable markers", () => {
    let markerNode: MarkerNode;
    const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
      markerNode = $createMarkerNode("p", "opening");
      $getRoot().append($createParaNode().append(markerNode, $createTextNode("Hello")));
    });
    // Non-null assertion is safe: markerNode is assigned during the test setup callback.
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    updateSelection(editor, markerNode!, 0);

    editor.getEditorState().read(() => {
      const usjSelection = $getUsjSelectionFromEditor(undefined);
      if (!usjSelection) throw new Error("Expected usjSelection to be defined");

      const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);
      if (!editorSelection) throw new Error("Expected editorSelection to be defined");

      expect(editorSelection.anchor.key).toBe(markerNode.getKey());
      expect(editorSelection.anchor.offset).toBe(0);
    });
  });

  it("should round-trip UsjClosingMarkerLocation selection with editable markers", () => {
    let closingMarker: MarkerNode;
    const { editor } = createBasicTestEnvironment([ParaNode, MarkerNode], () => {
      closingMarker = $createMarkerNode("nd", "closing");
      $getRoot().append(
        $createParaNode().append(
          $createMarkerNode("nd", "opening"),
          $createTextNode("name"),
          closingMarker,
        ),
      );
    });
    // Non-null assertion is safe: closingMarker is assigned during the test setup callback.
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    updateSelection(editor, closingMarker!, 2);

    editor.getEditorState().read(() => {
      const usjSelection = $getUsjSelectionFromEditor(undefined);
      if (!usjSelection) throw new Error("Expected usjSelection to be defined");

      const editorSelection = $getRangeFromUsjSelection(usjSelection, undefined);
      if (!editorSelection) throw new Error("Expected editorSelection to be defined");

      expect(editorSelection.anchor.key).toBe(closingMarker.getKey());
      expect(editorSelection.anchor.offset).toBe(2);
    });
  });
});

// The block verse layout splits any paragraph that spans verses into one fragment per verse, so
// its tree's content indexes are not the USJ's on their own - both selection functions translate
// through them (`blockVerseLocations.utils`) first, and this pins that a verse block reports and
// accepts the same locations the inline layout does.
describe("block verse layout", () => {
  const blockVerseNodes = [VerseBlockNode, ParaNode, ImmutableVerseNode, TextNode];

  /** A one-verse chapter, laid out inline or in a verse block, with the caret in its text. */
  function createChapter(isBlockLayout: boolean) {
    let text: TextNode | undefined;
    const { editor } = createBasicTestEnvironment(blockVerseNodes, () => {
      text = $createTextNode("the first verse ");
      const para = $createParaNode("p");
      const verseBlock = $createVerseBlockNode("1");
      $getRoot().append(
        isBlockLayout
          ? verseBlock.append(para.append($createImmutableVerseNode("1"), text))
          : para.append($createImmutableVerseNode("1"), text),
      );
    });
    if (!text) throw new Error("expected the verse text to be created");
    updateSelection(editor, text, 1);
    return editor;
  }

  it("reports the same location for a caret inside a verse block as the inline layout does", () => {
    const inline = createChapter(false);
    const block = createChapter(true);

    const inlineLocation = inline
      .getEditorState()
      .read(() => $getUsjSelectionFromEditor(undefined));
    const blockLocation = block.getEditorState().read(() => $getUsjSelectionFromEditor(undefined));

    expect(inlineLocation).toBeDefined();
    expect(blockLocation).toEqual(inlineLocation);
  });

  it("resolves a USJ location back to the same range in a verse block document as inline", () => {
    const inline = createChapter(false);
    const block = createChapter(true);
    const location: SelectionRange = { start: { jsonPath: "$.content[0].content[1]", offset: 1 } };

    const inlineRange = inline
      .getEditorState()
      .read(() => $getRangeFromUsjSelection(location, undefined));
    const blockRange = block
      .getEditorState()
      .read(() => $getRangeFromUsjSelection(location, undefined));
    if (!inlineRange || !blockRange) throw new Error("expected both ranges to resolve");

    const inlineText = inline
      .getEditorState()
      .read(() => $getNodeByKey(inlineRange.anchor.key)?.getTextContent());
    const blockText = block
      .getEditorState()
      .read(() => $getNodeByKey(blockRange.anchor.key)?.getTextContent());
    expect(blockText).toBe(inlineText);
    expect(blockRange.anchor.offset).toBe(inlineRange.anchor.offset);
  });
});

describe("space runs where serialization collapses them", () => {
  const standardViewOptions = getViewOptions(STANDARD_VIEW_MODE);
  const unformattedViewOptions = getViewOptions(UNFORMATTED_VIEW_MODE);

  /** "a", a three-space run shown as NBSPs, then "b": the exporter emits "a b". */
  function createRunParagraph() {
    let text: TextNode | undefined;
    const { editor } = createBasicTestEnvironment([ParaNode], () => {
      text = $createTextNode(`a${NBSP}${NBSP}${NBSP}b`);
      $getRoot().append($createParaNode().append(text));
    });
    if (!text) throw new Error("expected the paragraph text to be created");
    return { editor, text };
  }

  it("resolves a settled offset past a run to the live character it names", () => {
    const { editor, text } = createRunParagraph();

    const anchor = editor.getEditorState().read(() => {
      const range = $getRangeFromUsjSelection(
        { start: { jsonPath: "$.content[0].content[0]", offset: 2 } },
        standardViewOptions,
      );
      return range && { key: range.anchor.key, offset: range.anchor.offset };
    });

    expect(anchor).toEqual({ key: text.getKey(), offset: 4 });
  });

  it("reports a live caret past a run in settled offsets", () => {
    const { editor, text } = createRunParagraph();
    updateSelection(editor, text, 5);

    const reported = editor
      .getEditorState()
      .read(() => $getUsjSelectionFromEditor(standardViewOptions));

    expect(reported).toEqual({ start: { jsonPath: "$.content[0].content[0]", offset: 3 } });
  });

  it("keeps every character where serialization does not collapse runs", () => {
    const { editor, text } = createRunParagraph();
    updateSelection(editor, text, 5);

    const reported = editor
      .getEditorState()
      .read(() => $getUsjSelectionFromEditor(unformattedViewOptions));

    expect(reported).toEqual({ start: { jsonPath: "$.content[0].content[0]", offset: 5 } });
  });
});

describe("positions around a root-level implied paragraph", () => {
  const unformattedViewOptions = getViewOptions(UNFORMATTED_VIEW_MODE);
  // Content before a document's first paragraph loads inside an ImpliedParaNode, which the
  // editor→USJ conversion splices into the root:
  //
  //   Lexical root: ImpliedPara[verse 1, "orphan text ", Mark[Char nd "LORD"]], Para["later"]
  //   USJ content:  [verse, "orphan text ", char, para]
  function build() {
    let implied: ImpliedParaNode | undefined;
    let orphan: TextNode | undefined;
    let mark: TypedMarkNode | undefined;
    let later: TextNode | undefined;
    const { editor } = createBasicTestEnvironment(
      [ParaNode, VerseNode, CharNode, TypedMarkNode, ImpliedParaNode],
      () => {
        orphan = $createTextNode("orphan text ");
        mark = $createTypedMarkNode({ spelling: ["s1"] }).append(
          $createCharNode("nd").append($createTextNode("LORD")),
        );
        later = $createTextNode("later");
        implied = $createImpliedParaNode().append($createVerseNode("1"), orphan, mark);
        $getRoot().append(implied, $createParaNode().append(later));
      },
    );
    if (!implied || !orphan || !mark || !later) throw new Error("fixture not built");
    return { editor, implied, orphan, mark, later };
  }

  it("addresses text after it at the USJ index the paragraph actually has", () => {
    const { editor, later } = build();
    editor.getEditorState().read(() => {
      const location = { jsonPath: "$.content[3].content[0]", offset: 3 } as const;
      expect($getLocationFromNode(later, 3, unformattedViewOptions)).toEqual(location);
      const [node, offset] = $getNodeFromLocation(location, unformattedViewOptions);
      expect([node?.getKey(), offset]).toEqual([later.getKey(), 3]);
    });
  });

  it("addresses text inside it as root content", () => {
    const { editor, orphan } = build();
    editor.getEditorState().read(() => {
      const location = { jsonPath: "$.content[1]", offset: 2 } as const;
      expect($getLocationFromNode(orphan, 2, unformattedViewOptions)).toEqual(location);
      const [node, offset] = $getNodeFromLocation(location, unformattedViewOptions);
      expect([node?.getKey(), offset]).toEqual([orphan.getKey(), 2]);
    });
  });

  it("reports an element point on it among the root's items, and still resolves a root boundary inside it", () => {
    const { editor, implied, orphan, mark } = build();
    editor.getEditorState().read(() => {
      // In front of the orphan text (its first character), and in front of the mark wrapping the
      // char (the char's own location).
      expect($getLocationFromNode(implied, 1, unformattedViewOptions)).toEqual({
        jsonPath: "$.content[1]",
        offset: 0,
      });
      expect($getLocationFromNode(mark, 0, unformattedViewOptions)).toEqual({
        jsonPath: "$.content[2]",
      });
      // The older root-and-index spelling of that first gap resolves to the same caret.
      const [node, offset] = $getNodeFromLocation(
        { jsonPath: "$", offset: 1 },
        unformattedViewOptions,
      );
      expect([node?.getKey(), offset]).toEqual([orphan.getKey(), 0]);
    });
  });
});
