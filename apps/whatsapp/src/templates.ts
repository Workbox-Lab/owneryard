import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type TemplateDefinition = {
  name: string;
  category: "utility" | "authentication";
  body: string;
  buttons?: readonly { type: string; text: string }[];
};

/** JSON definitions kept for a later submission. Nothing is submitted here. */
export function templateRegistry(): readonly TemplateDefinition[] {
  const path = join(
    dirname(fileURLToPath(import.meta.url)),
    "../templates/registry.json",
  );
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error("Template registry must be a list");
  }
  return parsed.map(readTemplate);
}

function readTemplate(value: unknown): TemplateDefinition {
  if (typeof value !== "object" || value === null) {
    throw new Error("Template definition must be an object");
  }
  const record = value as Record<string, unknown>;
  const name = record.name;
  const category = record.category;
  const body = record.body;
  if (typeof name !== "string" || typeof body !== "string") {
    throw new Error("Template name and body are required");
  }
  if (category !== "utility" && category !== "authentication") {
    throw new Error("Templates are utility or authentication");
  }
  const buttons = readButtons(record.buttons);
  return buttons === undefined
    ? { name, category, body }
    : { name, category, body, buttons };
}

function readButtons(
  value: unknown,
): readonly { type: string; text: string }[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new Error("Template buttons must be a list");
  }
  return value.map((button) => {
    if (typeof button !== "object" || button === null) {
      throw new Error("Template button must be an object");
    }
    const record = button as Record<string, unknown>;
    if (typeof record.type !== "string" || typeof record.text !== "string") {
      throw new Error("Template button type and text are required");
    }
    return { type: record.type, text: record.text };
  });
}
