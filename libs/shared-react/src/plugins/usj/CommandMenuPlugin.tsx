import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import {
  COMMAND_PRIORITY_NORMAL,
  DROP_COMMAND,
  KEY_DOWN_COMMAND,
  PASTE_COMMAND,
  PasteCommandType,
} from "lexical";
import { useEffect } from "react";
import { LoggerBasic } from "shared";

/**
 * Whether `text` holds a character {@link CommandMenuPlugin} keeps out of the document: a backslash
 * or forward slash, either of which opens a marker command.
 *
 * @param text - Typed, pasted or dropped text.
 */
export function hasCommandCharacter(text: string): boolean {
  return text.includes("\\") || text.includes("/");
}

/**
 * This plugin prevents the backslash or forward slash key from being typed, or pasted or dragged.
 * @returns `null`. This plugin has no DOM presence.
 */
export function CommandMenuPlugin({ logger }: { logger?: LoggerBasic }): null {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    return mergeRegister(
      // When the backslash or forward slash key is typed.
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event: KeyboardEvent) => {
          if (event.key !== "\\" && event.key !== "/") return false;

          event.preventDefault();
          return true;
        },
        COMMAND_PRIORITY_NORMAL,
      ),

      // When the backslash or forward slash character is pasted into the editor.
      editor.registerCommand(
        PASTE_COMMAND,
        (event: PasteCommandType) => {
          const text =
            "clipboardData" in event ? event.clipboardData?.getData("text/plain") : undefined;
          if (!text || !hasCommandCharacter(text)) return false;

          logger?.info("CommandMenuPlugin: paste containing backslash or forward slash ignored.");
          event.preventDefault();
          return true;
        },
        COMMAND_PRIORITY_NORMAL,
      ),

      // When the backslash or forward slash character is dragged into the editor.
      editor.registerCommand(
        DROP_COMMAND,
        (event: DragEvent) => {
          const text = event.dataTransfer?.getData("text/plain");
          if (!text || !hasCommandCharacter(text)) return false;

          logger?.info("CommandMenuPlugin: drag containing backslash or forward slash ignored.");
          event.preventDefault();
          return true;
        },
        COMMAND_PRIORITY_NORMAL,
      ),
    );
  }, [editor, logger]);

  return null;
}
