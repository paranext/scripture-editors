// Should only be used on nodes that are initialized in the test environment.
/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { registerBrowserLineEdgeKeys } from "./ArrowNavigationPlugin";
import {
  $createImmutableNoteCallerNode,
  $createImmutableVerseNode,
  ImmutableNoteCallerNode,
} from "../../nodes/usj";
import { createEmptyHistoryState, HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import {
  PARA_MARKER_SELECTED_CLASS_NAME,
  ParaMarkerSelectionPlugin,
} from "./ParaMarkerSelectionPlugin";
import {
  $collapseParaMarkerSelection,
  ParaMarkerPrefixCursorGuardPlugin,
} from "./ParaMarkerPrefixCursorGuardPlugin";
import { StructureProtectionMode } from "./structure-protection.model";
import { PARA_MERGE_ARMED_CLASS_NAME, StructureKeyboardPlugin } from "./StructureKeyboardPlugin";
import { TextDirectionPlugin } from "./TextDirectionPlugin";
import {
  baseTestEnvironment,
  pressKey,
  pressKeyThroughDom,
  sutUpdate,
  updateSelection,
} from "./react-test.utils";
import { act } from "@testing-library/react";
import {
  $createTextNode,
  $getRoot,
  $createNodeSelection,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  $setState,
  COMMAND_PRIORITY_LOW,
  BEFORE_INPUT_COMMAND,
  COMPOSITION_START_COMMAND,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  COPY_COMMAND,
  CUT_COMMAND,
  DELETE_CHARACTER_COMMAND,
  DRAGSTART_COMMAND,
  DROP_COMMAND,
  FOCUS_COMMAND,
  KEY_DOWN_COMMAND,
  LexicalCommand,
  LexicalEditor,
  PASTE_COMMAND,
  TextNode,
  UNDO_COMMAND,
} from "lexical";
import {
  $createGutterMarkerNode,
  $createImmutableChapterNode,
  $createImmutableTypedTextNode,
  $createNoteNode,
  $createParaNode,
  $createUnknownNode,
  $getSelectedParaMarker,
  $getSelectedParaMarkerPara,
  $isGutterMarkerNode,
  $isImpliedParaNode,
  $isParaNode,
  $selectParaMarker,
  gutterMarkerState,
  ImmutableTypedTextNode,
  NBSP,
  ParaNode,
  UnknownNode,
} from "shared";
// eslint-disable-next-line @nx/enforce-module-boundaries
import { $expectSelectionToBe } from "../../../../shared/src/nodes/usj/test.utils";

/** The gutter marker glyph the paragraph-structure view builds as a `marker` paragraph's first child. */
function $createGutterGlyphNode(marker: string): ImmutableTypedTextNode {
  return $createGutterMarkerNode(`\\${marker}${NBSP}`);
}

/** The marker of the paragraph whose marker is selected, if any. */
function selectedMarkerOf(editor: LexicalEditor): string | undefined {
  return editor.getEditorState().read(() => {
    const owner = $getSelectedParaMarker($getSelection())?.getParent();
    return $isParaNode(owner) ? owner.getMarker() : undefined;
  });
}

/** The element the editor root's `aria-activedescendant` names, if any. */
function activeDescendant(editor: LexicalEditor): HTMLElement | undefined {
  const id = editor.getRootElement()?.getAttribute("aria-activedescendant");
  return (id && document.getElementById(id)) || undefined;
}

/** Elements under the editor root carrying the selected-marker highlight. */
function highlightedElements(editor: LexicalEditor): Element[] {
  return Array.from(
    editor.getRootElement()?.querySelectorAll(`.${PARA_MARKER_SELECTED_CLASS_NAME}`) ?? [],
  );
}

interface Doc {
  p: ParaNode;
  li2: ParaNode;
  q1: ParaNode;
  firstText: TextNode;
  secondText: TextNode;
  thirdText: TextNode;
}

/** `\p \v 1 first`, `\li2 \v 2 second`, `\q1 third` — every paragraph with a gutter marker. */
async function environment(
  textDirection: "ltr" | "rtl" = "ltr",
  onParaMarkerMenuRequest?: () => void,
): Promise<{ editor: LexicalEditor } & Doc> {
  const doc = {} as Doc;
  const { editor } = await baseTestEnvironment(
    () => {
      doc.firstText = $createTextNode("first");
      doc.secondText = $createTextNode("second");
      doc.thirdText = $createTextNode("third");
      doc.p = $createParaNode("p");
      doc.li2 = $createParaNode("li2");
      doc.q1 = $createParaNode("q1");
      $getRoot().append(
        doc.p.append($createGutterGlyphNode("p"), $createImmutableVerseNode("1"), doc.firstText),
        doc.li2.append(
          $createGutterGlyphNode("li2"),
          $createImmutableVerseNode("2"),
          doc.secondText,
        ),
        doc.q1.append($createGutterGlyphNode("q1"), doc.thirdText),
      );
    },
    <>
      <ParaMarkerSelectionPlugin onParaMarkerMenuRequest={onParaMarkerMenuRequest} />
      <TextDirectionPlugin textDirection={textDirection} />
    </>,
  );
  return { editor, ...doc };
}

/** Selects `para`'s gutter marker the way a click on it does. */
async function selectMarkerOf(editor: LexicalEditor, para: ParaNode): Promise<void> {
  await sutUpdate(editor, () => {
    const glyph = para.getFirstChild();
    if (!(glyph instanceof ImmutableTypedTextNode)) throw new Error("no gutter glyph");
    $selectParaMarker(glyph);
  });
}

describe("ParaMarkerSelectionPlugin — highlight", () => {
  it("marks the owning paragraph with the selected class and names the glyph as active descendant", async () => {
    const { editor, li2 } = await environment();

    await selectMarkerOf(editor, li2);

    const element = editor.getElementByKey(li2.getKey());
    expect(element?.classList.contains(PARA_MARKER_SELECTED_CLASS_NAME)).toBe(true);
    // A `<p>` supports no selection state, so none is set on it.
    expect(element?.hasAttribute("aria-selected")).toBe(false);
    expect(highlightedElements(editor)).toHaveLength(1);
    const glyphKey = editor.getEditorState().read(() => li2.getFirstChildOrThrow().getKey());
    const glyphElement = editor.getElementByKey(glyphKey);
    expect(glyphElement).not.toBeNull();
    expect(activeDescendant(editor)).toBe(glyphElement);
    expect(glyphElement?.getAttribute("role")).toBe("option");
    expect(glyphElement?.getAttribute("aria-selected")).toBe("true");
  });

  it("removes both when the selection leaves the marker", async () => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);

    updateSelection(editor, secondText, 0);

    const element = editor.getElementByKey(li2.getKey());
    expect(element?.classList.contains(PARA_MARKER_SELECTED_CLASS_NAME)).toBe(false);
    expect(editor.getRootElement()?.hasAttribute("aria-activedescendant")).toBe(false);
    expect(highlightedElements(editor)).toHaveLength(0);
  });

  it("moves both to the new marker's paragraph", async () => {
    const { editor, p, li2 } = await environment();
    await selectMarkerOf(editor, li2);

    await selectMarkerOf(editor, p);

    expect(highlightedElements(editor)).toEqual([editor.getElementByKey(p.getKey())]);
    const glyphKey = editor.getEditorState().read(() => p.getFirstChildOrThrow().getKey());
    const glyphElement = editor.getElementByKey(glyphKey);
    expect(glyphElement).not.toBeNull();
    expect(activeDescendant(editor)).toBe(glyphElement);
  });

  // The class is re-applied on every update, not only when the owner changes, so an element that
  // lost it (one Lexical re-created under the same key, say) gets it back.
  it("re-applies the highlight on the next update to an element that lost it", async () => {
    const { editor, li2, thirdText } = await environment();
    await selectMarkerOf(editor, li2);
    const element = editor.getElementByKey(li2.getKey())!;
    element.classList.remove(PARA_MARKER_SELECTED_CLASS_NAME);

    await sutUpdate(editor, () => thirdText.setTextContent("third, edited"));

    expect(element.classList.contains(PARA_MARKER_SELECTED_CLASS_NAME)).toBe(true);
  });

  // Replacing the paragraph node (new key, new element) while moving the glyph over with its key
  // intact — as an undo or a structural edit can — keeps the selection, but the element it must be
  // drawn on changes.
  it("recomputes the owner after the paragraph node is replaced", async () => {
    const { editor, li2 } = await environment();
    await selectMarkerOf(editor, li2);

    await sutUpdate(editor, () => {
      li2.replace($createParaNode("q2"), true);
    });

    expect(selectedMarkerOf(editor)).toBe("q2");
    const retagged = editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .find((n) => $isParaNode(n) && n.getMarker() === "q2"),
    );
    const highlighted = highlightedElements(editor);
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0]).toBe(editor.getElementByKey(retagged!.getKey()));
  });

  it("leaves nothing behind when the selected paragraph is replaced by a reload", async () => {
    const { editor, li2 } = await environment();
    await selectMarkerOf(editor, li2);

    await sutUpdate(editor, () => {
      $getRoot()
        .clear()
        .append(
          $createParaNode("p").append(
            $createGutterGlyphNode("p"),
            $createTextNode("fresh document"),
          ),
        );
    });

    expect(selectedMarkerOf(editor)).toBeUndefined();
    expect(highlightedElements(editor)).toHaveLength(0);
    expect(editor.getRootElement()?.hasAttribute("aria-activedescendant")).toBe(false);
  });
});

