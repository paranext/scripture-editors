/**
 * One line of text pasted over a range that starts inside a marker's text goes in at the start of
 * the range, as typing over it does: the marker is read again in the same commit, so the paste is
 * one commit with one set of collab ops. Another product reads those ops, so their shape is pinned
 * here. The paste carries the editor's own copy of the text, but Standard view takes its plain
 * text, as it does for every paste a browser reads from the clipboard.
 */
import { mountInView } from "../annotationLocations/annotationLocations.test-helpers";
import { editorView } from "../editorViews.test-helpers";
import { copyEvent, pasteEvent } from "./markerEdit.test-helpers";
import { Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  COPY_COMMAND,
  LexicalNode,
  PASTE_COMMAND,
  TextNode,
} from "lexical";

const usj: Usj = {
  type: "USJ",
  version: "3.1",
  content: [
    { type: "book", marker: "id", code: "GEN" },
    { type: "chapter", marker: "c", number: "1" },
    {
      type: "para",
      marker: "p",
      content: [{ type: "verse", marker: "v", number: "1" }, "In the beginning"],
    },
  ],
};

function $textNodeReading(text: string): TextNode {
  return $findText((node) => node.getTextContent() === text, JSON.stringify(text));
}

function $findText(matches: (node: TextNode) => boolean, what: string): TextNode {
  const found: TextNode[] = [];
  const walk = (node: LexicalNode) => {
    if ($isTextNode(node) && matches(node)) found.push(node);
    if ($isElementNode(node)) node.getChildren().forEach(walk);
  };
  walk($getRoot());
  const [node] = found;
  if (!node) throw new Error(`no text node: ${what}`);
  return node;
}

describe("one line pasted over a range starting in a marker (standard view)", () => {
  it("goes in at the range start, in one commit", async () => {
    const mounted = await mountInView(usj, editorView("standard"));
    try {
      const { lexical } = mounted;
      const copy = copyEvent({ native: true });
      await act(async () => {
        lexical.update(() => $textNodeReading("In the beginning").select(0, 16), {
          discrete: true,
        });
        lexical.dispatchCommand(COPY_COMMAND, copy.event);
      });
      const opsBefore = mounted.ops.length;

      await act(async () => {
        lexical.update(
          () => {
            const verse = $findText((node) => node.getType() === "verse", "the verse marker");
            expect(verse.getTextContentSize()).toBe(5);
            const text = $textNodeReading("In the beginning");
            const selection = verse.select(4, 4);
            selection.focus.set(text.getKey(), 1, "text");
          },
          { discrete: true },
        );
        lexical.dispatchCommand(
          PASTE_COMMAND,
          pasteEvent({
            "application/x-lexical-editor": copy.getData("application/x-lexical-editor"),
            "text/plain": copy.getData("text/plain"),
            "text/html": copy.getData("text/html"),
          }).event,
        );
      });

      expect(mounted.ops.slice(opsBefore)).toEqual([
        [
          { retain: 7 },
          { insert: { verse: { style: "v", number: "1In" } } },
          { insert: "the beginning" },
          { delete: 2 },
        ],
      ]);
    } finally {
      mounted.unmount();
    }
  });
});
