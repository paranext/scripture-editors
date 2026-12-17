import { ClipboardPlugin } from "./ClipboardPlugin";
import { copySelection, PlainTextPasteTransform } from "./clipboard.utils";
import { baseTestEnvironment, settle, stubAsyncClipboard } from "./react-test.utils";
import { objectKlassEquals } from "@lexical/utils";
import { act } from "@testing-library/react";
import {
  $createNodeSelection,
  $createRangeSelection,
  $createTabNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTabNode,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  LexicalEditor,
  PASTE_COMMAND,
  TextNode,
} from "lexical";
import { useEffect, useState } from "react";
import {
  $createCharNode,
  $createImmutableTypedTextNode,
  $createNoteNode,
  $createParaNode,
  LoggerBasic,
  ParaNode,
} from "shared";

/**
 * `document.execCommand("copy")` is how a clipboard write reaches the browser when there is no real
 * clipboard event to fill in: `@lexical/clipboard` points the DOM selection at a hidden placeholder
 * element it appends to the editor and runs it to provoke one. jsdom implements no `execCommand` at
 * all, so these tests install a spy in its place — **called means a write reached the browser, not
 * called means the clipboard is untouched**. That is the observable throughout; the placeholder's
 * own content belongs to `@lexical/clipboard` and is never asserted on here.
 */
let execCommand: ReturnType<typeof vi.fn>;

beforeEach(() => {
  execCommand = vi.fn(() => true);
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    writable: true,
    value: execCommand,
  });
  // `pasteSelection`/`pasteSelectionAsPlainText` read the async clipboard API, which jsdom also
  // does not implement. A read that never settles is enough for these tests: they assert only that
  // the paste keys still reach it, not what a paste does with what it finds.
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { read: vi.fn(() => new Promise(() => undefined)) },
  });
});

afterEach(async () => {
  // `@lexical/clipboard` keeps a MODULE-level timer handle while it waits for the clipboard event
  // its `execCommand` call should provoke, and refuses to start another copy until that handle
  // clears. A test that reaches the real copy path therefore silences the `execCommand` assertion
  // in the NEXT test unless the window is drained here — which would make a failure show up only in
  // whichever test happens to run first. The window is `EVENT_LATENCY`, 50ms.
  await new Promise((resolve) => setTimeout(resolve, 60));
  Reflect.deleteProperty(document, "execCommand");
  vi.unstubAllGlobals();
});

/** An editor holding one paragraph of text, with the clipboard key handling under test mounted. */
async function clipboardEnvironment(): Promise<{ editor: LexicalEditor; text: TextNode }> {
  let text: TextNode | undefined;
  const { editor } = await baseTestEnvironment(
    () => {
      text = $createTextNode("In the beginning");
      $getRoot().append($createParaNode("p").append(text));
    },
    <ClipboardPlugin />,
  );
  if (!text) throw new Error("expected the initial text node to exist");
  return { editor, text };
}

/** Presses a clipboard shortcut on the editor's root element, where the plugin listens. `code` is
 * the physical key, which a non-Latin keyboard layout reports apart from its own letter in `key`. */
async function pressShortcut(
  editor: LexicalEditor,
  key: string,
  shiftKey = false,
  code?: string,
): Promise<KeyboardEvent> {
  const rootElement = editor.getRootElement();
  if (!rootElement) throw new Error("editor has no root element to press a key on");
  const event = new KeyboardEvent("keydown", {
    key,
    code,
    ctrlKey: true,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    rootElement.dispatchEvent(event);
  });
  return event;
}

describe("ClipboardPlugin — copy/cut with nothing selected", () => {
  it("leaves the clipboard untouched on Ctrl+C at a collapsed caret", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(3, 3)));

    await pressShortcut(editor, "c");

    expect(execCommand).not.toHaveBeenCalled();
  });

  it("leaves the clipboard untouched on Ctrl+X at a collapsed caret, and removes nothing", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(3, 3)));

    await pressShortcut(editor, "x");

    expect(execCommand).not.toHaveBeenCalled();
    editor.getEditorState().read(() => expect(text.getTextContent()).toBe("In the beginning"));
  });
});