describe("ParaMarkerSelectionPlugin — browser caret", () => {
  // A click on the glyph leaves the browser's caret drawn inside it (a decorator Lexical cannot
  // address), and Lexical only removes DOM ranges for a non-range selection when the previous
  // selection was non-null — on the click path it is null.
  it("removes a DOM caret left inside the glyph when the marker is selected", async () => {
    const { editor, li2 } = await environment();
    const glyphKey = editor.getEditorState().read(() => li2.getFirstChild()!.getKey());
    const glyphElement = editor.getElementByKey(glyphKey)!;
    const range = document.createRange();
    range.setStart(glyphElement.firstChild!, 1);
    range.collapse(true);
    const domSelection = document.getSelection()!;
    domSelection.removeAllRanges();
    domSelection.addRange(range);

    await selectMarkerOf(editor, li2);

    const after = document.getSelection();
    const isCaretInGlyph =
      !!after && after.rangeCount > 0 && glyphElement.contains(after.getRangeAt(0).startContainer);
    expect(isCaretInGlyph).toBe(false);
  });
});

/** Presses a key with modifiers through `KEY_DOWN_COMMAND`, returning the event to inspect. */
async function pressKeyWith(
  editor: LexicalEditor,
  init: KeyboardEventInit & { key: string },
): Promise<KeyboardEvent> {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  await act(async () => {
    editor.dispatchCommand(KEY_DOWN_COMMAND, event);
  });
  return event;
}

describe.each([
  ["ltr", "ArrowRight", "ArrowLeft"],
  ["rtl", "ArrowLeft", "ArrowRight"],
] as const)("ParaMarkerSelectionPlugin — horizontal keys (%s)", (direction, forward, backward) => {
  it(`${forward} puts the caret before the paragraph's leading verse number`, async () => {
    const { editor, li2 } = await environment(direction);
    await selectMarkerOf(editor, li2);

    const event = await pressKey(editor, forward);

    expect(event.defaultPrevented).toBe(true);
    editor.getEditorState().read(() => {
      $expectSelectionToBe(li2, 1);
    });
  });

  it(`${forward} on a paragraph with no leading verse goes to the start of its text`, async () => {
    const { editor, q1, thirdText } = await environment(direction);
    await selectMarkerOf(editor, q1);

    await pressKey(editor, forward);

    editor.getEditorState().read(() => {
      $expectSelectionToBe(thirdText, 0);
    });
  });

  it(`${backward} goes to the end of the previous paragraph`, async () => {
    const { editor, li2, firstText } = await environment(direction);
    await selectMarkerOf(editor, li2);

    const event = await pressKey(editor, backward);

    expect(event.defaultPrevented).toBe(true);
    editor.getEditorState().read(() => {
      $expectSelectionToBe(firstText, "first".length);
    });
  });

  it(`${backward} on the first paragraph's marker keeps the marker selected`, async () => {
    const { editor, p } = await environment(direction);
    await selectMarkerOf(editor, p);

    const event = await pressKey(editor, backward);

    expect(event.defaultPrevented).toBe(true);
    expect(selectedMarkerOf(editor)).toBe("p");
  });

  it(`Shift+${backward} returns to the paragraph's text rather than moving on`, async () => {
    const { editor, li2, secondText } = await environment(direction);
    await selectMarkerOf(editor, li2);

    await pressKeyWith(editor, { key: backward, shiftKey: true });

    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
  });
});

describe("ParaMarkerSelectionPlugin — vertical keys return to the text", () => {
  it.each([[{ key: "ArrowUp" }], [{ key: "ArrowDown" }], [{ key: "ArrowUp", shiftKey: true }]])(
    "%o puts the caret at the paragraph's first content position and moves no further",
    async (init) => {
      const { editor, li2, secondText } = await environment();
      await selectMarkerOf(editor, li2);

      const event = await pressKeyWith(editor, init);

      expect(event.defaultPrevented).toBe(true);
      editor.getEditorState().read(() => {
        $expectSelectionToBe(secondText, 0);
      });
    },
  );

  it("does so at either end of the document too", async () => {
    const { editor, p, q1, firstText, thirdText } = await environment();

    await selectMarkerOf(editor, p);
    await pressKey(editor, "ArrowUp");
    editor.getEditorState().read(() => {
      $expectSelectionToBe(firstText, 0);
    });

    await selectMarkerOf(editor, q1);
    await pressKey(editor, "ArrowDown");
    editor.getEditorState().read(() => {
      $expectSelectionToBe(thirdText, 0);
    });
  });
});

describe("ParaMarkerSelectionPlugin — modified arrows return to the text too", () => {
  it.each([
    [{ key: "ArrowUp", metaKey: true }],
    [{ key: "ArrowDown", ctrlKey: true }],
    [{ key: "ArrowUp", altKey: true }],
    [{ key: "ArrowRight", ctrlKey: true }],
    [{ key: "ArrowLeft", altKey: true }],
  ])("%o puts the caret at content start and claims the key", async (init) => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);

    const event = await pressKeyWith(editor, init);

    expect(event.defaultPrevented).toBe(true);
    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
  });
});

describe("ParaMarkerSelectionPlugin — read-only", () => {
  it("hides the highlight while the editor is read-only, and restores it when editable", async () => {
    const { editor, li2 } = await environment();
    await selectMarkerOf(editor, li2);

    act(() => editor.setEditable(false));
    expect(highlightedElements(editor)).toHaveLength(0);
    expect(editor.getRootElement()?.hasAttribute("aria-activedescendant")).toBe(false);

    act(() => editor.setEditable(true));
    expect(highlightedElements(editor)).toEqual([editor.getElementByKey(li2.getKey())]);
  });
});

describe("ParaMarkerSelectionPlugin — asking to change the marker", () => {
  it.each([[{ key: "Enter" }], [{ key: "ArrowDown", altKey: true }]])(
    "%o requests the marker menu and keeps the selection",
    async (init) => {
      const onMenuRequest = vi.fn();
      const { editor, li2 } = await environment("ltr", onMenuRequest);
      await selectMarkerOf(editor, li2);

      const event = await pressKeyWith(editor, init);

      expect(event.defaultPrevented).toBe(true);
      expect(onMenuRequest).toHaveBeenCalledTimes(1);
      expect(selectedMarkerOf(editor)).toBe("li2");
    },
  );

  // A modified Enter is a line break or a host's shortcut, not a request for the menu.
  it.each(["shiftKey", "ctrlKey", "metaKey", "altKey"] as const)(
    "Enter with %s does not request the marker menu, and acts from the paragraph's text",
    async (modifier) => {
      const onMenuRequest = vi.fn();
      const { editor, li2 } = await environment("ltr", onMenuRequest);
      await selectMarkerOf(editor, li2);

      await pressKeyWith(editor, { key: "Enter", [modifier]: true });
      await flushTimers();

      expect(onMenuRequest).not.toHaveBeenCalled();
      expect(selectedMarkerOf(editor)).toBeUndefined();
    },
  );

  // A virtual keyboard's Enter names no key; its insertParagraph input must ask for the menu the
  // way a hardware Enter does, not split the paragraph.
  it("a virtual keyboard's insertParagraph input requests the marker menu", async () => {
    const onMenuRequest = vi.fn();
    const { editor, li2 } = await environment("ltr", onMenuRequest);
    await selectMarkerOf(editor, li2);
    const event = new InputEvent("beforeinput", { inputType: "insertParagraph", cancelable: true });

    await act(async () => {
      editor.dispatchCommand(BEFORE_INPUT_COMMAND, event);
    });
    await flushTimers();

    expect(event.defaultPrevented).toBe(true);
    expect(onMenuRequest).toHaveBeenCalledTimes(1);
    expect(selectedMarkerOf(editor)).toBe("li2");
  });

  it("a virtual keyboard's backslash requests the marker menu, as a typed one does", async () => {
    const onMenuRequest = vi.fn();
    const { editor, li2, secondText } = await environment("ltr", onMenuRequest);
    await selectMarkerOf(editor, li2);
    const event = new InputEvent("beforeinput", {
      inputType: "insertText",
      data: "\\",
      cancelable: true,
    });

    await act(async () => {
      editor.dispatchCommand(BEFORE_INPUT_COMMAND, event);
    });
    await flushTimers();

    expect(event.defaultPrevented).toBe(true);
    expect(onMenuRequest).toHaveBeenCalledTimes(1);
    expect(selectedMarkerOf(editor)).toBe("li2");
    expect(editor.getEditorState().read(() => secondText.getLatest().getTextContent())).toBe(
      "second",
    );
  });
});

