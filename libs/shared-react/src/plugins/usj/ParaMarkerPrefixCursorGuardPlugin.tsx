import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $getEditor,
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  BaseSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_EDITOR,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  COMMAND_PRIORITY_NORMAL,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  createCommand,
  CUT_COMMAND,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  $isRootNode,
  isDOMNode,
  LexicalCommand,
  LexicalEditor,
  LexicalNode,
  PASTE_COMMAND,
  RangeSelection,
  REMOVE_TEXT_COMMAND,
  SELECTION_CHANGE_COMMAND,
} from "lexical";
import { $findMatchingParent, mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import {
  $caretHostAtBoundary,
  $getNextNode,
  $getPreviousNode,
  $getSelectedParaMarkerPara,
  $isBookNode,
  $isCaretHost,
  $isGutterMarkerNode,
  $isImmutableTypedTextNode,
  $isParaLikeNode,
  $isSomeParaNode,
  $isSynthesizedMarkerNode,
  $isVisibleMarkerNode,
  $placeCaretAtBoundary,
  BookNode,
  ImmutableTypedTextNode,
  NBSP,
  ParaLikeNode,
} from "shared";
import { $isImmutableVerseNode, $isSomeVerseNode } from "../../nodes/usj";

/**
 * Whether `node` is the `\id` line's own immutable `\id GEN ` prefix — the book's first child,
 * and (per docs/standard-view-invariants.md) the one glyph in the line the caret can never enter.
 * Identity-based (the book's actual first child), not just "any visible marker glyph": a
 * paragraph's own marker prefix is the SAME node shape but takes the opposite, intentional path —
 * deleting it is a real marker-deletion gesture (`$paraMarkerDeletionTransform`,
 * markerEditDeletion.utils.ts), never something to refuse.
 *
 * Deliberately excludes the editable-mode `MarkerNode` prefix: that flavor is a `TextNode`, so it
 * hosts a caret, and this predicate exists to answer "can a caret go here" — the editable prefix's
 * answer is yes, unlike every other mode's. For the mode-independent question — "is this the `\id`
 * line's prefix glyph, whatever mode is rendering it" — use `$isBookPrefixGlyph` (`shared`) instead.
 */
export function $isBookPrefixNode(
  node: LexicalNode | null | undefined,
): node is ImmutableTypedTextNode {
  return (
    $isImmutableTypedTextNode(node) &&
    $isBookNode(node.getParent()) &&
    node.is(node.getParent()?.getFirstChild())
  );
}

/**
 * The point just past `book`'s own immutable prefix — the boundary any selection endpoint that has
 * landed ON or BEFORE the prefix should be clamped to. Follows the same hosting convention
 * `$placeCaretAtBoundary` does (a TEXT point at the following content's own start, or the ELEMENT
 * point when nothing hosts one yet), expressed as plain point pieces so a caller can move ONE
 * endpoint of an existing selection without collapsing the other — `$placeCaretAtBoundary` itself
 * replaces the whole active selection, which is only safe for a genuinely collapsed correction.
 */
function $pointJustPastBookPrefix(book: BookNode): {
  key: string;
  offset: number;
  type: "element" | "text";
} {
  const host = $caretHostAtBoundary(book, 1);
  return host
    ? { key: host.getKey(), offset: 0, type: "text" }
    : { key: book.getKey(), offset: 1, type: "element" };
}

/**
 * For a NON-collapsed selection whose span includes the book's own prefix, moves whichever of
 * anchor/focus is EARLIER in document order to the boundary just past it, so the range that
 * survives covers only real content.
 *
 * Delete, paste-over and cut all resolve to the same two primitives against this selection —
 * `RangeSelection.removeText()`/`insertText()` — and every one of them would otherwise consume the
 * prefix decorator along with whatever the user meant to replace, the same loss a collapsed caret's
 * `deleteCharacter` causes at the boundary (see {@link $shouldRefuseBookPrefixDeletion}). Narrowing
 * the selection BEFORE any of those run is the one fix that covers all of them.
 *
 * Mutating: call inside `editor.update()` (a command listener already runs inside one).
 *
 * @param selection - The selection to narrow in place.
 * @returns `true` if the selection touched the prefix and was narrowed, `false` if it did not.
 */
export function $narrowSelectionPastBookPrefix(selection: RangeSelection): boolean {
  if (selection.isCollapsed()) return false;
  // Cheap pre-filter before the `getNodes()` walk below, which visits every node the selection
  // spans: the prefix is the very first thing in the document (the book's own first child, and
  // the book is always the document's first block), so it can only be in the span at all when the
  // EARLIER endpoint is at or before it — an element point on the root itself at offset 0, or
  // anywhere inside the book (its own element point included: a node's top-level element is
  // itself when the node already IS one). `getTopLevelElement()` returns `null` for the root node,
  // so the root case needs its own check rather than falling out of the same call.
  const point = selection.isBackward() ? selection.focus : selection.anchor;
  const pointNode = point.getNode();
  const mayReachPrefix =
    ($isRootNode(pointNode) && point.offset === 0) || $isBookNode(pointNode.getTopLevelElement());
  if (!mayReachPrefix) return false;

  const prefixNode = selection.getNodes().find($isBookPrefixNode);
  if (!prefixNode) return false;
  const book = prefixNode.getParent();
  if (!$isBookNode(book)) return false;

  const target = $pointJustPastBookPrefix(book);
  point.set(target.key, target.offset, target.type);
  return true;
}

/**
 * Whether the current selection's `DELETE_CHARACTER_COMMAND` (the command both Backspace and
 * Delete fall through to) — and, by the same registration, `DELETE_WORD_COMMAND` and
 * `DELETE_LINE_COMMAND` — should be refused outright: a COLLAPSED caret sitting right at the
 * boundary the prefix occupies, where the command's own default handling
 * (`RangeSelection.deleteCharacter`) removes the adjacent DecoratorNode regardless of
 * `isKeyboardSelectable()` (`ImmutableTypedTextNode.ts`).
 *
 * `$getPreviousNode`/`$getNextNode` resolve a TEXT point's neighbor from its containing node's
 * sibling alone, ignoring the offset within it — meaningful only once the caret is actually AT
 * that text's boundary (offset 0 backward, or its own length forward). An ELEMENT point is
 * already offset-correct inside both helpers, so only the TEXT case needs the extra check.
 *
 * A NON-collapsed delete is a different failure mode: it removes every node the selection SPANS,
 * not only the two it is anchored on, so a range starting at an element point before the prefix
 * (e.g. `(book, 0)`) and ending in the content consumes the prefix along the way despite neither
 * endpoint resolving to it directly. Rather than refuse that outright — a silent no-op, against the
 * "a keystroke either changes the document or is visibly refused" rule
 * (docs/standard-view-invariants.md) — this narrows the selection past the prefix
 * ({@link $narrowSelectionPastBookPrefix}) and returns `false`, so the delete that follows removes
 * only the content the selection actually covers. Refusal is reserved for the one case narrowing
 * cannot fix: nothing left to delete once the prefix is excluded.
 *
 * Exported for direct unit testing, the same convention {@link $guardCursorAtParaStart} follows —
 * production callers reach it through {@link ParaMarkerPrefixCursorGuardPlugin}'s own registration.
 */
export function $shouldRefuseBookPrefixDeletion(isBackward: boolean): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  if (selection.isCollapsed()) {
    const { anchor } = selection;
    if (anchor.type === "text") {
      const node = anchor.getNode();
      const atBoundary = isBackward
        ? anchor.offset === 0
        : $isTextNode(node) && anchor.offset === node.getTextContentSize();
      if (!atBoundary) return false;
    }
    const target = isBackward ? $getPreviousNode(selection) : $getNextNode(selection);
    return $isBookPrefixNode(target);
  }
  return $narrowSelectionPastBookPrefix(selection) && selection.isCollapsed();
}

