/**
 * Keyboard and scroll behavior of the editor context menu — the plugin's first tests.
 *
 * The menu's key handling sits on a CAPTURE-phase `keydown` listener on `document`, while Lexical
 * routes keys from a BUBBLE-phase listener on the root element, so the menu sees a press first and
 * decides whether Lexical ever sees it. Every assertion here drives a real DOM `keydown`
 * (`pressKeyThroughDom`) rather than dispatching `KEY_ENTER_COMMAND` directly: what these pin is
 * propagation BETWEEN those two listeners, which a direct command dispatch cannot see.
 */
import { ClipboardPlugin } from "./ClipboardPlugin";
import { ContextMenuPlugin } from "./ContextMenuPlugin";
import { baseTestEnvironment, pressKeyThroughDom, settle } from "./react-test.utils";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { act, render } from "@testing-library/react";
import {
  $createTextNode,
  $getRoot,
  COMMAND_PRIORITY_LOW,
  COMMAND_PRIORITY_NORMAL,
  COMMAND_PRIORITY_CRITICAL,
  COPY_COMMAND,
  KEY_DOWN_COMMAND,
  KEY_ENTER_COMMAND,
  LexicalEditor,
  PASTE_COMMAND,
  TextNode,
} from "lexical";
import { ReactElement, useEffect, useState } from "react";
import { $createParaNode, TypedMarkNode } from "shared";
import { usjReactNodes } from "../../nodes/usj";

/** Opens the context menu the way a right-click does: a `contextmenu` event on a DESCENDANT of the
 * root element. The plugin deliberately ignores the root element itself, so targeting the root
 * would never open the menu. */
