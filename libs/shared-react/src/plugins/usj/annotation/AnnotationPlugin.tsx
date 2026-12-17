import { ViewOptions } from "../../../views/view-options.utils";
import { useDisplayAnnotationIndex } from "./displayAnnotations.index";
import { registerDisplayPieces } from "./displayPieces.register";
import { AnnotationRange } from "./selection.model";
import { $getRangeFromUsjSelection } from "./selection.utils";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister, registerNestedElementResolver } from "@lexical/utils";
import {
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_CRITICAL,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  getDOMSelection,
  HISTORY_MERGE_TAG,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  isDOMTextNode,
  KEY_ENTER_COMMAND,
  AnyLexicalCommand,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  PASTE_COMMAND,
  SELECTION_CHANGE_COMMAND,
} from "lexical";
import {
  ForwardedRef,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
} from "react";
import {
  $coveredDisplayText,
  $createTypedMarkNode,
  $displayAnnotationsOf,
  $isTypedMarkNode,
  $removeDisplayAnnotation,
  $removeTypedMarkId,
  $resolveRangeEndsThroughMarks,
  $restoreRangeStartAtMarkEnd,
  $restCaretPastMarkInText,
  $restoreCaretAtMarkEnd,
  $wrapSelectionInTypedMarkNode,
  ANNOTATION_CHANGE_TAG,
  DecoratorHold,
  deleteDisplayAnnotationRegistration,
  getDisplayAnnotationRegistration,
  LoggerBasic,
  TypedIDs,
  TypedMarkNode,
  TypedMarkOnClick,
  TypedMarkOnMouseEnter,
  TypedMarkOnMouseLeave,
  TypedMarkOnRemove,
} from "shared";

/**
 * Whether the screen's selection in `editor` has an end at the end of `text`: where Lexical read a
 * range's start from, when it put that start on the start of the node after a mark.
 */
function isScreenEndAtTextEnd(editor: LexicalEditor): (text: LexicalNode) => boolean {
  const domSelection = getDOMSelection(editor._window);
  return (text) => {
    const element = editor.getElementByKey(text.getKey());
    if (!domSelection || !element) return false;
    const ends = [
      [domSelection.anchorNode, domSelection.anchorOffset],
      [domSelection.focusNode, domSelection.focusOffset],
    ] as const;
    return ends.some(
      ([node, offset]) =>
        !!node &&
        element.contains(node) &&
        offset === (isDOMTextNode(node) ? node.length : node.childNodes.length),
    );
  };
}

/**
 * Calls `onRead` after Lexical has answered each `selectionchange` event of the document `editor`'s
 * root is in.
 *
 * @returns A function that stops listening.
 */
function registerScreenRangeReader(editor: LexicalEditor, onRead: () => void): () => void {
  // Lexical listens on the document from before it calls a root listener, so this runs after it.
  return editor.registerRootListener((rootElement, prevRootElement) => {
    prevRootElement?.ownerDocument.removeEventListener("selectionchange", onRead);
    rootElement?.ownerDocument.addEventListener("selectionchange", onRead);
  });
}

/** Put a caret Lexical read past a mark's end back at the mark's content end
 * (`$restoreCaretAtMarkEnd`), and a range's start Lexical read there from the screen
 * (`$restoreRangeStartAtMarkEnd`), and let the command carry on. */
function $restoreCaretBeforeCommand(editor: LexicalEditor): false {
  const selection = $getSelection();
  if ($isRangeSelection(selection)) {
    $restoreCaretAtMarkEnd(selection);
    $restoreRangeStartAtMarkEnd(selection, isScreenEndAtTextEnd(editor));
  }
  return false;
}

/** Forward reference for annotations. */
export interface AnnotationRef {
  setAnnotation(
    selection: AnnotationRange,
    type: string,
    id: string,
    onClick?: TypedMarkOnClick,
    onRemove?: TypedMarkOnRemove,
    onMouseEnter?: TypedMarkOnMouseEnter,
    onMouseLeave?: TypedMarkOnMouseLeave,
  ): void;
  removeAnnotation(type: string, id: string): void;
  /** DOM ranges over everything `type`/`id` paints, in document order (see
   * `DisplayAnnotationIndex.rangesFor`). */
  getAnnotationRanges(type: string, id: string): Range[];
}