/**
 * `DELETE_LINE_COMMAND`'s own fix for the case {@link $shouldRefuseBookPrefixDeletion} does not
 * catch: a COLLAPSED caret already past the boundary, mid-content, on the `\id` line. Lexical's own
 * `RangeSelection.deleteLine` extends the selection to the DOM's own visual line boundary before
 * removing it (`modify('extend', isBackward, 'lineboundary')`), and that extension steps the far
 * endpoint past an adjacent inline, non-isolated decorator
 * (`$modifySelectionAroundDecoratorsAndBlocks`'s trailing 'decorators' pass, run only for
 * `'lineboundary'`) — landing it AT or BEFORE the prefix whenever the visual line boundary sits
 * right past the glyph: the whole line for a short `\id` line, or a wrapped line's own start for a
 * long one. Left alone, the deletion that follows removes the prefix along with the content.
 *
 * Runs the same extension Lexical would, then clamps whichever endpoint moved onto or past the
 * prefix back to just past it, so the delete that follows only ever touches real content. Falls
 * back to Lexical's own collapsed-selection handling (`deleteCharacter`) when the extension finds
 * nothing to extend into, refusing instead if THAT would touch the prefix.
 *
 * `DELETE_WORD_COMMAND` needs no equivalent: `modify` with 'word' granularity never runs the
 * trailing 'decorators' pass (gated on `granularity === 'lineboundary'` alone), so a genuinely
 * mid-content collapsed caret cannot reach this stepping through it — only the boundary case
 * {@link $shouldRefuseBookPrefixDeletion} already refuses.
 *
 * @param isBackward - `true` for Cmd+Backspace, `false` for the forward line delete.
 */
