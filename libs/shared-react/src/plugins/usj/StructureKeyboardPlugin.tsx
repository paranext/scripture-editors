import {
  $deletePara,
  $getParaAncestor,
  $isArmedSelection,
  $isCaretBesideChapterGlyph,
  $isUnmergeableParaEnd,
  $isUnmergeableParaStart,
  $moveCaretPastGutterGlyph,
  $narrowSelectionPastGutterGlyph,
  $paraDeleteEffect,
  $paraDeleteIntent,
  $looseParaMarker,
  $placeCaretAtEnd,
  $rangeSnapshot,
  $insertsOnlyParagraphSeparators,
  $sanitizeNodesForProtectedStructure,
  $selectionContainsVerseMarker,
  $shouldBlockSelectionReplacement,
  $shouldBlockStructuralEdit,
  $shouldRefuseExtendedDelete,
  $structuralDeleteTarget,
  ArmedDelete,
  CONFIRMED_DELETE_TAG,
  DeleteIntent,
  keyDownToIntent,
  snapshotPoint,
} from "./structureKeyboard.utils";
import { $selectionAtDropPoint, isCopyDrop } from "./dropPoint.utils";
import { $generateNodesFromDOM } from "@lexical/html";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import DOMPurify from "dompurify";
import { $findMatchingParent, mergeRegister } from "@lexical/utils";
import {
  $addUpdateTag,
  $createNodeSelection,
  $getNodeByKey,
  $getSelection,
  $hasUpdateTag,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  CUT_COMMAND,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  DRAGEND_COMMAND,
  DRAGSTART_COMMAND,
  DROP_COMMAND,
  KEY_DOWN_COMMAND,
  LexicalNode,
  PASTE_COMMAND,
  PasteCommandType,
  RangeSelection,
  SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
} from "lexical";
import { useEffect, useRef, useState, useCallback } from "react";
import { $isSomeVerseNode } from "../../nodes/usj";
import {
  $getSelectableParaMarker,
  $getSelectedParaMarkerPara,
  $isBookNode,
  $isSomeParaNode,
  $pieces,
  $selectParaMarker,
  LoggerBasic,
} from "shared";
import { removeMarkerGlyphElements, withoutMarkerTokens } from "./clipboard.utils";
import { $nodesFromNodeCopy, nodeCopyIn, withoutNodeCopy } from "./nodeCopy.utils";
import { $selectionReachesIntoOpaqueBlock } from "./OpaqueBlockGuardPlugin";
import { $narrowSelectionPastBookPrefix } from "./ParaMarkerPrefixCursorGuardPlugin";
import { StructureProtectionMode } from "./structure-protection.model";

/**
 * Class on an armed paragraph's gutter marker (or, when it shows none, on the paragraph) while a
 * two-step paragraph delete is pending.
 */
export const PARA_MERGE_ARMED_CLASS_NAME = "para-merge-armed";

/** Where an armed gutter marker's text starts, relative to the marker's own box. */
const MARKER_TEXT_LEFT_PROPERTY = "--para-merge-armed-text-left";
/** How wide an armed gutter marker's text is, without its trailing space. */
const MARKER_TEXT_WIDTH_PROPERTY = "--para-merge-armed-text-width";

/**
 * Records a range selection's endpoints and returns a function that puts them back, so a refused
 * delete leaves the selection as it was even after the delete extended or narrowed it.
 *
 * Mutating (the returned function): call inside `editor.update()`.
 */
function $restorerFor(selection: RangeSelection): () => void {
  const { anchor, focus } = $rangeSnapshot(selection);
  return () => {
    selection.anchor.set(anchor.key, anchor.offset, anchor.type);
    selection.focus.set(focus.key, focus.offset, focus.type);
  };
}

