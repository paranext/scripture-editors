import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { COMMAND_PRIORITY_BEFORE_EDITOR, DRAGSTART_COMMAND } from "lexical";
import { useEffect } from "react";

/**
 * Leaves dragging text to the browser, instead of Lexical's own drag-move.
 *
 * Lexical marks a drag it starts with its own data, and on a drop of marked data it deletes the
 * dragged range and inserts its nodes directly. That skips everything this editor does with a drop:
 * the plugins that refuse or narrow a removal (`REMOVE_TEXT_COMMAND` with `deleteByDrag`), the ones
 * that filter or replay the inserted text (`CONTROLLED_TEXT_INSERTION_COMMAND` with
 * `insertFromDrop`), and the copy key, which must leave the dragged text where it was. It would also
 * overwrite the text a plugin put on the drag, such as Standard view's, which spells out the
 * characters it displays as stand-ins.
 *
 * Claiming the drag's start after every other plugin has seen it keeps Lexical's data off the drag,
 * so the drop reaches this editor as the browser's two `beforeinput` events.
 */
export function BrowserDragPlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () => editor.registerCommand(DRAGSTART_COMMAND, () => true, COMMAND_PRIORITY_BEFORE_EDITOR),
    [editor],
  );
  return null;
}