function getTypeIDMapKey(type: string, id: string): string {
  return `${type}:${id}`;
}

function useAnnotations(editor: LexicalEditor, markNodeMap: Map<string, Set<NodeKey>>) {
  useEffect(() => {
    if (!editor.hasNodes([TypedMarkNode])) {
      throw new Error("AnnotationPlugin: TypedMarkNode not registered on editor!");
    }

    const markNodeKeysToTypedIDs = new Map<NodeKey, TypedIDs>();

    return mergeRegister(
      registerNestedElementResolver<TypedMarkNode>(
        editor,
        TypedMarkNode,
        (from: TypedMarkNode) => {
          return $createTypedMarkNode(
            from.getTypedIDs(),
            from.getTypedOnClicks(),
            from.getTypedOnRemoves(),
            from.getTypedOnMouseEnters(),
            from.getTypedOnMouseLeaves(),
          );
        },
        (from: TypedMarkNode, to: TypedMarkNode) => {
          // Merge the IDs
          const fromOnClicks = from.getTypedOnClicks();
          const fromOnRemoves = from.getTypedOnRemoves();
          const fromOnMouseEnters = from.getTypedOnMouseEnters();
          const fromOnMouseLeaves = from.getTypedOnMouseLeaves();
          for (const [type, ids] of Object.entries(from.getTypedIDs())) {
            ids.forEach((id) => {
              const onClick = fromOnClicks[type]?.[id];
              const onRemove = fromOnRemoves[type]?.[id];
              const onMouseEnter = fromOnMouseEnters[type]?.[id];
              const onMouseLeave = fromOnMouseLeaves[type]?.[id];
              to.addID(type, id, onClick, onRemove, onMouseEnter, onMouseLeave);
            });
          }

          // The resolver replaces the original node with a new one; suppress callbacks so the
          // transferred IDs do not emit "destroyed" notifications during the teardown.
          from.getWritable().__suppressOnRemoveCallbacks = true;
        },
      ),
      editor.registerMutationListener(
        TypedMarkNode,
        (mutations) => {
          editor.getEditorState().read(() => {
            // Keep track of mutated mark node keys so they can be removed later.
            for (const [key, mutation] of mutations) {
              const node = $getNodeByKey(key);
              let typedIDs: TypedIDs = {};

              if (mutation === "destroyed") {
                typedIDs = markNodeKeysToTypedIDs.get(key) ?? {};
              } else if ($isTypedMarkNode(node)) {
                typedIDs = node.getTypedIDs();
              }

              for (const [type, ids] of Object.entries(typedIDs)) {
                for (const id of ids) {
                  let markNodeKeys = markNodeMap.get(getTypeIDMapKey(type, id));
                  typedIDs[type] = ids;
                  markNodeKeysToTypedIDs.set(key, typedIDs);

                  if (mutation === "destroyed") {
                    if (markNodeKeys !== undefined) {
                      markNodeKeys.delete(key);
                      if (markNodeKeys.size === 0) {
                        markNodeMap.delete(getTypeIDMapKey(type, id));
                      }
                    }
                  } else {
                    if (markNodeKeys === undefined) {
                      markNodeKeys = new Set();
                      markNodeMap.set(getTypeIDMapKey(type, id), markNodeKeys);
                    }
                    if (!markNodeKeys.has(key)) {
                      markNodeKeys.add(key);
                    }
                  }
                }
              }
            }
          });
        },
        { skipInitialization: true },
      ),
      // A caret at the end of a mark's content is read back from the screen onto the start of the
      // node after the mark (a glyph, an attribute run); it is put back where it is, first, so
      // every selection listener reads the content's end, as with no mark there. An update that
      // inserts re-reads the caret from the screen as it starts, onto that node's start again, so
      // each insertion puts it back too before anything inserts. It also puts back a range's start
      // that Lexical read onto that node the same way. Either way, the bytes go where they go with
      // no mark there, not into the display bytes after it.
      // Every command that acts at the caret Lexical has just read back from the screen: a
      // selection change, an input's insertion (typed, pasted, or a paragraph or line break), and
      // the Enter key, whose handlers act at the caret before any insertion command runs.
      ...[
        SELECTION_CHANGE_COMMAND,
        CONTROLLED_TEXT_INSERTION_COMMAND,
        PASTE_COMMAND,
        KEY_ENTER_COMMAND,
        INSERT_PARAGRAPH_COMMAND,
        INSERT_LINE_BREAK_COMMAND,
      ].map((command: AnyLexicalCommand) =>
        editor.registerCommand(
          command,
          () => $restoreCaretBeforeCommand(editor),
          COMMAND_PRIORITY_CRITICAL,
        ),
      ),
      // A delete from an element point just past a mark (which no click makes but code and an
      // arrow can) runs from the end of the mark's text, as with no mark: a Delete at a paragraph's
      // end merges the next paragraph, and the space that joins them would otherwise go in front
      // of the caret. A word or line delete can end in the same merge (Lexical's `deleteLine` and
      // `deleteWord` fall back to `deleteCharacter` without the command). This plugin mounts before
      // the editor's delete guards and registers at the same priority, so they judge the caret
      // with no mark's spelling.
      ...[DELETE_CHARACTER_COMMAND, DELETE_WORD_COMMAND, DELETE_LINE_COMMAND].map((command) =>
        editor.registerCommand(
          command,
          () => {
            const selection = $getSelection();
            if ($isRangeSelection(selection)) $restCaretPastMarkInText(selection);
            return false;
          },
          COMMAND_PRIORITY_CRITICAL,
        ),
      ),
      // A range read back from the screen with an end beside a mark is resolved as with no mark
      // there (`$resolveRangeEndsThroughMarks`), so what a cut, copy or edit of it takes is what it
      // takes with no mark.
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          const selection = $getSelection();
          // Lexical reads a selection from the screen only while a `selectionchange` event is being
          // answered, and resolves its ends then; a selection set by code it leaves as set. This
          // relies on Lexical dispatching the command synchronously from its `selectionchange`
          // handler, so `window.event` is still that event here.
          const isReadFromScreen = (editor._window ?? window).event?.type === "selectionchange";
          if (isReadFromScreen && $isRangeSelection(selection))
            $resolveRangeEndsThroughMarks(selection, isScreenEndAtTextEnd(editor));
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      // Lexical says nothing of a range it reads that equals the last one it announced, such as one
      // code set and the screen then reports, so that one is resolved here, after Lexical's read.
      registerScreenRangeReader(editor, () => {
        if (markNodeMap.size === 0) return;
        const isRange = editor.getEditorState().read(() => {
          const selection = $getSelection();
          return $isRangeSelection(selection) && !selection.isCollapsed();
        });
        if (!isRange) return;
        editor.update(
          () => {
            const selection = $getSelection();
            if ($isRangeSelection(selection))
              $resolveRangeEndsThroughMarks(selection, isScreenEndAtTextEnd(editor));
          },
          { discrete: true },
        );
      }),
    );
  }, [editor, markNodeMap]);
}