/**
 * Governs structural keystrokes (Backspace/Delete/Enter/typing) at verse-, chapter- and
 * paragraph-marker boundaries. In `"protected"` mode, blocks them and sanitizes paste/drop payloads
 * so structural markers (paragraph breaks, verse markers, chapter markers) cannot be inserted —
 * text, inline character formatting, and notes are kept. In `"guarded"` mode, makes deletion a
 * deliberate two-step gesture instead: first press selects the marker/section, second press deletes
 * it. In `"off"` mode, no handlers are registered and editing is fully native.
 * Registers a KEY_DOWN handler at COMMAND_PRIORITY_HIGH, mirroring ArrowNavigationPlugin, and
 * the CUT refusal at COMMAND_PRIORITY_CRITICAL so it outranks the handlers that perform a cut.
 * Under `"protected"`, it also performs word and line deletes itself (DELETE_WORD_COMMAND /
 * DELETE_LINE_COMMAND at COMMAND_PRIORITY_HIGH), since only the extended range shows what they
 * would remove — except inside an opaque block, left to `OpaqueBlockGuardPlugin`, and on the `\id`
 * line, which it judges from the caret and then hands on (see `$guardExtendingDelete`).
 *
 * A paragraph delete (Backspace at a paragraph's start, Delete at the end of the one before, or
 * either on a selected gutter marker) is two-step too: the first press marks the marker it
 * removes — never the paragraph's text, which stays — and the second merges, or removes the
 * paragraph outright when it is empty. A Backspace arm selects that marker; a Delete arm leaves
 * the caret where it is.
 *
 * A chapter is never a two-step target: in the views that hide markers it is an atomic glyph the
 * caret cannot sit on, so any delete beside one that has no paragraph to act on is refused.
 *
 * The armed state is published to the DOM (rather than rendered here) so the host app owns the
 * user-facing hint: the root element carries the `verse-delete-armed` class plus
 * `data-verse-delete-intent` (`deleteBackward` | `deleteForward`) and `data-verse-delete-kind`
 * (`verse` | `selection`, or for a paragraph what the second press does: `joinPreviousPara` |
 * `joinNextPara` | `removeEmptyPara`). An armed verse marker carries the `verse-selected` class,
 * and an armed paragraph's gutter marker {@link PARA_MERGE_ARMED_CLASS_NAME}. The host can observe these to render a localized tooltip
 * (see paranext-core's TwoStepDeleteTooltipOverlay).
 *
 * @param structureProtectionMode - `"off"` (e.g. the Power interface mode): the plugin registers
 *   no handlers and editing is fully native — no blocking, no two-step delete, no armed state.
 *   `"guarded"`: two-step intentional-delete behavior is active. `"protected"`: structural
 *   keystrokes and paste/drop of structural markers are blocked outright. Defaults to `"off"`.
 * @param $filterPastedNodes - Under `"protected"`, called on the nodes a paste or drop is about to
 *   insert (from its node copy or its html), after sanitizing, to change them in place before they go in (e.g. to remove
 *   text the view cannot store, with `$filterUnstorablePastedNodes`). Called inside the update.
 *   When it leaves nothing to insert but the spaces put between pasted paragraphs (see
 *   `$insertsOnlyParagraphSeparators`), nothing is inserted.
 * @param nodeCopyNamespace - Under `"protected"`, a paste whose node copy
 *   (`application/x-lexical-editor`, or an attribute of its html: see `nodeCopyIn`) is tagged with
 *   this namespace is sanitized and inserted from that copy rather than from its html, so
 *   attributes, notes and figures arrive whole (e.g. `HIDDEN_VIEW_CLIPBOARD_NAMESPACE` in a
 *   hidden-marker view). Any other paste takes its html, and so does one whose node copy makes no
 *   nodes (see `$nodesFromNodeCopy`).
 * @param removesMarkerTokens - Under `"protected"`, whether html from a view that shows markers
 *   goes in without its marker tokens (see `withoutMarkerTokens`), as a view that hides markers
 *   needs. A paste or drop of nothing else changes nothing. Defaults to `false`.
 * @param logger - Where a node copy that makes no nodes is logged, at `warn`.
 * @returns Always `null`; this plugin renders no UI, only editor behavior and DOM signals.
 */
