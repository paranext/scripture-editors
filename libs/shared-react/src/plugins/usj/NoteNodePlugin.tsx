import {
  $isImmutableNoteCallerNode,
  $isImmutableVerseNode,
  defaultCrossRefCallers,
  defaultNoteCallers,
  ImmutableNoteCallerNode,
  NoteCallerOnClick,
  UsjNodeOptions,
} from "../../nodes/usj";
import { ViewOptions } from "../../views/view-options.utils";
import { $dropFilledCharPlaceholder } from "./CharNodePlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $findMatchingParent, mergeRegister } from "@lexical/utils";
import {
  $createRangeSelection,
  $createTextNode,
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  COMMAND_PRIORITY_LOW,
  EditorState,
  LexicalEditor,
  LexicalNode,
  NodeMutation,
  SELECTION_CHANGE_COMMAND,
  TextNode,
} from "lexical";
import { useEffect, useRef } from "react";
import {
  $createMarkerTrailingSeparator,
  $findFirstAncestorNoteNode,
  $getNoteCallerPreviewText,
  $isCharNode,
  $isMarkerNode,
  $isMarkerTrailingSeparator,
  $isNoteNode,
  $isParaLikeNode,
  $isSomeParaNode,
  $logicalText,
  $pieces,
  CharNode,
  GENERATOR_NOTE_CALLER,
  getEditableCallerText,
  LoggerBasic,
  NBSP,
  NoteNode,
} from "shared";

export interface CounterStyleRuleLike {
  name: string;
  symbols: string;
  type?: number;
}

/**
 * This plugin is responsible for handling NoteNode and NoteNodeCaller interactions. It also
 * updates the counter style symbols for note callers when the node options change.
 * @param expandedNoteKeyRef - Ref to track the currently expanded note key, if any.
 * @param nodeOptions - Node options that includes the list of potential node callers.
 * @param viewOptions - View options of the editor.
 * @param logger - Logger to use, if any.
 * @returns
 */
export function NoteNodePlugin<TLogger extends LoggerBasic>({
  expandedNoteKeyRef,
  nodeOptions,
  viewOptions,
  logger,
}: {
  expandedNoteKeyRef: React.MutableRefObject<string | undefined>;
  nodeOptions: UsjNodeOptions;
  viewOptions: ViewOptions | undefined;
  logger?: TLogger;
}): null {
  const [editor] = useLexicalComposerContext();
  useNodeOptions(nodeOptions, logger);
  useNoteNode(editor, expandedNoteKeyRef, viewOptions, logger, nodeOptions.noteCallerOnClick);
  return null;
}

/**
 * This hook is responsible for handling updates to `nodeOptions`.
 * @param nodeOptions - Node options that includes the list of potential note and cross-reference
 *   callers.
 * @param logger - Logger to use, if any.
 */
function useNodeOptions(nodeOptions: UsjNodeOptions, logger?: LoggerBasic) {
  const previousNoteCallersRef = useRef<string[] | undefined>(undefined);
  const previousCrossRefCallersRef = useRef<string[] | undefined>(undefined);
  const nodeOptionsNoteCallers = nodeOptions.noteCallers;
  const nodeOptionsCrossRefCallers = nodeOptions.crossRefCallers;

  useEffect(() => {
    let noteCallers = nodeOptionsNoteCallers;
    if (!noteCallers || noteCallers.length <= 0) noteCallers = defaultNoteCallers;
    if (previousNoteCallersRef.current !== noteCallers) {
      previousNoteCallersRef.current = noteCallers;
      updateCounterStyleSymbols("note-callers", noteCallers, logger);
    }
  }, [logger, nodeOptionsNoteCallers]);

  useEffect(() => {
    let crossRefCallers = nodeOptionsCrossRefCallers;
    if (!crossRefCallers || crossRefCallers.length <= 0) crossRefCallers = defaultCrossRefCallers;
    if (previousCrossRefCallersRef.current !== crossRefCallers) {
      previousCrossRefCallersRef.current = crossRefCallers;
      updateCounterStyleSymbols("cross-ref-callers", crossRefCallers, logger);
    }
  }, [logger, nodeOptionsCrossRefCallers]);
}

/**
 * This hook is responsible for handling NoteNode and NoteNodeCaller interactions.
 * @param editor - The LexicalEditor instance used to access the DOM.
 * @param expandedNoteKeyRef - Ref to track the currently expanded note key, if any.
 * @param viewOptions - View options of the editor.
 * @param logger - Logger to use, if any.
 * @param noteCallerOnClick - The host's note caller click handler, which every caller gets.
 */