export const AnnotationPlugin = forwardRef(function AnnotationPlugin<TLogger extends LoggerBasic>(
  {
    logger,
    viewOptions,
  }: {
    logger?: TLogger;
    /** The editor's view options, which decide how its text maps to USJ offsets. */
    viewOptions: ViewOptions | undefined;
  },
  ref: ForwardedRef<AnnotationRef>,
) {
  const [editor] = useLexicalComposerContext();
  const markNodeMap = useMemo<Map<string, Set<NodeKey>>>(() => {
    return new Map();
  }, []);
  useAnnotations(editor, markNodeMap);
  // Before the paint index, in a layout effect as it is, so a carrier is cut and kept consistent
  // by the time any passive effect sets an annotation.
  useLayoutEffect(() => registerDisplayPieces(editor), [editor]);
  const displayIndex = useDisplayAnnotationIndex(editor);

  /**
   * Removes every mark and every display-byte range for the type/id pair. Each mark reports its
   * removal itself (`deleteID`, one call per mark); an annotation no mark holds reports it here,
   * once — unless the host has already heard of its removal since it was last set (a mark that
   * held it reported its own deletion).
   *
   * @param nodeKeys - The caller's own snapshot of the mark keys, when it already has one (from
   *   `markNodeMap`); omitted, this looks the keys up itself.
   */
  const $removeAnnotationNodes = (type: string, id: string, nodeKeys?: Set<NodeKey>) => {
    const markKeys = Array.from(nodeKeys ?? markNodeMap.get(getTypeIDMapKey(type, id)) ?? []);
    const markCount = $removeTypedMarkId(type, id, markKeys);
    const covered: string[] = [];
    for (const key of Array.from(displayIndex.keysFor(type, id))) {
      const node = $getNodeByKey(key);
      if (!node) continue;
      const held = $displayAnnotationsOf(node).filter(
        (annotation) => annotation.type === type && annotation.id === id,
      );
      if ($removeDisplayAnnotation(node, type, id))
        covered.push(...held.map((annotation) => $coveredDisplayText(node, annotation)));
    }
    const registration = getDisplayAnnotationRegistration(editor, type, id);
    deleteDisplayAnnotationRegistration(editor, type, id);
    // Without this, a host's removeAnnotation on an annotation held only on display bytes would
    // report nothing, and core would never call the extension's interactionCommand.
    if (
      covered.length > 0 &&
      registration &&
      markCount === 0 &&
      !displayIndex.hasReported(type, id)
    ) {
      displayIndex.noteReported(type, id);
      try {
        registration.onRemove?.(type, id, "removed", covered.join(""));
      } catch (error) {
        // Thrown here, a host's error would make Lexical discard this removal. The editor's error
        // handler gets it once the update is done instead.
        queueMicrotask(() =>
          editor._onError(error instanceof Error ? error : new Error(String(error))),
        );
      }
    }
  };

  useImperativeHandle(ref, () => ({
    setAnnotation(
      selection,
      type,
      id,
      onClick?: TypedMarkOnClick,
      onRemove?: TypedMarkOnRemove,
      onMouseEnter?: TypedMarkOnMouseEnter,
      onMouseLeave?: TypedMarkOnMouseLeave,
    ) {
      editor.update(
        () => {
          // Apply the annotation to the selected range. This first resolution only decides whether
          // there is a range to annotate; nothing is touched when there is not.
          const editorSelection = $getRangeFromUsjSelection(selection, viewOptions, {
            forAnnotation: true,
            decoratorHolds: new Map<NodeKey, DecoratorHold>(),
          });
          if (editorSelection === undefined) {
            logger?.error("Failed to find start or end node of the annotation.");
            return;
          }

          $removeAnnotationNodes(type, id);
          displayIndex.noteSet(type, id);

          // Removing the id's old marks re-indexes the tree, so the range resolved above can no
          // longer be trusted: resolve it again against the tree as it now stands.
          const freshDecoratorHolds = new Map<NodeKey, DecoratorHold>();
          const freshSelection = $getRangeFromUsjSelection(selection, viewOptions, {
            forAnnotation: true,
            decoratorHolds: freshDecoratorHolds,
          });
          if (freshSelection === undefined) {
            logger?.error("Failed to find start or end node of the annotation.");
            return;
          }

          $wrapSelectionInTypedMarkNode(
            freshSelection,
            type,
            id,
            onClick,
            onRemove,
            onMouseEnter,
            onMouseLeave,
            { decoratorHolds: freshDecoratorHolds },
          );
        },
        // A host's annotation is not a user's edit: it joins the current undo step.
        { tag: [ANNOTATION_CHANGE_TAG, HISTORY_MERGE_TAG] },
      );
    },

    removeAnnotation(type, id) {
      const markNodeKeys = markNodeMap.get(getTypeIDMapKey(type, id));
      const noMarks = markNodeKeys === undefined || markNodeKeys.size === 0;
      if (noMarks && displayIndex.keysFor(type, id).size === 0) return;

      editor.update(
        () => {
          $removeAnnotationNodes(type, id, markNodeKeys);
        },
        // A host's annotation is not a user's edit: it joins the current undo step.
        { tag: [ANNOTATION_CHANGE_TAG, HISTORY_MERGE_TAG] },
      );
    },

    getAnnotationRanges(type, id) {
      return displayIndex.rangesFor(type, id);
    },
  }));

  return null;
});
