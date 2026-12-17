import { $getEditor, $getSelection, LexicalEditor, SELECTION_CHANGE_COMMAND } from "lexical";

/**
 * Whether the active update has already changed the document, rather than only the selection.
 *
 * Lexical announces a selection change inside the update that makes it, before that update commits,
 * so a `SELECTION_CHANGE_COMMAND` listener can be running in the user's own edit. A listener that
 * tags the update as a caret move must ask this first: the tag would hide the edit from the host
 * application and merge it into the previous undo step.
 *
 * Lexical keeps what an update has changed in private fields and has no public read of them.
 */
export function $hasUpdateChangedDocument(): boolean {
  const editor = $getEditor();
  return editor._dirtyElements.size > 0 || editor._dirtyLeaves.size > 0;
}

/**
 * Announces a selection the browser put in `editor` that Lexical cannot resolve, when there was no
 * selection before it either. Lexical announces only a selection that differs from the last one it
 * announced, so it says nothing about that one, and the plugins that repair such a selection from
 * the DOM (a first click on a read-only glyph, or past a note that ends a line) would never run.
 *
 * Answered in the capture phase, ahead of Lexical's own listener: the commit that listener makes of
 * an unresolved selection clears the DOM selection the repair has to read.
 *
 * @param editor - The editor to listen for.
 * @returns A function that stops listening.
 */
export function registerUnresolvedSelectionAnnouncer(editor: LexicalEditor): () => void {
  const announce = () => {
    const root = editor.getRootElement();
    const anchor = root?.ownerDocument.getSelection()?.anchorNode;
    if (!root || !anchor || !root.contains(anchor)) return;
    if (editor.getEditorState().read($getSelection)) return;
    editor.update(
      () => {
        if (!$getSelection()) editor.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined);
      },
      { discrete: true },
    );
  };
  return editor.registerRootListener((rootElement, prevRootElement) => {
    prevRootElement?.ownerDocument.removeEventListener("selectionchange", announce, true);
    rootElement?.ownerDocument.addEventListener("selectionchange", announce, true);
  });
}
