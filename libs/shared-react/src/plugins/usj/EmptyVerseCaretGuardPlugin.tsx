import { getEditorTextDirection } from "./ArrowNavigationPlugin";
import { $deleteFromCaretHost, useTransientCaretHost } from "./transientCaretHost";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import {
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_LOW,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  KEY_DOWN_COMMAND,
  LexicalCommand,
  LexicalEditor,
  SELECTION_CHANGE_COMMAND,
} from "lexical";
import { useEffect } from "react";
import { $lastPiece, $caretHostAtBoundary, $isCaretHost, $placeCaretAtBoundary } from "shared";
import { $isSomeVerseNode, SomeVerseNode } from "../../nodes/usj";

/**
 * The verse marker after which an empty-verse caret host is needed, or `undefined`.
 *
 * A verse whose content has all been deleted collapses to just its marker — an
 * `ImmutableVerseNode` is a childless decorator, so the caret can only land as an element point
 * wedged between markers, which the browser renders with no visible caret. This detects that state:
 * a collapsed element-type caret sitting immediately after a verse marker that is followed by
 * nothing, or by another verse marker (i.e. no `TextNode` to host the caret).
 *
 * Returns `undefined` when a text node already follows the marker (real content, or an existing
 * placeholder host), or when the caret is not at such a boundary.
 *
 * Read-only: call inside `editor.getEditorState().read()`.
 */
export function $emptyVerseNeedingHost(): SomeVerseNode | undefined {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return undefined;
  const { anchor } = selection;
  if (anchor.type !== "element") return undefined;
  const element = anchor.getNode();
  if (!$isElementNode(element)) return undefined;

  const children = element.getChildren();
  const verse = children[anchor.offset - 1];
  if (!$isSomeVerseNode(verse)) return undefined;

  // A text node already hosts the caret at this boundary (real content or an existing placeholder).
  if ($caretHostAtBoundary(element, anchor.offset)) return undefined;

  const following = children[anchor.offset];
  // Nothing, or another verse marker, follows: this verse has no caret host.
  if (following === undefined || $isSomeVerseNode(following)) return verse;
  return undefined;
}

/** The deletes a caret in a host must not swallow: by character, by word, and to the line's end. */
const DELETE_COMMANDS: readonly LexicalCommand<boolean>[] = [
  DELETE_CHARACTER_COMMAND,
  DELETE_WORD_COMMAND,
  DELETE_LINE_COMMAND,
];

/**
 * A delete from a caret in an empty verse's host, run from the boundary the host stands for.
 *
 * Run as it is, a delete removes only the host's placeholder, whichever offset the caret is at and
 * whichever way it goes: the emptied host is removed, a new one is put back, and what lies beyond is
 * never reached. With structure protection on, `StructureKeyboardPlugin` arms a verse marker before
 * any delete runs; with it off, this is all that reaches it. From the boundary the delete does what
 * it does there without a host: between two verses it reaches the verse marker; at the end of a
 * paragraph, a forward delete merges the next paragraph in, dropping its marker, as Delete at the end
 * of any paragraph does with protection off.
 *
 * Mutating: call inside `editor.update()` (a command handler is).
 */
function $deleteFromEmptyVerseHost(
  editor: LexicalEditor,
  command: LexicalCommand<boolean>,
  isBackward: boolean,
): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const host = selection.focus.getNode();
  if (!$isTextNode(host) || !$isCaretHost(host) || !$isSomeVerseNode(host.getPreviousSibling()))
    return false;
  return $deleteFromCaretHost(editor, host, command, isBackward);
}

/**
 * A plain forward arrow from an empty verse's host that another verse number follows: the caret
 * goes on into that verse, past its number. Left to the browser, the press only crosses the host's
 * own zero-width placeholder, so the caret does not move on screen and a second press is needed.
 *
 * Mutating: call inside `editor.update()` (a command handler is).
 *
 * @returns `true` if the caret moved into the next verse.
 */
export function $moveForwardOutOfEmptyVerse(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const host = selection.focus.getNode();
  if (!$isCaretHost(host) || !$isSomeVerseNode(host.getPreviousSibling())) return false;
  const nextVerse = host.getNextSibling();
  if (!$isSomeVerseNode(nextVerse)) return false;
  $placeCaretAtBoundary(
    nextVerse.getParentOrThrow(),
    // eslint-disable-next-line scripture-editors/no-raw-carrier-accessors -- the verse number's last piece: the caret goes after all of it
    $lastPiece(nextVerse).getIndexWithinParent() + 1,
  );
  return true;
}

/**
 * Keeps a visible caret in a verse whose text has been fully deleted.
 *
 * A verse number is rendered by a childless `ImmutableVerseNode` decorator, so once a verse has no
 * text the caret can only rest as an element point between decorators — which the browser draws
 * with no visible caret. This plugin drops a zero-width-space "caret host" text node into such an
 * empty verse and moves the caret into it, so the insertion point stays visible and typing lands in
 * the verse. {@link useTransientCaretHost} owns the host's lifetime — created on arrival, removed on
 * departure or blur, stripped the moment real text is typed. What keeps a host out of saved
 * Scripture and out of collaborative traffic is its mark, read through shared's
 * `transientCaretHost.utils.ts`. This file supplies only the rule for WHERE one is needed, and the
 * delete a host must not swallow. `TrailingNoteCaretGuardPlugin` supplies the other rule.
 *
 * The host is the verse marker's immediate next sibling, which `usj-nodes.css` relies on to draw the
 * caret right after the number (the `[data-caret-host]` rules).
 *
 * The rule is aware of verse markers, so it fits the platform editor's immutable verse numbers.
 *
 * @returns Always `null`; this plugin renders no UI.
 */
export function EmptyVerseCaretGuardPlugin(): null {
  const [editor] = useLexicalComposerContext();
  useTransientCaretHost($emptyVerseNeedingHost);
  useEffect(
    () =>
      mergeRegister(
        editor.registerCommand(
          KEY_DOWN_COMMAND,
          (event) => {
            if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
            const root = editor.getRootElement();
            if (!root) return false;
            const forwardKey = getEditorTextDirection(root) === "rtl" ? "ArrowLeft" : "ArrowRight";
            if (event.key !== forwardKey || !$moveForwardOutOfEmptyVerse()) return false;
            event.preventDefault();
            // Lexical reports no selection change for a move it made itself, so the caret hosts
            // and the scripture reference would not follow it.
            editor.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined);
            return true;
          },
          COMMAND_PRIORITY_CRITICAL,
        ),
        ...DELETE_COMMANDS.map((command) =>
          editor.registerCommand(
            command,
            (isBackward) => $deleteFromEmptyVerseHost(editor, command, isBackward),
            COMMAND_PRIORITY_LOW,
          ),
        ),
      ),
    [editor],
  );
  return null;
}