describe("ClipboardPlugin — copy/cut with a selection", () => {
  it("copies on Ctrl+C", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(0, text.getTextContentSize())));

    await pressShortcut(editor, "c");

    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("cuts on Ctrl+X", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(0, text.getTextContentSize())));

    await pressShortcut(editor, "x");

    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("copies on the C key of a non-Latin keyboard layout", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(0, text.getTextContentSize())));

    // A Russian layout reports its own letter, `с`, for the key Latin layouts call C.
    expect((await pressShortcut(editor, "с", false, "KeyC")).defaultPrevented).toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("cuts on the X key of a non-Latin keyboard layout", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(0, text.getTextContentSize())));

    expect((await pressShortcut(editor, "ч", false, "KeyX")).defaultPrevented).toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("copies a node selection — the guard is about having nothing to copy, not about ranges", async () => {
    // A node selection covers real content and is not collapsed, so it copies like any other. The
    // guard tests "is there anything here", NOT "is this a range": narrowing it to range selections
    // would silently swallow this copy.
    const { editor } = await clipboardEnvironment();
    await act(async () =>
      editor.update(() => {
        const decorator = $createImmutableTypedTextNode("marker", "\\p");
        $getRoot().getFirstChild()?.insertBefore?.($createParaNode("p").append(decorator));
        const nodeSelection = $createNodeSelection();
        nodeSelection.add(decorator.getKey());
        $setSelection(nodeSelection);
      }),
    );

    await pressShortcut(editor, "c");

    expect(execCommand).toHaveBeenCalledWith("copy");
  });
});

describe("ClipboardPlugin — the guard reads the live selection, not the committed one", () => {
  // Lexical commits on a microtask, so the last COMMITTED selection lags a selection made earlier
  // in the same synchronous tick. A guard that read the committed state would see "nothing
  // selected" here and silently copy nothing — and this is the ordinary shape of the public
  // `EditorRef.copy()` path: select something programmatically, then copy it.
  it("copies a selection made earlier in the same synchronous tick", async () => {
    const { editor, text } = await clipboardEnvironment();

    await act(async () => {
      editor.update(() => text.select(0, text.getTextContentSize()));
      copySelection(editor);
    });

    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("copies a selection made inside the same editor.update() as the copy call", async () => {
    const { editor, text } = await clipboardEnvironment();

    await act(async () =>
      editor.update(() => {
        text.select(0, text.getTextContentSize());
        copySelection(editor);
      }),
    );

    expect(execCommand).toHaveBeenCalledWith("copy");
  });
});

describe("ClipboardPlugin — paste keys are unaffected", () => {
  it("claims Ctrl+V and Ctrl+Shift+V regardless of the selection", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(3, 3)));

    // A collapsed caret is exactly where a paste belongs, so the empty-selection rule copy and cut
    // now follow must not reach these.
    expect((await pressShortcut(editor, "v")).defaultPrevented).toBe(true);
    expect((await pressShortcut(editor, "v", true)).defaultPrevented).toBe(true);
  });

  it("claims the chords with the platform's other modifier held too, but not with Alt", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(3, 3)));
    const rootElement = editor.getRootElement();
    if (!rootElement) throw new Error("editor has no root element to press a key on");
    const press = async (init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      await act(async () => {
        rootElement.dispatchEvent(event);
      });
      return event.defaultPrevented;
    };

    // Cmd+Ctrl+V on macOS, Ctrl+Win+V elsewhere: the chord's own modifier decides, as it always has.
    expect(await press({ key: "v", ctrlKey: true, metaKey: true })).toBe(true);
    expect(await press({ key: "v", ctrlKey: true, metaKey: true, shiftKey: true })).toBe(true);
    // Alt held is not a clipboard chord (macOS's Paste and Match Style is the browser's own).
    expect(await press({ key: "v", ctrlKey: true, altKey: true })).toBe(false);
    expect(await press({ key: "v", ctrlKey: true, altKey: true, shiftKey: true })).toBe(false);
  });
});

