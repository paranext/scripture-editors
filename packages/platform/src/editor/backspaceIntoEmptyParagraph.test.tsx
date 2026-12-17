/**
 * Backspace at the start of a paragraph whose previous paragraph is completely empty, in a view
 * where Lexical's own paragraph join runs (formatted: markers hidden, structure protection off).
 * The empty paragraph is removed and the paragraph the caret is in keeps its own marker, as in
 * Paratext 9: an empty `\s` above a `\p` does not turn the text into a heading. Joining two
 * paragraphs that both hold something still keeps the first paragraph's marker.
 */
import { editorView, itInView, MountedEditor, mountInView } from "./editorViews.test-helpers";
import { installSelectionModify, press } from "./typingFidelityOracle.test-helpers";
import { MarkerContent, MarkerObject, Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import { $createRangeSelection, $getRoot, $setSelection, TextNode } from "lexical";

installSelectionModify();

/** `\id`, `\c 1`, then one paragraph per `[marker, content]` entry. */
function usjWith(...paras: [string, MarkerContent[]][]): Usj {
  return {
    type: "USJ",
    version: "3.1",
    content: [
      { type: "book", marker: "id", code: "GEN", content: [] },
      { type: "chapter", marker: "c", number: "1" },
      ...paras.map(([marker, content]): MarkerObject => ({ type: "para", marker, content })),
    ],
  };
}

function $textNodeHolding(text: string): TextNode {
  const node = $getRoot()
    .getAllTextNodes()
    .find((candidate) => candidate.getType() === "text" && candidate.getTextContent() === text);
  if (!node) throw new Error(`no text node holding ${JSON.stringify(text)}`);
  return node;
}

/** Puts the caret at the start of the text node holding `text`. */
async function caretBefore({ lexical }: MountedEditor, text: string): Promise<void> {
  await act(async () =>
    lexical.update(
      () => {
        const key = $textNodeHolding(text).getKey();
        const selection = $createRangeSelection();
        selection.anchor.set(key, 0, "text");
        selection.focus.set(key, 0, "text");
        $setSelection(selection);
      },
      { discrete: true },
    ),
  );
}

/** Each paragraph the editor would save, as its marker and its text. */
function savedParas({ ref }: MountedEditor): [string, string][] {
  const saved = ref.current?.getUsj();
  if (!saved) throw new Error("no USJ");
  return saved.content
    .filter((item): item is MarkerObject => typeof item !== "string" && item.type === "para")
    .map((para) => [
      para.marker ?? "",
      (para.content ?? []).filter((item) => typeof item === "string").join(""),
    ]);
}

describe("Backspace at the start of a paragraph", () => {
  itInView("formatted")(
    "removes an empty section heading above it and keeps the paragraph's own marker",
    async () => {
      const mounted = await mountInView(
        usjWith(["s", []], ["p", ["Text"]]),
        editorView("formatted"),
        { structureProtectionMode: "off" },
      );
      await caretBefore(mounted, "Text");

      expect(await press(mounted, "Backspace")).toEqual([]);

      expect(savedParas(mounted)).toEqual([["p", "Text"]]);
    },
  );

  itInView("formatted")(
    "removes an empty paragraph above it and keeps the paragraph's own marker",
    async () => {
      const mounted = await mountInView(
        usjWith(["p", ["First"]], ["p", []], ["m", ["Text"]]),
        editorView("formatted"),
        { structureProtectionMode: "off" },
      );
      await caretBefore(mounted, "Text");

      expect(await press(mounted, "Backspace")).toEqual([]);

      expect(savedParas(mounted)).toEqual([
        ["p", "First"],
        ["m", "Text"],
      ]);
    },
  );

  itInView("formatted")(
    "joins it to a paragraph above that holds text, which keeps its marker",
    async () => {
      const mounted = await mountInView(
        usjWith(["s", ["Heading"]], ["p", ["Text"]]),
        editorView("formatted"),
        { structureProtectionMode: "off" },
      );
      await caretBefore(mounted, "Text");

      expect(await press(mounted, "Backspace")).toEqual([]);

      expect(savedParas(mounted)).toEqual([["s", "HeadingText"]]);
    },
  );
});
