// pi's own coding tools (read, write, edit, bash), exposed in the factory's ToolDef shape.
import { createBashTool, createEditTool, createReadTool, createWriteTool } from "@earendil-works/pi-coding-agent";
import type { ToolDef } from "../extensions.ts";

export function piCodingTools(cwd: string): ToolDef[] {
  const tools: any[] = [createReadTool(cwd), createWriteTool(cwd), createEditTool(cwd), createBashTool(cwd)];
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters as Record<string, unknown>,
    returns: "string",
    native: t,
  }));
}
