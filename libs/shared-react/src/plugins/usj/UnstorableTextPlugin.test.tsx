// Should only be used on nodes that are initialized in the test environment.
/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { BrowserDragPlugin } from "./BrowserDragPlugin";
import { HIDDEN_VIEW_CLIPBOARD_NAMESPACE, MARKER_VIEW_CLIPBOARD_NAMESPACE } from "./nodeCopy.utils";
import { baseTestEnvironment, updateSelection } from "./react-test.utils";
import { StructureKeyboardPlugin } from "./StructureKeyboardPlugin";
import { StructureProtectionMode } from "./structure-protection.model";
import { UnstorableTextRemovedHandler } from "./unstorable-text.model";
import { $filterUnstorablePastedNodes, UnstorableTextPlugin } from "./UnstorableTextPlugin";
import { act } from "@testing-library/react";
import {
  $createTextNode,
  $getRoot,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  CUT_COMMAND,
  DELETE_CHARACTER_COMMAND,
  DROP_COMMAND,
  KEY_DOWN_COMMAND,
  LexicalEditor,
  LexicalNode,
  PASTE_COMMAND,
  RangeSelection,
  REMOVE_TEXT_COMMAND,
  TextNode,
} from "lexical";
import { useEffect, useState } from "react";
import {
  $createImmutableChapterNode,
  $createMilestoneNode,
  $createParaNode,
  $isImmutableUnmatchedNode,
} from "shared";

interface Flavors {
  [type: string]: string | undefined;
}

/** A stand-in for a clipboard's or drop's data: jsdom has no `DataTransfer`. */
function transfer(flavors: Flavors): DataTransfer {
  return {
    types: Object.keys(flavors),
    files: [],
    getData: (type: string) => flavors[type] ?? "",
  } as unknown as DataTransfer;
}

function pasteEvent(flavors: Flavors): ClipboardEvent {
  return { clipboardData: transfer(flavors), preventDefault: vi.fn() } as unknown as ClipboardEvent;
}

/** What Lexical's `beforeinput` handler dispatches for a drop that is not files. */
function dropInputEvent(flavors: Flavors): InputEvent {
  return {
    inputType: "insertFromDrop",
    dataTransfer: transfer(flavors),
    preventDefault: vi.fn(),
  } as unknown as InputEvent;
}

function dropEvent(flavors: Flavors): DragEvent {
  return { dataTransfer: transfer(flavors), preventDefault: vi.fn() } as unknown as DragEvent;
}

/** A node copy as a hidden-marker view writes it to the clipboard; another `namespace` for another
 * editor's (the test editor's own, `"TestEditor"`, stands for Standard view's). */
function lexicalFlavor(nodes: unknown[], namespace = HIDDEN_VIEW_CLIPBOARD_NAMESPACE): string {
  return JSON.stringify({ namespace, nodes });
}

function serializedText(text: string) {
  return { type: "text", version: 1, text, detail: 0, format: 0, mode: "normal", style: "" };
}

function spyLogger() {
  return { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
}

/** Each top-level block's text. */
function readParas(editor: LexicalEditor): string[] {
  return editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((block) => block.getTextContent()),
  );
}

async function dispatch(editor: LexicalEditor, $dispatch: () => boolean): Promise<boolean> {
  let isClaimed = false;
  await act(async () => {
    editor.update(() => {
      isClaimed = $dispatch();
    });
  });
  return isClaimed;
}

/**
 * One paragraph holding `text`, the caret (or a selection) in it, and `UnstorableTextPlugin`
 * mounted. `withStructureKeyboard` also mounts `StructureKeyboardPlugin` the way a hidden-marker
 * view does, its html sanitizer filtered by `$filterUnstorablePastedNodes`; pass `"unfiltered"` to
 * leave its filter out.
 */
async function environment(
  text: string,
  {
    anchor = text.length,
    focus = anchor,
    structureProtectionMode = "off",
    withStructureKeyboard,
    removesMarkerTokens = true,
  }: {
    anchor?: number;
    focus?: number;
    structureProtectionMode?: StructureProtectionMode;
    withStructureKeyboard?: "filtered" | "unfiltered";
    removesMarkerTokens?: boolean;
  } = {},
) {
  const onRemoved = vi.fn<UnstorableTextRemovedHandler>();
  const logger = spyLogger();
  const $filterPastedNodes = (
    nodes: LexicalNode[],
    selection: RangeSelection,
    source: "paste" | "drop",
  ) => {
    $filterUnstorablePastedNodes(nodes, selection, source, onRemoved, logger);
  };
  let textNode: TextNode;
  const { editor } = await baseTestEnvironment(
    () => {
      textNode = $createTextNode(text);
      $getRoot().append($createParaNode("p").append(textNode));
    },
    <>
      <BrowserDragPlugin />
      {withStructureKeyboard && (
        <StructureKeyboardPlugin
          structureProtectionMode={structureProtectionMode}
          $filterPastedNodes={withStructureKeyboard === "filtered" ? $filterPastedNodes : undefined}
          nodeCopyNamespace={HIDDEN_VIEW_CLIPBOARD_NAMESPACE}
          removesMarkerTokens={removesMarkerTokens}
          logger={logger}
        />
      )}
      <UnstorableTextPlugin
        structureProtectionMode={structureProtectionMode}
        onRemoved={onRemoved}
        logger={logger}
      />
    </>,
  );
  updateSelection(editor, textNode!, anchor, textNode!, focus);
  return { editor, onRemoved, logger };
}