function useNoteNode(
  editor: LexicalEditor,
  expandedNoteKeyRef: React.MutableRefObject<string | undefined>,
  viewOptions: ViewOptions | undefined,
  logger: LoggerBasic | undefined,
  noteCallerOnClick: NoteCallerOnClick | undefined,
) {
  // A ref, so a host handing a new handler does not re-register every note handler below (which
  // would flip same-priority ties) and re-run the caller transform over every note: a caller keeps
  // the handler it was built with until something else changes it.
  const noteCallerOnClickRef = useRef(noteCallerOnClick);
  useEffect(() => {
    noteCallerOnClickRef.current = noteCallerOnClick;
  }, [noteCallerOnClick]);

  useEffect(() => {
    if (!editor.hasNodes([CharNode, NoteNode, ImmutableNoteCallerNode])) {
      throw new Error(
        "NoteNodePlugin: CharNode, NoteNode or ImmutableNoteCallerNode not registered on editor!",
      );
    }

    const doubleClickListener = (event: MouseEvent) =>
      editor.update(() => $handleDoubleClick(event));

    return mergeRegister(
      // Remove NoteNode if it doesn't contain a caller node and ensure typed text goes before it.
      editor.registerNodeTransform(NoteNode, (node) => $noteNodeTransform(node, viewOptions)),

      // Update NoteNodeCaller preview text when NoteNode children text is changed.
      editor.registerNodeTransform(CharNode, $noteCharNodeTransform),
      editor.registerNodeTransform(TextNode, $noteTextNodeTransform),

      // Ensure a separator after the caller, and that a click on it reaches the host.
      editor.registerNodeTransform(ImmutableNoteCallerNode, (node) =>
        $noteCallerNodeTransform(node, noteCallerOnClickRef.current),
      ),

      // Re-generate all note callers when a note is removed.
      editor.registerMutationListener(
        ImmutableNoteCallerNode,
        (nodeMutations, { prevEditorState }) =>
          generateNoteCallersOnDestroy(nodeMutations, prevEditorState),
      ),

      // Handle the cursor moving next to a NoteNode. NoteNode arrow key navigation when note is
      // after a verse node is handled in the ArrowNavigationPlugin.
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => $handleCursorNextToNoteNode(editor, expandedNoteKeyRef, viewOptions, logger),
        COMMAND_PRIORITY_LOW,
      ),

      // Handle double-click of a word immediately following a NoteNode (no space between).
      editor.registerRootListener(
        (rootElement: HTMLElement | null, prevRootElement: HTMLElement | null) => {
          if (prevRootElement !== null) {
            prevRootElement.removeEventListener("dblclick", doubleClickListener);
          }
          if (rootElement !== null) {
            rootElement.addEventListener("dblclick", doubleClickListener);
          }
        },
      ),
    );
  }, [editor, expandedNoteKeyRef, logger, viewOptions]);
}

/**
 * Cleans up a NoteNode to ensure it is valid.
 *
 * @remarks Removes a NoteNode if it does not contain an ImmutableNoteCallerNode child when
 * `markerMode` is not 'editable'. This can happen during certain editing operations or data
 * inconsistencies. When editing notes we may intentionally exclude the caller by setting it empty.
 * Also if the first node is a TextNode move it before the NoteNode, i.e. the user typed when the
 * selection was at the beginning of a NoteNode.
 * @param node - The NoteNode to check.
 * @param viewOptions - The view options that includes the marker mode.
 */
