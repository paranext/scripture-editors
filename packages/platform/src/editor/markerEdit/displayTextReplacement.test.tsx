import { editorView } from "../editorViews.test-helpers";
import { pasteEvent } from "./markerEdit.test-helpers";
import { mountViewEditor } from "../settledGetUsj.test-helpers";
import { MarkerObject, Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import {
  $createRangeSelection,
  $getRoot,
  $setSelection,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  LexicalEditor,
  PASTE_COMMAND,
  TextNode,
} from "lexical";
import { $isMarkerNode, $isVerseNode, NBSP } from "shared";

const para = (...content: MarkerObject["content"] & object): MarkerObject => ({
  type: "para",
  marker: "p",
  content,
});

const usj: Usj = {
  type: "USJ",
  version: "3.1",
  content: [
    { type: "book", marker: "id", code: "GEN", content: ["GEN"] },
    { type: "chapter", marker: "c", number: "1" },
    para({ type: "verse", marker: "v", number: "1" }, "In the beginning"),
    para("depart here"),
  ],
};

/** Selects from `startOffset` in the first text `$isStart` takes to `endOffset` in the one
 * `distance` texts after it. */
function $selectText(
  $isStart: (node: TextNode) => boolean,
  startOffset: number,
  endOffset: number,
  distance = 0,
): void {
  const texts = $getRoot().getAllTextNodes();
  const index = texts.findIndex($isStart);
  if (index < 0) throw new Error("text not found");
  const selection = $createRangeSelection();
  selection.anchor.set(texts[index].getKey(), startOffset, "text");
  selection.focus.set(texts[index + distance].getKey(), endOffset, "text");
  $setSelection(selection);
}

/** Moves the caret away, which settles the bytes it was at. */
async function leave(lexical: LexicalEditor): Promise<void> {
  await act(async () => {
    lexical.update(() => {
      $getRoot().selectEnd();
    });
    await Promise.resolve();
  });
}

describe.each(["standard", "unformatted"])(
  "typing over part of a verse marker (%s view)",
  (view) => {
    it.each([
      {
        part: "its name",
        range: [1, 2],
        saved: [
          para({
            type: "note",
            marker: "x",
            caller: "1",
            closed: "false",
            content: ["In the beginning"],
          } as MarkerObject),
        ],
      },
      { part: "its backslash", range: [0, 1], saved: [para("xv 1 In the beginning")] },
      {
        part: "its number",
        range: [3, 4],
        saved: [para({ type: "verse", marker: "v", number: "x" }, "In the beginning")],
      },
      {
        part: "all of it but the space after it",
        range: [0, 4],
        saved: [para("x In the beginning")],
      },
      {
        part: "its space and number",
        range: [2, 4],
        saved: [
          { type: "para", marker: "p" },
          { type: "para", marker: "vx", content: ["In the beginning"] },
        ],
      },
    ])("saves the marker typed over $part", async ({ range: [start, end], saved }) => {
      const { lexical, ref } = await mountViewEditor(usj, editorView(view));
      await act(async () => {
        lexical.update(() => {
          $selectText($isVerseNode, start, end);
        });
      });

      await act(async () => {
        lexical.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, "x");
      });
      await leave(lexical);

      expect(ref.current?.getUsj()?.content.slice(2)).toEqual([...saved, para("depart here")]);
    });
  },
);

describe.each(["standard+expandedNotes", "unformatted"])(
  "typing over an expanded note's caller (%s view)",
  (view) => {
    it("replaces the caller", async () => {
      const note = (caller: string) => ({
        type: "note",
        marker: "f",
        caller,
        content: [{ type: "char", marker: "ft", content: ["note text"] }],
      });
      const { lexical, ref } = await mountViewEditor(
        { ...usj, content: [...usj.content.slice(0, 2), para("a", note("+"), " b")] },
        editorView(view),
      );
      await act(async () => {
        lexical.update(() => {
          $selectText((node) => node.getTextContent() === ` +${NBSP}`, 1, 2);
        });
      });

      await act(async () => {
        lexical.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, "x");
      });
      await leave(lexical);

      expect(ref.current?.getUsj()?.content.slice(2)).toEqual([para("a", note("x"), " b")]);
    });
  },
);

describe("pasting over a range that ends inside a marker glyph (standard view)", () => {
  it.each([
    { part: "the end of an opener", range: [2, 2] as const, text: "o ", marker: "no" },
    { part: "the middle of an opener", range: [1, 2] as const, text: "wj ", marker: "wj" },
  ])("puts the pasted text where $part stood", async ({ range: [start, end], text, marker }) => {
    const char = (name: string, content: string) => ({
      type: "char",
      marker: name,
      content: [content],
    });
    const { lexical, ref } = await mountViewEditor(
      { ...usj, content: [...usj.content.slice(0, 2), para("a ", char("nd", "LORD"), " b")] },
      editorView("standard"),
    );
    await act(async () => {
      lexical.update(() => {
        $selectText((node) => $isMarkerNode(node) && node.getMarker() === "nd", start, end, 1);
      });
    });

    await act(async () => {
      lexical.dispatchCommand(PASTE_COMMAND, pasteEvent({ "text/plain": text }).event);
    });
    await leave(lexical);

    expect(ref.current?.getUsj()?.content.slice(2)).toEqual([
      para(
        "a ",
        { ...char(marker, "ORD"), closed: "false" },
        { type: "unmatched", marker: "nd*" },
        " b",
      ),
    ]);
  });
});

describe("pasting a marker over a marker glyph (unformatted view)", () => {
  it.each([
    { part: "the whole glyph", start: 0 },
    { part: "the glyph's name", start: 1 },
  ])("keeps the span when $part is replaced", async ({ start }) => {
    const { lexical, ref } = await mountViewEditor(
      {
        ...usj,
        content: [
          ...usj.content.slice(0, 2),
          para("a ", { type: "char", marker: "nd", content: ["LORD"] }, " b"),
        ],
      },
      editorView("unformatted"),
    );
    await act(async () => {
      lexical.update(() => {
        $selectText((node) => $isMarkerNode(node) && node.getMarker() === "nd", start, 3);
      });
    });

    await act(async () => {
      const marker = `\\nd${NBSP}`.slice(start);
      lexical.dispatchCommand(
        PASTE_COMMAND,
        pasteEvent({
          "text/html": `<span>${marker}</span><span>the </span>`,
          "text/plain": `${marker}the `,
        }).event,
      );
    });
    await leave(lexical);

    expect(ref.current?.getUsj()?.content.slice(2)).toEqual([
      para("a ", { type: "char", marker: "nd", content: ["the LORD"] }, " b"),
    ]);
  });
});