describe("UnstorableTextPlugin — paste", () => {
  it("pastes plain text with a lone slash as it is, telling no one", async () => {
    const { editor, onRemoved } = await environment("x ");

    await dispatch(editor, () =>
      editor.dispatchCommand(PASTE_COMMAND, pasteEvent({ "text/plain": "and/or" })),
    );

    expect(readParas(editor)).toEqual(["x and/or"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("pastes plain text without its `//`, and says so once", async () => {
    const { editor, onRemoved, logger } = await environment("see ");
    const event = pasteEvent({ "text/plain": "https://example.org" });

    const isClaimed = await dispatch(editor, () => editor.dispatchCommand(PASTE_COMMAND, event));

    expect(isClaimed).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(readParas(editor)).toEqual(["see https:example.org"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["//"] });
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it("leaves a paste into an input inside a decorator node to that input", async () => {
    const onRemoved = vi.fn<UnstorableTextRemovedHandler>();
    let textNode: TextNode;
    let milestone: LexicalNode;
    const { editor } = await baseTestEnvironment(
      () => {
        textNode = $createTextNode("see ");
        milestone = $createMilestoneNode("ts");
        $getRoot().append($createParaNode("p").append(textNode, milestone));
      },
      <UnstorableTextPlugin onRemoved={onRemoved} />,
    );
    updateSelection(editor, textNode!, 4);
    // An input a decorator renders, holding the focus as it does while the user types in it.
    const input = document.createElement("input");
    editor.getElementByKey(milestone!.getKey())!.append(input);
    input.focus();
    const event = Object.assign(pasteEvent({ "text/plain": "https://example.org" }), {
      target: input,
    });

    const isClaimed = await dispatch(editor, () => editor.dispatchCommand(PASTE_COMMAND, event));

    expect(isClaimed).toBe(false);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(readParas(editor)).toEqual(["see "]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("drops a pasted slash that would touch the document's slash", async () => {
    const { editor, onRemoved } = await environment("a/");

    await dispatch(editor, () =>
      editor.dispatchCommand(PASTE_COMMAND, pasteEvent({ "text/plain": "/b" })),
    );

    expect(readParas(editor)).toEqual(["a/b"]);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["//"] });
  });

  it("pastes html without its `\\`", async () => {
    const { editor, onRemoved } = await environment("x");

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({ "text/html": "<p>a \\v 9 b</p>", "text/plain": "a \\v 9 b" }),
      ),
    );

    expect(readParas(editor).join("|")).toContain("xa v 9 b");
    expect(readParas(editor).join("")).not.toContain("\\");
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["\\"] });
  });

  it("pastes a node copy without its `\\`, keeping an unmatched marker's glyph", async () => {
    const { editor, onRemoved } = await environment("x");

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({
          "application/x-lexical-editor": lexicalFlavor([
            serializedText("a\\b "),
            { type: "unmatched", version: 2, marker: "*" },
          ]),
          "text/plain": "a\\b \\*",
        }),
      ),
    );

    expect(readParas(editor)).toEqual(["xab \\*"]);
    const hasUnmatched = editor
      .getEditorState()
      .read(() => $getRoot().getAllTextNodes().some($isImmutableUnmatchedNode));
    expect(hasUnmatched).toBe(true);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["\\"] });
  });

  it("pastes a node copy tagged with the editor's own namespace by its html, not its nodes", async () => {
    const { editor, onRemoved } = await environment("x");
    const event = pasteEvent({
      "application/x-lexical-editor": lexicalFlavor(
        [{ type: "unmatched", version: 2, marker: "*" }],
        "TestEditor",
      ),
      "text/html": "<span>ab</span>",
      "text/plain": "ab",
    });

    const isClaimed = await dispatch(editor, () => editor.dispatchCommand(PASTE_COMMAND, event));

    expect(isClaimed).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(readParas(editor)).toEqual(["xab"]);
    const hasUnmatched = editor
      .getEditorState()
      .read(() => $getRoot().getAllTextNodes().some($isImmutableUnmatchedNode));
    expect(hasUnmatched).toBe(false);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  describe.each(["off", "protected"] as StructureProtectionMode[])(
    "a marker-showing view's copy goes in without its marker tokens (%s)",
    (structureProtectionMode) => {
      const markerViewCopy = (html: string, plain: string) => ({
        "application/x-lexical-editor": lexicalFlavor([], MARKER_VIEW_CLIPBOARD_NAMESPACE),
        "text/html": html,
        "text/plain": plain,
      });
      const options = { structureProtectionMode, withStructureKeyboard: "filtered" } as const;

      it("from its html", async () => {
        const { editor, onRemoved } = await environment("x", options);
        const event = pasteEvent(markerViewCopy("<span>1 \\ft TR\\ft*</span>", "1 \\ft TR\\ft*"));

        await dispatch(editor, () => editor.dispatchCommand(PASTE_COMMAND, event));

        expect(readParas(editor)).toEqual(["x1 TR"]);
        expect(onRemoved).not.toHaveBeenCalled();
      });

      it("from its plain text, when it has no html", async () => {
        const { editor, onRemoved } = await environment("x", options);
        const event = pasteEvent(markerViewCopy("", "1 \\ft TR\\ft*"));

        await dispatch(editor, () => editor.dispatchCommand(PASTE_COMMAND, event));

        expect(readParas(editor)).toEqual(["x1 TR"]);
        expect(onRemoved).not.toHaveBeenCalled();
      });

      it("from a drop", async () => {
        const { editor, onRemoved } = await environment("x", options);
        const flavors = markerViewCopy("<span>1 \\ft TR\\ft*</span>", "1 \\ft TR\\ft*");

        if (structureProtectionMode === "protected") await dropAt(editor, 1, flavors);
        else
          await dispatch(editor, () =>
            editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, dropInputEvent(flavors)),
          );

        expect(readParas(editor)).toEqual(["x1 TR"]);
        expect(onRemoved).not.toHaveBeenCalled();
      });

      it("and changes nothing when it holds nothing else", async () => {
        const { editor, onRemoved } = await environment("abc", { ...options, anchor: 1, focus: 2 });
        const event = pasteEvent(markerViewCopy("<span>\\ft </span>", "\\ft "));

        const isClaimed = await dispatch(editor, () =>
          editor.dispatchCommand(PASTE_COMMAND, event),
        );

        expect(isClaimed).toBe(true);
        expect(event.preventDefault).toHaveBeenCalled();
        expect(readParas(editor)).toEqual(["abc"]);
        expect(onRemoved).not.toHaveBeenCalled();
      });
    },
  );

  it("leaves another editor's node copy to the `\\` filter", async () => {
    const { editor, onRemoved } = await environment("x");
    const event = pasteEvent({
      "application/x-lexical-editor": lexicalFlavor([], "TestEditor"),
      "text/plain": "\\v 9 y",
    });

    await dispatch(editor, () => editor.dispatchCommand(PASTE_COMMAND, event));

    expect(readParas(editor)).toEqual(["xv 9 y"]);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["\\"] });
  });

  it("protected structure leaves a marker-showing view's html alone unless asked to remove its tokens", async () => {
    const { editor } = await environment("x", {
      structureProtectionMode: "protected",
      withStructureKeyboard: "unfiltered",
      removesMarkerTokens: false,
    });
    const event = pasteEvent({
      "application/x-lexical-editor": lexicalFlavor([], MARKER_VIEW_CLIPBOARD_NAMESPACE),
      "text/html": "<span>\\ft y</span>",
      "text/plain": "\\ft y",
    });

    await dispatch(editor, () => editor.dispatchCommand(PASTE_COMMAND, event));

    // The marker's name stays. Its `\\` goes all the same: the sanitizer inserts through
    // `SELECTION_INSERT_CLIPBOARD_NODES_COMMAND`, which this plugin filters.
    expect(readParas(editor)).toEqual(["xft y"]);
  });

  describe.each(["off", "protected"] as StructureProtectionMode[])(
    "a node copy that makes no nodes goes in by its html or plain text (%s)",
    (structureProtectionMode) => {
      it.each([
        ["an unregistered type", [serializedText("a"), { type: "no-such-node", version: 1 }]],
        ["a null entry", [serializedText("a"), null]],
        ["no nodes", []],
      ])("%s", async (_name, nodes) => {
        const { editor, logger } = await environment("x", {
          structureProtectionMode,
          withStructureKeyboard: "filtered",
        });
        const event = pasteEvent({
          "application/x-lexical-editor": lexicalFlavor(nodes),
          "text/html": "<span>html</span>",
          "text/plain": "plain",
        });

        const isClaimed = await dispatch(editor, () =>
          editor.dispatchCommand(PASTE_COMMAND, event),
        );

        expect(isClaimed).toBe(true);
        expect(event.preventDefault).toHaveBeenCalled();
        expect(readParas(editor)).toEqual(["xhtml"]);
        if (nodes.length > 0) expect(logger.warn).toHaveBeenCalled();
      });

      it("with plain text alone", async () => {
        const { editor } = await environment("x", {
          structureProtectionMode,
          withStructureKeyboard: "filtered",
        });

        await dispatch(editor, () =>
          editor.dispatchCommand(
            PASTE_COMMAND,
            pasteEvent({
              "application/x-lexical-editor": lexicalFlavor([{ type: "no-such-node", version: 1 }]),
              "text/plain": "plain",
            }),
          ),
        );

        expect(readParas(editor)).toEqual(["xplain"]);
      });
    },
  );

  describe("a node copy holding only a chapter line", () => {
    // Lexical scrolls a paste's selection into view, measuring a DOM range jsdom cannot measure.
    const originalRangeRect = Range.prototype.getBoundingClientRect;
    beforeAll(() => {
      Range.prototype.getBoundingClientRect = () => new DOMRect();
    });
    afterAll(() => {
      Range.prototype.getBoundingClientRect = originalRangeRect;
    });

    // Every flavor of a copy holds the same text, so its html or plain text would put in only the
    // chapter number: the document has its own chapter line.
    it.each<StructureProtectionMode>(["off", "guarded", "protected"])(
      "changes nothing over a selection, not falling back to its html or plain text (%s)",
      async (structureProtectionMode) => {
        const { editor, onRemoved } = await environment("keep this", {
          anchor: 0,
          focus: 4,
          structureProtectionMode,
          withStructureKeyboard: "filtered",
        });
        let chapterLine: unknown;
        editor.update(
          () => {
            chapterLine = $createImmutableChapterNode("2").exportJSON();
          },
          { discrete: true },
        );
        const event = pasteEvent({
          "application/x-lexical-editor": lexicalFlavor([chapterLine]),
          "text/html": "<span>2</span>",
          "text/plain": "2",
        });

        const isClaimed = await dispatch(editor, () =>
          editor.dispatchCommand(PASTE_COMMAND, event),
        );

        expect(isClaimed).toBe(true);
        expect(event.preventDefault).toHaveBeenCalled();
        expect(readParas(editor)).toEqual(["keep this"]);
        expect(onRemoved).not.toHaveBeenCalled();
      },
    );
  });

  it("pastes a node copy from another editor's namespace as its plain text, filtered", async () => {
    const { editor, onRemoved } = await environment("x");

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({
          "application/x-lexical-editor": lexicalFlavor([serializedText("a\\b")], "Other"),
          "text/plain": "a\\b",
        }),
      ),
    );

    expect(readParas(editor)).toEqual(["xab"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["plain text", { "text/plain": "\\\\" }],
    ["html", { "text/html": "<span>\\\\//</span>", "text/plain": "\\\\//" }],
  ])(
    "changes nothing for a paste of nothing but unstorable %s over a selection",
    async (_, flavors) => {
      const { editor, onRemoved } = await environment("keep this", { anchor: 0, focus: 4 });

      let isClaimed = false;
      await act(async () => {
        isClaimed = editor.dispatchCommand(PASTE_COMMAND, pasteEvent(flavors));
      });

      expect(isClaimed).toBe(true);
      expect(readParas(editor)).toEqual(["keep this"]);
      expect(onRemoved).toHaveBeenCalledTimes(1);
    },
  );

  it.each<StructureProtectionMode>(["off", "guarded"])(
    "makes each line of a plain-text paste a paragraph when structure is %s",
    async (structureProtectionMode) => {
      const { editor, onRemoved } = await environment("ab", {
        anchor: 1,
        structureProtectionMode,
        withStructureKeyboard: "filtered",
      });

      await dispatch(editor, () =>
        editor.dispatchCommand(PASTE_COMMAND, pasteEvent({ "text/plain": "line one\nline two" })),
      );

      expect(readParas(editor)).toEqual(["aline one", "line twob"]);
      expect(onRemoved).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["a blank line", "a\n\nb", "[a b]"],
    ["Windows line breaks and a trailing one", "line one\r\nline two\n", "[line one line two ]"],
    ["a leading one beside a space", "\n line", "[ line]"],
    ["a tab alongside a line break", "a\tb\nc", "[a b c]"],
  ])(
    "joins the lines of a plain-text paste with one space when structure is protected: %s",
    async (_, text, expected) => {
      const { editor, onRemoved } = await environment("[]", {
        anchor: 1,
        structureProtectionMode: "protected",
        withStructureKeyboard: "filtered",
      });

      await dispatch(editor, () =>
        editor.dispatchCommand(PASTE_COMMAND, pasteEvent({ "text/plain": text })),
      );

      expect(readParas(editor)).toEqual([expected]);
      expect(onRemoved).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["a bold run of nothing but `\\`", "<p>a<b>\\\\</b></p>", "a\\\\", "xa"],
    ["a second paragraph of nothing but `//`", "<p>y</p><p>//</p>", "y\n//", "xy "],
  ])(
    "leaves out text the filter empties from a protected html paste: %s",
    async (_, html, plain, expected) => {
      const { editor, onRemoved } = await environment("x", {
        structureProtectionMode: "protected",
        withStructureKeyboard: "filtered",
      });

      await dispatch(editor, () =>
        editor.dispatchCommand(
          PASTE_COMMAND,
          pasteEvent({ "text/html": html, "text/plain": plain }),
        ),
      );

      expect(readParas(editor)).toEqual([expected]);
      expect(onRemoved).toHaveBeenCalledTimes(1);
    },
  );

  it("changes nothing for a protected html paste of a character span holding only `\\` over a selection", async () => {
    const { editor, onRemoved } = await environment("keep this", {
      anchor: 0,
      focus: 4,
      structureProtectionMode: "protected",
      withStructureKeyboard: "filtered",
    });

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({
          "text/html": '<p><span data-marker="w" class="char">\\\\</span></p>',
          "text/plain": "\\\\",
        }),
      ),
    );

    expect(readParas(editor)).toEqual(["keep this"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  it("filters a protected html paste the sanitizer inserts, through its filter", async () => {
    const { editor, onRemoved } = await environment("x", {
      structureProtectionMode: "protected",
      withStructureKeyboard: "filtered",
    });

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({ "text/html": "<p>a \\v 9 b</p>", "text/plain": "a \\v 9 b" }),
      ),
    );

    expect(readParas(editor)).toEqual(["xa v 9 b"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["\\"] });
  });

  it("pastes a protected node copy from it rather than its html, through the filter", async () => {
    const { editor, onRemoved } = await environment("x", {
      structureProtectionMode: "protected",
      withStructureKeyboard: "filtered",
    });

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({
          "application/x-lexical-editor": lexicalFlavor([
            serializedText("a\\b "),
            { type: "unmatched", version: 2, marker: "*" },
          ]),
          "text/html": "<p>html</p>",
          "text/plain": "a\\b \\*",
        }),
      ),
    );

    expect(readParas(editor)).toEqual(["xab \\*"]);
    const hasUnmatched = editor
      .getEditorState()
      .read(() => $getRoot().getAllTextNodes().some($isImmutableUnmatchedNode));
    expect(hasUnmatched).toBe(true);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["\\"] });
  });

  it("filters a protected html paste the sanitizer inserts when it has no filter of its own", async () => {
    // The sanitizer inserts through `SELECTION_INSERT_CLIPBOARD_NODES_COMMAND`, which this plugin
    // filters.
    const { editor, onRemoved } = await environment("x", {
      structureProtectionMode: "protected",
      withStructureKeyboard: "unfiltered",
    });

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({ "text/html": "<p>a \\v 9 b</p>", "text/plain": "a \\v 9 b" }),
      ),
    );

    expect(readParas(editor)).toEqual(["xa v 9 b"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["\\"] });
  });

  it("changes nothing for a protected html paste of nothing but unstorable text over a selection", async () => {
    const { editor, onRemoved } = await environment("keep this", {
      anchor: 0,
      focus: 4,
      structureProtectionMode: "protected",
      withStructureKeyboard: "filtered",
    });

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({ "text/html": "<span>\\\\</span>", "text/plain": "\\\\" }),
      ),
    );

    expect(readParas(editor)).toEqual(["keep this"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });
});