function $clampLineDeletionPastBookPrefix(isBackward: boolean): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;

  const book = $findMatchingParent(selection.anchor.getNode(), $isBookNode);
  if (!book || !$isBookPrefixNode(book.getFirstChild())) return false;

  selection.modify("extend", isBackward, "lineboundary");

  if (selection.isCollapsed()) {
    // Nothing to extend into: fall back to exactly what Lexical's own deleteLine would have done,
    // refusing only if that fallback would itself remove the prefix.
    if ($shouldRefuseBookPrefixDeletion(isBackward)) return true;
    selection.deleteCharacter(isBackward);
    return true;
  }

  if (selection.getNodes().some($isBookPrefixNode)) {
    const target = $pointJustPastBookPrefix(book);
    selection.focus.set(target.key, target.offset, target.type);
  }
  if (!selection.isCollapsed()) selection.removeText();
  return true;
}

/**
 * Narrows the current selection past the book's own prefix ({@link $narrowSelectionPastBookPrefix})
 * before `CONTROLLED_TEXT_INSERTION_COMMAND`, `PASTE_COMMAND`, `CUT_COMMAND` or `REMOVE_TEXT_COMMAND`
 * runs — each of those resolves to `RangeSelection.insertText()`/`removeText()` against whatever
 * selection is current, and a selection spanning the prefix loses it the same way an un-narrowed
 * delete would. `REMOVE_TEXT_COMMAND` is the one of the four with no dedicated key binding: Lexical
 * routes drag-move deletion (`deleteByDrag`) and composition-driven deletes (an IME replacing a
 * selected range) through it rather than `DELETE_CHARACTER_COMMAND`. Always returns `false`: this
 * never claims the command, only corrects the selection those commands' own handlers (registered
 * lower) go on to read.
 */
function $narrowSelectionBeforeCommand(): boolean {
  const selection = $getSelection();
  if ($isRangeSelection(selection)) $narrowSelectionPastBookPrefix(selection);
  return false;
}

