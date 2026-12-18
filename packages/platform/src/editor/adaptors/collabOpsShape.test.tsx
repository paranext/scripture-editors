/**
 * The collab ops of a loaded document keep the shape another product reads and writes. Lexical puts
 * inline items at the root in an implied paragraph, and a sidebar that holds paragraphs is a block,
 * but neither may change the ops: the expected ops below are what the editor sent before either
 * was so.
 */
import { editorView } from "../editorViews.test-helpers";
import { mountViewEditor } from "../settledGetUsj.test-helpers";
import { MarkerObject, Usj } from "@eten-tech-foundation/scripture-utilities";
import { getEditorDelta } from "shared-react";

const usj: Usj = {
  type: "USJ",
  version: "3.1",
  content: [
    { type: "book", marker: "id", code: "GEN" },
    { type: "chapter", marker: "c", number: "1" },
    { type: "para", marker: "p", content: ["a"] },
    { type: "optbreak" },
    // `ref` is a wrapper USJ adds; the USJ types do not model its `loc`.
    { type: "ref", loc: "MRK 9:50", content: ["Mk 9.50"] } as MarkerObject,
    {
      type: "sidebar",
      marker: "esb",
      content: [{ type: "para", marker: "p", content: ["side"] }],
    },
    { type: "para", marker: "p", content: ["b"] },
  ],
};

describe("collab ops of a loaded document", () => {
  it("keep items at the root, and a sidebar, on the line of the paragraph before them", async () => {
    const { lexical } = await mountViewEditor(usj, editorView("paragraph-structure"));

    expect(getEditorDelta(lexical.getEditorState()).ops).toEqual([
      { insert: "\n", attributes: { book: { style: "id", code: "GEN" } } },
      { insert: { chapter: { style: "c", number: "1" } } },
      { insert: "a" },
      { insert: { unknown: { tag: "optbreak" } } },
      {
        insert: {
          unknown: { tag: "ref", loc: "MRK 9:50", contents: { ops: [{ insert: "Mk 9.50" }] } },
        },
      },
      {
        insert: {
          unknown: { tag: "sidebar", marker: "esb", contents: { ops: [{ insert: "side" }] } },
        },
      },
      { insert: "\n\n", attributes: { para: { style: "p" } } },
      { insert: "b" },
      { insert: "\n", attributes: { para: { style: "p" } } },
    ]);
  });
});