describe("ParaMarkerSelectionPlugin — without a marker menu", () => {
  it("Enter acts as it would at the paragraph's content start", async () => {
    const { editor, li2 } = await deletionEnvironment("off");
    await selectMarkerOf(editor, li2);

    await pressKey(editor, "Enter");

    expect(selectedMarkerOf(editor)).toBeUndefined();
    expect(paragraphsOf(editor)).toEqual([
      { marker: "p", glyphs: 1, text: "first" },
      { marker: "li2", glyphs: 1, text: "" },
      { marker: "li2", glyphs: 0, text: "second" },
      { marker: "q1", glyphs: 1, text: "third" },
    ]);
  });

  it("Alt+ArrowDown returns to the paragraph's text like any other arrow", async () => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);

    const event = await pressKeyWith(editor, { key: "ArrowDown", altKey: true });

    expect(event.defaultPrevented).toBe(true);
    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
  });
});

describe("ParaMarkerSelectionPlugin — Escape", () => {
  it("returns the caret to the paragraph's first content position without stopping the event", async () => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);

    const event = await pressKey(editor, "Escape");

    expect(event.defaultPrevented).toBe(false);
    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
  });
});

describe("ParaMarkerSelectionPlugin — typing collapses to the content, then proceeds", () => {
  it("a printable key moves to content start without claiming, so the character lands there", async () => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);

    const event = await pressKey(editor, "a");
    expect(event.defaultPrevented).toBe(false);
    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
    await act(async () => {
      editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, "a");
    });

    editor.getEditorState().read(() => {
      expect(li2.getTextContent()).toContain("asecond");
    });
  });

  it.each(["Process", "Dead"])(
    "a %s keydown (IME composition or dead key) collapses before composing",
    async (key) => {
      const { editor, li2, secondText } = await environment();
      await selectMarkerOf(editor, li2);

      const event = await pressKey(editor, key);

      expect(event.defaultPrevented).toBe(false);
      editor.getEditorState().read(() => {
        $expectSelectionToBe(secondText, 0);
      });
    },
  );

  // A virtual keyboard's keydown names no key: the `beforeinput` after it says what it does.
  it("an Unidentified keydown leaves the marker selected for the input that follows", async () => {
    const { editor, li2 } = await environment();
    await selectMarkerOf(editor, li2);

    const event = await pressKeyWith(editor, { key: "Unidentified", keyCode: 229 });

    expect(event.defaultPrevented).toBe(false);
    expect(selectedMarkerOf(editor)).toBe("li2");
  });

  it("an IME composition starting collapses, since its input never reaches beforeinput", async () => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);

    await act(async () => {
      editor.dispatchCommand(COMPOSITION_START_COMMAND, new CompositionEvent("compositionstart"));
    });

    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
  });

  it("a character outside the BMP (an emoji) collapses too", async () => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);

    const event = await pressKey(editor, "😀");

    expect(event.defaultPrevented).toBe(false);
    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
  });

  it.each([
    [{ key: "z", ctrlKey: true }],
    [{ key: "Tab" }],
    [{ key: "Home" }],
    [{ key: "Shift", shiftKey: true }],
  ])("%o leaves the marker selected", async (init) => {
    const { editor, li2 } = await environment();
    // As in the app, where Home is the browser's (`ArrowNavigationPlugin`).
    const unregister = registerBrowserLineEdgeKeys(editor);
    await selectMarkerOf(editor, li2);

    await pressKeyWith(editor, init);
    unregister();

    expect(selectedMarkerOf(editor)).toBe("li2");
  });
});

/** The serialized document, to prove a refusal changed nothing at all. */
function documentJson(editor: LexicalEditor): string {
  return JSON.stringify(editor.getEditorState().toJSON().root);
}

/**
 * `\p first`, `\li2 second`, `\q1 third` — optionally after a chapter number — with the
 * plugins a Backspace/Delete on a selected marker passes through, and undo history.
 */
async function deletionEnvironment(
  structureProtectionMode: StructureProtectionMode,
  { afterChapter = false } = {},
): Promise<{ editor: LexicalEditor } & Doc> {
  const doc = {} as Doc;
  const { editor } = await baseTestEnvironment(
    () => {
      doc.firstText = $createTextNode("first");
      doc.secondText = $createTextNode("second");
      doc.thirdText = $createTextNode("third");
      doc.p = $createParaNode("p");
      doc.li2 = $createParaNode("li2");
      doc.q1 = $createParaNode("q1");
      if (afterChapter) $getRoot().append($createImmutableChapterNode("1"));
      $getRoot().append(
        doc.p.append($createGutterGlyphNode("p"), doc.firstText),
        doc.li2.append($createGutterGlyphNode("li2"), doc.secondText),
        doc.q1.append($createGutterGlyphNode("q1"), doc.thirdText),
      );
    },
    <>
      <StructureKeyboardPlugin structureProtectionMode={structureProtectionMode} />
      <ParaMarkerSelectionPlugin structureProtectionMode={structureProtectionMode} />
      <HistoryPlugin externalHistoryState={createEmptyHistoryState()} />
    </>,
  );
  return { editor, ...doc };
}

/** Each root-level paragraph's marker and text, with its gutter glyphs listed separately. */
function paragraphsOf(editor: LexicalEditor) {
  return editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .filter($isParaNode)
      .map((para) => ({
        marker: para.getMarker(),
        glyphs: para.getChildren().filter($isGutterMarkerNode).length,
        text: para
          .getChildren()
          .filter((child) => !$isGutterMarkerNode(child))
          .map((child) => child.getTextContent())
          .join(""),
      })),
  );
}

/** Asserts the `li2` paragraph merged into the `p` one, with the caret at the join. */
function expectMergedAtJoin(editor: LexicalEditor) {
  expect(paragraphsOf(editor)).toEqual([
    { marker: "p", glyphs: 1, text: "firstsecond" },
    { marker: "q1", glyphs: 1, text: "third" },
  ]);
  expect(selectedMarkerOf(editor)).toBeUndefined();
  expect(editor.getRootElement()?.classList.contains("verse-delete-armed")).toBe(false);
  // The two texts normalize into one node, so the join is offset 5 of "firstsecond".
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    expect($isRangeSelection(selection) && selection.isCollapsed()).toBe(true);
    if (!$isRangeSelection(selection)) return;
    expect(selection.anchor.getNode().getTextContent()).toBe("firstsecond");
    expect(selection.anchor.offset).toBe("first".length);
  });
}

describe('ParaMarkerSelectionPlugin — Backspace/Delete merge the paragraph into the previous one ("off")', () => {
  it.each(["Backspace", "Delete"])(
    "%s merges in one press, dropping the marker and leaving the caret at the join",
    async (key) => {
      const { editor, li2 } = await deletionEnvironment("off");
      await selectMarkerOf(editor, li2);

      const event = await pressKey(editor, key);

      expect(event.defaultPrevented).toBe(true);
      expectMergedAtJoin(editor);
    },
  );

  it("is undone, exactly, by a single Undo", async () => {
    const { editor, li2 } = await deletionEnvironment("off");
    await selectMarkerOf(editor, li2);
    const before = documentJson(editor);
    await pressKey(editor, "Backspace");
    expect(documentJson(editor)).not.toBe(before);

    await act(async () => {
      editor.dispatchCommand(UNDO_COMMAND, undefined);
    });

    expect(documentJson(editor)).toBe(before);
  });
});