/**
 * Moves a COLLAPSED caret that has come to rest in front of the book's own prefix — the element
 * point `(book, 0)` — to just past it.
 *
 * The browser puts the caret there for any keyboard move to the start of the `\id` line (Home,
 * Ctrl+Home, ArrowUp from the line below): the prefix is a `contenteditable="false"` island, so the
 * line's visual start is the boundary before it. Left there, typed text becomes the book's first
 * child and renders in front of `\id GEN `, while the save — which never writes the glyph as its own
 * node — puts it after the book code. A click reaching the same point is corrected by
 * {@link $guardCursorAtParaStart}; this covers every other way of arriving.
 *
 * A non-collapsed selection is left alone: Shift+Home legitimately extends to the line's start, and
 * every command that would remove or replace its span already narrows it past the prefix first
 * ({@link $narrowSelectionPastBookPrefix}).
 *
 * Mutating: call inside `editor.update()` (a command listener already runs inside one).
 *
 * @returns `true` if the caret was moved, `false` if it was not in front of the prefix.
 */
function $guardCaretBeforeBookPrefix(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const { anchor } = selection;
  if (anchor.type !== "element" || anchor.offset !== 0) return false;
  const book = anchor.getNode();
  if (!$isBookNode(book) || !$isBookPrefixNode(book.getFirstChild())) return false;
  $placeCaretAtBoundary(book, 1);
  return true;
}

/**
 * Keeps the book's own prefix the book's first child, by moving anything that has landed in front
 * of it to directly after it — in order, so the line reads exactly as the save will write it: the
 * serializer drops the glyph wherever it sits, so the content before it and after it are written
 * as one run following the book code.
 *
 * {@link $guardCaretBeforeBookPrefix} keeps a user's caret from resting there, but not every
 * insertion goes through a selection change first (a drop, a programmatic `select(0, 0)`), and
 * everything else that reads the line — the deletion guards here, the arrow-key rules, the line's
 * settle — finds the prefix as the book's first child.
 *
 * The prefix is recognized by its shape and marker text rather than its position, since its
 * position is exactly what is wrong. A book built without one (a markerMode that shows no markers)
 * has nothing to reorder.
 *
 * Registered as a `BookNode` transform, so it runs in the same update that made the change.
 */
function $keepBookPrefixFirst(book: BookNode): void {
  const children = book.getChildren();
  const markerText = `\\${book.getMarker()}`;
  const prefixIndex = children.findIndex(
    (child) => $isVisibleMarkerNode(child) && child.getTextContent().startsWith(markerText),
  );
  if (prefixIndex <= 0) return;

  let insertionPoint: LexicalNode = children[prefixIndex];
  for (const node of children.slice(0, prefixIndex)) {
    insertionPoint.insertAfter(node);
    insertionPoint = node;
  }
}

/**
 * Keeps the cursor out of the places a paragraph's structural prefix occupies but no caret may
 * rest in. WHICH marker is caret territory is decided one node at a time, never per view — see
 * `gutterMarkerState` (shared). A click that selects a paragraph's gutter marker never reaches this
 * plugin: `ParaMarkerSelectionPlugin` claims it first. See
 * {@link registerParaMarkerPrefixCursorGuard} for the click policy.
 *
 * Also refuses `DELETE_CHARACTER_COMMAND` (the command both Backspace and Delete fall through to),
 * `DELETE_WORD_COMMAND` (Ctrl/Alt+Backspace) and `DELETE_LINE_COMMAND` (Cmd+Backspace) whenever a
 * COLLAPSED caret sitting right at the prefix's own boundary would remove it. A collapsed word/line
 * delete that finds nothing left to extend into falls back to `RangeSelection.deleteCharacter`, and
 * Lexical's default `deleteCharacter` removes an adjacent `DecoratorNode` outright regardless of
 * `isKeyboardSelectable()` (ImmutableTypedTextNode.ts) — so without refusing all three, any of
 * these keystrokes at the very start of the line's content deletes the `\id GEN ` glyph from the
 * screen while the file — which never stored the glyph as its own node — is left unchanged, until
 * the next reload silently brings it back.
 *
 * A COLLAPSED caret already past that boundary, mid-content, gets its own fix for
 * `DELETE_LINE_COMMAND` specifically ({@link $clampLineDeletionPastBookPrefix}): Cmd+Backspace
 * extends to the visual line boundary before deleting, which can step onto or past the prefix the
 * same way.
 *
 * A NON-collapsed selection spanning the prefix — Ctrl+A's selection normalizes to an anchor right
 * before it — is narrowed past it rather than refused, for `DELETE_CHARACTER_COMMAND`,
 * `DELETE_WORD_COMMAND`, `DELETE_LINE_COMMAND` (all three via
 * {@link $shouldRefuseBookPrefixDeletion}'s own non-collapsed branch), and — since typing over such
 * a selection, pasting/cutting it away, drag-moving it, or replacing it mid-composition is the same
 * removal, just through `RangeSelection.insertText()`/`removeText()` instead of a delete command —
 * `CONTROLLED_TEXT_INSERTION_COMMAND`, `PASTE_COMMAND`, `CUT_COMMAND` and `REMOVE_TEXT_COMMAND` too,
 * each narrowed by {@link $narrowSelectionBeforeCommand} ahead of every other handler registered for
 * them.
 *
 * A collapsed caret that a keyboard move leaves in FRONT of the book's prefix (Home) is moved past
 * it on `SELECTION_CHANGE_COMMAND` ({@link $guardCaretBeforeBookPrefix}), and anything that still
 * lands there is moved after the prefix by a `BookNode` transform ({@link $keepBookPrefixFirst}).
 */
