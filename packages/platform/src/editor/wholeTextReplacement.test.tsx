import { editorView } from "./editorViews.test-helpers";
import { pasteEvent } from "./markerEdit/markerEdit.test-helpers";
import { mountViewEditor } from "./settledGetUsj.test-helpers";
import { MarkerContent, MarkerObject, Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import {
  $createRangeSelection,
  $getRoot,
  $setSelection,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  PASTE_COMMAND,
  TextNode,
} from "lexical";

const word: MarkerContent = { type: "char", marker: "w", content: ["grace"] };
const note: MarkerContent = {
  type: "note",
  marker: "f",
  caller: "+",
  content: [{ type: "char", marker: "ft", content: ["note text"] }],
};

const unclosedNote: MarkerContent = {
  type: "note",
  marker: "f",
  caller: "+",
  closed: "false",
  content: [{ type: "char", marker: "ft", closed: "false", content: ["note text"] }],
};

/** A note's `\\ft` span. */
function ft(inline: MarkerContent): MarkerObject {
  const span = typeof inline === "string" ? undefined : inline.content?.[0];
  if (!span || typeof span === "string") throw new Error("no \\ft");
  return span;
}

function usjWith(...content: MarkerContent[]): Usj {
  return {
    type: "USJ",
    version: "3.1",
    content: [
      { type: "book", marker: "id", code: "GEN" },
      { type: "chapter", marker: "c", number: "1" },
      { type: "para", marker: "p", content },
    ],
  };
}

/** Selects the whole of the text `content`, from its start to its end or to the end of its parent. */
function $selectWhole(content: string, end: "text" | "parent"): void {
  const text = $getRoot()
    .getAllTextNodes()
    .find((node: TextNode) => node.getTextContent() === content);
  if (!text) throw new Error(`no text ${content}`);
  const selection = $createRangeSelection();
  selection.anchor.set(text.getKey(), 0, "text");
  if (end === "text") selection.focus.set(text.getKey(), content.length, "text");
  else selection.focus.set(text.getParentOrThrow().getKey(), 1, "element");
  $setSelection(selection);
}

const cases = [
  ...["paragraph-structure", "formatted"].map((view) => ({
    view,
    name: "a word's style",
    inline: word,
    content: "grace",
    expected: { ...word, content: ["x"] },
  })),
  // A closed note is collapsed in the views above, so its text cannot be selected there.
  ...(
    [
      ["hidden+expanded", note],
      ["paragraph-structure", unclosedNote],
    ] as const
  ).map(([view, inline]) => ({
    view,
    name: "a footnote's \\ft",
    inline,
    content: "note text",
    expected: { ...inline, content: [{ ...ft(inline), content: ["x"] }] },
  })),
];

describe("replacing the whole text of a span", () => {
  it.each(cases)("keeps $name ($view view)", async ({ view, inline, content, expected }) => {
    for (const end of ["text", "parent"] as const) {
      for (const gesture of ["type", "paste"] as const) {
        const { lexical, ref, unmount } = await mountViewEditor(
          usjWith("a ", inline, " b"),
          editorView(view),
        );
        await act(async () => {
          lexical.update(() => $selectWhole(content, end));
        });
        await act(async () => {
          if (gesture === "type") lexical.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, "x");
          else lexical.dispatchCommand(PASTE_COMMAND, pasteEvent({ "text/plain": "x" }).event);
        });
        await act(async () => {
          lexical.update(() => $getRoot().selectEnd());
        });

        expect([end, gesture, ref.current?.getUsj()?.content.at(-1)]).toEqual([
          end,
          gesture,
          { type: "para", marker: "p", content: ["a ", expected, " b"] },
        ]);
        unmount();
      }
    }
  });
});
