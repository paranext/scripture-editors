/**
 * Paste as Plain Text in Standard view, where markers are editable text. A copied footnote is USFM
 * on the clipboard; Paste rebuilds it as a footnote, while Paste as Plain Text puts its words in the
 * line. Every way to ask for one (the editor ref, Ctrl+Shift+V, the context menu) pastes the same.
 */
import { editorView, MountedEditor, mountInView } from "./editorViews.test-helpers";
import { MarkerContent, Usj } from "@eten-tech-foundation/scripture-utilities";
import { act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const FOOTNOTE_USFM = "\\f + \\fr 1:2 \\ft “Yahweh” is God’s proper Name.\\f*";
const PROSE = "1:2 “Yahweh” is God’s proper Name.";

const hostUsj: Usj = {
  type: "USJ",
  version: "3.1",
  content: [
    { type: "book", marker: "id", code: "GEN", content: ["GEN"] },
    { type: "chapter", marker: "c", number: "1" },
    { type: "para", marker: "p", content: ["Yahweh’s law."] },
  ],
};
const PARA_TEXT: `$.content[${number}].content[${number}]` = "$.content[2].content[0]";
const AFTER_POSSESSIVE = { jsonPath: PARA_TEXT, offset: "Yahweh’s".length };

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Stands in the async clipboard the ref's paste and the paste shortcuts read, holding `text`. */
function stubAsyncClipboard(text: string): void {
  class FakeDataTransfer {
    private readonly store = new Map<string, string>();
    readonly files = [];
    get types() {
      return [...this.store.keys()];
    }
    setData(format: string, data: string) {
      this.store.set(format, data);
    }
    getData(format: string) {
      return this.store.get(format) ?? "";
    }
  }
  class FakeClipboardEvent extends Event {
    readonly clipboardData: FakeDataTransfer;
    constructor(type: string, init: { clipboardData: FakeDataTransfer }) {
      super(type);
      this.clipboardData = init.clipboardData;
    }
  }
  vi.stubGlobal("DataTransfer", FakeDataTransfer);
  vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: {
      read: async () => [
        { types: ["text/plain"], getType: async () => ({ text: async () => text }) },
      ],
      readText: async () => text,
      write: async () => undefined,
      writeText: async () => undefined,
    },
    permissions: { query: async () => ({ state: "granted" }) },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function rootOf(mounted: MountedEditor): HTMLElement {
  const root = mounted.lexical.getRootElement();
  if (!root) throw new Error("no editor root");
  return root;
}

async function mountWithCaret(
  view = editorView("standard"),
  clipboardText = FOOTNOTE_USFM,
): Promise<MountedEditor> {
  stubAsyncClipboard(clipboardText);
  const mounted = await mountInView(hostUsj, view);
  await act(async () => {
    mounted.ref.current?.setSelection({ start: AFTER_POSSESSIVE, end: AFTER_POSSESSIVE });
  });
  return mounted;
}

async function pressCtrlShiftV(mounted: MountedEditor): Promise<void> {
  await act(async () => {
    rootOf(mounted).dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "v",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await settle();
}

/** Opens the context menu on the first line and chooses Paste as Plain Text, the way a keyboard
 * user does: it is the fourth built-in option, after Cut, Copy and Paste. */
async function chooseMenuPasteAsPlainText(mounted: MountedEditor): Promise<void> {
  const target = rootOf(mounted).firstElementChild;
  if (!target) throw new Error("no content to right-click");
  await act(async () => {
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  for (let step = 0; step < 4; step += 1) {
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
  }
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await settle();
}

/** The content of the host paragraph, which is the document after the book and chapter. */
function paraContent(mounted: MountedEditor): MarkerContent[] {
  const para = mounted.ref.current?.getUsj()?.content[2];
  if (!para || typeof para === "string" || para.type !== "para")
    throw new Error("expected the third content entry to be a para");
  return para.content ?? [];
}

function paraText(mounted: MountedEditor): string {
  const content = paraContent(mounted);
  if (!content.every((entry) => typeof entry === "string"))
    throw new Error(`expected only text in the paragraph, got ${JSON.stringify(content)}`);
  return content.join("");
}

const EXPECTED_TEXT = `Yahweh’s${PROSE} law.`;

describe("Paste as Plain Text in Standard view", () => {
  it("pastePlainText puts the footnote's words in the line", async () => {
    const mounted = await mountWithCaret();

    await act(async () => mounted.ref.current?.pastePlainText());
    await settle();

    expect(paraText(mounted)).toBe(EXPECTED_TEXT);
  });

  it("paste still rebuilds the footnote", async () => {
    const mounted = await mountWithCaret();

    await act(async () => mounted.ref.current?.paste());
    await settle();

    const notes = paraContent(mounted).filter(
      (entry) => typeof entry !== "string" && entry.type === "note",
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: "note", marker: "f" });
  });

  it("Ctrl+Shift+V pastes the same as pastePlainText", async () => {
    const mounted = await mountWithCaret();

    await pressCtrlShiftV(mounted);

    expect(paraText(mounted)).toBe(EXPECTED_TEXT);
  });

  it("the context menu's Paste as Plain Text pastes the same as pastePlainText", async () => {
    const mounted = await mountWithCaret();

    await chooseMenuPasteAsPlainText(mounted);

    expect(paraText(mounted)).toBe(EXPECTED_TEXT);
  });

  it("one undo restores the pre-paste document", async () => {
    const mounted = await mountWithCaret();
    const before = mounted.ref.current?.getUsj();

    await act(async () => mounted.ref.current?.pastePlainText());
    await settle();
    expect(paraText(mounted)).toBe(EXPECTED_TEXT);
    await act(async () => mounted.ref.current?.undo());
    await settle();

    expect(mounted.ref.current?.getUsj()).toEqual(before);
  });

  it("switching from Formatted to Standard after mount converts", async () => {
    const mounted = await mountWithCaret(editorView("formatted"));
    await mounted.rerenderWithView(editorView("standard"));
    await settle();
    await act(async () => {
      mounted.ref.current?.setSelection({ start: AFTER_POSSESSIVE, end: AFTER_POSSESSIVE });
    });

    await pressCtrlShiftV(mounted);

    expect(paraText(mounted)).toBe(EXPECTED_TEXT);
  });

  // Its markers are editable, but it does not keep Standard view's whitespace, which the conversion
  // reads the text by: the clipboard's USFM is pasted as it is, and rebuilds the footnote.
  it("Unformatted view is not converted: the clipboard text is pasted as it is", async () => {
    const mounted = await mountWithCaret(editorView("unformatted"));

    await act(async () => mounted.ref.current?.pastePlainText());
    await settle();

    const notes = paraContent(mounted).filter(
      (entry) => typeof entry !== "string" && entry.type === "note",
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: "note", marker: "f" });
  });

  // A view with hidden markers takes a plain-text paste holding a backslash without its `\`s, and
  // tells the host once (`UnstorableTextPlugin`). This pins that the prose transform is not what
  // decides that paste: the marker names stay as text, which the prose would not hold.
  it("Formatted view is not converted: its paste leaves out each `\\` and tells the host", async () => {
    stubAsyncClipboard(FOOTNOTE_USFM);
    const onRemoved = vi.fn();
    const mounted = await mountInView(hostUsj, editorView("formatted"), {
      onUnstorableTextRemoved: onRemoved,
    });
    await act(async () => {
      mounted.ref.current?.setSelection({ start: AFTER_POSSESSIVE, end: AFTER_POSSESSIVE });
    });

    await pressCtrlShiftV(mounted);

    expect(paraText(mounted)).toBe(
      `Yahweh’s${FOOTNOTE_USFM.replaceAll("\\", "")} law.`,
    );
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith({ source: "paste", removed: ["\\"] });
  });
});

describe("Paste as Plain Text in a footnote editor", () => {
  it("pastes the words of a copied footnote character span", async () => {
    const mounted = await mountWithCaret(editorView("footnotes-pane-row"), "\\fq Yahweh\\fq*");

    await pressCtrlShiftV(mounted);

    expect(paraText(mounted)).toBe("Yahweh’sYahweh law.");
  });
});

const LAW_TEXT = "Yahweh’s law is good.";
const LAW_START = "Yahweh’s ".length;
const LAW_END = "Yahweh’s law".length;

/** Where a paste over `law` happens: Standard view's verse line, and the footnotes pane's row
 * editor, whose document is a scaffold paragraph holding the one note it edits. */
const LAW_HOSTS = [
  {
    name: "standard",
    usj: {
      type: "USJ",
      version: "3.1",
      content: [
        { type: "book", marker: "id", code: "GEN", content: ["GEN"] },
        { type: "chapter", marker: "c", number: "1" },
        {
          type: "para",
          marker: "p",
          content: [{ type: "verse", marker: "v", number: "1" }, LAW_TEXT],
        },
      ],
    },
    path: "$.content[2].content[1]",
  },
  {
    name: "footnotes-pane-row",
    usj: {
      type: "USJ",
      version: "3.1",
      content: [
        {
          type: "para",
          marker: "p",
          content: [
            {
              type: "note",
              marker: "f",
              caller: "+",
              content: [{ type: "char", marker: "ft", content: [LAW_TEXT] }],
            },
          ],
        },
      ],
    },
    path: "$.content[0].content[0].content[0].content[0]",
  },
] as const satisfies readonly { name: string; usj: Usj; path: string }[];

describe("Paste as Plain Text of a copy with no prose", () => {
  for (const host of LAW_HOSTS)
    for (const clipboardText of ["", "\\v 5 ", "\\v 5 ‏", "\\c 2"])
      it(`${host.name}: ${JSON.stringify(clipboardText)} over a selection leaves the document and selection`, async () => {
        stubAsyncClipboard(clipboardText);
        const mounted = await mountInView(host.usj, editorView(host.name));
        const jsonPath = host.path as `$.content[${number}].content[${number}]`;
        await act(async () => {
          mounted.ref.current?.setSelection({
            start: { jsonPath, offset: LAW_START },
            end: { jsonPath, offset: LAW_END },
          });
        });
        await settle();
        const usjBefore = mounted.ref.current?.getUsj();
        const selectionBefore = mounted.ref.current?.getSelection();
        expect(selectionBefore).toEqual({
          start: { jsonPath, offset: LAW_START },
          end: { jsonPath, offset: LAW_END },
        });

        await act(async () => mounted.ref.current?.pastePlainText());
        await settle();

        expect(mounted.ref.current?.getUsj()).toEqual(usjBefore);
        expect(mounted.ref.current?.getSelection()).toEqual(selectionBefore);
      });
});
