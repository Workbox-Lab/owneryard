import type { ReactNode } from "react";

/** Light markdown: paragraphs, lists, bold, and code. */
export function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n\n/);
  return (
    <div className="oy-text">
      {blocks.map((block, index) => renderBlock(block, index))}
    </div>
  );
}

function renderBlock(block: string, index: number): ReactNode {
  const lines = block.split("\n");
  const list = lines.length > 0 && lines.every((line) => line.startsWith("- "));
  if (list) {
    return (
      <ul key={index}>
        {lines.map((line, lineIndex) => (
          <li key={lineIndex}>{inline(line.slice(2))}</li>
        ))}
      </ul>
    );
  }
  return <p key={index}>{inline(block.replaceAll("\n", " "))}</p>;
}

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    return <span key={index}>{part}</span>;
  });
}