describe("UnstorableTextPlugin — drop", () => {
  it("drops plain text without its `\\`, and says it was a drop", async () => {
    const { editor, onRemoved } = await environment("x");
    const event = dropInputEvent({ "text/plain": "a\\b" });

    const isClaimed = await dispatch(editor, () =>
      editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, event),
    );

    expect(isClaimed).toBe(true);
    expect(readParas(editor)).toEqual(["xab"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "drop", removed: ["\\"] });
  });

  it("drops html without its `\\`, says it was a drop, and then a paste is a paste again", async () => {
    const { editor, onRemoved } = await environment("x");

    await dispatch(editor, () =>
      editor.dispatchCommand(
        CONTROLLED_TEXT_INSERTION_COMMAND,
        dropInputEvent({ "text/html": "<span>a\\b</span>", "text/plain": "a\\b" }),
      ),
    );
    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({ "text/html": "<span>c\\d</span>", "text/plain": "c\\d" }),
      ),
    );

    expect(readParas(editor)).toEqual(["xabcd"]);
    expect(onRemoved.mock.calls).toEqual([
      [{ source: "drop", removed: ["\\"] }],
      [{ source: "paste", removed: ["\\"] }],
    ]);
  });

  it("joins the lines of a plain-text drop with a space when structure is protected", async () => {
    const { editor } = await environment("ab", {
      anchor: 1,
      structureProtectionMode: "protected",
      withStructureKeyboard: "filtered",
    });

    await dispatch(editor, () =>
      editor.dispatchCommand(
        CONTROLLED_TEXT_INSERTION_COMMAND,
        dropInputEvent({ "text/plain": "one\ntwo" }),
      ),
    );

    expect(readParas(editor)).toEqual(["aone twob"]);
  });

  it("filters a protected html drop the sanitizer inserts, and says it was a drop", async () => {
    const { editor, onRemoved } = await environment("x", {
      structureProtectionMode: "protected",
      withStructureKeyboard: "filtered",
    });

    await dropAt(editor, 1, { "text/html": "<span>a\\b</span>", "text/plain": "a\\b" });

    expect(readParas(editor)).toEqual(["xab"]);
    expect(onRemoved).toHaveBeenCalledWith({ source: "drop", removed: ["\\"] });
  });
});