/** The async clipboard read `pasteSelection`/`pasteSelectionAsPlainText` start with. */
function clipboardRead() {
  return vi.mocked(navigator.clipboard.read);
}

describe("ClipboardPlugin — Ctrl+V", () => {
  it("reads the clipboard, claiming the keystroke", async () => {
    const { editor, text } = await clipboardEnvironment();
    await act(async () => editor.update(() => text.select(3, 3)));

    const event = await pressShortcut(editor, "v");
    await settle();

    expect(event.defaultPrevented).toBe(true);
    expect(clipboardRead()).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Ctrl+V", false],
    ["Ctrl+Shift+V", true],
  ])("logs a clipboard read that fails for %s to the plugin's logger", async (_name, shiftKey) => {
    const denied = () => Promise.reject(new Error("clipboard read denied"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { read: denied, readText: denied } });
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    const { editor } = await baseTestEnvironment(
      () => $getRoot().append($createParaNode("p").append($createTextNode("text"))),
      <ClipboardPlugin logger={logger} />,
    );

    await pressShortcut(editor, "v", shiftKey);
    await settle();

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0][0])).toContain("clipboard read denied");
  });
});

describe("ClipboardPlugin — a paste as reading the clipboard gives it", () => {
  /** What a paste handler registered after the plugin reads of a paste carrying all three
   * flavors. */
  async function seenBy(pastesAsClipboardRead: boolean | undefined) {
    const { editor } = await baseTestEnvironment(
      () => $getRoot().append($createParaNode("p").append($createTextNode("text"))),
      <ClipboardPlugin pastesAsClipboardRead={pastesAsClipboardRead} />,
    );
    const flavors = new Map([
      ["application/x-lexical-editor", '{"namespace":"platformEditor","nodes":[]}'],
      ["text/html", "<span>html</span>"],
      ["text/plain", "plain"],
    ]);
    const event = {
      clipboardData: {
        types: [...flavors.keys()],
        files: [],
        getData: (type: string) => flavors.get(type) ?? "",
      },
      preventDefault: vi.fn(),
    } as unknown as ClipboardEvent;
    let seen: { types: readonly string[]; flavor: string; plain: string } | undefined;
    editor.registerCommand(
      PASTE_COMMAND,
      (pasted) => {
        const data = (pasted as ClipboardEvent).clipboardData;
        if (data)
          seen = {
            types: [...data.types],
            flavor: data.getData("application/x-lexical-editor"),
            plain: data.getData("text/plain"),
          };
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    await act(async () => {
      editor.update(() => {
        editor.dispatchCommand(PASTE_COMMAND, event);
      });
    });
    return seen;
  }

  it("leaves the node copy flavor out of every paste when asked", async () => {
    expect(await seenBy(true)).toEqual({
      types: ["text/html", "text/plain"],
      flavor: "",
      plain: "plain",
    });
  });

  it("leaves a paste as it is by default", async () => {
    expect((await seenBy(undefined))?.flavor).toContain("platformEditor");
  });

  it("pastes the html in place of the node copy, keeping the browser from pasting again", async () => {
    let text: TextNode | undefined;
    const { editor } = await baseTestEnvironment(
      () => {
        text = $createTextNode("text");
        $getRoot().append($createParaNode("p").append(text));
      },
      <ClipboardPlugin pastesAsClipboardRead />,
    );
    if (!text) throw new Error("expected the initial text node to exist");
    const textKey = text.getKey();
    await act(async () => {
      editor.update(() => $getNodeByKey(textKey)?.selectEnd(), { discrete: true });
    });
    // The editor's own node copy, which Lexical would paste in place of the html were it read.
    const nodeCopy = JSON.stringify({
      namespace: "TestEditor",
      nodes: [{ type: "text", version: 1, text: "nodes", detail: 0, format: 0, mode: "normal" }],
    });
    const flavors = new Map([
      ["application/x-lexical-editor", nodeCopy],
      ["text/html", "<span>html</span>"],
      ["text/plain", "plain"],
    ]);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        types: [...flavors.keys()],
        files: [],
        getData: (type: string) => flavors.get(type) ?? "",
      },
    });

    await act(async () => {
      editor.update(() => {
        editor.dispatchCommand(PASTE_COMMAND, event);
      });
    });

    expect(event.defaultPrevented).toBe(true);
    expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe("texthtml");
  });
});

