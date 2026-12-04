/**
 * A multi-line paste in Standard view, and text holding a line break inserted as one string, split
 * the paragraph and type each further line at the start of the new paragraph. When the new
 * paragraph opens with a glyph — a character span's opening marker, a verse — the line goes in as
 * the paragraph's text in front of it, as Enter and then typing put it.
 */
import { editorView, mountInView } from "../editorViews.test-helpers";
import { drainNativeSelectionChange } from "../editor-test.utils";
import { pasteEvent } from "./markerEdit.test-helpers";
import { Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  LexicalEditor,
  PASTE_COMMAND,
  SELECTION_CHANGE_COMMAND,
} from "lexical";
import { $isVerseNode } from "shared";
import { describe, expect, it } from "vitest";

/** `\p \v 1 \w grace\w* b \v 2 c`. */
const doc: Usj = {
  type: "USJ",
  version: "3.1",
  content: [
    { type: "book", marker: "id", code: "GEN" },
    { type: "chapter", marker: "c", number: "1" },
    {
      type: "para",
      marker: "p",
      content: [
        { type: "verse", marker: "v", number: "1" },
        { type: "char", marker: "w", content: ["grace"] },
        " b ",
        { type: "verse", marker: "v", number: "2" },
        "c",
      ],
    },
  ],
};

/** Puts the caret at the end of the verse number `number`'s glyph. */
async function caretAtVerseEnd(editor: LexicalEditor, number: string): Promise<void> {
  await act(async () => {
    editor.update(() => {
      const verse = $getRoot()
        .getChildren()
        .flatMap((block) => ($isElementNode(block) ? block.getChildren() : []))
        .find((node) => $isVerseNode(node) && node.getNumber() === number);
      if (!$isTextNode(verse)) throw new Error(`no verse ${number}`);
      const end = verse.getTextContentSize();
      verse.select(end, end);
      editor.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined);
    });
    await drainNativeSelectionChange();
  });
}

const inserts = [
  [
    "pasted as plain text",
    (editor: LexicalEditor) =>
      editor.dispatchCommand(PASTE_COMMAND, pasteEvent({ "text/plain": "p\nq" }).event),
  ],
  [
    "inserted as one string",
    (editor: LexicalEditor) => editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, "p\nq"),
  ],
] as const;

describe("a second line at a new paragraph's leading glyph (Standard view)", () => {
  it.each(inserts)(
    "keeps the line in front of a character span's opening marker (%s)",
    async (_, insert) => {
      const { lexical, ref, unmount } = await mountInView(doc, editorView("standard"));
      await caretAtVerseEnd(lexical, "1");

      await act(async () => {
        lexical.update(() => insert(lexical));
        await drainNativeSelectionChange();
      });

      expect(ref.current?.getUsj()?.content.slice(2, 4)).toEqual([
        { type: "para", marker: "p", content: [{ type: "verse", marker: "v", number: "1" }, "p"] },
        {
          type: "para",
          marker: "p",
          content: [
            "q",
            { type: "char", marker: "w", content: ["grace"] },
            " b ",
            { type: "verse", marker: "v", number: "2" },
            "c",
          ],
        },
      ]);
      unmount();
    },
  );

  it.each(inserts)("keeps the line in front of a verse number (%s)", async (_, insert) => {
    const { lexical, ref, unmount } = await mountInView(doc, editorView("standard"));
    await act(async () => {
      lexical.update(() => {
        const para = $getRoot().getChildren()[2];
        const text = $isElementNode(para)
          ? para.getChildren().find((node) => node.getTextContent() === " b ")
          : undefined;
        if (!$isTextNode(text)) throw new Error("no text");
        text.select(3, 3);
        lexical.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined);
      });
      await drainNativeSelectionChange();
    });

    await act(async () => {
      lexical.update(() => insert(lexical));
      await drainNativeSelectionChange();
    });

    expect(ref.current?.getUsj()?.content.slice(2, 4)).toEqual([
      {
        type: "para",
        marker: "p",
        content: [
          { type: "verse", marker: "v", number: "1" },
          { type: "char", marker: "w", content: ["grace"] },
          " b p",
        ],
      },
      {
        type: "para",
        marker: "p",
        content: ["q", { type: "verse", marker: "v", number: "2" }, "c"],
      },
    ]);
    unmount();
  });
});
