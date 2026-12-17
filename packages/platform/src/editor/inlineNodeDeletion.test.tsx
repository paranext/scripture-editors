/**
 * Deleting or replacing a range that takes a whole note or character span and ends right after it.
 * Lexical moves such a range's end inside the note or span.
 */
import { editorView } from "./editorViews.test-helpers";
import { pasteEvent } from "./markerEdit/markerEdit.test-helpers";
import { mountViewEditor } from "./settledGetUsj.test-helpers";
import { MarkerContent, Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import {
  $createRangeSelection,
  $getRoot,
  $setSelection,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  DELETE_CHARACTER_COMMAND,
  LexicalEditor,
  PASTE_COMMAND,
} from "lexical";

const note: MarkerContent = {
  type: "note",
  marker: "f",
  caller: "+",
  content: [{ type: "char", marker: "ft", content: ["note text"] }],
};

const para = (...content: MarkerContent[]): MarkerContent => ({
  type: "para",
  marker: "p",
  content,
});

/**
 * The paragraphs after `edit` replaces, in `\p abc<inline> def`, what is between the given place
 * (after the `a` by default) and the end of `inline`.
 */
async function paragraphsAfter(
  view: string,
  inline: MarkerContent,
  edit: (editor: LexicalEditor) => void,
  [startText, startOffset]: [string, number] = ["abc", 1],
): Promise<MarkerContent[] | undefined> {
  const usj: Usj = {
    type: "USJ",
    version: "3.1",
    content: [
      { type: "book", marker: "id", code: "GEN" },
      { type: "chapter", marker: "c", number: "1" },
      para("abc", inline, " def"),
    ],
  };
  const { lexical, ref } = await mountViewEditor(usj, editorView(view));
  await act(async () => {
    lexical.update(() => {
      const texts = $getRoot().getAllTextNodes();
      const start = texts.find((text) => text.getTextContent() === startText);
      const end = texts.find((text) => text.getTextContent() === " def");
      if (!start || !end) throw new Error("text not found");
      const selection = $createRangeSelection();
      selection.anchor.set(start.getKey(), startOffset, "text");
      selection.focus.set(end.getKey(), 0, "text");
      $setSelection(selection);
    });
  });
  await act(async () => edit(lexical));
  await act(async () => {
    lexical.update(() => {
      $getRoot().selectEnd();
    });
    await Promise.resolve();
  });
  return ref.current?.getUsj()?.content.slice(2);
}

const paste = (text: string) => (editor: LexicalEditor) =>
  editor.dispatchCommand(PASTE_COMMAND, pasteEvent({ "text/plain": text }).event);

describe.each(["standard", "formatted", "unformatted", "standard+expandedNotes"])(
  "a range ending right after a note (%s view)",
  (view) => {
    it.each<[string, (editor: LexicalEditor) => void, MarkerContent[]]>([
      [
        "deleted",
        (editor) => editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true),
        [para("a def")],
      ],
      [
        "typed over",
        (editor) => editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, "x"),
        [para("ax def")],
      ],
      ["pasted over", paste("x"), [para("ax def")]],
    ])("takes the note with it when %s", async (_, edit, saved) => {
      expect(await paragraphsAfter(view, note, edit)).toEqual(saved);
    });
  },
);

describe("a range ending right after a character span", () => {
  it.each(["standard", "unformatted"])(
    "leaves none of the span's attribute when two lines are pasted over it (%s view)",
    async (view) => {
      const attribute = { lemma: "g" };
      const span: MarkerContent = { type: "char", marker: "w", ...attribute, content: ["word"] };

      expect(await paragraphsAfter(view, span, paste("x\ny"))).toEqual([para("ax"), para("y def")]);
    },
  );

  it("splits into unstyled text when two lines are pasted over nested spans (formatted view)", async () => {
    const span: MarkerContent = {
      type: "char",
      marker: "nd",
      content: ["Lo", { type: "char", marker: "wj", content: ["rd"] }],
    };

    expect(await paragraphsAfter("formatted", span, paste("x\ny"))).toEqual([
      para("ax"),
      para("y def"),
    ]);
  });
});

describe.each(["standard", "unformatted"])("a range in a milestone's markers (%s view)", (view) => {
  const milestone: MarkerContent = { type: "ms", marker: "qt-s" };

  it("keeps the text pasted over the milestone", async () => {
    expect(await paragraphsAfter(view, milestone, paste("x"), ["\\qt-s", 0])).toEqual([
      para("abcx def"),
    ]);
  });

  it("puts text pasted at the milestone's end after it", async () => {
    expect(await paragraphsAfter(view, milestone, paste("x"), ["\\*", 2])).toEqual([
      para("abc", milestone, "x def"),
    ]);
  });
});
