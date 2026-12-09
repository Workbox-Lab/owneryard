import { useRenderNode } from "@openuidev/react-lang";

export function Nodes({ nodes }: { nodes: readonly unknown[] }) {
  const renderNode = useRenderNode();
  return (
    <div className="oy-stack">
      {nodes.map((node, index) => (
        <div key={index}>{renderNode(node)}</div>
      ))}
    </div>
  );
}