function $noteNodeTransform(node: NoteNode, viewOptions: ViewOptions | undefined): void {
  const nodeChildren = node.getChildren();
  // A note with no glyphs left was deleted whole. Lexical keeps it when the deleted range ended at
  // the note, since it puts a range's end at the start of the text after the note inside the note.
  if (nodeChildren.length === 0 && viewOptions?.markerMode === "editable") {
    node.remove();
    return;
  }
  const hasNoteCaller = nodeChildren.some((child) => $isImmutableNoteCallerNode(child));
  if (!hasNoteCaller && viewOptions?.markerMode !== "editable" && node.getCaller() !== "") {
    // A removed note has no place to move its stray first child to.
    node.remove();
    return;
  }

  if (nodeChildren.length > 0) {
    const firstChild = nodeChildren[0];
    if ($isTextNode(firstChild) && !$isMarkerNode(firstChild)) {
      // Never eject the expanded editable caller text (` caller<NBSP>`, getEditableCallerText):
      // after the opening glyph is deleted it becomes the note's first child, and ejecting it
      // plants the caller word in the paragraph on every serialization round (live-observed as a
      // repeated `word~` spray). It must stay in place so MarkerEditPlugin's note-deletion
      // transform can recognize the damaged editable note and remove it whole. User-typed stray
      // text at the note's start (any other text) is still salvaged out. A text an annotation cut
      // into pieces is read, and moved, whole.
      if ($logicalText(firstChild) !== getEditableCallerText(node.getCaller()))
        for (const piece of $pieces(firstChild)) node.insertBefore(piece);
    }
  }
}

/**
 * Ensures the engine's tagged separator follows `node` (a note's caller or top-level CharNode). A
 * bare lone NBSP already in that slot is a separator without its tag, so it is replaced by a tagged
 * one: untagged, typing at its end would land inside it and the NBSP would be saved as content.
 * Anything else in that slot (content text, the closing glyph) keeps its bytes, and the separator
 * goes in front of it.
 */
function $ensureNoteSeparatorAfter(node: LexicalNode): void {
  const next = node.getNextSibling();
  if ($isMarkerTrailingSeparator(next)) return;
  if ($isTextNode(next) && !$isMarkerNode(next) && next.getTextContent() === NBSP)
    next.replace($createMarkerTrailingSeparator());
  else node.insertAfter($createMarkerTrailingSeparator());
}

/**
 * Resets a tagged note separator's changed text back to exactly one NBSP. Text added to the
 * separator is the user's, so it is kept as content right after the separator, with the caret at
 * its end. A separator carries no data, so content on either side of it saves the same bytes.
 */
function $restoreNoteSeparator(separator: TextNode): void {
  const text = separator.getTextContent();
  const at = text.indexOf(NBSP);
  const added = at < 0 ? text : text.slice(0, at) + text.slice(at + 1);
  separator.setTextContent(NBSP);
  if (!added) {
    separator.selectEnd();
    return;
  }
  const content = $createTextNode(added);
  separator.insertAfter(content);
  content.selectEnd();
}

/**
 * Changes in NoteNode children text are updated in the NoteNodeCaller preview text.
 * Also ensure a separator after each note top-level CharNode.
 * @param node - CharNode thats needs its preview text updated.
 */
function $noteCharNodeTransform(node: CharNode): void {
  const parent = node.getParentOrThrow();
  const children = parent.getChildren();
  const noteCaller = children.find((child) => $isImmutableNoteCallerNode(child));
  if (!$isCharNode(node) || !$isNoteNode(parent) || !noteCaller) return;

  const previewText = $getNoteCallerPreviewText(children);
  if (noteCaller.getPreviewText() !== previewText) noteCaller.setPreviewText(previewText);

  $ensureNoteSeparatorAfter(node);
}

/**
 * Changes in NoteNode children text are updated in the NoteNodeCaller preview text.
 * Also restore a note separator whose text was changed, keeping any added text as content.
 * Also remove an empty CharNode's placeholder inside NoteNode once other text content is added.
 * @param node - TextNode thats needs its preview text updated.
 */
function $noteTextNodeTransform(node: TextNode): void {
  const noteNode = $findFirstAncestorNoteNode(node);
  const children = noteNode?.getChildren();
  const noteCaller = children?.find((child) => $isImmutableNoteCallerNode(child));
  if (!$isTextNode(node) || !$isNoteNode(noteNode) || !noteCaller || !children) return;

  // A tagged separator is display, so its text is restored. Every other text directly inside the
  // note is its content (such as the space between a cross reference's `\xo` and `\xt` spans),
  // which serializes as written, so it is never rewritten.
  const parent = node.getParent();
  if ($isNoteNode(parent) && $isMarkerTrailingSeparator(node) && node.getTextContent() !== NBSP)
    $restoreNoteSeparator(node);

  // Only an empty span's placeholder goes, by the char spans' own rule: a span's text that merely
  // starts with a no-break space is the author's `~`.
  $dropFilledCharPlaceholder(node);

  const previewText = $getNoteCallerPreviewText(children);
  if (noteCaller.getPreviewText() !== previewText) noteCaller.setPreviewText(previewText);
}

