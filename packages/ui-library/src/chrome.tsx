import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";

import { Chart } from "./chart.js";
import {
  Callout,
  CustomerPicker,
  DeadlineList,
  FallbackMessage,
  FollowUps,
  Kpi,
  KpiRow,
  MoneyTable,
  Text,
} from "./display.js";
import {
  InvoiceEditor,
  InvoicePreview,
  ProposalCard,
  ProposalList,
  ReviewTable,
} from "./proposals.js";
import {
  AuditTimeline,
  Emp201View,
  SlipViewer,
  Vat201View,
} from "./records.js";
import { Nodes } from "./nodes.js";

const leaf = z.union([
  Text.ref,
  Callout.ref,
  Kpi.ref,
  KpiRow.ref,
  MoneyTable.ref,
  Chart.ref,
  ProposalCard.ref,
  ProposalList.ref,
  InvoicePreview.ref,
  InvoiceEditor.ref,
  ReviewTable.ref,
  SlipViewer.ref,
  CustomerPicker.ref,
  Vat201View.ref,
  Emp201View.ref,
  DeadlineList.ref,
  AuditTimeline.ref,
  FollowUps.ref,
  FallbackMessage.ref,
]);

export const Section = defineComponent({
  name: "Section",
  description:
    "A titled group of components. Set collapsible to let the owner fold it.",
  props: z.object({
    title: z.string(),
    children: z.array(leaf).describe("Components in the group"),
    collapsible: z.boolean().optional(),
  }),
  component: ({ props }) => {
    if (props.collapsible === true) {
      return (
        <details className="oy-section" open>
          <summary>{props.title}</summary>
          <Nodes nodes={props.children} />
        </details>
      );
    }
    return (
      <section className="oy-section">
        <h3>{props.title}</h3>
        <Nodes nodes={props.children} />
      </section>
    );
  },
});

export const Screen = defineComponent({
  name: "Screen",
  description: "The root of one focused screen.",
  props: z.object({
    title: z.string().optional().describe("Screen title"),
    children: z
      .array(z.union([leaf, Section.ref]))
      .describe("Components on the screen"),
  }),
  component: ({ props }) => (
    <section className="oy-screen" data-component="Screen">
      {props.title !== undefined ? (
        <h2 className="oy-title">{props.title}</h2>
      ) : null}
      <Nodes nodes={props.children} />
    </section>
  ),
});