export function ParaMarkerPrefixCursorGuardPlugin(): null {
  const [editor] = useLexicalComposerContext();

  useEffect(() => registerParaMarkerPrefixCursorGuard(editor), [editor]);

  useEffect(() => {
    return mergeRegister(
      editor.registerCommand<boolean>(
        DELETE_CHARACTER_COMMAND,
        $shouldRefuseBookPrefixDeletion,
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand<boolean>(
        DELETE_WORD_COMMAND,
        $shouldRefuseBookPrefixDeletion,
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand<boolean>(
        DELETE_LINE_COMMAND,
        $shouldRefuseBookPrefixDeletion,
        COMMAND_PRIORITY_HIGH,
      ),
      // Below the boundary refusal above (which still runs first and can refuse outright), and
      // above Lexical's own default DELETE_LINE_COMMAND handling (COMMAND_PRIORITY_EDITOR) — the
      // default is exactly what this replaces for a book line, so it must never run for one.
      editor.registerCommand<boolean>(
        DELETE_LINE_COMMAND,
        $clampLineDeletionPastBookPrefix,
        COMMAND_PRIORITY_NORMAL,
      ),
      // CRITICAL: other handlers for these commands (StructureKeyboardPlugin's CUT_COMMAND/
      // PASTE_COMMAND, OpaqueBlockGuardPlugin's CUT_COMMAND) are registered at HIGH or CRITICAL
      // too, so this must match the top priority to have any guarantee of running before them —
      // CRITICAL-tier order among plugins otherwise follows mount order, which this plugin does
      // not control. Always returns `false` (never claims the command), so running before or after
      // another CRITICAL handler that also returns `false` changes nothing either way; it only
      // matters relative to a handler that would itself remove the prefix.
      editor.registerCommand(
        CONTROLLED_TEXT_INSERTION_COMMAND,
        $narrowSelectionBeforeCommand,
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        PASTE_COMMAND,
        $narrowSelectionBeforeCommand,
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(CUT_COMMAND, $narrowSelectionBeforeCommand, COMMAND_PRIORITY_CRITICAL),
      // REMOVE_TEXT_COMMAND is how drag-move deletion and composition-driven deletes reach a
      // non-collapsed selection — neither goes through DELETE_CHARACTER_COMMAND — so it needs the
      // same narrowing the other three selection-replacing commands get above.
      editor.registerCommand(
        REMOVE_TEXT_COMMAND,
        $narrowSelectionBeforeCommand,
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
  }, [editor]);

  useEffect(() => {
    return mergeRegister(
      // Below `DecoratorBoundarySelectionPlugin` (CRITICAL), which can itself produce `(book, 0)`
      // when it snaps a caret that landed inside the prefix glyph to the glyph's leading edge; above
      // the listeners that report the caret's position (e.g. `OnSelectionChangePlugin`, LOW), so
      // they only ever see the corrected one. Never claims the command.
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          $guardCaretBeforeBookPrefix();
          return false;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerNodeTransform(BookNode, $keepBookPrefixFirst),
    );
  }, [editor]);

  return null;
}

/**
 * Registers the click policy on `editor`. Exported so tests register exactly what the plugin does.
 *
 * A click ON a gutter glyph is answered at LOW, ahead of rich-text's EDITOR-priority handler, which
 * would otherwise clear a selected marker and claim the click before the caret moves. Every other
 * click is judged at EDITOR priority, from where the selection came to rest. Both correct the
 * caret inside the click's own update, so other listeners (e.g. `OnSelectionChangePlugin`) never
 * see the intermediate prefix position.
 *
 * @param editor - The editor to guard.
 * @returns a function that unregisters both listeners.
 */
export function registerParaMarkerPrefixCursorGuard(editor: LexicalEditor): () => void {
  return mergeRegister(
    editor.registerCommand<MouseEvent>(
      CLICK_COMMAND,
      $guardGutterMarkerClick,
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand<MouseEvent>(
      CLICK_COMMAND,
      (event) => {
        $guardCursorOnClick(event);
        return false;
      },
      COMMAND_PRIORITY_EDITOR,
    ),
  );
}

/**
 * The LOW-priority half of the click policy, for a click ON a gutter glyph. Mutating: runs inside
 * the click's update.
 *
 * @returns always `false`, so the rest of the click chain runs as before.
 */
function $guardGutterMarkerClick(event: MouseEvent): boolean {
  $guardCursorAtGutterMarker(event.target);
  return false;
}

/**
 * The EDITOR-priority half of the click policy, for every click not on a gutter glyph. Mutating:
 * runs inside the click's update.
 *
 * @param event - The click that Lexical dispatched through `CLICK_COMMAND`.
 */
export function $guardCursorOnClick(event: MouseEvent): void {
  const target = event.target;
  if (isDOMNode(target) && $isGutterMarkerNode($getNearestNodeFromDOMNode(target))) return;

  const selection = $getSelection();
  if ($isRangeSelection(selection)) $guardCursorAtParaStart(selection);
}

/**
 * The boundary index of `para`'s first content position: how many structural prefix children
 * lead it — the para-marker prefix (`MarkerNode` or `ImmutableTypedTextNode`) with its trailing
 * NBSP, then any leading verse nodes (`VerseNode` or `ImmutableVerseNode`), and a caret host
 * between a gutter glyph and the leading verse. `0` when nothing leads the content.
 *
 * Read-only: safe in any read — `editor.getEditorState().read()`, an `editor.update()`, or a
 * command handler.
 *
 * Accepts a `BookNode` too: the `\id` line's own immutable `\id GEN ` prefix is the same shape as
 * a paragraph's marker prefix, just with no leading verse ever preceding it.
 *
 * @param para - The paragraph (or `\id` line) to measure.
 */
export function $paraContentStartIndex(para: ParaLikeNode): number {
  let child: LexicalNode | null = para.getFirstChild();
  let index = 0;

  while (child !== null) {
    if ($isSynthesizedMarkerNode(child)) {
      index++;
      child = child.getNextSibling();
      // In editable mode the para-marker prefix is followed by a NBSP TextNode (marker-trailing-space).
      if ($isTextNode(child) && child.getTextContent() === NBSP) {
        index++;
        child = child.getNextSibling();
      }
    } else if ($isSomeVerseNode(child)) {
      index++;
      // eslint-disable-next-line scripture-editors/no-raw-carrier-accessors -- counts child indexes, and each piece of a cut verse number has its own
      child = child.getNextSibling();
    } else if (
      $isCaretHost(child) &&
      $isGutterMarkerNode(child.getPreviousSibling()) &&
      $isSomeVerseNode(child.getNextSibling())
    ) {
      // The caret host of the stop before the leading verse number stands for no content.
      index++;
      child = child.getNextSibling();
    } else {
      break;
    }
  }

  return index;
}

/**
 * Advances the cursor past all structural prefix nodes at the start of `para` (see
 * {@link $paraContentStartIndex}), placing it at the content boundary just past them under the
 * shared convention for a boundary's caret position (`$placeCaretAtBoundary`): the start of the
 * first content `TextNode` that follows, or an element point at that boundary when no `TextNode`
 * hosts it yet.
 *
 * Also called directly when programmatically navigating to a verse whose paragraph has a
 * non-text first child (e.g. in `ScriptureReferencePlugin`), and to leave a selected paragraph
 * marker for its content (`$collapseParaMarkerSelection`).
 *
 * Mutating: call inside `editor.update()`.
 *
 * @returns `false` (and moves nothing) when `para` has no structural prefix.
 */
export function $advancePastParaPrefixes(para: ParaLikeNode): boolean {
  const index = $paraContentStartIndex(para);
  if (index === 0) return false;

  $placeCaretAtBoundary(para, index);
  return true;
}

/**
 * Collapses the caret to `para`'s first content position ({@link $advancePastParaPrefixes}), or to
 * its start when nothing leads its content.
 *
 * Mutating: call inside `editor.update()`.
 */
export function $placeCaretAtParaContentStart(para: ParaLikeNode): void {
  if (!$advancePastParaPrefixes(para)) para.selectStart();
}

/**
 * Answers a click that landed ON a gutter marker glyph, which is never a caret position: the
 * cursor moves to the first place past it that is one — past a paragraph's whole structural prefix
 * (its glyph and any leading verse, see {@link $advancePastParaPrefixes}), or just past the glyph
 * for any other owner (a book's `\id` line, a table cell).
 *
 * Takes the click's DOM TARGET rather than the selection because a click on a gutter marker leaves
 * no selection to inspect: the glyph is a decorator, which Lexical renders `contenteditable="false"`,
 * so the browser's caret lands inside a node Lexical cannot resolve and the editor's selection is
 * left null.
 *
 * Scoped to the GUTTER flavor by {@link $isGutterMarkerNode}, not to the node class: markerMode
 * "visible" renders the same class of node INLINE among the words, and this rule has no opinion
 * about that glyph.
 *
 * Mutating: call inside `editor.update()` (the click's update, via {@link $guardGutterMarkerClick}).
 *
 * @param target - The click's `event.target`.
 * @returns `true` if the cursor moved, and `false` if the click was not on a gutter marker.
 */
export function $guardCursorAtGutterMarker(target: EventTarget | null): boolean {
  if (!isDOMNode(target)) return false;

  const glyph = $getNearestNodeFromDOMNode(target);
  if (!$isGutterMarkerNode(glyph)) return false;

  const owner = glyph.getParent();
  if (!owner) return false;
  if ($isSomeParaNode(owner) && $advancePastParaPrefixes(owner)) return true;
  $placeCaretAtBoundary(owner, glyph.getIndexWithinParent() + 1);
  return true;
}

/**
 * Collapses a selected paragraph marker to a caret at its paragraph's content start — the position
 * the rest of the editor treats a marker selection as. Call before running an edit written for a
 * caret, so it acts on the paragraph's text rather than on the glyph.
 *
 * A marker selection a remote edit orphaned (its paragraph removed) is repaired the same way the
 * next key would repair it, through {@link REPAIR_PARA_MARKER_SELECTION_COMMAND}. With the
 * paragraph and both its neighbours gone the repair leaves no selection at all, which reports
 * `false`.
 *
 * Mutating: call inside `editor.update()`.
 *
 * @returns `true` if a marker was selected and is now a caret, `false` otherwise.
 */
export function $collapseParaMarkerSelection(): boolean {
  if ($getEditor().dispatchCommand(REPAIR_PARA_MARKER_SELECTION_COMMAND, undefined))
    return $isRangeSelection($getSelection());
  const para = $getSelectedParaMarkerPara($getSelection());
  if (!para) return false;
  $placeCaretAtParaContentStart(para);
  return true;
}

/**
 * Asks `ParaMarkerSelectionPlugin` to collapse a marker selection whose paragraph a remote edit
 * removed. Handlers return `true` if they repaired one. Dispatched from inside an update.
 */
export const REPAIR_PARA_MARKER_SELECTION_COMMAND: LexicalCommand<void> = createCommand(
  "REPAIR_PARA_MARKER_SELECTION_COMMAND",
);

/**
 * The node a selected paragraph marker counts as selecting for location purposes (which verse,
 * which chapter): the first child of its paragraph's content, or its leading verse when it has no
 * content yet, or the paragraph itself when it holds only its glyph. Never the glyph: it is no
 * position.
 *
 * Read-only: safe in any read — `editor.getEditorState().read()`, an `editor.update()`, or a
 * command handler.
 *
 * @param selection - The selection to inspect, e.g. `$getSelection()`.
 * @returns the node, or `undefined` when no paragraph marker is selected.
 */
export function $getParaMarkerSelectionLocationNode(
  selection: BaseSelection | null | undefined,
): LexicalNode | undefined {
  const para = $getSelectedParaMarkerPara(selection);
  if (!para) return undefined;
  const index = $paraContentStartIndex(para);
  const lastPrefix = para.getChildAtIndex(index - 1);
  return (
    para.getChildAtIndex(index) ??
    ($isGutterMarkerNode(lastPrefix) ? undefined : lastPrefix) ??
    para
  );
}

/**
 * Corrects the cursor when it lands at the very start of a paragraph, before a structural prefix
 * that renders no caret of its own: an immutable marker glyph (the gutter aid, or markerMode
 * "visible"'s inline glyph) or an `ImmutableVerseNode`. This happens when the user clicks in the
 * hanging-indent gutter of any marker that sets a negative `text-indent` (e.g. `\li`, `\li1`,
 * `\li2`, `\ili`, `\ili1`, `\ili2`, and poetry markers), which resolves to an element-typed anchor
 * at offset 0 of the `ParaNode`.
 *
 * The cursor is advanced past all structural prefix nodes (marker glyph, trailing NBSP, and leading
 * verse nodes) to the first content `TextNode`, or to the element offset just after all those
 * structural nodes when no content `TextNode` follows yet.
 *
 * An EDITABLE marker glyph (`MarkerNode`, markerMode "editable") is deliberately not corrected: it
 * is a `TextNode`, so it hosts a caret, and the user clicks into it on purpose to edit the marker.
 * Hauling that click to the content would both fight the intent and make a position the arrow keys
 * can reach unreachable by mouse. So the question this asks is about the NODE at the paragraph's
 * start — can it hold the caret? — never about which view is on screen.
 *
 * Also corrects a `BookNode`'s `\id` line the same way: its immutable `\id GEN ` prefix hosts no
 * caret either, and the line has no paragraph arm to fall back on.
 *
 * Returns `true` if the selection was corrected, `false` if no correction was needed.
 *
 * Exported only for direct unit testing; production callers reach it through
 * {@link $guardCursorOnClick}.
 */
export function $guardCursorAtParaStart(selection: RangeSelection): boolean {
  if (!selection.isCollapsed()) return false;

  const { anchor } = selection;
  if (anchor.type !== "element" || anchor.offset !== 0) return false;

  const para = $getNodeByKey(anchor.key);
  if (!$isParaLikeNode(para)) return false;
  const first = para.getFirstChild();
  if (!$isVisibleMarkerNode(first) && !$isImmutableVerseNode(first)) return false;
  return $advancePastParaPrefixes(para);
}
