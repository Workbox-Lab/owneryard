import { App } from "@modelcontextprotocol/ext-apps";
import { createRoot } from "react-dom/client";

import "../styles.css";
import { cardFormatMoney, ProposalCardView } from "./card-view.js";
import { proposalFromToolResult } from "./proposal-from-result.js";

const app = new App({ name: "proposal-card", version: "0.0.0" }, {});
const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Missing root");
}
const root = createRoot(rootElement);

app.ontoolresult = (result) => {
  const proposal = proposalFromToolResult(result);
  if (proposal === undefined) {
    return;
  }
  root.render(
    <ProposalCardView
      proposal={proposal}
      formatMoney={cardFormatMoney}
      onApprove={async (request) => {
        await app.callServerTool({
          name: "approve_proposal",
          arguments: {
            proposal_id: request.proposal_id,
            preview_hash: request.preview_hash,
          },
        });
      }}
    />,
  );
};

void app.connect();