export function StructureKeyboardPlugin({
  structureProtectionMode = "off",
  $filterPastedNodes,
  nodeCopyNamespace,
  removesMarkerTokens = false,
  logger,
}: {
  structureProtectionMode?: StructureProtectionMode;
  $filterPastedNodes?: (
    nodes: LexicalNode[],
    selection: RangeSelection,
    source: "paste" | "drop",
  ) => void;
  nodeCopyNamespace?: string;
  removesMarkerTokens?: boolean;
  logger?: LoggerBasic;
}): null {
  const [editor] = useLexicalComposerContext();
  // Refs, so a host handing a fresh filter or logger each render, or a view switch changing how a
  // paste is read, does not re-register every command (which would move this plugin's handlers to
  // the end of their priority and flip same-priority ties).
  const filterPastedNodesRef = useRef($filterPastedNodes);
  const nodeCopyNamespaceRef = useRef(nodeCopyNamespace);
  const removesMarkerTokensRef = useRef(removesMarkerTokens);
  const loggerRef = useRef(logger);
  useEffect(() => {
    filterPastedNodesRef.current = $filterPastedNodes;
    nodeCopyNamespaceRef.current = nodeCopyNamespace;
    removesMarkerTokensRef.current = removesMarkerTokens;
    loggerRef.current = logger;
  }, [$filterPastedNodes, nodeCopyNamespace, removesMarkerTokens, logger]);
  const armedRef = useRef<ArmedDelete | undefined>(undefined);
  const [armed, setArmed] = useState<ArmedDelete | undefined>(undefined);
  const setArmedState = useCallback((next: ArmedDelete | undefined) => {
    armedRef.current = next;
    setArmed(next);
  }, []);

  useEffect(() => {
    // Feature off (e.g. Power mode): register nothing so editing stays fully native.
    if (structureProtectionMode === "off") return undefined;

    const $handleKeyDown = (event: KeyboardEvent): boolean => {
      const intent = keyDownToIntent(event);
      if (!intent) return false;
      const selection = $getSelection();
      if (structureProtectionMode === "protected") {
        if (selection && $shouldBlockStructuralEdit(selection, intent)) {
          event.preventDefault();
          return true;
        }
        return false;
      }
      // Guarded: two-step intentional delete (delete intents only).
      if (intent !== "deleteBackward" && intent !== "deleteForward") return false;
      return $handleTwoStepDelete(intent, event);
    };

    const $handleTwoStepDelete = (
      intent: DeleteIntent,
      event: KeyboardEvent | undefined,
    ): boolean => {
      const selection = $getSelection();
      const armed = armedRef.current;

      // FIRE / cancel: a target is armed.
      if (armed && selection && $isArmedSelection(selection, armed)) {
        setArmedState(undefined);
        event?.preventDefault();
        if (intent !== armed.intent) return true; // mismatched direction: cancel, no delete
        const node = $getNodeByKey(armed.key) ?? undefined;
        if (armed.kind === "verse") {
          if (node) {
            // Every piece of a verse an annotation cut into pieces.
            const pieces = $pieces(node);
            const parent = node.getParent();
            const prev = pieces[0].getPreviousSibling();
            const next = pieces[pieces.length - 1].getNextSibling();
            pieces.forEach((piece) => piece.remove());
            if (prev) $placeCaretAtEnd(prev);
            else if (next && $isTextNode(next)) next.select(0, 0);
            else parent?.selectStart();
          }
        } else if (armed.kind === "selection") {
          // Deletes the whole range, verse included, through the command every selection delete
          // reaches, so the guards on one judge this one too (the question before hidden content
          // goes, among them). Tagged as confirmed, so this plugin's own command handler lets it
          // through rather than arming again. A range that starts before the `\id` line's prefix
          // is kept off the glyph here as well, so this fire never relies on the prefix guard.
          if ($isRangeSelection(selection)) {
            $narrowSelectionPastBookPrefix(selection);
            $addUpdateTag(CONFIRMED_DELETE_TAG);
            editor.dispatchCommand(DELETE_CHARACTER_COMMAND, intent === "deleteBackward");
          }
        } else if ($isSomeParaNode(node)) {
          // Only a paragraph is merged or removed; never some other ElementNode. The direction was
          // settled at the arm, where the caret was (see `$paraDeleteIntent`).
          $deletePara(node, armed.paraIntent ?? intent);
        }
        return true;
      }

      // ARM: caret at a structural boundary, or a range selection containing a verse marker.
      if (!selection) return false;
      const target = $structuralDeleteTarget(selection, intent);
      if (target) {
        if (target.kind === "verse") {
          const ns = $createNodeSelection();
          ns.add(target.node.getKey());
          $setSelection(ns);
          setArmedState({ key: target.node.getKey(), kind: target.kind, intent });
        } else {
          // A merge removes only the paragraph's marker; its text stays (an empty paragraph goes
          // whole). So a Backspace arm on the caret's own paragraph selects its marker, as a click
          // on it would, and never the text. Removing a selected marker joins its paragraph to the
          // one before, whichever key was pressed. Any other arm keeps the caret where it is: a
          // Delete arm, whose target is the NEXT paragraph (or an empty one the caret is in), and a
          // Backspace arm on an empty paragraph BEFORE the caret's. Selecting that other
          // paragraph's marker would move the caret there, so typing or an arrow key after the arm
          // would act in that paragraph. With no marker selected, the armed class (still on the
          // marker, when there is one) and the host's hint say what is armed.
          const isMarkerSelected = !!$getSelectedParaMarkerPara(selection);
          const caretPara = $isRangeSelection(selection)
            ? $getParaAncestor(selection.focus.getNode())
            : undefined;
          const glyph =
            intent === "deleteBackward" && target.node.is(caretPara)
              ? $getSelectableParaMarker(target.node)
              : undefined;
          const isMarkerArmed = isMarkerSelected || (!!glyph && $selectParaMarker(glyph));
          const caret = !isMarkerArmed && $isRangeSelection(selection) ? selection : undefined;
          setArmedState({
            key: target.node.getKey(),
            kind: target.kind,
            intent,
            paraEffect: $paraDeleteEffect(
              target.node,
              isMarkerSelected ? "deleteBackward" : intent,
            ),
            paraIntent: $paraDeleteIntent(selection, target.node, intent),
            ...(caret && {
              anchor: snapshotPoint(caret.anchor),
              focus: snapshotPoint(caret.focus),
            }),
          });
        }
        event?.preventDefault();
        return true;
      }
      // Range/text selection that includes a verse marker: arm without altering the selection.
      if (
        $isRangeSelection(selection) &&
        !selection.isCollapsed() &&
        $selectionContainsVerseMarker(selection)
      ) {
        const verseKeys = selection
          .getNodes()
          .filter($isSomeVerseNode)
          .map((n) => n.getKey());
        const { anchor, focus } = selection;
        setArmedState({
          kind: "selection",
          intent,
          key: verseKeys[0],
          anchor: snapshotPoint(anchor),
          focus: snapshotPoint(focus),
        });
        event?.preventDefault();
        return true;
      }
      // A paragraph start with a block before it that no paragraph delete may act on (a paragraph
      // with text after a chapter, say): refused, as the same key is under "protected". Let
      // through, the native delete would remove that block.
      if (intent === "deleteBackward" && $isUnmergeableParaStart(selection)) {
        event?.preventDefault();
        return true;
      }
      // The same at a block's end with a chapter glyph after it: nothing here may be deleted, and
      // the native delete would remove the chapter.
      if (intent === "deleteForward" && $isCaretBesideChapterGlyph(selection, intent)) {
        event?.preventDefault();
        return true;
      }
      // And at a block's end with a sidebar or other non-paragraph block after it, whose first
      // paragraph the native delete would pull out of it.
      if (intent === "deleteForward" && $isUnmergeableParaEnd(selection)) {
        event?.preventDefault();
        return true;
      }
      return false;
    };

    // Guard for vectors that bypass KEY_DOWN (cut, dragstart, IME-composed input).
    // Rule 1: block when the selection spans a boundary or contains a verse marker.
    // `payload` is `unknown` because this guard serves commands with differing payload
    // types: CUT/DRAGSTART carry an `Event` (which we preventDefault), while
    // CONTROLLED_TEXT_INSERTION carries a string. We only call preventDefault for Events.
    const $blockUnsafeSelection = (payload: unknown): boolean => {
      if (structureProtectionMode !== "protected") return false;
      const selection = $getSelection();
      if (!selection || !$shouldBlockSelectionReplacement(selection)) return false;
      if (payload instanceof Event) payload.preventDefault();
      return true;
    };

    // Sanitize a paste/drop payload: strip structural markers from the HTML and insert the rest.
    // Returns true (consume) when we handled an HTML payload; false to let the default handler run.
    const $sanitizeAndInsert = (
      html: string | undefined,
      event: Event,
      source: "paste" | "drop",
    ): boolean => {
      if (!html) return false; // plain-text-only (or empty) payload carries no markers
      // Sanitize untrusted clipboard/drop HTML before parsing — strips scripts, event
      // handlers, and javascript: URLs so they can never reach the DOM (defense in depth;
      // Lexical only reconstructs known node types, but this also clears the taint flow).
      const safeHtml = DOMPurify.sanitize(html);
      const dom = new DOMParser().parseFromString(safeHtml, "text/html");
      // Every marker glyph is presentation, not content; parsed back, each would be marker text.
      removeMarkerGlyphElements(dom);
      return $insertSanitized($generateNodesFromDOM(editor, dom), event, source);
    };

    // Strip structural markers from pasted/dropped nodes and insert the rest. Always consumes.
    const $insertSanitized = (
      nodes: LexicalNode[],
      event: Event,
      source: "paste" | "drop",
    ): boolean => {
      const sanitized = $sanitizeNodesForProtectedStructure(nodes);
      // A drop's handler has already put the selection at its drop point.
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        const hadContent = !$insertsOnlyParagraphSeparators(sanitized);
        filterPastedNodesRef.current?.(sanitized, selection, source);
        // Filtered down to nothing, or to the spaces between paragraphs it emptied: inserting that
        // over a selection would still delete it.
        if (hadContent && $insertsOnlyParagraphSeparators(sanitized)) {
          event.preventDefault();
          return true;
        }
      }
      // Through the command a paste's nodes always go through, so its listeners run here too:
      // prose lands inside the caret's span, a range over several texts is replaced as typing
      // replaces it, pasted spans are recorded and display annotations stripped, and the
      // display-annotation index splits a carrier an annotation cut into pieces at the caret, as the
      // insertion splits an uncut one.
      if ($isRangeSelection(selection)) {
        const $markLooseParas = $looseParaMarker(selection);
        if (
          !editor.dispatchCommand(SELECTION_INSERT_CLIPBOARD_NODES_COMMAND, {
            nodes: sanitized,
            selection,
          })
        )
          selection.insertNodes(sanitized);
        $markLooseParas();
      }
      event.preventDefault();
      return true;
    };

    // Sanitize and insert a paste's or drop's html, its marker tokens gone first where they must be.
    const $sanitizeAndInsertTransfer = (
      data: DataTransfer | null,
      event: Event,
      source: "paste" | "drop",
    ): boolean => {
      const stripped = data && removesMarkerTokensRef.current ? withoutMarkerTokens(data) : data;
      if (data && !stripped) {
        event.preventDefault();
        return true;
      }
      return $sanitizeAndInsert(
        stripped ? withoutNodeCopy(stripped).getData("text/html") : undefined,
        event,
        source,
      );
    };

    const $handlePaste = (event: PasteCommandType): boolean => {
      if (structureProtectionMode !== "protected") return false;
      const selection = $getSelection();
      if (selection && $shouldBlockSelectionReplacement(selection)) {
        event.preventDefault();
        return true;
      }
      // Only a clipboard event carries clipboard data; a paste dispatched with an input or key
      // event has none.
      const clipboardData = "clipboardData" in event ? event.clipboardData : null;
      const namespace = nodeCopyNamespaceRef.current;
      const nodeCopy =
        namespace && clipboardData ? nodeCopyIn(clipboardData, namespace) : undefined;
      const nodes = nodeCopy && $nodesFromNodeCopy(nodeCopy, loggerRef.current);
      if (nodes) return $insertSanitized(nodes, event, "paste");
      return $sanitizeAndInsertTransfer(clipboardData, event, "paste");
    };

    // Whether the drag under way started in this editor, with a selection its dragstart let go.
    let isDraggingFromHere = false;
    const $handleDragStart = (event: DragEvent): boolean => {
      const isRefused = $blockUnsafeSelection(event);
      isDraggingFromHere = !isRefused;
      return isRefused;
    };

    // A drop lands at its drop point, which is not the selection: at the drop, that is still what
    // the drag started from. A drop that would replace structure there is refused whole, before a
    // move removes anything.
    const $handleDrop = (event: DragEvent): boolean => {
      const isMoveFromHere = isDraggingFromHere && !isCopyDrop(event);
      isDraggingFromHere = false;
      if (structureProtectionMode !== "protected") return false;
      const at = $selectionAtDropPoint(editor, event);
      if (!at || $shouldBlockSelectionReplacement(at)) {
        event.preventDefault();
        return true;
      }
      // A move within the editor is left to the handlers below, which remove the dragged text and
      // insert it at the drop point in one edit. It carries no structure: its dragstart refused any
      // selection that held some.
      if (isMoveFromHere) return false;
      $setSelection(at);
      return $sanitizeAndInsertTransfer(event.dataTransfer, event, "drop");
    };

    // A delete that arrives with no Backspace/Delete keydown (macOS Ctrl+H / Ctrl+D map to none,
    // and a programmatic dispatch has none) gets the answer that keydown would have: refused under
    // "protected", armed and then fired under "guarded". After a keydown this plugin claimed, the
    // only delete command that follows is its own fire, tagged as confirmed; after one it let
    // through, this finds nothing to arm either. A delete replayed once the user confirmed it
    // carries the same tag, and goes ahead under "guarded".
    const $handleDeleteCharacter = (isBackward: boolean): boolean => {
      if (!editor.isEditable()) return false;
      const intent = isBackward ? "deleteBackward" : "deleteForward";
      if (structureProtectionMode === "protected") {
        const selection = $getSelection();
        if (!selection) return false;
        if ($shouldBlockStructuralEdit(selection, intent)) return true;
        // In front of a line's glyph (where ArrowRight from the line before leaves the caret), an
        // allowed forward delete runs from just past it, where it was judged, so Lexical's own
        // handler removes the line's first character rather than the glyph.
        if (!isBackward && $isRangeSelection(selection)) $moveCaretPastGutterGlyph(selection);
        return false;
      }
      if ($hasUpdateTag(CONFIRMED_DELETE_TAG)) return false;
      return $handleTwoStepDelete(intent, undefined);
    };

    // A word or line delete (Alt/Ctrl+Backspace, Cmd+Backspace, macOS Ctrl+K) EXTENDS the selection
    // before removing it, so the keydown check above — which sees only the caret — never sees what
    // it is about to delete: Cmd+Backspace on a line that starts with a verse reaches back across
    // the verse into the previous paragraph, and Ctrl+K at a line's end pulls the next paragraph up.
    // Under "protected", this does the whole delete itself, the way the `\id` line's
    // `$clampLineDeletionPastBookPrefix` does: extend ONCE, judge that range, then remove exactly it
    // or refuse. Handing back to Lexical's own deleteWord/deleteLine instead would extend a second
    // time from a re-seated caret, which on a wrapped line can reach somewhere other than what was
    // judged. (`HiddenContentDeleteGuardPlugin` measures the same extent first, on a copy, and
    // hands the delete on when it finds no hidden content; this second measurement is deliberate.)
    // The removed range is first narrowed past the display glyphs it starts in front of (the `\id`
    // prefix, a line's gutter glyph), and a range of nothing but glyphs is refused. A caret on the
    // `\id` line gets the same caret check and is then handed on: a line delete to
    // `$clampLineDeletionPastBookPrefix`, which clamps it past the prefix, and a word delete to
    // Lexical's own, which cannot leave that line from anywhere the caret check allows.
    //
    // Registered at HIGH alongside OpaqueBlockGuardPlugin's refusal of the same commands, so it
    // stands aside for an opaque block itself rather than relying on mount order to lose that tie.
    // As defense in depth, an extent that ends partway into an opaque block is refused too
    // ($shouldRefuseExtendedDelete); in the paragraph-structure view hidden constructs are not
    // rendered, so an extension cannot land inside one there.
    const $guardExtendingDelete =
      (granularity: "word" | "lineboundary") =>
      (isBackward: boolean): boolean => {
        if (!editor.isEditable()) return false;
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return false;
        const intent = isBackward ? "deleteBackward" : "deleteForward";
        // Under "guarded", a word or line delete with no keydown (one with a keydown never gets
        // here: `$handleKeyDown` claims it) goes native, except that a chapter glyph beside the
        // caret is no more deletable than it is by a character delete.
        if (structureProtectionMode === "guarded")
          return $isCaretBesideChapterGlyph(selection, intent);
        if ($selectionReachesIntoOpaqueBlock()) return false;
        const restore = $restorerFor(selection);

        if (selection.isCollapsed()) {
          // Judged before the caret moves, so a refusal leaves it where it was.
          if ($shouldBlockStructuralEdit(selection, intent)) return true;
          if ($findMatchingParent(selection.anchor.getNode(), $isBookNode)) return false;
          if (!isBackward) $moveCaretPastGutterGlyph(selection);
          selection.modify("extend", isBackward, granularity);
          // Nothing to extend into at this granularity (a line that ends in a hidden construct,
          // say): Lexical's own fallback deletes one character, so extend by one instead and judge
          // that range like any other — one character from a line's end is the next line.
          if (selection.isCollapsed()) selection.modify("extend", isBackward, "character");
          if (selection.isCollapsed()) {
            restore();
            return true;
          }
        }

        // A range is removed as it stands, so it is judged as it stands (Rule 1).
        if ($shouldRefuseExtendedDelete(selection)) {
          restore();
          return true;
        }
        $narrowSelectionPastBookPrefix(selection);
        $narrowSelectionPastGutterGlyph(selection);
        if (selection.isCollapsed()) {
          restore();
          return true;
        }
        selection.removeText();
        return true;
      };

    // Drop the latch as soon as the live selection no longer encodes the armed target
    // (arrow key, click, typing, etc.). Reads only; never mutates the editor.
    const clearStaleLatch = () => {
      const armed = armedRef.current;
      if (!armed) return;
      editor.getEditorState().read(() => {
        if (!$isArmedSelection($getSelection(), armed)) setArmedState(undefined);
      });
    };

    return mergeRegister(
      editor.registerCommand(KEY_DOWN_COMMAND, $handleKeyDown, COMMAND_PRIORITY_HIGH),
      editor.registerCommand(
        DELETE_CHARACTER_COMMAND,
        $handleDeleteCharacter,
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand(
        DELETE_WORD_COMMAND,
        $guardExtendingDelete("word"),
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand(
        DELETE_LINE_COMMAND,
        $guardExtendingDelete("lineboundary"),
        COMMAND_PRIORITY_HIGH,
      ),
      // CUT at CRITICAL, unlike KEY_DOWN above: a refusal has to outrank the actor it refuses,
      // not tie with it. The handlers that PERFORM a cut (the Standard-view and Markers-view
      // clipboard claims) register at HIGH, and at equal rank the winner is mount order — an
      // incidental property of where a plugin sits in the JSX, which would silently invert if a
      // plugin were added between them. `OpaqueBlockGuardPlugin` states the same rule for the same
      // reason. KEY_DOWN stays at HIGH: it has no same-priority actor to outrank, and
      // `MarkerEditPlugin`'s KEY_DOWN handler must keep running ahead of it on every keystroke.
      editor.registerCommand(CUT_COMMAND, $blockUnsafeSelection, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(PASTE_COMMAND, $handlePaste, COMMAND_PRIORITY_HIGH),
      editor.registerCommand(DRAGSTART_COMMAND, $handleDragStart, COMMAND_PRIORITY_HIGH),
      editor.registerCommand(
        DRAGEND_COMMAND,
        () => {
          isDraggingFromHere = false;
          return false;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand(DROP_COMMAND, $handleDrop, COMMAND_PRIORITY_HIGH),
      editor.registerCommand(
        CONTROLLED_TEXT_INSERTION_COMMAND,
        $blockUnsafeSelection,
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerUpdateListener(clearStaleLatch),
    );
  }, [editor, structureProtectionMode, setArmedState]);

  // Publish the armed state onto the editor root: the class gates the CSS blink to armed markers,
  // and the data attributes let the host app render a localized destructive hint. The `verse-`
  // names predate paragraph arms; they cover every two-step delete. An armed paragraph's gutter
  // marker gets PARA_MERGE_ARMED_CLASS_NAME, which the stylesheet tints and the hint anchors to —
  // or, with no marker shown, the paragraph itself, which nothing tints. The caret stays put then,
  // so the host can anchor its hint there.
  useEffect(() => {
    const root = editor.getRootElement();
    if (!root) return;
    root.classList.toggle("verse-delete-armed", !!armed);
    if (armed) {
      root.setAttribute("data-verse-delete-intent", armed.intent);
      root.setAttribute("data-verse-delete-kind", armed.paraEffect ?? armed.kind);
    } else {
      root.removeAttribute("data-verse-delete-intent");
      root.removeAttribute("data-verse-delete-kind");
    }
    const armedKey =
      armed?.kind === "para"
        ? editor
            .getEditorState()
            .read(() => $getSelectableParaMarker($getNodeByKey(armed.key))?.getKey() ?? armed.key)
        : undefined;
    const armedElement = armedKey ? editor.getElementByKey(armedKey) : undefined;
    armedElement?.classList.add(PARA_MERGE_ARMED_CLASS_NAME);
    if (armedKey !== armed?.key && armedElement) publishMarkerTextBounds(armedElement);
    return () => {
      root.classList.remove("verse-delete-armed");
      root.removeAttribute("data-verse-delete-intent");
      root.removeAttribute("data-verse-delete-kind");
      armedElement?.classList.remove(PARA_MERGE_ARMED_CLASS_NAME);
      armedElement?.style.removeProperty(MARKER_TEXT_LEFT_PROPERTY);
      armedElement?.style.removeProperty(MARKER_TEXT_WIDTH_PROPERTY);
    };
  }, [editor, armed]);

  // Renders no UI: the armed hint is owned by the host app (see this component's JSDoc).
  return null;
}

/**
 * Publishes where a gutter marker's text sits as {@link MARKER_TEXT_LEFT_PROPERTY} and
 * {@link MARKER_TEXT_WIDTH_PROPERTY}, so the stylesheet can draw the armed highlight around the
 * text alone. The text does not sit inside the marker's box: the paragraph's first-line indent
 * carries over to it.
 */
function publishMarkerTextBounds(marker: HTMLElement): void {
  const text = marker.firstChild;
  if (text?.nodeType !== Node.TEXT_NODE) return;
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, (text.textContent ?? "").trimEnd().length);
  // jsdom has no layout, so no Range geometry.
  if (typeof range.getBoundingClientRect !== "function") return;
  const textBounds = range.getBoundingClientRect();
  const markerBounds = marker.getBoundingClientRect();
  marker.style.setProperty(MARKER_TEXT_LEFT_PROPERTY, `${textBounds.left - markerBounds.left}px`);
  marker.style.setProperty(MARKER_TEXT_WIDTH_PROPERTY, `${textBounds.width}px`);
}