describe("ClipboardPlugin — a native paste the browser delivers", () => {
  /** A paste event as the browser raises one, carrying the editor's node copy beside its html and
   * plain text. */
  function nativePaste(): ClipboardEvent {
    const flavors = new Map([
      ["application/x-lexical-editor", '{"namespace":"TestEditor","nodes":[]}'],
      ["text/html", "<span>html</span>"],
      ["text/plain", "plain"],
    ]);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        types: [...flavors.keys()],
        files: [],
        getData: (type: string) => flavors.get(type) ?? "",
      },
    });
    return event;
  }

  /** An editor with the plugin taking the node copy out, and a paste handler registered after it
   * that records how it sees the paste and claims it. */
  async function pasteEnvironment() {
    const { editor } = await baseTestEnvironment(
      () => $getRoot().append($createParaNode("p").append($createTextNode("text"))),
      <ClipboardPlugin pastesAsClipboardRead />,
    );
    const seen: {
      isClipboardEvent: boolean;
      isClipboardEventByName: boolean;
      isInputEvent: boolean;
      hasClipboardData: boolean;
      target: EventTarget | null;
      flavor: string | undefined;
    }[] = [];
    editor.registerCommand(
      PASTE_COMMAND,
      (pasted) => {
        seen.push({
          isClipboardEvent: pasted instanceof ClipboardEvent,
          isClipboardEventByName: objectKlassEquals(pasted, ClipboardEvent),
          isInputEvent: objectKlassEquals(pasted, InputEvent),
          hasClipboardData: "clipboardData" in pasted,
          target: pasted.target,
          flavor: (pasted as ClipboardEvent).clipboardData?.getData("application/x-lexical-editor"),
        });
        pasted.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    return { editor, seen };
  }

  it("reaches the handlers after it as the browser's own event, but for the node copy", async () => {
    const { editor, seen } = await pasteEnvironment();
    const root = editor.getRootElement();
    if (!root) throw new Error("editor has no root element");
    const event = nativePaste();

    await act(async () => {
      root.dispatchEvent(event);
    });

    // Lexical's own paste checks a paste's class by name, other handlers with `instanceof`, and a
    // paste into an input inside a decorator by its target.
    expect(seen).toEqual([
      {
        isClipboardEvent: true,
        isClipboardEventByName: true,
        isInputEvent: false,
        hasClipboardData: true,
        target: root,
        flavor: "",
      },
    ]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("is not taken at all in a read-only editor, which takes no paste", async () => {
    const { editor, seen } = await pasteEnvironment();
    act(() => editor.setEditable(false));
    const root = editor.getRootElement();
    if (!root) throw new Error("editor has no root element");
    const event = nativePaste();

    await act(async () => {
      root.dispatchEvent(event);
    });

    expect(seen).toEqual([]);
    expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe("text");
  });
});

describe("ClipboardPlugin — a tab becomes a space", () => {
  it("replaces a tab node with a space, keeping a selection of the tab on the space", async () => {
    const { editor, text } = await clipboardEnvironment();

    await act(async () =>
      editor.update(
        () => {
          const tab = $createTabNode();
          text.insertAfter(tab);
          tab.insertAfter($createTextNode("and"));
          const selection = $createRangeSelection();
          selection.anchor.set(tab.getKey(), 0, "text");
          selection.focus.set(tab.getKey(), 1, "text");
          $setSelection(selection);
        },
        { discrete: true },
      ),
    );

    editor.getEditorState().read(() => {
      const nodes = $getRoot().getAllTextNodes();
      expect(nodes.some($isTabNode)).toBe(false);
      expect($getRoot().getTextContent()).toBe("In the beginning and");
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("expected a range selection");
      expect(selection.getTextContent()).toBe(" ");
    });
  });
});

describe("ClipboardPlugin — Paste as Plain Text through a transform", () => {
  const upperCase: PlainTextPasteTransform = (text) => text.toUpperCase();

  /** Mounts the plugin over a clipboard holding a tab and a backslash. `setTransform` swaps the
   * transform on the mounted plugin; `pasted` collects the `text/plain` of each paste the editor
   * is asked to take. */
  async function transformEnvironment(transform?: PlainTextPasteTransform, logger?: LoggerBasic) {
    stubAsyncClipboard("a\tb\\c");
    const handle: { set?: (next: PlainTextPasteTransform | undefined) => void } = {};
    function Controlled() {
      const [current, set] = useState<PlainTextPasteTransform | undefined>(() => transform);
      useEffect(() => {
        handle.set = (next) => set(() => next);
      }, []);
      return <ClipboardPlugin plainTextPasteTransform={current} logger={logger} />;
    }
    const { editor } = await baseTestEnvironment(
      () => {
        $getRoot().append($createParaNode("p").append($createTextNode("In the beginning")));
      },
      <Controlled />,
    );
    const pasted: string[] = [];
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        pasted.push((event as ClipboardEvent).clipboardData?.getData("text/plain") ?? "");
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    return {
      editor,
      pasted,
      setTransform: (next: PlainTextPasteTransform | undefined) =>
        act(async () => handle.set?.(next)),
    };
  }

  async function settlePaste(): Promise<void> {
    await act(async () => {
      for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it("Ctrl+Shift+V pastes the transformed text", async () => {
    const { editor, pasted } = await transformEnvironment(upperCase);

    await pressShortcut(editor, "v", true);
    await settlePaste();

    expect(pasted).toEqual(["A B\\C"]);
  });

  it("Ctrl+V is not transformed", async () => {
    const { editor, pasted } = await transformEnvironment(upperCase);

    await pressShortcut(editor, "v");
    await settlePaste();

    expect(pasted).toEqual(["a b\\c"]);
  });

  it("a transform given after mount is used", async () => {
    const { editor, pasted, setTransform } = await transformEnvironment();
    await setTransform(upperCase);

    await pressShortcut(editor, "v", true);
    await settlePaste();

    expect(pasted).toEqual(["A B\\C"]);
  });

  it("without a transform Ctrl+Shift+V pastes the cleaned text unchanged", async () => {
    const { editor, pasted } = await transformEnvironment();

    await pressShortcut(editor, "v", true);
    await settlePaste();

    expect(pasted).toEqual(["a b\\c"]);
  });

  it("Ctrl+Shift+V on a non-Latin keyboard layout pastes the transformed text", async () => {
    const { editor, pasted } = await transformEnvironment(upperCase);

    // A Russian layout reports its own letter, `м`, for the key Latin layouts call V.
    const event = await pressShortcut(editor, "м", true, "KeyV");
    await settlePaste();

    expect(event.defaultPrevented).toBe(true);
    expect(pasted).toEqual(["A B\\C"]);
  });

  it("Ctrl+V on a non-Latin keyboard layout pastes the text untransformed", async () => {
    const { editor, pasted } = await transformEnvironment(upperCase);

    const event = await pressShortcut(editor, "м", false, "KeyV");
    await settlePaste();

    expect(event.defaultPrevented).toBe(true);
    expect(pasted).toEqual(["a b\\c"]);
  });

  it("a transform that throws still pastes the cleaned text, and is logged", async () => {
    const logger: LoggerBasic = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    const { editor, pasted } = await transformEnvironment(() => {
      throw new Error("no stylesheet");
    }, logger);

    await pressShortcut(editor, "v", true);
    await settlePaste();

    expect(pasted).toEqual(["a b\\c"]);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("a clipboard that cannot be read is logged, and nothing is transformed or pasted", async () => {
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    const transform = vi.fn(upperCase);
    const { editor, pasted } = await transformEnvironment(transform, logger);
    const denied = () => Promise.reject(new Error("denied"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { read: denied, readText: denied } });

    await pressShortcut(editor, "v", true);
    await settlePaste();

    expect(pasted).toEqual([]);
    expect(transform).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("a transform that leaves nothing pastes nothing", async () => {
    const { editor, pasted } = await transformEnvironment(() => "");

    await pressShortcut(editor, "v", true);
    await settlePaste();

    expect(pasted).toEqual([]);
  });
});

describe("ClipboardPlugin — text pasted inside a char span or note stays there", () => {
  /** A paste event carrying `payload`, shaped the way `@lexical/rich-text`'s handler reads one. */
  function pasteEventWith(payload: { [type: string]: string }): ClipboardEvent {
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: {
        types: Object.keys(payload),
        files: [],
        getData: (type: string) => payload[type] ?? "",
      },
    });
    return event;
  }

  /** `Before ` + `\nd Lord\nd*` + ` after`, or that span inside a footnote. */
  async function spanEnvironment(inNote: boolean): Promise<{
    editor: LexicalEditor;
    spanText: TextNode;
  }> {
    let spanText: TextNode | undefined;
    const { editor } = await baseTestEnvironment(
      () => {
        spanText = $createTextNode("Lord");
        const span = $createCharNode("nd");
        $getRoot().append(
          $createParaNode("p").append(
            $createTextNode("Before "),
            inNote
              ? $createNoteNode("f", "+").append(span.append(spanText))
              : span.append(spanText),
            $createTextNode(" after"),
          ),
        );
      },
      <ClipboardPlugin />,
    );
    if (!spanText) throw new Error("expected the span's text node to exist");
    return { editor, spanText };
  }

  /** A paste of the text `XY` in `flavor`. Ctrl+V delivers html: `navigator.clipboard.read()`
   * exposes no private flavor. */
  function payloadOf(
    flavor: "internal" | "html",
    editor: LexicalEditor,
  ): { [type: string]: string } {
    if (flavor === "html")
      return { "text/html": '<span style="white-space: pre-wrap;">XY</span>', "text/plain": "XY" };
    return {
      "application/x-lexical-editor": JSON.stringify({
        namespace: editor._config.namespace,
        nodes: [serializedTextNode("XY")],
      }),
      "text/plain": "XY",
    };
  }

  for (const inNote of [false, true])
    for (const flavor of ["internal", "html"] as const)
      it(`keeps ${flavor}-flavor text in the span it is pasted into${inNote ? ", inside a note" : ""}`, async () => {
        const { editor, spanText } = await spanEnvironment(inNote);
        await act(async () => editor.update(() => spanText.select(2, 2)));

        await act(async () => {
          editor.dispatchCommand(PASTE_COMMAND, pasteEventWith(payloadOf(flavor, editor)));
        });

        editor.getEditorState().read(() => {
          const para = $getRoot().getFirstChildOrThrow() as ParaNode;
          const texts = para.getAllTextNodes().map((node) => node.getTextContent());
          expect(texts).toEqual(["Before ", "LoXYrd", " after"]);
          expect(spanText.getLatest().getTextContent()).toBe("LoXYrd");
        });
      });
});

/** A serialized plain text node holding `text`. */
function serializedTextNode(text: string) {
  return {
    detail: 0,
    format: 0,
    mode: "normal",
    style: "",
    text,
    type: "text",
    version: 1,
  };
}
