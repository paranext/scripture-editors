import { BrowserDragPlugin } from "./BrowserDragPlugin";
import { baseTestEnvironment } from "./react-test.utils";
import { act } from "@testing-library/react";
import { $createTextNode, $getRoot, DRAGSTART_COMMAND, LexicalEditor, TextNode } from "lexical";
import { ReactElement } from "react";
import { $createParaNode } from "shared";

/** The formats on a drag of "b" out of "abc". */
async function draggedFormats(plugin: ReactElement | undefined): Promise<string[]> {
  let text: TextNode;
  const { editor }: { editor: LexicalEditor } = await baseTestEnvironment(() => {
    text = $createTextNode("abc");
    $getRoot().append($createParaNode("p").append(text));
  }, plugin);
  const formats = new Map<string, string>();
  const dataTransfer = {
    types: [],
    files: [],
    setData: (format: string, data: string) => formats.set(format, data),
    getData: (format: string) => formats.get(format) ?? "",
  };
  await act(async () =>
    editor.update(() => {
      text.select(1, 2);
      editor.dispatchCommand(DRAGSTART_COMMAND, { dataTransfer } as unknown as DragEvent);
    }),
  );
  return [...formats.keys()];
}

describe("BrowserDragPlugin", () => {
  it("keeps Lexical's drag data off a drag, so the browser makes the drop", async () => {
    // Without the plugin Lexical marks the drag as its own.
    expect(await draggedFormats(undefined)).toContain("application/x-lexical-drag");
    expect(await draggedFormats(<BrowserDragPlugin />)).toEqual([]);
  });
});