async function rightClick(rootElement: HTMLElement) {
  const target = rootElement.firstElementChild ?? rootElement;
  await act(async () => {
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
}

/** Dispatches a real `keydown` on `document` — what the menu's own capture listener hears. Arrow
 * keys go through the document (not the editor root) because the menu, not the editor, is what is
 * being navigated. */
async function pressKeyOnDocument(key: string) {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

function menuList() {
  return document.querySelector(".typeahead-popover ul");
}

function menuItemTitles() {
  return Array.from(document.querySelectorAll(".typeahead-popover li .text")).map(
    (el) => el.textContent ?? "",
  );
}

function selectedMenuItemTitle() {
  return document.querySelector(".typeahead-popover li.selected .text")?.textContent;
}

async function openMenu(onSelect: () => void, isDisabled = false) {
  const { editor } = await baseTestEnvironment(
    () => {
      $getRoot().append($createParaNode().append($createTextNode("In the beginning")));
    },
    <ContextMenuPlugin options={[{ title: "Insert end note", onSelect, isDisabled }]} />,
  );
  const rootElement = editor.getRootElement();
  if (!rootElement) throw new Error("editor has no root element");
  await rightClick(rootElement);
  return { editor, rootElement };
}

async function openMenuWithEndNoteHighlighted(onSelect: () => void, isDisabled = false) {
  const { editor, rootElement } = await openMenu(onSelect, isDisabled);
  const indexOfEndNote = menuItemTitles().indexOf("Insert end note");
  expect(indexOfEndNote).toBeGreaterThanOrEqual(0);
  // Walk the highlight down onto the extra option, the way the user does.
  for (let i = 0; i <= indexOfEndNote; i++) await pressKeyOnDocument("ArrowDown");
  expect(selectedMenuItemTitle()).toBe("Insert end note");
  return { editor, rootElement };
}

describe("ContextMenuPlugin keyboard selection", () => {
  it("routes Enter to the highlighted menu item instead of letting Lexical claim the keystroke", async () => {
    const onSelect = vi.fn();
    /** Stands in for anything of Lexical's that acts on Enter (rich text's paragraph split, the
     * marker menu's `KEY_ENTER_COMMAND` claim). While the menu is open none of it may run. */
    const lexicalSawEnter = vi.fn();

    const { editor } = await openMenuWithEndNoteHighlighted(onSelect);
    editor.registerCommand(
      KEY_ENTER_COMMAND,
      () => {
        lexicalSawEnter();
        return true;
      },
      COMMAND_PRIORITY_NORMAL,
    );

    await pressKeyThroughDom(editor, "Enter");

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(lexicalSawEnter).not.toHaveBeenCalled();
  });

  it("lets Lexical have Enter once the menu has closed", async () => {
    const lexicalSawEnter = vi.fn();
    const { editor } = await openMenuWithEndNoteHighlighted(vi.fn());
    editor.registerCommand(
      KEY_ENTER_COMMAND,
      () => {
        lexicalSawEnter();
        return true;
      },
      COMMAND_PRIORITY_NORMAL,
    );

    await pressKeyOnDocument("Escape");
    expect(menuList()).toBeNull();
    await pressKeyThroughDom(editor, "Enter");

    // The control for the test above: the harness DOES route Enter to Lexical when the menu is not
    // the one holding the keyboard, so "Lexical never saw Enter" there means the menu claimed it.
    expect(lexicalSawEnter).toHaveBeenCalled();
  });

  // The menu owns Enter for as long as it is up, not only while it holds something to invoke. A
  // press it hands back reaches an editor that still has DOM focus behind the menu, and a host that
  // gates its own Enter behavior on this menu would start a second keyboard mode over a menu that
  // is still armed.
  it("swallows Enter with nothing highlighted, leaving the menu open", async () => {
    const lexicalSawEnter = vi.fn();
    const { editor } = await openMenu(vi.fn());
    editor.registerCommand(
      KEY_ENTER_COMMAND,
      () => {
        lexicalSawEnter();
        return true;
      },
      COMMAND_PRIORITY_NORMAL,
    );
    expect(selectedMenuItemTitle()).toBeUndefined();

    await pressKeyThroughDom(editor, "Enter");

    expect(lexicalSawEnter).not.toHaveBeenCalled();
    expect(menuList()).not.toBeNull();
  });

  // Specifically NOT by handing the press back: a disabled highlighted option is still the menu
  // holding the keyboard, and letting Enter through there is the tempting wrong fix for its being a
  // dead key.
  it("swallows Enter on a disabled option without running it, leaving the menu open", async () => {
    const onSelect = vi.fn();
    const lexicalSawEnter = vi.fn();
    const { editor } = await openMenuWithEndNoteHighlighted(onSelect, true);
    editor.registerCommand(
      KEY_ENTER_COMMAND,
      () => {
        lexicalSawEnter();
        return true;
      },
      COMMAND_PRIORITY_NORMAL,
    );

    await pressKeyThroughDom(editor, "Enter");

    expect(onSelect).not.toHaveBeenCalled();
    expect(lexicalSawEnter).not.toHaveBeenCalled();
    expect(menuList()).not.toBeNull();
  });

  // Nothing closes the menu when focus moves on (Tab), and its key listener is on the whole
  // document — so without this the focused control's Enter would be claimed by a menu the user has
  // already left.
  it("leaves Enter to whatever has focus once focus has moved off the editor", async () => {
    const onSelect = vi.fn();
    await openMenuWithEndNoteHighlighted(onSelect);
    const button = document.createElement("button");
    document.body.append(button);
    try {
      const buttonSawEnter = vi.fn();
      button.addEventListener("keydown", buttonSawEnter);
      button.focus();

      const press = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      await act(async () => {
        button.dispatchEvent(press);
      });

      expect(buttonSawEnter).toHaveBeenCalled();
      expect(press.defaultPrevented).toBe(false);
      expect(onSelect).not.toHaveBeenCalled();
    } finally {
      button.remove();
    }
  });

  // A read-only editor's root is never `contentEditable`, so it can never take focus itself — a
  // right-click there leaves focus on whatever the mousedown focused OUTSIDE the root (in a
  // browser, a mouse-focusable ancestor such as a scroll container; here, a button standing in for
  // it, since jsdom's right-click moves no focus). That focus target is still the menu's own:
  // nothing has moved focus AWAY from it since the menu opened, which is the only thing that hands
  // the keyboard to a different control.
  it("still drives arrow/Enter when a read-only editor's root leaves focus on an already-focused control", async () => {
    const { editor } = await baseTestEnvironment(
      () => {
        $getRoot().append($createParaNode().append($createTextNode("In the beginning")));
      },
      <ContextMenuPlugin />,
    );
    const rootElement = editor.getRootElement();
    if (!rootElement) throw new Error("editor has no root element");
    await act(async () => {
      editor.setEditable(false);
    });
    const copySeen = vi.fn();
    editor.registerCommand(
      COPY_COMMAND,
      () => {
        copySeen();
        return true;
      },
      COMMAND_PRIORITY_NORMAL,
    );
    const button = document.createElement("button");
    document.body.append(button);
    try {
      button.focus();
      expect(document.activeElement).toBe(button);

      await rightClick(rootElement);
      // jsdom's right-click moves no focus, so the button stays where a focusable ancestor would.
      expect(document.activeElement).toBe(button);

      const indexOfCopy = menuItemTitles().indexOf("Copy");
      expect(indexOfCopy).toBeGreaterThanOrEqual(0);
      for (let i = 0; i <= indexOfCopy; i++) await pressKeyOnDocument("ArrowDown");
      expect(selectedMenuItemTitle()).toBe("Copy");

      await pressKeyOnDocument("Enter");

      expect(copySeen).toHaveBeenCalledTimes(1);
      expect(menuList()).toBeNull();
    } finally {
      button.remove();
    }
  });
});

describe("ContextMenuPlugin accessibility", () => {
  it("names the option list as a listbox so its options are announceable", async () => {
    await openMenuWithEndNoteHighlighted(vi.fn());

    const list = menuList();
    if (!list) throw new Error("menu list did not render");
    // `role="option"` is only meaningful inside a listbox; on a bare `ul` a screen reader has no
    // list to announce a position within.
    expect(list.getAttribute("role")).toBe("listbox");
    expect(list.getAttribute("aria-label")).toBeTruthy();
    expect(list.id).toBeTruthy();
  });

  it("points the focused editor at the highlighted option", async () => {
    const { rootElement } = await openMenuWithEndNoteHighlighted(vi.fn());

    // Focus stays in the contenteditable while the menu is open (that is what keeps the selection
    // the chosen item acts on), so the highlight has to be announced from there.
    const list = menuList();
    expect(rootElement.getAttribute("aria-controls")).toBe(list?.id);
    const highlighted = document.querySelector(".typeahead-popover li.selected");
    expect(highlighted?.id).toBeTruthy();
    expect(rootElement.getAttribute("aria-activedescendant")).toBe(highlighted?.id);
  });

  it("stops pointing at an option once the menu closes", async () => {
    const { rootElement } = await openMenuWithEndNoteHighlighted(vi.fn());

    await pressKeyOnDocument("Escape");

    expect(menuList()).toBeNull();
    expect(rootElement.hasAttribute("aria-activedescendant")).toBe(false);
    expect(rootElement.hasAttribute("aria-controls")).toBe(false);
  });
});

describe("ContextMenuPlugin holds the keyboard modally while open", () => {
  it("claims a printable key and Backspace, leaving the document and the menu untouched, then releases the keyboard after Escape", async () => {
    const lexicalSawKeyDown = vi.fn();
    const { editor } = await openMenu(vi.fn());
    editor.registerCommand(
      KEY_DOWN_COMMAND,
      () => {
        lexicalSawKeyDown();
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );

    await pressKeyThroughDom(editor, "a");
    await pressKeyThroughDom(editor, "Backspace");

    expect(lexicalSawKeyDown).not.toHaveBeenCalled();
    expect(menuList()).not.toBeNull();

    await pressKeyOnDocument("Escape");
    expect(menuList()).toBeNull();

    await pressKeyThroughDom(editor, "a");
    expect(lexicalSawKeyDown).toHaveBeenCalledTimes(1);
  });

  it("does not claim a bare modifier key by itself", async () => {
    const { rootElement } = await openMenu(vi.fn());
    const press = new KeyboardEvent("keydown", {
      key: "Shift",
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      rootElement.dispatchEvent(press);
    });

    expect(press.defaultPrevented).toBe(false);
    expect(menuList()).not.toBeNull();
  });

  it("does not claim a composing Enter, leaving it to the IME", async () => {
    const onSelect = vi.fn();
    const { rootElement } = await openMenuWithEndNoteHighlighted(onSelect);
    const press = new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      rootElement.dispatchEvent(press);
    });

    expect(onSelect).not.toHaveBeenCalled();
    expect(press.defaultPrevented).toBe(false);
    expect(menuList()).not.toBeNull();
  });

  it("still drives Enter and closes on a plain Enter with keyCode 229 unset", async () => {
    // Control for the composing test above: an ordinary Enter (not composing) still works.
    const onSelect = vi.fn();
    const { editor } = await openMenuWithEndNoteHighlighted(onSelect);

    await pressKeyThroughDom(editor, "Enter");

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(menuList()).toBeNull();
  });

  it("still drives arrow keys and Enter after a mousedown lands focus on a disabled item", async () => {
    const { editor, rootElement } = await openMenuWithEndNoteHighlighted(vi.fn(), true);
    const disabledItem = document.querySelector<HTMLLIElement>(".typeahead-popover li.selected");
    if (!disabledItem) throw new Error("disabled item did not render");
    const initialTitle = selectedMenuItemTitle();
    // jsdom does not implement the browser's default mousedown-focuses-target action, so this
    // simulates it directly, the way a real mousedown on a `tabIndex=-1` element would.
    await act(async () => {
      disabledItem.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      disabledItem.focus();
    });
    expect(document.activeElement).toBe(disabledItem);
    expect(rootElement.contains(document.activeElement)).toBe(false);

    await pressKeyOnDocument("ArrowDown");
    expect(selectedMenuItemTitle()).not.toBe(initialTitle);

    // Walk onto "Copy", an enabled built-in item, and confirm Enter still runs it.
    const copySeen = vi.fn();
    editor.registerCommand(
      COPY_COMMAND,
      () => {
        copySeen();
        return true;
      },
      COMMAND_PRIORITY_NORMAL,
    );
    const titles = menuItemTitles();
    const indexOfCopy = titles.indexOf("Copy");
    let remainingPresses = titles.length;
    while (selectedMenuItemTitle() !== "Copy" && remainingPresses > 0) {
      await pressKeyOnDocument("ArrowDown");
      remainingPresses -= 1;
    }
    expect(indexOfCopy).toBeGreaterThanOrEqual(0);
    expect(selectedMenuItemTitle()).toBe("Copy");
    await pressKeyOnDocument("Enter");
    expect(copySeen).toHaveBeenCalledTimes(1);
    expect(menuList()).toBeNull();
  });
});

describe("ContextMenuPlugin scrolling", () => {
  it("stays open when the scroll happens INSIDE the menu", async () => {
    await openMenuWithEndNoteHighlighted(vi.fn());
    const list = menuList();
    if (!list) throw new Error("menu list did not render");

    // A real scroll event on an element does not bubble, but the plugin's close-on-scroll listener
    // is registered on `window` in CAPTURE phase, which fires for a descendant's non-bubbling
    // event all the same — so scrolling the menu's own list used to close the menu, leaving the
    // items below the fold unreachable by mouse.
    await act(async () => {
      list.dispatchEvent(new Event("scroll", { bubbles: false }));
    });

    expect(menuList()).not.toBeNull();
  });

  it("closes when the scroll happens outside the menu", async () => {
    const { rootElement } = await openMenuWithEndNoteHighlighted(vi.fn());

    // The case the close-on-scroll listener exists for: the page moves under a menu that is
    // positioned in fixed viewport coordinates, so the menu no longer points at anything.
    await act(async () => {
      rootElement.dispatchEvent(new Event("scroll", { bubbles: false }));
    });

    expect(menuList()).toBeNull();
  });

  it("closes without throwing when a scroll event targets window itself", async () => {
    await openMenuWithEndNoteHighlighted(vi.fn());

    // A synthetic scroll can be dispatched directly on `window`, whose `event.target` is `window`
    // itself rather than a Node — `Node.prototype.contains` throws on a non-Node argument, which
    // (uncaught, inside an event listener) would leave the menu open and stale.
    await act(async () => {
      expect(() => {
        globalThis.dispatchEvent(new Event("scroll"));
      }).not.toThrow();
    });

    expect(menuList()).toBeNull();
  });

  it("scrolls the highlighted item into view within the list when navigation moves it out of view", async () => {
    await openMenu(vi.fn());
    const list = menuList();
    if (!list || !(list instanceof HTMLUListElement)) throw new Error("menu list did not render");
    const items = Array.from(list.querySelectorAll("li"));
    expect(items.length).toBeGreaterThan(1);
    // jsdom lays out everything at zero size, so give the list a short viewport (room for one item)
    // and stack the items below it, the shape a panel-clamped menu takes in a real browser.
    Object.defineProperty(list, "clientHeight", { value: 30, configurable: true });
    let scrollTop = 0;
    Object.defineProperty(list, "scrollTop", {
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
      configurable: true,
    });
    // `list` is `position: static`, so in a real browser `offsetTop` is measured from the outer
    // fixed-position portal div, not from `list` — a `padding-top` on `.typeahead-popover` (or any
    // spacing above the list within that portal) shifts every item's `offsetTop` by that amount
    // while its ON-SCREEN position, and so its `getBoundingClientRect()`, does not move. Give
    // `offsetTop` a fake 40px padding relative to each item's rect-derived position, so a fix that
    // still reads `offsetTop` computes a different (wrong) `scrollTop` than one that reads rects.
    const PORTAL_PADDING = 40;
    const LIST_PAGE_TOP = 500;
    Object.defineProperty(list, "getBoundingClientRect", {
      value: () => new DOMRect(0, LIST_PAGE_TOP, 100, 30),
      configurable: true,
    });
    items.forEach((item, i) => {
      Object.defineProperty(item, "offsetTop", {
        value: i * 30 + PORTAL_PADDING,
        configurable: true,
      });
      Object.defineProperty(item, "offsetHeight", { value: 30, configurable: true });
      Object.defineProperty(item, "getBoundingClientRect", {
        value: () => new DOMRect(0, LIST_PAGE_TOP + i * 30, 100, 30),
        configurable: true,
      });
    });

    // Nothing highlighted yet, so ArrowUp jumps straight to the LAST item in one press — landing
    // on it directly, rather than accumulating scroll state across a run of ArrowDown presses.
    await pressKeyOnDocument("ArrowUp");

    expect(selectedMenuItemTitle()).toBe(
      items[items.length - 1].querySelector(".text")?.textContent,
    );
    // The rect-derived answer: the last item's on-screen top relative to the list's own rect.
    expect(list.scrollTop).toBe((items.length - 1) * 30);
  });
});

describe("ContextMenuPlugin window focus", () => {
  it("closes when the window loses focus", async () => {
    await openMenuWithEndNoteHighlighted(vi.fn());

    // A click in another iframe or application never produces a `pointerdown` in this document, so
    // the window's own `blur` is the only signal that the user has moved on.
    await act(async () => {
      globalThis.dispatchEvent(new Event("blur"));
    });

    expect(menuList()).toBeNull();
  });

  it("stays open when an element inside the menu loses focus", async () => {
    await openMenuWithEndNoteHighlighted(vi.fn());
    const list = menuList();
    if (!list) throw new Error("menu list did not render");

    // An element's `blur` does not bubble, so it never reaches the window-level listener.
    await act(async () => {
      list.dispatchEvent(new Event("blur", { bubbles: false }));
    });

    expect(menuList()).not.toBeNull();
  });
});

describe("ContextMenuPlugin highlight follows the mouse, not a stationary pointer", () => {
  it("does not highlight an item the pointer merely ends up over without moving", async () => {
    const { editor } = await baseTestEnvironment(
      () => {
        $getRoot().append($createParaNode().append($createTextNode("In the beginning")));
      },
      <ContextMenuPlugin options={[{ title: "Insert end note", onSelect: vi.fn() }]} />,
    );
    const rootElement = editor.getRootElement();
    if (!rootElement) throw new Error("editor has no root element");
    await rightClick(rootElement);
    const item = document.querySelectorAll(".typeahead-popover li")[1];

    // A clamped menu can open with the (stationary) pointer already over an item: the browser's
    // post-layout hover recompute fires `mouseover`/`mouseenter` with no real pointer motion.
    await act(async () => {
      item.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      item.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
    });
    expect(selectedMenuItemTitle()).toBeUndefined();

    await act(async () => {
      item.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    });
    expect(selectedMenuItemTitle()).toBe(item.querySelector(".text")?.textContent);
  });
});

describe("ContextMenuPlugin item identity", () => {
  it("keeps the same DOM li elements across a rebuild with equal options", async () => {
    const onSelect = vi.fn();
    let rootElement: HTMLElement | null = null;

    function Host({ label }: { label: string }) {
      const [composerEditor] = useLexicalComposerContext();
      useEffect(() => {
        rootElement = composerEditor.getRootElement();
      }, [composerEditor]);
      // A NEW array/object every render, the shape a host rebuild (e.g. a caret move recomputing
      // its extra options) produces even when the option's own content hasn't changed.
      return <ContextMenuPlugin options={[{ title: label, onSelect }]} />;
    }

    function App({ label }: { label: string }) {
      return (
        <LexicalComposer
          initialConfig={{
            namespace: "TestEditor",
            nodes: [TypedMarkNode, ...usjReactNodes],
            onError: (error) => {
              throw error;
            },
            theme: {},
            editorState: () => {
              $getRoot().append($createParaNode().append($createTextNode("In the beginning")));
            },
          }}
        >
          <RichTextPlugin
            contentEditable={<ContentEditable />}
            placeholder={null}
            ErrorBoundary={LexicalErrorBoundary}
          />
          <Host label={label} />
        </LexicalComposer>
      );
    }

    let rerender: (ui: ReactElement) => void;
    await act(async () => {
      ({ rerender } = render(<App label="Insert end note" />));
    });
    if (!rootElement) throw new Error("editor has no root element");
    await rightClick(rootElement);
    const before = Array.from(document.querySelectorAll(".typeahead-popover li"));
    expect(before.length).toBeGreaterThan(0);

    await act(async () => {
      rerender(<App label="Insert end note" />);
    });

    const after = Array.from(document.querySelectorAll(".typeahead-popover li"));
    expect(after).toEqual(before);
  });
});

/**
 * The context menu's Cut/Copy dispatch the same commands the keyboard shortcuts do, so they are
 * covered by the same empty-copy guard (`registerEmptyCopyGuard`). This pins that the leg really
 * does go through it, rather than dispatching around it — both in the shape the shipped editors
 * mount (alongside `ClipboardPlugin`, which registers the guard too) and with `ContextMenuPlugin`
 * mounted alone, which a host consuming the plugin on its own is free to do.
 *
 * Note where `onSelect` runs: inside `editor.update()` (see the plugin's Enter handler). That is
 * why the guard has to live on the COMMAND and read the live selection — a check in front of the
 * dispatch reading the last committed state would be both stale and, via `editor.read()`, unsafe
 * to call from there.
 *
 * `document.execCommand("copy")` is the observable, as everywhere else in this suite: called means
 * a clipboard write reached the browser, not called means the clipboard is untouched.
 */
let execCommand: ReturnType<typeof vi.fn>;

beforeEach(() => {
  execCommand = vi.fn(() => true);
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    writable: true,
    value: execCommand,
  });
});

