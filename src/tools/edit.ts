import { readFile, stat, writeFile } from "node:fs/promises";
import type { ToolDefinition } from "../types.ts";
import { relPath, resolvePath } from "./util.ts";

export const editTool: ToolDefinition = {
  name: "edit",
  description:
    "Replace an exact string inside a file. oldString must match the file byte for byte (indentation included). " +
    "Fails when oldString is missing or matches several places, unless replaceAll is true.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File to edit" },
      oldString: { type: "string", description: "Exact text to find" },
      newString: { type: "string", description: "Replacement text (may be empty to delete)" },
      replaceAll: { type: "boolean", description: "Replace every occurrence instead of requiring a unique match" },
    },
    required: ["path", "oldString", "newString"],
  },
  async execute(args) {
    const oldString = String(args.oldString ?? "");
    const newString = String(args.newString ?? "");
    if (!oldString) throw new Error("oldString must not be empty");
    if (oldString === newString) throw new Error("oldString and newString are identical, nothing to do");

    const abs = resolvePath(args.path);
    const info = await stat(abs).catch(() => null);
    if (!info) throw new Error(`no such file: ${relPath(abs)}`);
    if (info.isDirectory()) throw new Error(`${relPath(abs)} is a folder`);

    const text = await readFile(abs, "utf8");
    const parts = text.split(oldString);
    const count = parts.length - 1;
    if (count === 0) throw new Error(`oldString not found in ${relPath(abs)}`);
    if (count > 1 && args.replaceAll !== true) {
      throw new Error(`oldString matches ${count} times in ${relPath(abs)}: add more surrounding context or set replaceAll: true`);
    }

    const line = text.slice(0, text.indexOf(oldString)).split("\n").length;
    await writeFile(abs, parts.join(newString), "utf8");
    return `edited ${relPath(abs)}: ${count} replacement${count === 1 ? "" : "s"}, first at line ${line}`;
  },
};