describe('ParaMarkerSelectionPlugin — Backspace/Delete on a selected marker take two presses ("guarded")', () => {
  it.each(["Backspace", "Delete"])(
    "the first %s keeps the marker selected and shows the merge warning; the second merges",
    async (key) => {
      const { editor, li2 } = await deletionEnvironment("guarded");
      await selectMarkerOf(editor, li2);
      const before = documentJson(editor);

      const first = await pressKey(editor, key);

      expect(first.defaultPrevented).toBe(true);
      expect(documentJson(editor)).toBe(before);
      expect(selectedMarkerOf(editor)).toBe("li2");
      const root = editor.getRootElement();
      expect(root?.classList.contains("verse-delete-armed")).toBe(true);
      expect(root?.getAttribute("data-verse-delete-kind")).toBe("joinPreviousPara");

      const second = await pressKey(editor, key);

      expect(second.defaultPrevented).toBe(true);
      expectMergedAtJoin(editor);
    },
  );

  it("is undone, exactly, by a single Undo", async () => {
    const { editor, li2 } = await deletionEnvironment("guarded");
    await selectMarkerOf(editor, li2);
    const before = documentJson(editor);
    await pressKey(editor, "Backspace");
    await pressKey(editor, "Backspace");
    expect(documentJson(editor)).not.toBe(before);

    await act(async () => {
      editor.dispatchCommand(UNDO_COMMAND, undefined);
    });

    expect(documentJson(editor)).toBe(before);
  });

  it("Backspace at the start of a paragraph's text selects its marker, not its text, then merges", async () => {
    const { editor, li2, secondText } = await deletionEnvironment("guarded");
    await sutUpdate(editor, () => secondText.select(0, 0));
    const before = documentJson(editor);

    await pressKey(editor, "Backspace");

    expect(documentJson(editor)).toBe(before);
    expect(selectedMarkerOf(editor)).toBe("li2");
    const glyphKey = editor.getEditorState().read(() => li2.getFirstChildOrThrow().getKey());
    const glyphElement = editor.getElementByKey(glyphKey);
    expect(glyphElement?.classList.contains(PARA_MERGE_ARMED_CLASS_NAME)).toBe(true);
    expect(
      editor.getElementByKey(li2.getKey())?.classList.contains(PARA_MERGE_ARMED_CLASS_NAME),
    ).toBe(false);

    await pressKey(editor, "Backspace");

    expectMergedAtJoin(editor);
  });

  it("Delete at the end of a paragraph marks the next paragraph's marker, keeps the caret, then merges it up", async () => {
    const { editor, li2, firstText } = await deletionEnvironment("guarded");
    await sutUpdate(editor, () => firstText.select(5, 5));

    await pressKey(editor, "Delete");

    // The caret stays at the end of the first paragraph, so typing or an arrow key after the arm
    // acts there, not in the next paragraph.
    expect(selectedMarkerOf(editor)).toBeUndefined();
    editor.getEditorState().read(() => $expectSelectionToBe(firstText, 5));
    const glyphKey = editor.getEditorState().read(() => li2.getFirstChildOrThrow().getKey());
    expect(editor.getElementByKey(glyphKey)?.classList.contains(PARA_MERGE_ARMED_CLASS_NAME)).toBe(
      true,
    );
    expect(editor.getRootElement()?.getAttribute("data-verse-delete-kind")).toBe("joinNextPara");

    await pressKey(editor, "Delete");

    expectMergedAtJoin(editor);
  });

  it("the other key after the first press cancels without merging", async () => {
    const { editor, li2 } = await deletionEnvironment("guarded");
    await selectMarkerOf(editor, li2);
    const before = documentJson(editor);

    await pressKey(editor, "Backspace");
    await pressKey(editor, "Delete");

    expect(documentJson(editor)).toBe(before);
    expect(editor.getRootElement()?.classList.contains("verse-delete-armed")).toBe(false);
  });
});

describe.each(["off", "guarded"] as const)(
  "ParaMarkerSelectionPlugin — nothing to merge into (%s)",
  (structureProtectionMode) => {
    it.each([
      ["the first paragraph of the book", false],
      ["the first paragraph after a chapter number", true],
    ])("on %s, changes nothing and keeps the marker selected", async (_name, afterChapter) => {
      const { editor, p } = await deletionEnvironment(structureProtectionMode, { afterChapter });
      await selectMarkerOf(editor, p);
      const before = documentJson(editor);

      const event = await pressKey(editor, "Backspace");

      expect(event.defaultPrevented).toBe(true);
      expect(documentJson(editor)).toBe(before);
      expect(selectedMarkerOf(editor)).toBe("p");
    });
  },
);

describe("ParaMarkerSelectionPlugin — the selected marker of an empty paragraph after a chapter", () => {
  /** `\c 1`, an empty `\s`, then `\p first`, with the plugins a delete on the marker passes through. */
  async function emptyAfterChapterEnvironment(structureProtectionMode: StructureProtectionMode) {
    let empty: ParaNode;
    const { editor } = await baseTestEnvironment(
      () => {
        empty = $createParaNode("s");
        $getRoot().append(
          $createImmutableChapterNode("1"),
          empty.append($createGutterGlyphNode("s")),
          $createParaNode("p").append($createGutterGlyphNode("p"), $createTextNode("first")),
        );
      },
      <>
        <StructureKeyboardPlugin structureProtectionMode={structureProtectionMode} />
        <ParaMarkerSelectionPlugin structureProtectionMode={structureProtectionMode} />
      </>,
    );
    return { editor, empty: empty! };
  }

  const removed = [{ marker: "p", glyphs: 1, text: "first" }];

  /** Asserts the caret landed in the `\p` after the removed paragraph. */
  function expectCaretInNextPara(editor: LexicalEditor) {
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("expected a range selection");
      const caretPara = selection.focus.getNode().getTopLevelElementOrThrow();
      expect($isParaNode(caretPara) && caretPara.getMarker()).toBe("p");
    });
  }

  it.each(["Backspace", "Delete"])(
    'under "guarded", the first %s arms its removal and the second removes it',
    async (key) => {
      const { editor, empty } = await emptyAfterChapterEnvironment("guarded");
      await selectMarkerOf(editor, empty);
      const before = documentJson(editor);

      await pressKey(editor, key);

      expect(documentJson(editor)).toBe(before);
      expect(editor.getRootElement()?.getAttribute("data-verse-delete-kind")).toBe(
        "removeEmptyPara",
      );

      await pressKey(editor, key);

      expect(paragraphsOf(editor)).toEqual(removed);
      expectCaretInNextPara(editor);
    },
  );

  it.each(["Backspace", "Delete"])('under "off", %s removes it in one press', async (key) => {
    const { editor, empty } = await emptyAfterChapterEnvironment("off");
    await selectMarkerOf(editor, empty);

    const event = await pressKey(editor, key);

    expect(event.defaultPrevented).toBe(true);
    expect(paragraphsOf(editor)).toEqual(removed);
    expectCaretInNextPara(editor);
  });

  it('under "off", a backward delete from the caret in it removes it in one press', async () => {
    const { editor, empty } = await emptyAfterChapterEnvironment("off");
    await sutUpdate(editor, () => empty.selectEnd());

    await act(async () => {
      editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    });

    expect(paragraphsOf(editor)).toEqual(removed);
    expectCaretInNextPara(editor);
  });

  it.each([
    ["guarded", 2],
    ["off", 1],
  ] as const)(
    'under "%s", alone in its chapter, leaves a blank line with no marker and the caret in it',
    async (structureProtectionMode, presses) => {
      let empty: ParaNode;
      const { editor } = await baseTestEnvironment(
        () => {
          empty = $createParaNode("s");
          $getRoot().append(
            $createImmutableChapterNode("1"),
            empty.append($createGutterGlyphNode("s")),
            $createImmutableChapterNode("2"),
          );
        },
        <>
          <StructureKeyboardPlugin structureProtectionMode={structureProtectionMode} />
          <ParaMarkerSelectionPlugin structureProtectionMode={structureProtectionMode} />
        </>,
      );
      await selectMarkerOf(editor, empty!);

      for (let i = 0; i < presses; i++) await pressKey(editor, "Backspace");

      editor.getEditorState().read(() => {
        const [, blank] = $getRoot().getChildren();
        expect($isImpliedParaNode(blank) && blank.getTextContent()).toBe("");
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("expected a range selection");
        expect(selection.focus.getNode().getTopLevelElementOrThrow().is(blank)).toBe(true);
      });
    },
  );
});

