/**
 * A note a collaborator's ops insert stays in the document in Standard view, whether or not it has
 * content yet. Standard view removes a note the user deleted whole; a note that arrives in applied
 * ops was not deleted.
 */
import { mountInView } from "../annotationLocations/annotationLocations.test-helpers";
import { editorView } from "../editorViews.test-helpers";
import { Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import Delta from "quill-delta";
import { getEditorDelta } from "shared-react";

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

function notesIn(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(notesIn);
  if (!value || typeof value !== "object") return [];
  const node = value as { type?: unknown; content?: unknown };
  return [...(node.type === "note" ? [node] : []), ...notesIn(node.content)];
}

describe("a note in a collaborator's applied ops (standard view)", () => {
  it.each([
    ["with content", { ops: [{ insert: "a note" }] }, ["a note"]],
    ["with no content yet", { ops: [] }, undefined],
  ])("is kept %s", async (_name, contents, content) => {
    const mounted = await mountInView(usj, editorView("standard"));
    try {
      const length = new Delta(getEditorDelta(mounted.lexical.getEditorState()).ops).length();
      await act(async () =>
        mounted.ref.current?.applyUpdate(
          [{ retain: length - 1 }, { insert: { note: { style: "f", caller: "+", contents } } }],
          "remote",
        ),
      );

      const notes = notesIn(mounted.ref.current?.getUsj()?.content);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ marker: "f", caller: "+" });
      expect(JSON.stringify(notes[0])).toContain(content ? "a note" : '"caller":"+"');
    } finally {
      mounted.unmount();
    }
  });
});