/**
 * A drag's `dragstart` at `source`, carrying no data, as jsdom's drag events do; `isRefused` for one
 * a handler cancelled, which starts no drag.
 */
function dispatchDragStart(source: EventTarget, isRefused = false): void {
  const event = new DragEvent("dragstart", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: transfer({}) });
  if (isRefused) event.preventDefault();
  source.dispatchEvent(event);
}

/**
 * A drop of `flavors` at `offset` in the editor's one text node: jsdom has no `caretRangeFromPoint`,
 * so it answers with that place while the drop is dispatched. `withCopyKey` holds the key a
 * copy-drop is made with (Ctrl; Option on macOS).
 */
async function dropAt(
  editor: LexicalEditor,
  offset: number,
  flavors: Flavors,
  { withCopyKey = false } = {},
): Promise<{ event: DragEvent; isClaimed: boolean }> {
  const key = editor.getEditorState().read(() => $getRoot().getAllTextNodes()[0].getKey());
  const domText = editor.getElementByKey(key)!.firstChild!;
  const range = document.createRange();
  range.setStart(domText, offset);
  const event = dropEvent(flavors);
  Object.assign(event, { clientX: 1, clientY: 1, ctrlKey: withCopyKey, altKey: withCopyKey });
  Object.defineProperty(document, "caretRangeFromPoint", {
    configurable: true,
    value: () => range,
  });
  try {
    const isClaimed = await dispatch(editor, () => editor.dispatchCommand(DROP_COMMAND, event));
    return { event, isClaimed };
  } finally {
    Reflect.deleteProperty(document, "caretRangeFromPoint");
  }
}