describe("ParaMarkerSelectionPlugin — Delete on the selected marker of an empty paragraph", () => {
  it.each([
    ["guarded", 2],
    ["off", 1],
  ] as const)(
    'under "%s", joins it to the paragraph before and leaves the caret there',
    async (structureProtectionMode, presses) => {
      let first: ParaNode;
      let empty: ParaNode;
      const { editor } = await baseTestEnvironment(
        () => {
          first = $createParaNode("p");
          empty = $createParaNode("s");
          $getRoot().append(
            first.append($createGutterGlyphNode("p"), $createTextNode("first")),
            empty.append($createGutterGlyphNode("s")),
            $createParaNode("q1").append($createGutterGlyphNode("q1"), $createTextNode("second")),
          );
        },
        <>
          <StructureKeyboardPlugin structureProtectionMode={structureProtectionMode} />
          <ParaMarkerSelectionPlugin structureProtectionMode={structureProtectionMode} />
        </>,
      );
      await selectMarkerOf(editor, empty!);

      for (let i = 0; i < presses; i++) await pressKey(editor, "Delete");

      expect(paragraphsOf(editor)).toEqual([
        { marker: "p", glyphs: 1, text: "first" },
        { marker: "q1", glyphs: 1, text: "second" },
      ]);
      editor.getEditorState().read(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("expected a range selection");
        expect(selection.focus.getNode().getTopLevelElementOrThrow().getKey()).toBe(
          first!.getKey(),
        );
      });
    },
  );
});

describe("ParaMarkerSelectionPlugin — a backward delete from the start of the paragraph after an empty one", () => {
  it.each([
    ["guarded", 2],
    ["off", 1],
  ] as const)(
    'under "%s", removes the empty paragraph and keeps this one\'s marker and the caret',
    async (structureProtectionMode, presses) => {
      let second: ParaNode;
      let secondText: TextNode;
      const { editor } = await baseTestEnvironment(
        () => {
          second = $createParaNode("q1");
          secondText = $createTextNode("second");
          $getRoot().append(
            $createParaNode("p").append($createGutterGlyphNode("p"), $createTextNode("first")),
            $createParaNode("s").append($createGutterGlyphNode("s")),
            second.append($createGutterGlyphNode("q1"), secondText),
          );
        },
        <>
          <StructureKeyboardPlugin structureProtectionMode={structureProtectionMode} />
          <ParaMarkerSelectionPlugin structureProtectionMode={structureProtectionMode} />
        </>,
      );
      await sutUpdate(editor, () => secondText!.select(0, 0));
      // Where the removal itself leaves the caret, read from the update that removes the paragraph:
      // jsdom's DOM selection can move the editor's afterward, which a browser's would not.
      let caretParaKey: string | undefined;
      const unregister = editor.registerUpdateListener(({ editorState }) =>
        editorState.read(() => {
          const selection = $getSelection();
          if (caretParaKey || $getRoot().getChildrenSize() > 2 || !$isRangeSelection(selection))
            return;
          caretParaKey = selection.focus.getNode().getTopLevelElementOrThrow().getKey();
        }),
      );

      for (let i = 0; i < presses; i++)
        await act(async () => {
          editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
        });
      unregister();

      expect(paragraphsOf(editor)).toEqual([
        { marker: "p", glyphs: 1, text: "first" },
        { marker: "q1", glyphs: 1, text: "second" },
      ]);
      expect(caretParaKey).toBe(second!.getKey());
    },
  );
});

