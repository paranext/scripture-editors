import {
  copySelection,
  cutSelection,
  pasteSelection,
  PlainTextPasteTransform,
  pasteSelectionAsPlainText,
  registerEmptyCopyGuard,
  registerInlineProsePaste,
  registerPasteAsClipboardRead,
  registerTabsAsSpaces,
} from "./clipboard.utils";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { IS_APPLE, mergeRegister } from "@lexical/utils";
import { isExactShortcutMatch } from "lexical";
import { useEffect, useLayoutEffect, useRef } from "react";
import { LoggerBasic } from "shared";

/**
 * The modifier that makes a key a clipboard shortcut: Cmd on Apple platforms, Ctrl elsewhere. The
 * other one may be held or not (Cmd+Ctrl+V on macOS is still a paste); Alt may not.
 */
const CONTROL_OR_META = IS_APPLE
  ? ({ metaKey: true, ctrlKey: "any" } as const)
  : ({ ctrlKey: true, metaKey: "any" } as const);

/**
 * Takes the editor's copy, cut and paste shortcuts (Ctrl/Cmd+C, X, V and Shift+V), guards
 * copies of nothing, and turns every tab node a paste makes into a space
 * ({@link registerTabsAsSpaces}).
 *
 * A shortcut is matched as Lexical's `isExactShortcutMatch` matches one: by the letter the key
 * types, or, on a keyboard layout whose letters are not Latin (Russian, Greek, Arabic), by the
 * physical key a Latin layout types that letter on. Otherwise Ctrl+Shift+V there would reach the
 * browser's own paste, which knows nothing of `plainTextPasteTransform`.
 *
 * Mount it before every other plugin that handles a paste: with `pastesAsClipboardRead`, it takes
 * the editor's node copy flavor out of a paste before they read it
 * ({@link registerPasteAsClipboardRead}).
 *
 * @param pastesAsClipboardRead - Whether every paste takes only what reading the clipboard gives,
 *   as Ctrl+V does, without the node copy flavor (`application/x-lexical-editor`) a paste the
 *   browser delivers itself also carries. Defaults to `false`.
 * @param plainTextPasteTransform - Rewrites the text Ctrl/Cmd+Shift+V pastes. It is read when the
 *   key is pressed, so a new one takes effect without the listeners being registered again.
 * @param logger - Where a paste shortcut's failed clipboard read, or a throwing
 *   `plainTextPasteTransform` (the text is then pasted as it is), is logged; the console when
 *   omitted.
 */
export function ClipboardPlugin({
  pastesAsClipboardRead = false,
  plainTextPasteTransform,
  logger,
}: {
  pastesAsClipboardRead?: boolean;
  plainTextPasteTransform?: PlainTextPasteTransform;
  logger?: LoggerBasic;
} = {}): null {
  const [editor] = useLexicalComposerContext();
  // Refs, so changing them does not register the paste handler again behind the others.
  const pastesAsClipboardReadRef = useRef(pastesAsClipboardRead);
  const plainTextPasteTransformRef = useRef(plainTextPasteTransform);
  const loggerRef = useRef(logger);
  useLayoutEffect(() => {
    pastesAsClipboardReadRef.current = pastesAsClipboardRead;
    plainTextPasteTransformRef.current = plainTextPasteTransform;
    loggerRef.current = logger;
  }, [pastesAsClipboardRead, plainTextPasteTransform, logger]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isExactShortcutMatch(event, "c", CONTROL_OR_META)) {
        event.preventDefault();
        copySelection(editor);
        return;
      }
      const isCut = isExactShortcutMatch(event, "x", CONTROL_OR_META);
      const isPaste = isExactShortcutMatch(event, "v", CONTROL_OR_META);
      const isPlainTextPaste = isExactShortcutMatch(event, "v", {
        ...CONTROL_OR_META,
        shiftKey: true,
      });
      // This listener is the plugin's own, so Lexical's read-only gate on root events does not
      // cover it: a read-only text copies, but neither cuts nor takes a paste.
      if (!editor.isEditable() || !(isCut || isPaste || isPlainTextPaste)) return;
      event.preventDefault();
      if (isCut) cutSelection(editor);
      else if (isPlainTextPaste)
        pasteSelectionAsPlainText(editor, loggerRef.current, plainTextPasteTransformRef.current);
      else pasteSelection(editor, loggerRef.current);
    };

    return mergeRegister(
      registerPasteAsClipboardRead(editor, () => pastesAsClipboardReadRef.current),
      // Every copy/cut this plugin's shortcuts synthesize — and every one the context menu or an
      // editor ref synthesizes against the same editor — passes through this guard.
      registerEmptyCopyGuard(editor),
      registerInlineProsePaste(editor),
      registerTabsAsSpaces(editor),
      editor.registerRootListener(
        (rootElement: HTMLElement | null, prevRootElement: HTMLElement | null) => {
          if (prevRootElement !== null) {
            prevRootElement.removeEventListener("keydown", onKeyDown);
          }
          if (rootElement !== null) {
            rootElement.addEventListener("keydown", onKeyDown);
          }
        },
      ),
    );
  }, [editor]);

  return null;
}