describe("UnstorableTextPlugin — drag-move", () => {
  const SLASH = { "text/html": "<span>/</span>", "text/plain": "/" };

  it("refuses a move whose `/` would land against a `/`, before anything is removed, and says so once", async () => {
    // The `/` after `a` selected, as a drag of it leaves it.
    const { editor, onRemoved, logger } = await environment("a/b c/ d", { anchor: 1, focus: 2 });
    dispatchDragStart(editor.getRootElement()!);

    const { event, isClaimed } = await dropAt(editor, 6, SLASH);

    expect(isClaimed).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(readParas(editor)).toEqual(["a/b c/ d"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "move", removed: ["//"] });
    expect(logger.info).toHaveBeenCalledWith(
      "UnstorableTextPlugin: refused a drag-move whose drop would remove //.",
    );
  });

  it("refuses a move of plain text the same way", async () => {
    const { editor, onRemoved } = await environment("x/ a /b", { anchor: 0, focus: 2 });
    dispatchDragStart(editor.getRootElement()!);

    const { isClaimed } = await dropAt(editor, 5, { "text/plain": "x/" });

    expect(isClaimed).toBe(true);
    expect(onRemoved).toHaveBeenCalledWith({ source: "move", removed: ["//"] });
  });

  it("makes a move within the editor that keeps all of itself, at the drop point, telling no one", async () => {
    const { editor, onRemoved } = await environment("a/b c d", { anchor: 1, focus: 2 });
    dispatchDragStart(editor.getRootElement()!);

    const { event, isClaimed } = await dropAt(editor, 5, SLASH);

    expect(isClaimed).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(readParas(editor)).toEqual(["ab c/ d"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("makes a move to a drop point before the dragged text", async () => {
    const { editor, onRemoved } = await environment("a b/c d", { anchor: 3, focus: 5 });
    dispatchDragStart(editor.getRootElement()!);

    await dropAt(editor, 1, { "text/plain": "/c" });

    expect(readParas(editor)).toEqual(["a/c b d"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("leaves the text where it was, and inserts it at the drop point too, when its removal is refused", async () => {
    // Removing `b` would join `a/` and `/c`.
    const { editor, onRemoved } = await environment("a/b/c d", { anchor: 2, focus: 3 });
    dispatchDragStart(editor.getRootElement()!);

    await dropAt(editor, 6, { "text/plain": "b" });

    expect(readParas(editor)).toEqual(["a/b/c bd"]);
    expect(onRemoved).toHaveBeenCalledWith({ source: "deletion", removed: ["//"] });
  });

  it.each([
    ["at its end", 2],
    ["at its start", 1],
  ])(
    "changes nothing for a drop of what was dragged %s, where it would go back as it was",
    async (_where, offset) => {
      const { editor, onRemoved } = await environment("a/b", { anchor: 1, focus: 2 });
      dispatchDragStart(editor.getRootElement()!);

      const { event } = await dropAt(editor, offset, SLASH);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(readParas(editor)).toEqual(["a/b"]);
      expect(onRemoved).not.toHaveBeenCalled();
    },
  );

  it("leaves a copy-drop, which removes nothing, to the drop's filter", async () => {
    const { editor, onRemoved } = await environment("a/b c/ d", { anchor: 1, focus: 2 });
    dispatchDragStart(editor.getRootElement()!);

    const { event } = await dropAt(editor, 6, SLASH, { withCopyKey: true });

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("leaves a drop with no drag started in the document, from another program, to the drop's filter", async () => {
    const { editor, onRemoved } = await environment("a c/ d", { anchor: 0 });

    const { event } = await dropAt(editor, 4, SLASH);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("leaves a drop after a drag that was refused at its start, which started no drag", async () => {
    const { editor, onRemoved } = await environment("a/b c/ d", { anchor: 1, focus: 2 });
    dispatchDragStart(editor.getRootElement()!, true);

    const { event } = await dropAt(editor, 6, SLASH);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it.each(["dragend", "drop"])(
    "forgets a drag once a %s ends it, so a later drop from another program is not a move",
    async (ending) => {
      const { editor, onRemoved } = await environment("a/b c/ d", { anchor: 1, focus: 2 });
      dispatchDragStart(editor.getRootElement()!);
      document.dispatchEvent(new Event(ending, { bubbles: true }));

      const { event } = await dropAt(editor, 6, SLASH);

      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(onRemoved).not.toHaveBeenCalled();
    },
  );

  it("refuses a move from editable content outside the editor, judged where it lands", async () => {
    const { editor, onRemoved } = await environment("a c/ d", { anchor: 0 });
    const other = document.createElement("div");
    // jsdom does not compute `isContentEditable`.
    Object.defineProperty(other, "isContentEditable", { value: true });
    document.body.append(other);
    try {
      dispatchDragStart(other);

      const { isClaimed } = await dropAt(editor, 4, SLASH);

      expect(isClaimed).toBe(true);
      expect(onRemoved).toHaveBeenCalledWith({ source: "move", removed: ["//"] });
    } finally {
      other.remove();
    }
  });

  it("leaves a drag from content no one can edit, which the browser copies, to the drop's filter", async () => {
    const { editor, onRemoved } = await environment("a c/ d", { anchor: 0 });
    const other = document.createElement("div");
    document.body.append(other);
    try {
      dispatchDragStart(other);

      const { event } = await dropAt(editor, 4, SLASH);

      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(onRemoved).not.toHaveBeenCalled();
    } finally {
      other.remove();
    }
  });
});

describe("UnstorableTextPlugin — typing", () => {
  it("refuses a typed `\\`, says it was typing, and logs it", async () => {
    const { editor, onRemoved, logger } = await environment("x");

    const isClaimed = await dispatch(editor, () =>
      editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, "\\"),
    );

    expect(isClaimed).toBe(true);
    expect(readParas(editor)).toEqual(["x"]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "typing", removed: ["\\"] });
    expect(logger.info).toHaveBeenCalledWith("UnstorableTextPlugin: removed \\ from typed text.");
  });

  it("refuses the `keydown` of a `/` beside a `/`", async () => {
    const { editor, onRemoved } = await environment("a/b", { anchor: 2 });
    const event = new KeyboardEvent("keydown", { key: "/", cancelable: true });

    await dispatch(editor, () => editor.dispatchCommand(KEY_DOWN_COMMAND, event));

    expect(event.defaultPrevented).toBe(true);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "typing", removed: ["//"] });
  });

  it("lets the `keydown` of a lone `/` through", async () => {
    const { editor, onRemoved } = await environment("a/b", { anchor: 0 });
    const event = new KeyboardEvent("keydown", { key: "/", cancelable: true });

    await dispatch(editor, () => editor.dispatchCommand(KEY_DOWN_COMMAND, event));

    expect(event.defaultPrevented).toBe(false);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("leaves typed text with nothing to remove to Lexical", async () => {
    const { editor, onRemoved } = await environment("x");

    await dispatch(editor, () => editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, "a/b"));

    expect(readParas(editor)).toEqual(["xa/b"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });
});

/**
 * One paragraph holding `text`, the caret (or a selection) in it, and `UnstorableTextPlugin`
 * mounted with `isEnabled` held in state, so `setEnabled` switches it as a view switch does.
 */
async function switchableEnvironment(
  text: string,
  {
    anchor = text.length,
    focus = anchor,
    isEnabled = false,
  }: { anchor?: number; focus?: number; isEnabled?: boolean } = {},
) {
  const onRemoved = vi.fn<UnstorableTextRemovedHandler>();
  const switches: { set?: (isEnabled: boolean) => void } = {};
  function SwitchablePlugin() {
    const [isEnabledNow, setIsEnabled] = useState(isEnabled);
    useEffect(() => {
      switches.set = setIsEnabled;
    }, []);
    return (
      <>
        <BrowserDragPlugin />
        <UnstorableTextPlugin isEnabled={isEnabledNow} onRemoved={onRemoved} />
      </>
    );
  }
  let textNode: TextNode;
  const { editor } = await baseTestEnvironment(
    () => {
      textNode = $createTextNode(text);
      $getRoot().append($createParaNode("p").append(textNode));
    },
    <SwitchablePlugin />,
  );
  updateSelection(editor, textNode!, anchor, textNode!, focus);
  const setEnabled = async (isEnabledNext: boolean) => {
    await act(async () => switches.set?.(isEnabledNext));
  };
  return { editor, onRemoved, setEnabled };
}

function keydown(key: string): KeyboardEvent {
  return new KeyboardEvent("keydown", { key, cancelable: true });
}

/** Dispatches a `beforeinput` on the editor's root, as the browser does before it inputs. */
async function beforeInput(editor: LexicalEditor, init: InputEventInit): Promise<InputEvent> {
  const event = new InputEvent("beforeinput", { ...init, bubbles: true, cancelable: true });
  await act(async () => {
    editor.getRootElement()!.dispatchEvent(event);
  });
  return event;
}

/** A clipboard event over an in-memory store, as Lexical's cut writes to it. */
function cutEvent(): ClipboardEvent {
  const store = new Map<string, string>();
  const event = new ClipboardEvent("cut", { cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      types: [],
      files: [],
      getData: (type: string) => store.get(type) ?? "",
      setData: (type: string, data: string) => store.set(type, data),
      clearData: () => store.clear(),
    },
  });
  return event;
}

describe("UnstorableTextPlugin — disabled, as a view that shows markers mounts it", () => {
  it("leaves a plain-text paste's `//` to the editor, telling no one", async () => {
    const { editor, onRemoved } = await switchableEnvironment("see ");
    const event = pasteEvent({ "text/plain": "https://example.org" });

    await dispatch(editor, () => editor.dispatchCommand(PASTE_COMMAND, event));

    expect(readParas(editor)).toEqual(["see https://example.org"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("leaves an html paste's `\\` and marker glyph to the editor, telling no one", async () => {
    const { editor, onRemoved } = await switchableEnvironment("x");

    await dispatch(editor, () =>
      editor.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({
          "text/html": '<p><span data-text-type="marker" class="marker">\\w </span>a\\b</p>',
          "text/plain": "\\w a\\b",
        }),
      ),
    );

    const pasted = readParas(editor).join("|");
    expect(pasted).toContain("\\w");
    expect(pasted).toContain("a\\b");
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it.each<[string, Flavors]>([
    ["plain text", { "text/plain": "a\\b" }],
    ["html", { "text/html": "<span>a\\b</span>", "text/plain": "a\\b" }],
  ])("leaves a %s drop's `\\` to the editor, telling no one", async (_, flavors) => {
    const { editor, onRemoved } = await switchableEnvironment("x");

    await dispatch(editor, () =>
      editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, dropInputEvent(flavors)),
    );

    expect(readParas(editor).join("|")).toContain("a\\b");
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("lets a drag-move whose `/` would land against a `/` through", async () => {
    const { editor, onRemoved } = await switchableEnvironment("a/b c/ d", { anchor: 1, focus: 2 });
    dispatchDragStart(editor.getRootElement()!);

    const { event } = await dropAt(editor, 6, { "text/plain": "/" });

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("lets the `keydown` of a `\\`, and of a `/` beside a `/`, through", async () => {
    const { editor, onRemoved } = await switchableEnvironment("a/b", { anchor: 2 });
    const events = [keydown("\\"), keydown("/")];

    for (const event of events)
      await dispatch(editor, () => editor.dispatchCommand(KEY_DOWN_COMMAND, event));

    expect(events.map((event) => event.defaultPrevented)).toEqual([false, false]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it.each<[string, string | InputEvent]>([
    ["typed text", "y//z\\"],
    [
      "a replacement",
      new InputEvent("beforeinput", { inputType: "insertReplacementText", data: "y//z\\" }),
    ],
    ["a yank", new InputEvent("beforeinput", { inputType: "insertFromYank", data: "y//z\\" })],
  ])("leaves %s with `//` and `\\` to the editor, telling no one", async (_, payload) => {
    const { editor, onRemoved } = await switchableEnvironment("x");

    await dispatch(editor, () =>
      editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, payload),
    );

    expect(readParas(editor)).toEqual(["xy//z\\"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("lets a `beforeinput` of a `\\` with no keydown, and a transpose that makes `//`, through", async () => {
    const { editor, onRemoved } = await switchableEnvironment("/x/", { anchor: 2 });

    const typed = await beforeInput(editor, { inputType: "insertText", data: "\\" });
    const transposed = await beforeInput(editor, { inputType: "insertTranspose" });

    expect([typed.defaultPrevented, transposed.defaultPrevented]).toEqual([false, false]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  // Over a selection, so that the delete needs no `Selection.modify`, which jsdom lacks.
  it("leaves the Backspace that would join two `/` to the editor, telling no one", async () => {
    const { editor, onRemoved } = await switchableEnvironment("a/b/c", { anchor: 2, focus: 3 });

    await dispatch(editor, () => editor.dispatchCommand(KEY_DOWN_COMMAND, keydown("Backspace")));

    expect(readParas(editor)).toEqual(["a//c"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("leaves a delete without a keydown that joins two `/` to the editor, telling no one", async () => {
    const { editor, onRemoved } = await switchableEnvironment("a/b/c", { anchor: 2, focus: 3 });

    await dispatch(editor, () => editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true));

    expect(readParas(editor)).toEqual(["a//c"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("leaves a cut that joins two `/` to the editor, telling no one", async () => {
    const { editor, onRemoved } = await switchableEnvironment("a/bc/d", { anchor: 2, focus: 4 });

    await dispatch(editor, () => editor.dispatchCommand(CUT_COMMAND, cutEvent()));
    // Lexical's cut removes the text once its copy has been written, a step later.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(readParas(editor)).toEqual(["a//d"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("leaves a drag-move's removal that joins two `/` to the editor, telling no one", async () => {
    const { editor, onRemoved } = await switchableEnvironment("a/bc/d", { anchor: 2, focus: 4 });

    await dispatch(editor, () =>
      editor.dispatchCommand(
        REMOVE_TEXT_COMMAND,
        new InputEvent("beforeinput", { inputType: "deleteByDrag", cancelable: true }),
      ),
    );

    expect(readParas(editor)).toEqual(["a//d"]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("acts only while enabled across switches, keeping the handlers it registered", async () => {
    const { editor, onRemoved, setEnabled } = await switchableEnvironment("ab", {
      anchor: 1,
      isEnabled: true,
    });
    const registerCommand = vi.spyOn(editor, "registerCommand");
    const pressBackslash = async () => {
      const event = keydown("\\");
      await dispatch(editor, () => editor.dispatchCommand(KEY_DOWN_COMMAND, event));
      return event.defaultPrevented;
    };

    const whileEnabled = await pressBackslash();
    await setEnabled(false);
    const whileDisabled = await pressBackslash();
    await setEnabled(true);
    const whenEnabledAgain = await pressBackslash();

    expect([whileEnabled, whileDisabled, whenEnabledAgain]).toEqual([true, false, true]);
    expect(onRemoved).toHaveBeenCalledTimes(2);
    expect(registerCommand).not.toHaveBeenCalled();
  });
});

describe("$filterUnstorablePastedNodes", () => {
  it("reports nothing when nothing was removed", async () => {
    const onRemoved = vi.fn<UnstorableTextRemovedHandler>();
    const { editor } = await baseTestEnvironment();
    let removed: string[] = [];
    await act(async () => {
      editor.update(() => {
        const nodes: LexicalNode[] = [$createTextNode("and/or")];
        removed = $filterUnstorablePastedNodes(nodes, null, "paste", onRemoved);
      });
    });

    expect(removed).toEqual([]);
    expect(onRemoved).not.toHaveBeenCalled();
  });
});