describe("ParaMarkerSelectionPlugin — deletion without a Backspace/Delete keydown", () => {
  const merged = [
    { marker: "p", glyphs: 1, text: "firstsecond" },
    { marker: "q1", glyphs: 1, text: "third" },
  ];

  it.each([true, false])(
    "DELETE_CHARACTER_COMMAND (backward: %s), as macOS Ctrl+H/Ctrl+D dispatch it, merges the paragraph",
    async (isBackward) => {
      const { editor, li2 } = await deletionEnvironment("off");
      await selectMarkerOf(editor, li2);

      await act(async () => {
        editor.dispatchCommand(DELETE_CHARACTER_COMMAND, isBackward);
      });

      expect(paragraphsOf(editor)).toEqual(merged);
    },
  );

  // A backward delete from the start of a paragraph's text, arriving with no Backspace keydown:
  // it gets the same answer a Backspace there gets from each protection mode.
  const deleteBackwardFromTextStartOf = async (editor: LexicalEditor, text: TextNode) => {
    await sutUpdate(editor, () => text.select(0, 0));
    await act(async () => {
      editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    });
  };

  it("under guarded, arms on the first DELETE_CHARACTER_COMMAND and merges on the second", async () => {
    const { editor, secondText } = await deletionEnvironment("guarded");
    const before = documentJson(editor);

    await deleteBackwardFromTextStartOf(editor, secondText);

    expect(documentJson(editor)).toBe(before);
    expect(editor.getRootElement()?.classList.contains("verse-delete-armed")).toBe(true);

    await act(async () => {
      editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    });

    expect(paragraphsOf(editor)).toEqual(merged);
  });

  it("under protected, refuses a DELETE_CHARACTER_COMMAND from the start of the text", async () => {
    const { editor, secondText } = await deletionEnvironment("protected");
    const before = documentJson(editor);

    await deleteBackwardFromTextStartOf(editor, secondText);

    expect(documentJson(editor)).toBe(before);
  });

  // Rich-text's own handler still runs a dispatched delete in a read-only editor, as it does for
  // any text; what must not happen is this plugin's structural merge.
  it("in a read-only editor, a DELETE_CHARACTER_COMMAND from the start of the text merges nothing", async () => {
    const { editor, secondText } = await deletionEnvironment("off");
    await act(async () => editor.setEditable(false));

    await deleteBackwardFromTextStartOf(editor, secondText);

    expect(paragraphsOf(editor).map(({ marker, text }) => [marker, text])).toEqual([
      ["p", "first"],
      ["li2", "second"],
      ["q1", "third"],
    ]);
  });

  it("does not merge a paragraph inside a hidden construct (a sidebar)", async () => {
    let sidebar!: UnknownNode;
    let bText!: TextNode;
    const { editor } = await baseTestEnvironment(
      () => {
        sidebar = $createUnknownNode("sidebar", "esb");
        bText = $createTextNode("b");
        $getRoot().append(
          $createParaNode("p").append($createGutterGlyphNode("p"), $createTextNode("first")),
          sidebar.append(
            $createParaNode("p").append($createGutterGlyphNode("p"), $createTextNode("a")),
            $createParaNode("q1").append($createGutterGlyphNode("q1"), bText),
          ),
        );
      },
      <ParaMarkerSelectionPlugin structureProtectionMode="off" />,
    );

    await deleteBackwardFromTextStartOf(editor, bText);

    editor.getEditorState().read(() => {
      expect(sidebar.getChildren().map((para) => para.getTextContent().slice(-1))).toEqual([
        "a",
        "b",
      ]);
    });
  });

  it("a virtual keyboard's deleteContentBackward input merges the paragraph", async () => {
    const { editor, li2 } = await deletionEnvironment("off");
    await selectMarkerOf(editor, li2);
    const event = new InputEvent("beforeinput", {
      inputType: "deleteContentBackward",
      cancelable: true,
    });

    await act(async () => {
      editor.dispatchCommand(BEFORE_INPUT_COMMAND, event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(paragraphsOf(editor)).toEqual(merged);
  });

  it("under guarded, a selected marker's delete arms on the first input and merges on the second", async () => {
    const { editor, li2 } = await deletionEnvironment("guarded");
    await selectMarkerOf(editor, li2);
    const before = documentJson(editor);
    const deleteInput = () =>
      new InputEvent("beforeinput", { inputType: "deleteContentBackward", cancelable: true });

    const first = deleteInput();
    await act(async () => {
      editor.dispatchCommand(BEFORE_INPUT_COMMAND, first);
    });

    expect(first.defaultPrevented).toBe(true);
    expect(documentJson(editor)).toBe(before);
    expect(selectedMarkerOf(editor)).toBe("li2");

    await act(async () => {
      editor.dispatchCommand(BEFORE_INPUT_COMMAND, deleteInput());
    });

    expect(paragraphsOf(editor)).toEqual(merged);
  });

  it("under guarded, a selected marker's DELETE_CHARACTER_COMMAND arms first and merges on the second", async () => {
    const { editor, li2 } = await deletionEnvironment("guarded");
    await selectMarkerOf(editor, li2);
    const before = documentJson(editor);

    await act(async () => {
      editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    });
    expect(documentJson(editor)).toBe(before);

    await act(async () => {
      editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
    });
    expect(paragraphsOf(editor)).toEqual(merged);
  });

  it("a virtual keyboard's Backspace, keydown then input in the order it sends them, merges the paragraph", async () => {
    const { editor, li2 } = await deletionEnvironment("off");
    await selectMarkerOf(editor, li2);

    await pressKeyWith(editor, { key: "Unidentified", keyCode: 229 });
    await act(async () => {
      editor.dispatchCommand(
        BEFORE_INPUT_COMMAND,
        new InputEvent("beforeinput", { inputType: "deleteContentBackward", cancelable: true }),
      );
    });

    expect(paragraphsOf(editor)).toEqual(merged);
  });

  it("an insertText input with no keydown (dictation, the emoji picker) lands in the text", async () => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);
    let isCollapsedWhenHandled = false;
    const unregister = editor.registerCommand(
      BEFORE_INPUT_COMMAND,
      () => {
        const selection = $getSelection();
        isCollapsedWhenHandled =
          $isRangeSelection(selection) && selection.anchor.key === secondText.getKey();
        return true;
      },
      COMMAND_PRIORITY_LOW,
    );

    await act(async () => {
      editor.dispatchCommand(
        BEFORE_INPUT_COMMAND,
        new InputEvent("beforeinput", { inputType: "insertText", data: "x" }),
      );
    });
    unregister();

    expect(isCollapsedWhenHandled).toBe(true);
  });
});

/** The range of `text`'s characters from `start` to `end`, in its rendered DOM. */
function domRangeIn(editor: LexicalEditor, text: TextNode, start: number, end = start): Range {
  const range = document.createRange();
  const domText = editor.getElementByKey(text.getKey())!.firstChild!;
  range.setStart(domText, start);
  range.setEnd(domText, end);
  return range;
}

/** Where the selection is when a LOW-priority handler of `command` runs, as anchor and focus. */
function captureSelectionAt<T>(editor: LexicalEditor, command: LexicalCommand<T>) {
  const landing: { at?: [string, number, number] } = {};
  const unregister = editor.registerCommand(
    command,
    () => {
      const selection = $getSelection();
      if ($isRangeSelection(selection))
        landing.at = [selection.anchor.key, selection.anchor.offset, selection.focus.offset];
      return true;
    },
    COMMAND_PRIORITY_LOW,
  );
  return { landing, unregister };
}

describe("ParaMarkerSelectionPlugin — input aimed at a range of its own", () => {
  // A spellcheck suggestion, picked after right-clicking a word, which moves no selection.
  it("a replacement acts on the word it names, not at the selected paragraph", async () => {
    const { editor, li2, firstText } = await environment();
    await selectMarkerOf(editor, li2);
    const { landing, unregister } = captureSelectionAt(editor, BEFORE_INPUT_COMMAND);
    const event = new InputEvent("beforeinput", {
      inputType: "insertReplacementText",
      cancelable: true,
    });
    const targetRange = domRangeIn(editor, firstText, 0, "first".length);
    Object.defineProperty(event, "getTargetRanges", { value: () => [targetRange] });

    await act(async () => {
      editor.dispatchCommand(BEFORE_INPUT_COMMAND, event);
    });
    unregister();

    expect(landing.at).toEqual([firstText.getKey(), 0, "first".length]);
  });

  it("a drop lands at its drop point, not at the selected paragraph", async () => {
    const { editor, li2, thirdText } = await environment();
    await selectMarkerOf(editor, li2);
    const { landing, unregister } = captureSelectionAt(editor, DROP_COMMAND);
    const dropPoint = domRangeIn(editor, thirdText, 2);
    Object.defineProperty(document, "caretRangeFromPoint", {
      value: () => dropPoint,
      configurable: true,
    });

    try {
      await act(async () => {
        editor.dispatchCommand(DROP_COMMAND, dropEventOn(dropPoint.startContainer));
      });
    } finally {
      unregister();
      Reflect.deleteProperty(document, "caretRangeFromPoint");
    }

    expect(landing.at).toEqual([thirdText.getKey(), 2, 2]);
  });

  // Lexical resolves no point inside a decorator, so there is no range to adopt; the selection
  // must not fall back to the document's start, before the `\id` line.
  it("a drop on a verse number, which names no text position, does not land at the document start", async () => {
    const { editor, li2 } = await environment();
    await selectMarkerOf(editor, li2);
    const { landing, unregister } = captureSelectionAt(editor, DROP_COMMAND);
    const verseKey = editor.getEditorState().read(() => li2.getChildAtIndex(1)!.getKey());
    const verseElement = editor.getElementByKey(verseKey)!;
    const dropPoint = document.createRange();
    dropPoint.setStart(verseElement, 0);
    Object.defineProperty(document, "caretRangeFromPoint", {
      value: () => dropPoint,
      configurable: true,
    });

    try {
      await act(async () => {
        editor.dispatchCommand(DROP_COMMAND, dropEventOn(verseElement));
      });
    } finally {
      unregister();
      Reflect.deleteProperty(document, "caretRangeFromPoint");
    }

    expect(landing.at?.[0]).not.toBe("root");
  });
});

describe("ParaMarkerSelectionPlugin — Backspace/Delete in protected structure", () => {
  it.each(["Backspace", "Delete"])(
    "%s changes nothing, as a paragraph merge is refused there",
    async (key) => {
      const { editor, li2 } = await deletionEnvironment("protected");
      await selectMarkerOf(editor, li2);
      const before = documentJson(editor);

      const event = await pressKey(editor, key);

      expect(event.defaultPrevented).toBe(true);
      expect(documentJson(editor)).toBe(before);
      expect(selectedMarkerOf(editor)).toBe("li2");
    },
  );
});

describe("ParaMarkerSelectionPlugin — commands that would make the glyph an operand", () => {
  const preventable = () => new Event("synthetic", { cancelable: true });
  it.each([
    ["CUT_COMMAND", CUT_COMMAND],
    ["COPY_COMMAND", COPY_COMMAND],
    ["DRAGSTART_COMMAND", DRAGSTART_COMMAND],
  ] as [string, LexicalCommand<unknown>][])(
    "%s is refused before any lower-priority handler",
    async (_name, command) => {
      const { editor, li2 } = await environment();
      await selectMarkerOf(editor, li2);
      const before = documentJson(editor);
      const spy = vi.fn(() => false);
      const unregister = editor.registerCommand(command, spy, COMMAND_PRIORITY_LOW);
      const dispatched = preventable();

      await act(async () => {
        editor.dispatchCommand(command, dispatched);
      });
      unregister();

      expect(spy).not.toHaveBeenCalled();
      expect(documentJson(editor)).toBe(before);
      expect(dispatched.defaultPrevented).toBe(true);
    },
  );

  it.each([
    ["PASTE_COMMAND", PASTE_COMMAND, preventable],
    ["CONTROLLED_TEXT_INSERTION_COMMAND", CONTROLLED_TEXT_INSERTION_COMMAND, () => "x"],
  ] as [string, LexicalCommand<unknown>, () => unknown][])(
    "%s collapses to the paragraph's text and passes on, as typing does",
    async (_name, command, payload) => {
      const { editor, li2, secondText } = await environment();
      await selectMarkerOf(editor, li2);
      let isCollapsedWhenHandled = false;
      const unregister = editor.registerCommand(
        command,
        () => {
          const selection = $getSelection();
          isCollapsedWhenHandled =
            $isRangeSelection(selection) && selection.anchor.key === secondText.getKey();
          return true;
        },
        COMMAND_PRIORITY_LOW,
      );

      await act(async () => {
        editor.dispatchCommand(command, payload());
      });
      unregister();

      expect(isCollapsedWhenHandled).toBe(true);
    },
  );

  it("pastes where the browser's selection moved to after a right-click on other text", async () => {
    const { editor, li2, thirdText } = await environment();
    await selectMarkerOf(editor, li2);
    // A right-click moves the browser's caret without Lexical rebuilding its selection.
    const textElement = editor.getElementByKey(thirdText.getKey())!;
    const range = document.createRange();
    range.setStart(textElement.firstChild!, 2);
    range.collapse(true);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    let landing: [string, number] | undefined;
    const unregister = editor.registerCommand(
      PASTE_COMMAND,
      () => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) landing = [selection.anchor.key, selection.anchor.offset];
        return true;
      },
      COMMAND_PRIORITY_LOW,
    );

    await act(async () => {
      editor.dispatchCommand(PASTE_COMMAND, preventable() as ClipboardEvent);
    });
    unregister();

    expect(landing).toEqual([thirdText.getKey(), 2]);
  });
});