/**
 * Ensure a separator after the caller, and that a click on it calls the host's
 * `noteCallerOnClick`. A caller rebuilt from a node copy (a paste) has no click handler, since JSON
 * cannot carry a function.
 * @param node - The note caller that needs a separator after it.
 * @param noteCallerOnClick - The host's note caller click handler, if it gave one.
 */
function $noteCallerNodeTransform(
  node: ImmutableNoteCallerNode,
  noteCallerOnClick: NoteCallerOnClick | undefined,
): void {
  if (!$isImmutableNoteCallerNode(node)) return;

  if (noteCallerOnClick && node.getOnClick() !== noteCallerOnClick)
    node.setOnClick(noteCallerOnClick);
  $ensureNoteSeparatorAfter(node);
}

/**
 * When a NoteNode is destroyed, check if it was generated and force a CSS reflow.
 * @param nodeMutations - Map of node mutations.
 * @param prevEditorState - The previous EditorState.
 */
function generateNoteCallersOnDestroy(
  nodeMutations: Map<string, NodeMutation>,
  prevEditorState: EditorState,
) {
  for (const [nodeKey, mutation] of nodeMutations) {
    if (mutation !== "destroyed") continue;

    const nodeWasGenerated = prevEditorState.read(() => {
      const node = $getNodeByKey(nodeKey);
      const parent = node?.getParent();
      return (
        $isImmutableNoteCallerNode(node) &&
        $isNoteNode(parent) &&
        parent.getCaller() === GENERATOR_NOTE_CALLER
      );
    });
    const editorElement = document.querySelector<HTMLElement>(".editor-input");
    if (!nodeWasGenerated || !editorElement) continue;

    editorElement.classList.add("reset-counters");

    // Force a reflow to ensure the counter reset is applied
    void editorElement.offsetHeight;

    editorElement.classList.remove("reset-counters");
  }
}

function $handleCursorNextToNoteNode(
  editor: LexicalEditor,
  expandedNoteKeyRef: React.MutableRefObject<string | undefined>,
  viewOptions: ViewOptions | undefined,
  logger: LoggerBasic | undefined,
): false {
  if (viewOptions?.noteMode !== "expandInline") return false;

  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;

  const anchor = selection.anchor;
  const node = anchor.getNode();

  // Case 1: caret moved away from a NoteNode → collapse it
  if (expandedNoteKeyRef.current) {
    const noteAncestor = $findMatchingParent(node, (n) => $isNoteNode(n));
    if (!noteAncestor) {
      const note = $getNodeByKey(expandedNoteKeyRef.current);
      if ($isNoteNode(note) && !note.getIsCollapsed()) {
        logger?.debug("Cursor moved away from NoteNode, collapsing it");
        $toggleNoteCollapseWithFallback(editor, expandedNoteKeyRef.current, logger);
      }
      expandedNoteKeyRef.current = undefined;
    } else {
      // Still inside a NoteNode → keep tracking it.
      if (expandedNoteKeyRef.current !== noteAncestor.getKey()) {
        // Update key since we moved to a different note.
        expandedNoteKeyRef.current = noteAncestor.getKey();
      }
    }
  }

  // Case 2: caret at start of a text node → check prev sibling
  if (anchor.offset === 0) {
    const prev = node.getPreviousSibling();
    if ($isNoteNode(prev)) {
      logger?.debug("Cursor is just after a NoteNode");
      const noteKey = prev.getKey();
      if (prev.getIsCollapsed()) expandedNoteKeyRef.current = noteKey;
      else expandedNoteKeyRef.current = undefined;
      $toggleNoteCollapseWithFallback(editor, noteKey, logger);
    }
  }

  // Case 3: caret at end of a text node → check next sibling
  if (anchor.offset === node.getTextContentSize()) {
    const next = node.getNextSibling();
    if ($isNoteNode(next)) {
      logger?.debug("Cursor is just before a NoteNode");
      const noteKey = next.getKey();
      if (next.getIsCollapsed()) expandedNoteKeyRef.current = noteKey;
      else expandedNoteKeyRef.current = undefined;
      $toggleNoteCollapseWithFallback(editor, noteKey, logger);
    } else if (!next) {
      const noteAncestor = $findMatchingParent(node, (n) => $isNoteNode(n));
      if (
        noteAncestor &&
        noteAncestor.getIsCollapsed() &&
        // `ParaLike`, not `SomePara`: the `\id` line is a `BookNode` and can carry a note like any
        // other content container, so a note at its end expands the same way.
        $isParaLikeNode(noteAncestor.getParent()) &&
        noteAncestor.is(noteAncestor.getParent()?.getLastChild())
      ) {
        logger?.debug("Cursor is at end of note at end of para");
        const noteKey = noteAncestor.getKey();
        expandedNoteKeyRef.current = noteKey;
        $toggleNoteCollapseWithFallback(editor, noteKey, logger);
      }
    }
  }

  // Case 4: caret between verse and note → toggle note
  if ($isSomeParaNode(node)) {
    const child = node.getChildAtIndex(anchor.offset);
    const prevChild = child?.getPreviousSibling();
    if ($isImmutableVerseNode(prevChild) && $isNoteNode(child)) {
      logger?.debug("Cursor is between verse and NoteNode");
      const noteKey = child.getKey();
      if (child.getIsCollapsed()) expandedNoteKeyRef.current = noteKey;
      else expandedNoteKeyRef.current = undefined;
      $toggleNoteCollapseWithFallback(editor, noteKey, logger);
    }
  }

  return false;
}

