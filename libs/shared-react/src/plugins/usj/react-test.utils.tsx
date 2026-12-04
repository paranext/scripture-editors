// Reaching inside only for tests.
// eslint-disable-next-line @nx/enforce-module-boundaries
import {
  NOTE_PARA_INDEX,
  NOTE_INDEX,
  NOTE_CALLER_INDEX,
} from "../../../../../packages/utilities/src/converters/usj/converter-test.data";
// eslint-disable-next-line @nx/enforce-module-boundaries
import { updateSelection as updateSelectionInternal } from "../../../../../libs/shared/src/nodes/usj/test.utils";
import { SerializedImmutableNoteCallerNode, usjReactNodes } from "../../nodes/usj";
import { registerDisplayPieces } from "./annotation/displayPieces.register";
import { InitialEditorStateType, LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { act, render } from "@testing-library/react";
import { BookCode } from "@eten-tech-foundation/scripture-utilities";
import {
  $createPoint,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $insertNodes,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  $setState,
  EditorUpdateOptions,
  ElementNode,
  KEY_DOWN_COMMAND,
  KEY_ENTER_COMMAND,
  Klass,
  LexicalEditor,
  LexicalNode,
  LexicalNodeReplacement,
  PointType,
  SerializedEditorState,
  TextNode,
} from "lexical";
import { ReactNode, useEffect } from "react";
import { vi } from "vitest";
import {
  $addDisplayAnnotation,
  $createBookNode,
  $createImmutableTypedTextNode,
  $isDisplayAnnotationCarrier,
  $isPieceContinuation,
  $isPlainTextNode,
  $isTypedMarkNode,
  $lastPiece,
  $nodeAfterBoundaryThroughMarks,
  $nodeBeforeBoundaryThroughMarks,
  $logicalOffset,
  $logicalText,
  $pieceHead,
  BookNode,
  NBSP,
  segmentState,
  SerializedNoteNode,
  SerializedParaNode,
  TypedMarkNode,
} from "shared";

export async function baseTestEnvironment(
  $initialEditorState?: InitialEditorStateType,
  children?: ReactNode | undefined,
  /**
   * Defaults to the inline-verse registry. For the block verse layout pass
   * `[TypedMarkNode, ...usjBlockVerseNodes]`, which is what the real editor registers - neither
   * node list includes `TypedMarkNode` on its own.
   */
  nodes: readonly (Klass<LexicalNode> | LexicalNodeReplacement)[] = [
    TypedMarkNode,
    ...usjReactNodes,
  ],
): Promise<{ editor: LexicalEditor }> {
  let editor: LexicalEditor;

  function GrabEditor() {
    const [composerEditor] = useLexicalComposerContext();

    useEffect(() => {
      editor = composerEditor;
    }, [composerEditor]);

    return null;
  }

  function App() {
    return (
      <LexicalComposer
        initialConfig={{
          editorState: $initialEditorState,
          namespace: "TestEditor",
          nodes,
          onError: (error) => {
            throw error;
          },
          theme: {},
        }}
      >
        <GrabEditor />
        <RichTextPlugin
          contentEditable={<ContentEditable />}
          placeholder={null}
          ErrorBoundary={LexicalErrorBoundary}
        />
        {children}
      </LexicalComposer>
    );
  }

  await act(async () => {
    render(<App />);
  });

  // `editor` is defined on React render.
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  return { editor: editor! };
}

/** Let the selectionchange events jsdom queued for earlier writes arrive now, not mid-test. */
export async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/**
 * Builds the `\id` line the way `createBook` shapes it in markerMode "editable": one immutable
 * `\id <code> ` glyph decorator, then `children` as the line's own content, in order. Returns the
 * `BookNode` itself — unlike the line's real deserialization path, this does not append it
 * anywhere — so a test composes it into `$getRoot().append(...)` alongside whatever else it
 * builds, the same way any other node constructor here does.
 *
 * @param code - The book code the line's `\id` marker names.
 * @param children - The line's own content, after the immutable prefix.
 */
export function $createBookLine(code: BookCode, ...children: LexicalNode[]): BookNode {
  return $createBookNode(code).append(
    $createImmutableTypedTextNode("marker", `\\id ${code}${NBSP}`),
    ...children,
  );
}

/**
 * React-aware wrapper around the shared `updateSelection`: runs the selection change inside
 * `act(...)` so re-renders it triggers (e.g. a verse marker toggling its selected state via
 * `useLexicalNodeSelection`) are flushed inside act and don't emit "not wrapped in act(...)"
 * warnings. Same signature as the shared helper; prefer this in tests that render components.
 */
export function updateSelection(...args: Parameters<typeof updateSelectionInternal>): void {
  act(() => {
    updateSelectionInternal(...args);
  });
}

/**
 * Reads a mounted editor's `LexicalEditor` off the `.editor-input` DOM node's `__lexicalEditor`
 * back-reference. This touches a Lexical implementation detail, so it is centralized here rather
 * than reimplemented per test. Prefer the cleaner handle when the editor component renders
 * `children` inside its composer: pass Lexical's `<EditorRefPlugin editorRef={ref} />` as a child
 * and read `ref.current`. Use this reach-in only when that route is unavailable (e.g. the editor
 * renders through a wrapper that strips `children`, or exposes no children slot); the calling test
 * should note why.
 *
 * @param container - The mounted container from `render(...)` (e.g. `result.container`).
 */
export function getEmbeddedLexicalEditor(container: HTMLElement | null | undefined): LexicalEditor {
  const editorInput = container?.querySelector(".editor-input");
  if (!editorInput) throw new Error("editor-input element not found");
  const lexical = (editorInput as unknown as { __lexicalEditor?: LexicalEditor }).__lexicalEditor;
  if (!lexical) throw new Error("lexical editor handle not found");
  return lexical;
}

/**
 * Press the enter key at the selection range in the LexicalEditor.
 *
 * @param editor - The LexicalEditor instance where the selection will be set.
 * @param startNode - The starting LexicalNode of the selection.
 * @param startOffset - The offset within the startNode where the selection begins. Defaults to the
 *   end of the startNode's text content.
 * @param endNode - The ending LexicalNode of the selection. Defaults to the startNode.
 * @param endOffset - The offset within the endNode where the selection ends. Defaults to the
 *   end of the endNode's text content.
 */
export async function pressEnterAtSelection(
  editor: LexicalEditor,
  startNode: LexicalNode,
  startOffset?: number,
  endNode?: LexicalNode,
  endOffset?: number,
) {
  await act(async () => {
    editor.update(() => {
      startOffset ??= startNode.getTextContentSize();
      endOffset ??= endNode ? endNode.getTextContentSize() : startOffset;
      endNode ??= startNode;
      const rangeSelection = $createRangeSelection();
      rangeSelection.anchor = $createPoint(
        startNode.getKey(),
        startOffset,
        $isElementNode(startNode) ? "element" : "text",
      );
      rangeSelection.focus = $createPoint(
        endNode.getKey(),
        endOffset,
        $isElementNode(endNode) ? "element" : "text",
      );
      $setSelection(rangeSelection);
      editor.dispatchCommand(KEY_ENTER_COMMAND, null);
    });
  });
}

/**
 * Presses a key the way the browser does: a real `keydown` on the editor's root element, so
 * Lexical's own `onKeyDown` routing runs — `KEY_DOWN_COMMAND` first, and then, only if nothing
 * claimed it, the matching `KEY_ARROW_*` command that Lexical and `@lexical/rich-text` handle
 * themselves.
 *
 * Prefer {@link pressKey} for a plugin that claims at `KEY_DOWN_COMMAND`: it is cheaper and says
 * exactly what it drives. Use this one when the behavior under test involves what LEXICAL does with
 * an UNCLAIMED press — its arrow handling moves the caret across block boundaries by itself, and a
 * bare `KEY_DOWN_COMMAND` dispatch cannot see any of that.
 *
 * jsdom performs no native caret movement, so what this adds is Lexical's own handling of the key,
 * not the browser's.
 *
 * @param editor - The Lexical editor instance.
 * @param key - The key name (e.g. "ArrowRight", "ArrowLeft").
 */
export async function pressKeyThroughDom(editor: LexicalEditor, key: string): Promise<void> {
  const rootElement = editor.getRootElement();
  if (!rootElement) throw new Error("editor has no root element to press a key on");
  await act(async () => {
    rootElement.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
}

/**
 * Simulates pressing a key by dispatching the KEY_DOWN_COMMAND.
 *
 * @param editor - The Lexical editor instance.
 * @param key - The key name (e.g., "ArrowRight", "ArrowLeft").
 * @param domUpdateDelayMS - Optional delay in milliseconds to wait for DOM updates after the key
 *   press. Defaults to -1 (no wait). If set to 0 or a positive number, the function will wait for the
 *   specified time before resolving.
 * @returns The dispatched event, so a test can assert whether a handler CLAIMED the press
 *   (`defaultPrevented`) and not only where the caret ended up — the two differ wherever jsdom would
 *   perform no movement of its own, and "the caret did not move" alone passes for either reason.
 */
export async function pressKey(
  editor: LexicalEditor,
  key: string,
  domUpdateDelayMS = -1,
): Promise<KeyboardEvent> {
  const event = new KeyboardEvent("keydown", { key: key, bubbles: true, cancelable: true });
  await act(async () => {
    editor.dispatchCommand(KEY_DOWN_COMMAND, event);
  });

  if (domUpdateDelayMS >= 0) {
    // Wait for DOM updates to complete
    await new Promise((resolve) => setTimeout(resolve, domUpdateDelayMS));
  }
  return event;
}

/**
 * Type text after the node in the LexicalEditor.
 *
 * @param editor - The LexicalEditor instance where the selection will be set.
 * @param text - The text to type after the selection.
 * @param node - The LexicalNode after which the selection will start.
 * @param startOffset - The offset within the startNode (after `node`) where the selection begins.
 *   Defaults to the end of the startNode's text content.
 */
export async function typeTextAfterNode(
  editor: LexicalEditor,
  text: string,
  node: LexicalNode,
  startOffset?: number,
) {
  await act(async () => {
    editor.update(() => {
      const startNode = node.getNextSibling() ?? node;
      startOffset ??= startNode.getTextContentSize();
      const rangeSelection = $createRangeSelection();
      rangeSelection.anchor = $createPoint(
        startNode.getKey(),
        startOffset,
        $isElementNode(startNode) ? "element" : "text",
      );
      rangeSelection.focus = $createPoint(
        startNode.getKey(),
        startOffset,
        $isElementNode(startNode) ? "element" : "text",
      );
      $setSelection(rangeSelection);
      $insertNodes([$createTextNode(text)]);
    });
  });
}

/**
 * Type text at the selection point in the LexicalEditor.
 *
 * @param editor - The LexicalEditor instance where the selection will be set.
 * @param text - The text to type at the selection.
 * @param startNode - The starting LexicalNode of the selection.
 * @param startOffset - The offset within the startNode where the selection begins. Defaults to the
 *   end of the startNode's text content.
 * @param endNode - The ending LexicalNode of the selection to delete. Defaults to the startNode.
 * @param endOffset - The offset within the endNode where the deletion ends. Defaults to the
 *   end of the endNode's text content.
 * @param segment - Optional segment attribute to set on the inserted text.
 */
export async function typeTextAtSelection(
  editor: LexicalEditor,
  text: string,
  startNode: LexicalNode,
  startOffset?: number,
  endNode?: LexicalNode,
  endOffset?: number,
  segment?: string,
) {
  await act(async () => {
    editor.update(() => {
      $typeTextAtSelection(text, startNode, startOffset, endNode, endOffset, segment);
    });
  });
}

/**
 * Type text at the selection point in the LexicalEditor.
 *
 * @param text - The text to type at the selection.
 * @param startNode - The starting LexicalNode of the selection.
 * @param startOffset - The offset within the startNode where the selection begins. Defaults to the
 *   end of the startNode's text content.
 * @param endNode - The ending LexicalNode of the selection to delete. Defaults to the startNode.
 * @param endOffset - The offset within the endNode where the deletion ends. Defaults to the
 *   end of the endNode's text content.
 * @param segment - Optional segment attribute to set on the inserted text.
 */
export function $typeTextAtSelection(
  text: string,
  startNode: LexicalNode,
  startOffset?: number | undefined,
  endNode?: LexicalNode | undefined,
  endOffset?: number | undefined,
  segment?: string | undefined,
) {
  startOffset ??= startNode.getTextContentSize();
  endOffset ??= endNode ? endNode.getTextContentSize() : startOffset;
  endNode ??= startNode;
  const rangeSelection = $createRangeSelection();
  rangeSelection.anchor = $createPoint(
    startNode.getKey(),
    startOffset,
    $isElementNode(startNode) ? "element" : "text",
  );
  rangeSelection.focus = $createPoint(
    endNode.getKey(),
    endOffset,
    $isElementNode(endNode) ? "element" : "text",
  );
  $setSelection(rangeSelection);
  rangeSelection.insertText(text);
  if (segment !== undefined) {
    rangeSelection.getNodes().forEach((node) => {
      $setState(node, segmentState, segment);
    });
  }
}

/**
 * Creates text at the selection point in the LexicalEditor.
 *
 * @param editor - The LexicalEditor instance where the selection will be set.
 * @param text - The text to create at the selection.
 * @param startNode - The starting LexicalNode of the selection.
 * @param startOffset - The offset within the startNode where the selection begins. Defaults to the
 *   end of the startNode's text content.
 */
export async function createTextAtSelection(
  editor: LexicalEditor,
  text: string,
  startNode: LexicalNode,
  startOffset?: number,
) {
  await act(async () => {
    editor.update(() => {
      startOffset ??= startNode.getTextContentSize();
      const rangeSelection = $createRangeSelection();
      rangeSelection.anchor = $createPoint(
        startNode.getKey(),
        startOffset,
        $isElementNode(startNode) ? "element" : "text",
      );
      rangeSelection.focus = $createPoint(
        startNode.getKey(),
        startOffset,
        $isElementNode(startNode) ? "element" : "text",
      );
      $setSelection(rangeSelection);
      $insertNodes([$createTextNode(text)]);
    });
  });
}

/**
 * Deletes text within the specified selection range in the LexicalEditor.
 *
 * @param editor - The LexicalEditor instance where the deletion will occur.
 * @param startNode - The starting LexicalNode of the selection to delete.
 * @param startOffset - The offset within the startNode where the selection begins. Defaults to the
 *   end of the startNode's text content.
 * @param endNode - The ending LexicalNode of the selection to delete. Defaults to the startNode.
 * @param endOffset - The offset within the endNode where the deletion ends. Defaults to the
 *   end of the endNode's text content.
 */
export async function deleteTextAtSelection(
  editor: LexicalEditor,
  startNode: LexicalNode,
  startOffset?: number,
  endNode?: LexicalNode,
  endOffset?: number,
) {
  await act(async () => {
    editor.update(() => {
      startOffset ??= startNode.getTextContentSize();
      endOffset ??= endNode ? endNode.getTextContentSize() : startOffset;
      endNode ??= startNode;
      const rangeSelection = $createRangeSelection();
      rangeSelection.anchor = $createPoint(startNode.getKey(), startOffset, "text"); // Assume text for deletion
      rangeSelection.focus = $createPoint(endNode.getKey(), endOffset, "text"); // Assume text for deletion
      $setSelection(rangeSelection);
      rangeSelection.removeText();
    });
  });
}

/**
 * Run generic test update logic in the LexicalEditor for the SUT (Software Under Test).
 * @param editor - The LexicalEditor instance where the update will occur.
 * @param $updateFn - The function containing the update logic.
 * @param options - Optional Lexical update options, e.g. `{ tag: EXTERNAL_USJ_MUTATION_TAG }`.
 */
export async function sutUpdate(
  editor: LexicalEditor,
  $updateFn: () => void,
  options?: EditorUpdateOptions,
) {
  await act(async () => {
    editor.update(() => {
      $updateFn();
    }, options);
  });
}

/**
 * Remove the note caller `onClick` function because it can't be compared since it's anonymous.
 * @param serializedEditorState
 */
export function removeNoteCallerOnClick(
  serializedEditorState: SerializedEditorState,
  noteParaIndex = NOTE_PARA_INDEX,
  noteIndex = NOTE_INDEX,
  noteCallerIndex = NOTE_CALLER_INDEX,
) {
  const note = (serializedEditorState.root.children[noteParaIndex] as SerializedParaNode).children[
    noteIndex
  ] as SerializedNoteNode;
  const noteCaller = note.children[noteCallerIndex] as SerializedImmutableNoteCallerNode;
  delete noteCaller.onClick;
}

/** The annotation type {@link cutEveryCarrierIntoPieces} holds carriers with. */
export const PIECE_CUT_ANNOTATION_TYPE = "piece-cut";

/**
 * Cut every editable display-byte carrier in the editor (a marker glyph, a verse, an attribute
 * run's text, a note's editable caller, a chapter's `\c N` glyph, an unmatched closer) into
 * pieces, the way an annotation held over part of it does: each carrier of two or more bytes is
 * held over its interior (`[1, length - 1)`, or `[1, 2)` for two bytes), so it splits into two or
 * three pieces. A carrier cut this way is the same document as the uncut one, so every reader must
 * give the same answer for both.
 *
 * Registers the piece handlers on `editor` ({@link registerDisplayPieces}, as the annotation plugin
 * does) and leaves them registered.
 *
 * @returns How many carriers were cut.
 */
export async function cutEveryCarrierIntoPieces(editor: LexicalEditor): Promise<number> {
  registerDisplayPieces(editor);
  let cut = 0;
  await act(async () => {
    editor.update(
      () => {
        for (const node of $getRoot().getAllTextNodes()) {
          if (!$isDisplayAnnotationCarrier(node)) continue;
          const length = node.getTextContentSize();
          if (length < 2) continue;
          const end = length === 2 ? 2 : length - 1;
          $addDisplayAnnotation(node, PIECE_CUT_ANNOTATION_TYPE, node.getKey(), 1, end);
          cut += 1;
        }
      },
      { discrete: true },
    );
  });
  return cut;
}

/** How many continuation pieces the editor's tree holds. */
export function countContinuationPieces(editor: LexicalEditor): number {
  return editor
    .getEditorState()
    .read(() => $getRoot().getAllTextNodes().filter($isPieceContinuation).length);
}

/**
 * A text an annotation mark may cut: plain content text, which the uncut tree holds as one node
 * where a mark's edges cut it into several.
 */
function $isCuttableText(node: LexicalNode): node is TextNode {
  return $isPlainTextNode(node) && node.getMode() === "normal" && !node.isUnmergeable();
}

/**
 * `nodes` as the tree with no annotation mark and no carrier cut into pieces holds them: marks
 * flattened, continuation pieces left out, and a run of plain text a mark cut into several nodes
 * as one item (the nodes of the run, in order).
 */
function $unmarkedItems(nodes: LexicalNode[]): LexicalNode[][] {
  const items: LexicalNode[][] = [];
  const visit = (node: LexicalNode): void => {
    if ($isTypedMarkNode(node)) {
      node.getChildren().forEach(visit);
      return;
    }
    if ($isPieceContinuation(node)) return;
    const last = items[items.length - 1];
    if ($isCuttableText(node) && last && $isCuttableText(last[0])) last.push(node);
    else items.push([node]);
  };
  nodes.forEach(visit);
  return items;
}

/** The nearest ancestor of `node` that is not an annotation mark. */
function $unmarkedParent(node: LexicalNode): ElementNode {
  let parent = node.getParentOrThrow();
  while ($isTypedMarkNode(parent)) parent = parent.getParentOrThrow();
  return parent;
}

/**
 * A point as a document with no carrier cut into pieces and no content cut by an annotation mark
 * spells it, so a cut and an uncut document can be compared point for point: a text point names
 * its carrier or its text (by the whole carrier's or the whole run's text, its parent's type — the
 * nearest one that is not a mark — and its place among the parent's items) and the offset into the
 * whole of it; an element point names the element and how many items stand in front of it. An
 * element point in front of a later piece is inside that piece's carrier, and is named so; one in
 * a mark is named by the text it touches.
 *
 * Read-only: call inside `editor.update()` or `editor.getEditorState().read()`.
 */
export function $describeLogicalPoint(node: LexicalNode, offset: number): string {
  if ($isTypedMarkNode(node)) {
    const after = $nodeAfterBoundaryThroughMarks(node, offset);
    if (after && $isTextNode(after)) return $describeLogicalPoint(after, 0);
    const before = $nodeBeforeBoundaryThroughMarks(node, offset);
    if (before && $isTextNode(before)) {
      const last = $lastPiece(before);
      return $describeLogicalPoint(last, last.getTextContentSize());
    }
  }
  if ($isElementNode(node)) {
    const child = node.getChildAtIndex(offset);
    if (child && $isPieceContinuation(child)) return $describeLogicalPoint(child, 0);
    const before = $unmarkedItems(node.getChildren().slice(0, offset));
    return `${node.getType()}[${before.length}]`;
  }
  const head = $pieceHead(node);
  const parent = $unmarkedParent(head);
  const items = $unmarkedItems(parent.getChildren());
  const index = items.findIndex((item) => item.some((member) => member.is(head)));
  const item = items[index] ?? [head];
  const start = item
    .slice(
      0,
      item.findIndex((member) => member.is(head)),
    )
    .reduce((sum, member) => sum + $logicalText(member).length, 0);
  const text = JSON.stringify(item.map((member) => $logicalText(member)).join(""));
  return `${parent.getType()}>${text}#${index}@${start + $logicalOffset(node, offset)}`;
}

/**
 * The current selection, each end described by {@link $describeLogicalPoint}.
 *
 * Read-only: call inside `editor.update()` or `editor.getEditorState().read()`.
 */
export function $describeLogicalSelection(): string {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return "no selection";
  const point = (at: PointType) => $describeLogicalPoint(at.getNode(), at.offset);
  return selection.isCollapsed()
    ? point(selection.anchor)
    : `${point(selection.anchor)}..${point(selection.focus)}`;
}

/**
 * Stands in the async clipboard a paste reads (`navigator.clipboard.read`), holding `text` as its
 * one flavor, along with the `DataTransfer` and `ClipboardEvent` jsdom lacks. Undo it with
 * `vi.unstubAllGlobals()`.
 */
export function stubAsyncClipboard(text: string): void {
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