describe("ParaMarkerSelectionPlugin — clicks", () => {
  it("a click on a verse number while a marker is selected puts the caret past it", async () => {
    const { editor, li2, p, firstText } = await environment();
    await selectMarkerOf(editor, li2);
    const verseKey = editor.getEditorState().read(() => p.getChildAtIndex(1)!.getKey());

    await act(async () => {
      editor.getElementByKey(verseKey)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(selectedMarkerOf(editor)).toBeUndefined();
    editor.getEditorState().read(() => {
      $expectSelectionToBe(firstText, 0);
    });
  });

  // A note caller's parent is its note, not a paragraph; the caret goes to the paragraph the note
  // is in, past the note, never back to the paragraph whose marker was selected.
  it("a click on a note caller in another paragraph puts the caret past that note", async () => {
    let p!: ParaNode;
    let q1!: ParaNode;
    let caller!: ImmutableNoteCallerNode;
    const { editor } = await baseTestEnvironment(
      () => {
        p = $createParaNode("p");
        q1 = $createParaNode("q1");
        caller = $createImmutableNoteCallerNode("+", "preview");
        $getRoot().append(
          p.append($createGutterGlyphNode("p"), $createTextNode("first")),
          q1.append(
            $createGutterGlyphNode("q1"),
            $createTextNode("third"),
            $createNoteNode("f", "+").append(caller, $createTextNode("note body")),
            $createTextNode(" after"),
          ),
        );
      },
      <ParaMarkerSelectionPlugin />,
    );
    await selectMarkerOf(editor, p);

    await act(async () => {
      editor
        .getElementByKey(caller.getKey())
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("expected a range selection");
      expect(selection.anchor.getNode().getTopLevelElement()?.is(q1)).toBe(true);
      expect(selection.anchor.getNode().getTextContent()).toBe(" after");
      expect(selection.anchor.offset).toBe(0);
    });
  });

  // A chapter number sits in the root, where no caret can rest.
  it("a click on a chapter number collapses to the selected paragraph's text", async () => {
    const { editor, li2, secondText } = await deletionEnvironment("off", { afterChapter: true });
    await selectMarkerOf(editor, li2);
    const chapterKey = editor.getEditorState().read(() => $getRoot().getFirstChild()!.getKey());

    await act(async () => {
      editor.getElementByKey(chapterKey)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(selectedMarkerOf(editor)).toBeUndefined();
    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
  });
});

/** Stands in for the caret the browser draws at the start of `text` when focus arrives. */
function placeDomCaretAtStartOf(editor: LexicalEditor, text: TextNode): void {
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(domRangeIn(editor, text, 0));
}

/** Lets the timer the focus handler sets run. */
async function flushTimers(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("ParaMarkerSelectionPlugin — focus a pointer press brings", () => {
  it("keeps the caret the press placed", async () => {
    const { editor, li2, thirdText } = await environment();
    await selectMarkerOf(editor, li2);
    const root = editor.getRootElement()!;

    root.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    placeDomCaretAtStartOf(editor, thirdText);
    await act(async () => {
      editor.dispatchCommand(FOCUS_COMMAND, new FocusEvent("focus"));
    });
    await flushTimers();
    document.dispatchEvent(new Event("pointerup", { bubbles: true }));

    expect(document.getSelection()?.rangeCount).toBe(1);
  });

  it("keeps a caret placed after focus once the marker is no longer selected", async () => {
    const { editor, li2, thirdText } = await environment();
    await selectMarkerOf(editor, li2);

    await act(async () => {
      editor.dispatchCommand(FOCUS_COMMAND, new FocusEvent("focus"));
    });
    updateSelection(editor, thirdText, 0);
    placeDomCaretAtStartOf(editor, thirdText);
    await flushTimers();

    expect(document.getSelection()?.rangeCount).toBe(1);
  });
});

// The press is tracked as the sibling plugins track theirs: on the document, primary button only,
// and ended by `pointercancel` as well as `pointerup`.
describe("ParaMarkerSelectionPlugin — tracking the pointer press", () => {
  /** A pointer event as jsdom can build one: a mouse event carrying the button. */
  const pointer = (type: string, button = 0) =>
    new MouseEvent(type, { bubbles: true, cancelable: true, button });

  /** Focus arrives without a click while the marker is selected, the browser drawing a caret. */
  async function focusWithBrowserCaret(editor: LexicalEditor, text: TextNode): Promise<void> {
    placeDomCaretAtStartOf(editor, text);
    await act(async () => {
      editor.dispatchCommand(FOCUS_COMMAND, new FocusEvent("focus"));
    });
    await flushTimers();
  }

  it("a pointercancel ends the press (a drag, or a touch that turns into a scroll)", async () => {
    const { editor, li2, firstText } = await environment();
    await selectMarkerOf(editor, li2);
    editor.getRootElement()!.dispatchEvent(pointer("pointerdown"));
    document.dispatchEvent(pointer("pointercancel"));

    await focusWithBrowserCaret(editor, firstText);

    expect(document.getSelection()?.rangeCount).toBe(0);
  });

  it("a secondary-button press, whose release the page may never see, is not a press", async () => {
    const { editor, li2, firstText } = await environment();
    await selectMarkerOf(editor, li2);
    editor.getRootElement()!.dispatchEvent(pointer("pointerdown", 2));

    await focusWithBrowserCaret(editor, firstText);

    expect(document.getSelection()?.rangeCount).toBe(0);
  });

  it("a press just outside the editor's root, which still places a caret inside, is a press", async () => {
    const { editor, li2, thirdText } = await environment();
    await selectMarkerOf(editor, li2);
    document.body.dispatchEvent(pointer("pointerdown"));

    await focusWithBrowserCaret(editor, thirdText);
    document.dispatchEvent(pointer("pointerup"));

    expect(document.getSelection()?.rangeCount).toBe(1);
  });

  it("the deferred pass leaves the browser's caret alone once the editor is read-only", async () => {
    const { editor, li2, thirdText } = await environment();
    await selectMarkerOf(editor, li2);
    await act(async () => {
      editor.dispatchCommand(FOCUS_COMMAND, new FocusEvent("focus"));
    });
    act(() => editor.setEditable(false));
    placeDomCaretAtStartOf(editor, thirdText);

    await flushTimers();

    expect(document.getSelection()?.rangeCount).toBe(1);
  });
});

describe("ParaMarkerSelectionPlugin — focus returning without a click", () => {
  it("removes the caret the browser draws, keeping the marker selected", async () => {
    const { editor, li2, firstText } = await environment();
    await selectMarkerOf(editor, li2);
    const range = document.createRange();
    range.setStart(editor.getElementByKey(firstText.getKey())!.firstChild!, 0);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);

    await act(async () => {
      editor.dispatchCommand(FOCUS_COMMAND, new FocusEvent("focus"));
    });

    expect(document.getSelection()?.rangeCount).toBe(0);
    expect(selectedMarkerOf(editor)).toBe("li2");
  });
});

describe("ParaMarkerSelectionPlugin — a selection whose marker goes away", () => {
  // A remote edit, say. (Removing only the glyph needs no repair: Lexical itself turns a node
  // selection of a removed decorator into a caret where it was.) The key that follows acts from the
  // repaired caret.
  it("collapses to the end of the previous paragraph when the whole paragraph is removed", async () => {
    const { editor, li2, firstText } = await environment();
    await selectMarkerOf(editor, li2);
    await sutUpdate(editor, () => li2.remove());

    await pressKey(editor, "a");

    editor.getEditorState().read(() => {
      $expectSelectionToBe(firstText, "first".length);
    });
  });

  it("lets the → that repairs it go on to the next paragraph-edge stop", async () => {
    const { editor, li2, q1 } = await environment();
    await selectMarkerOf(editor, li2);
    await sutUpdate(editor, () => li2.remove());

    // Repaired to the end of `\p`, from where → selects the next paragraph's marker.
    await pressKey(editor, "ArrowRight");

    expect(
      editor.getEditorState().read(() => $getSelectedParaMarkerPara($getSelection())?.getKey()),
    ).toBe(q1.getKey());
  });

  it("collapses to the next paragraph's text when a chapter number is all that precedes it", async () => {
    const { editor, p, secondText } = await deletionEnvironment("off", { afterChapter: true });
    await selectMarkerOf(editor, p);
    await sutUpdate(editor, () => p.remove());

    await pressKey(editor, "a");

    editor.getEditorState().read(() => {
      $expectSelectionToBe(secondText, 0);
    });
  });

  it("is repaired by an edit that collapses the selection first, as the EditorRef edits do", async () => {
    const { editor, li2, firstText } = await environment();
    await selectMarkerOf(editor, li2);
    await sutUpdate(editor, () => li2.remove());

    let isCollapsed = false;
    await sutUpdate(editor, () => {
      isCollapsed = $collapseParaMarkerSelection();
    });

    expect(isCollapsed).toBe(true);
    editor.getEditorState().read(() => {
      $expectSelectionToBe(firstText, "first".length);
    });
  });

  // With the paragraph and both its neighbours gone, the repair has nowhere to put a caret: the
  // edit that asked must be told there is no selection, not that the collapse succeeded.
  it("reports no collapse when the repair finds nowhere to put the caret", async () => {
    const { editor, p, li2, q1 } = await environment();
    await selectMarkerOf(editor, li2);
    await sutUpdate(editor, () => {
      // A paragraph unrelated to the selected one stays, so the document is not left empty.
      q1.insertAfter($createParaNode("p").append($createTextNode("unrelated")));
      p.remove();
      li2.remove();
      q1.remove();
    });

    let isCollapsed = true;
    await sutUpdate(editor, () => {
      isCollapsed = $collapseParaMarkerSelection();
    });

    expect(isCollapsed).toBe(false);
  });
});

describe("ParaMarkerSelectionPlugin — Backspace from the start of a line with no verse", () => {
  // `\q1 third` has no leading verse, so a caret at its text's start has the glyph before it.
  it.each(["off", "guarded"] as const)(
    "merges the line into the previous paragraph (%s), as removing its selected marker does",
    async (structureProtectionMode) => {
      const { editor, secondText, thirdText } = await deletionEnvironment(structureProtectionMode);
      updateSelection(editor, thirdText, 0);

      // Guarded arms first, from a caret, and merges on the second press.
      await pressKeyThroughDom(editor, "Backspace");
      if (structureProtectionMode === "guarded") await pressKeyThroughDom(editor, "Backspace");

      expect(paragraphsOf(editor)).toEqual([
        { marker: "p", glyphs: 1, text: "first" },
        { marker: "li2", glyphs: 1, text: "secondthird" },
      ]);
      editor.getEditorState().read(() => {
        $expectSelectionToBe(secondText, "second".length);
      });
    },
  );

  it("changes nothing where structure is protected", async () => {
    const { editor, thirdText } = await deletionEnvironment("protected");
    updateSelection(editor, thirdText, 0);
    const before = documentJson(editor);

    await pressKeyThroughDom(editor, "Backspace");

    expect(documentJson(editor)).toBe(before);
  });
});

describe("ParaMarkerSelectionPlugin — while read-only", () => {
  it("lets copy through, since nothing can be done with the marker there", async () => {
    const { editor, li2 } = await environment();
    await selectMarkerOf(editor, li2);
    act(() => editor.setEditable(false));
    // Claims the copy, so rich-text's clipboard write (which jsdom cannot run) never starts.
    const spy = vi.fn(() => true);
    const unregister = editor.registerCommand(COPY_COMMAND, spy, COMMAND_PRIORITY_LOW);

    await act(async () => {
      editor.dispatchCommand(
        COPY_COMMAND,
        new Event("copy", { cancelable: true }) as ClipboardEvent,
      );
    });
    unregister();

    expect(spy).toHaveBeenCalledTimes(1);
  });
});

/** A cancelable DROP event whose `target` is `domNode` — the drop-target judging DROP_COMMAND reads. */
function dropEventOn(domNode: Node): DragEvent {
  const event = new Event("drop", { cancelable: true }) as unknown as DragEvent;
  Object.defineProperty(event, "target", { value: domNode });
  // jsdom has no DataTransfer, which every real drop carries.
  Object.defineProperty(event, "dataTransfer", {
    value: { getData: () => "", types: [], files: [] },
  });
  return event;
}

describe("ParaMarkerSelectionPlugin — drop is refused only onto the selected marker", () => {
  it("refuses a drop targeting the selected glyph", async () => {
    const { editor, li2 } = await environment();
    await selectMarkerOf(editor, li2);
    const before = documentJson(editor);
    const glyphKey = editor.getEditorState().read(() => li2.getFirstChild()!.getKey());
    const glyphElement = editor.getElementByKey(glyphKey)!;
    const spy = vi.fn(() => false);
    const unregister = editor.registerCommand(DROP_COMMAND, spy, COMMAND_PRIORITY_LOW);
    const event = dropEventOn(glyphElement.firstChild ?? glyphElement);

    await act(async () => {
      editor.dispatchCommand(DROP_COMMAND, event);
    });
    unregister();

    expect(event.defaultPrevented).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    expect(documentJson(editor)).toBe(before);
  });

  it("does not claim a drop targeting another paragraph's text while a marker is selected", async () => {
    const { editor, li2, secondText } = await environment();
    await selectMarkerOf(editor, li2);
    const targetElement = editor.getElementByKey(secondText.getKey())!;
    const spy = vi.fn(() => false);
    const unregister = editor.registerCommand(DROP_COMMAND, spy, COMMAND_PRIORITY_LOW);
    const event = dropEventOn(targetElement.firstChild ?? targetElement);

    await act(async () => {
      editor.dispatchCommand(DROP_COMMAND, event);
    });
    unregister();

    expect(event.defaultPrevented).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe.each(["guarded", "protected"] as const)(
  "ParaMarkerSelectionPlugin alongside StructureKeyboardPlugin (%s)",
  (structureProtectionMode) => {
    it("lets a typed character through to the paragraph's text", async () => {
      const { editor, li2, secondText } = await deletionEnvironment(structureProtectionMode);
      await selectMarkerOf(editor, li2);

      const event = await pressKey(editor, "a");

      expect(event.defaultPrevented).toBe(false);
      editor.getEditorState().read(() => {
        $expectSelectionToBe(secondText, 0);
      });
    });
  },
);

// Power and Standard view build no gutter glyph: a paragraph's marker is inline, either as an
// editable `MarkerNode` or as a marker glyph without `gutterMarkerState`. Whether a glyph can be
// selected is decided by that state on the node, not by the view, so these tests build the same
// paragraph both ways and flip only the state.
describe.each([
  ["a gutter marker (paragraph-structure view)", true],
  ["an inline marker glyph (no gutter state)", false],
] as const)("ParaMarkerSelectionPlugin — %s", (_name, isGutter) => {
  async function glyphEnvironment({ withSelectionPlugin = true } = {}) {
    let glyph!: ImmutableTypedTextNode;
    let first!: TextNode;
    let second!: TextNode;
    const { editor } = await baseTestEnvironment(
      () => {
        glyph = $setState(
          $createImmutableTypedTextNode("marker", `\\li2${NBSP}`),
          gutterMarkerState,
          isGutter,
        );
        first = $createTextNode("first");
        second = $createTextNode("second");
        $getRoot().append(
          $createParaNode("p").append(first),
          $createParaNode("li2").append(glyph, second),
        );
      },
      <>
        <ParaMarkerPrefixCursorGuardPlugin />
        {withSelectionPlugin && <ParaMarkerSelectionPlugin />}
      </>,
    );
    return { editor, glyph, first, second };
  }

  it(isGutter ? "is selected by a click" : "is not selected by a click", async () => {
    const { editor, glyph } = await glyphEnvironment();

    await act(async () => {
      editor
        .getElementByKey(glyph.getKey())
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(selectedMarkerOf(editor)).toBe(isGutter ? "li2" : undefined);
    expect(highlightedElements(editor)).toHaveLength(isGutter ? 1 : 0);
  });

  /** Presses `key` with the glyph node-selected, reporting what came of it. */
  async function pressOnNodeSelectedGlyph(key: string, withSelectionPlugin = true) {
    const { editor, glyph } = await glyphEnvironment({ withSelectionPlugin });
    await sutUpdate(editor, () => {
      const selection = $createNodeSelection();
      selection.add(glyph.getKey());
      $setSelection(selection);
    });
    const event = await pressKey(editor, key);
    return { isPrevented: event.defaultPrevented, document: documentJson(editor) };
  }

  const keys = ["Backspace", "Delete", "ArrowLeft", "ArrowUp", "Enter", "a"];

  if (isGutter) {
    it.each(keys)("claims %s while selected", async (key) => {
      const { isPrevented } = await pressOnNodeSelectedGlyph(key);

      // Typing is redirected to the paragraph's text but never claimed. Enter, with no marker menu,
      // is claimed by rich-text's split at the content start rather than by this plugin.
      expect(isPrevented).toBe(key !== "a");
    });
  } else {
    it.each(keys)(
      "leaves %s exactly as it is without the plugin, even when the glyph is node-selected",
      async (key) => {
        const withPlugin = await pressOnNodeSelectedGlyph(key);
        const withoutPlugin = await pressOnNodeSelectedGlyph(key, false);

        expect(withPlugin).toEqual(withoutPlugin);
      },
    );
  }
});