afterEach(async () => {
  // Drain `@lexical/clipboard`'s module-level `EVENT_LATENCY` (50ms) handle, which otherwise makes
  // a test that reached the real copy path silence the next test's assertion.
  await new Promise((resolve) => setTimeout(resolve, 60));
  Reflect.deleteProperty(document, "execCommand");
});

async function contextMenuEnvironment(
  withClipboardPlugin = true,
): Promise<{ editor: LexicalEditor; text: TextNode }> {
  let text: TextNode | undefined;
  const { editor } = await baseTestEnvironment(
    () => {
      text = $createTextNode("In the beginning");
      $getRoot().append($createParaNode("p").append(text));
    },
    <>
      {withClipboardPlugin && <ClipboardPlugin />}
      <ContextMenuPlugin />
    </>,
  );
  if (!text) throw new Error("expected the initial text node to exist");
  return { editor, text };
}

/**
 * Opens the context menu over the editor's content and activates the option at `index` the way a
 * keyboard user would (the plugin's own arrow/Enter handling), rather than by reaching for the
 * rendered menu's markup. Built-in order: Cut, Copy, Paste, Paste as Plain Text.
 */
async function chooseContextMenuOption(editor: LexicalEditor, index: number): Promise<void> {
  const rootElement = editor.getRootElement();
  const target = rootElement?.firstElementChild;
  if (!target) throw new Error("expected the editor to have rendered content to right-click");
  await act(async () => {
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  for (let step = 0; step <= index; step++) {
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
  }
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

const COPY_OPTION = 1;
const CUT_OPTION = 0;

/**
 * Opens the context menu and clicks the option titled `title` the way a mouse user does: the
 * mousedown on the item takes focus off the editor first. jsdom does not run the browser's
 * mousedown-focuses-target default, so it is done here, as it is for the disabled-item test above.
 */
async function clickContextMenuOption(editor: LexicalEditor, title: string): Promise<void> {
  const target = editor.getRootElement()?.firstElementChild;
  if (!target) throw new Error("expected the editor to have rendered content to right-click");
  await act(async () => {
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const item = Array.from(document.querySelectorAll<HTMLLIElement>(".typeahead-popover li")).find(
    (li) => li.querySelector(".text")?.textContent === title,
  );
  if (!item) throw new Error(`expected a "${title}" menu item`);
  await act(async () => {
    item.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    item.focus();
  });
  expect(document.activeElement).toBe(item);
  await act(async () => {
    item.click();
  });
}

describe("ContextMenuPlugin — Paste", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["Paste", "Paste as Plain Text"])(
    "logs a clipboard read that fails for %s to the plugin's logger",
    async (title) => {
      const denied = () => Promise.reject(new Error("clipboard read denied"));
      vi.stubGlobal("navigator", { ...navigator, clipboard: { read: denied, readText: denied } });
      const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
      const { editor } = await baseTestEnvironment(
        () => $getRoot().append($createParaNode("p").append($createTextNode("text"))),
        <ContextMenuPlugin logger={logger} />,
      );

      await clickContextMenuOption(editor, title);
      await settle();

      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(String(logger.warn.mock.calls[0][0])).toContain("clipboard read denied");
    },
  );
});

describe("ContextMenuPlugin — Cut/Copy go through the empty-copy guard", () => {
  it("Copy with a collapsed caret leaves the clipboard untouched", async () => {
    const { editor, text } = await contextMenuEnvironment();
    await act(async () => editor.update(() => text.select(3, 3)));

    await chooseContextMenuOption(editor, COPY_OPTION);

    expect(execCommand).not.toHaveBeenCalled();
  });

  it("Cut with a collapsed caret leaves the clipboard untouched and removes nothing", async () => {
    const { editor, text } = await contextMenuEnvironment();
    await act(async () => editor.update(() => text.select(3, 3)));

    await chooseContextMenuOption(editor, CUT_OPTION);

    expect(execCommand).not.toHaveBeenCalled();
    editor.getEditorState().read(() => expect(text.getTextContent()).toBe("In the beginning"));
  });

  it("Copy with a selection copies — the menu leg is really wired to the command", async () => {
    const { editor, text } = await contextMenuEnvironment();
    await act(async () => editor.update(() => text.select(0, text.getTextContentSize())));

    await chooseContextMenuOption(editor, COPY_OPTION);

    expect(execCommand).toHaveBeenCalledWith("copy");
  });
});

describe("ContextMenuPlugin mounted without ClipboardPlugin", () => {
  it("Copy with a collapsed caret still leaves the clipboard untouched — the plugin carries its own guard", async () => {
    const { editor, text } = await contextMenuEnvironment(false);
    await act(async () => editor.update(() => text.select(3, 3)));

    await chooseContextMenuOption(editor, COPY_OPTION);

    expect(execCommand).not.toHaveBeenCalled();
  });

  it("Copy with a selection still copies — the standalone guard does not over-claim", async () => {
    const { editor, text } = await contextMenuEnvironment(false);
    await act(async () => editor.update(() => text.select(0, text.getTextContentSize())));

    await chooseContextMenuOption(editor, COPY_OPTION);

    expect(execCommand).toHaveBeenCalledWith("copy");
  });
});

describe("ContextMenuPlugin — Escape", () => {
  it("claims the Escape that closes the menu, so a host's own Escape handling can skip it", async () => {
    const { editor } = await contextMenuEnvironment();
    const target = editor.getRootElement()?.firstElementChild;
    if (!target) throw new Error("expected the editor to have rendered content to right-click");
    await act(async () => {
      target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });

    await act(async () => {
      target.dispatchEvent(escape);
    });

    expect(escape.defaultPrevented).toBe(true);
    expect(document.querySelector(".typeahead-popover")).toBeNull();
  });

  it("leaves an Escape alone while the menu is closed", async () => {
    const { editor } = await contextMenuEnvironment();
    const target = editor.getRootElement()?.firstElementChild;
    if (!target) throw new Error("expected the editor to have rendered content");
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });

    await act(async () => {
      target.dispatchEvent(escape);
    });

    expect(escape.defaultPrevented).toBe(false);
  });
});

describe("ContextMenuPlugin — Paste", () => {
  beforeEach(() => {
    // jsdom has no async clipboard API. A read that never settles is enough: this asserts only
    // that a paste reached it.
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { read: vi.fn(() => new Promise(() => undefined)) },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the clipboard", async () => {
    const { editor, text } = await contextMenuEnvironment();
    await act(async () => editor.update(() => text.select(3, 3)));

    await clickContextMenuOption(editor, "Paste");
    await settle();

    expect(vi.mocked(navigator.clipboard.read)).toHaveBeenCalledTimes(1);
  });
});

describe("ContextMenuPlugin — Paste as Plain Text through a transform", () => {
  const PASTE_OPTION = 2;
  const PASTE_PLAIN_OPTION = 3;

  /** Stands in the async clipboard the paste options read, holding `text` as its one flavor. */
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
      },
      permissions: { query: async () => ({ state: "granted" }) },
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The `text/plain` of each paste the editor is asked to take after the menu option at `option`
   * is chosen over a clipboard holding a tab and a backslash. */
  async function pasteThroughMenu(
    option: number,
    transform: ((text: string) => string) | undefined,
    transformAfterMount?: (text: string) => string,
  ): Promise<string[]> {
    stubAsyncClipboard("a\tb\\c");
    const handle: { set?: (next: ((text: string) => string) | undefined) => void } = {};
    function Controlled() {
      const [current, set] = useState<((text: string) => string) | undefined>(() => transform);
      useEffect(() => {
        handle.set = (next) => set(() => next);
      }, []);
      return <ContextMenuPlugin plainTextPasteTransform={current} />;
    }
    const { editor } = await baseTestEnvironment(
      () => {
        $getRoot().append($createParaNode("p").append($createTextNode("In the beginning")));
      },
      <Controlled />,
    );
    if (transformAfterMount) await act(async () => handle.set?.(transformAfterMount));
    const pasted: string[] = [];
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        pasted.push((event as ClipboardEvent).clipboardData?.getData("text/plain") ?? "");
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    await chooseContextMenuOption(editor, option);
    await act(async () => {
      for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return pasted;
  }

  it("Paste as Plain Text pastes the transformed text", async () => {
    expect(await pasteThroughMenu(PASTE_PLAIN_OPTION, (text) => text.toUpperCase())).toEqual([
      "A B\\C",
    ]);
  });

  it("a transform given after mount is used", async () => {
    expect(
      await pasteThroughMenu(PASTE_PLAIN_OPTION, undefined, (text) => text.toUpperCase()),
    ).toEqual(["A B\\C"]);
  });

  it("Paste is not transformed", async () => {
    expect(await pasteThroughMenu(PASTE_OPTION, (text) => text.toUpperCase())).toEqual(["a b\\c"]);
  });
});