/**
 * Toggle the collapse state of a NoteNode, with fallback to deferred update if read-only error
 * occurs. This handles the edge case where clicking next to a note immediately after editor load
 * triggers a read-only selection context.
 * @param editor - The LexicalEditor instance used to access the DOM.
 * @param noteKey - The key of the NoteNode to toggle.
 */
function $toggleNoteCollapseWithFallback(
  editor: LexicalEditor,
  noteKey: string,
  logger: LoggerBasic | undefined,
) {
  const noteNode = $getNodeByKey(noteKey);
  if (!$isNoteNode(noteNode)) return;
  try {
    // Try immediate update first (works in most cases)
    noteNode.toggleIsCollapsed();
  } catch (error) {
    // If we get a read-only error, defer the update
    if (error instanceof Error && error.message.includes("read only")) {
      logger?.warn("Fallback triggered after stabilization - edge case");
      setTimeout(() => {
        editor.update(() => {
          noteNode.toggleIsCollapsed();
        });
      }, 0);
    } else {
      throw error; // Re-throw if it's not the expected read-only error
    }
  }
}

/**
 * Ensure that when double-clicking on a word after a note node (no space between) that it only
 * selects that word and does not include the note in the selection.
 * @param event - The MouseEvent triggered by the double-click interaction
 */
function $handleDoubleClick(event: MouseEvent) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return;

  const anchor = selection.anchor;
  const focus = selection.focus;
  const anchorNode = anchor.getNode();
  const focusNode = focus.getNode();

  if ($isNoteNode(anchorNode) && $isTextNode(focusNode)) {
    event.preventDefault();

    // Create new selection only including the TextNode
    const newSelection = $createRangeSelection();
    newSelection.anchor.set(focusNode.getKey(), 0, "text");
    newSelection.focus.set(focusNode.getKey(), focus.offset, "text");
    $setSelection(newSelection);
  }
}

function updateCounterStyleSymbols(
  counterStyleName: string,
  newSymbols: string[],
  logger?: LoggerBasic,
): void {
  // Loop through all stylesheets
  for (const styleSheet of document.styleSheets) {
    try {
      const cssRules = styleSheet.cssRules || styleSheet.rules;

      // Loop through all CSS rules in the current stylesheet
      for (const rule of cssRules) {
        if (isCounterStyleRuleLike(rule, counterStyleName)) {
          // Create the symbols string (space-separated symbols)
          const symbolsValue = newSymbols.map((symbol) => `"${symbol}"`).join(" ");

          // Set the new symbols
          rule.symbols = symbolsValue;
          return;
        }
      }
    } catch {
      // Skip cross-origin stylesheets that can't be accessed
      continue;
    }
  }

  // If the counter-style wasn't found, you could create it
  logger?.warn(`Editor: counter style "${counterStyleName}" not found.`);
}

function isCounterStyleRuleLike(
  rule: unknown,
  counterStyleName: string,
): rule is CSSCounterStyleRule | CounterStyleRuleLike {
  return (
    // This check could be simpler but as is also works for test mocks.
    typeof rule === "object" &&
    rule !== null &&
    "name" in rule &&
    rule.name === counterStyleName &&
    "symbols" in rule &&
    typeof rule.symbols === "string"
  );
}
