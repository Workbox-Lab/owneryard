import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";

import { useFormatCents } from "./host.js";
import { Markdown } from "./markdown.js";
import { Nodes } from "./nodes.js";
import { useAction } from "./use-action.js";

const deadline = z.object({
  kind: z.string(),
  due: z.string(),
});

export const Text = defineComponent({
  name: "Text",
  description: "Prose. Do not put pending money amounts in this text.",
  props: z.object({
    markdown: z.string().describe("Light markdown"),
  }),
  component: ({ props }) => <Markdown text={props.markdown} />,
});

export const Callout = defineComponent({
  name: "Callout",
  description: "A short note: info, warn, success, or danger.",
  props: z.object({
    tone: z.enum(["info", "warn", "success", "danger"]),
    text: z.string(),
  }),
  component: ({ props }) => (
    <p
      className={toneClass(props.tone)}
      role={props.tone === "danger" ? "alert" : "note"}
    >
      {props.text}
    </p>
  ),
});

export const Kpi = defineComponent({
  name: "Kpi",
  description:
    "One metric. value_cents is integer cents, or a short non-money value. Do not hand-format it.",
  props: z.object({
    label: z.string(),
    value_cents: z
      .union([z.number().int(), z.string()])
      .optional()
      .describe("Integer cents, or a short non-money value"),
    delta_pct: z
      .number()
      .nullable()
      .optional()
      .describe("Percent change. Null when there is nothing to compare."),
    hint: z.string().nullable().optional(),
  }),
  component: ({ props }) => {
    const format = useFormatCents();
    return (
      <article className="oy-kpi">
        <p className="oy-kicker">{props.label}</p>
        <p className="oy-total">{formatMetric(props.value_cents, format)}</p>
        {props.delta_pct !== undefined && props.delta_pct !== null ? (
          <p className="oy-muted">{formatDelta(props.delta_pct)}</p>
        ) : null}
        {props.hint !== undefined && props.hint !== null ? (
          <p className="oy-muted">{props.hint}</p>
        ) : null}
      </article>
    );
  },
});

export const KpiRow = defineComponent({
  name: "KpiRow",
  description: "A strip of Kpi metrics.",
  props: z.object({
    items: z.array(Kpi.ref).describe("Kpi components"),
  }),
  component: ({ props }) => (
    <div className="oy-kpi-row">
      <Nodes nodes={props.items} />
    </div>
  ),
});

const column = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(["money", "text", "date", "pct"]),
});

const tableCell = z.union([z.string(), z.number(), z.null()]);
const tableRow = z.record(z.string(), tableCell);

export const MoneyTable = defineComponent({
  name: "MoneyTable",
  description:
    "A report table. Money columns are integer cents. The component formats them.",
  props: z.object({
    columns: z.array(column),
    rows: z.array(tableRow),
    total_row: tableRow.optional(),
  }),
  component: ({ props }) => {
    const format = useFormatCents();
    return (
      <table className="oy-table">
        <thead>
          <tr>
            {props.columns.map((item) => (
              <th key={item.key}>{item.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row, index) => (
            <tr key={index}>
              {props.columns.map((item) => (
                <td key={item.key}>
                  {cellText(item.type, row[item.key], format)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {props.total_row !== undefined ? (
          <tfoot>
            <tr>
              {props.columns.map((item) => (
                <td key={item.key}>
                  {cellText(item.type, props.total_row?.[item.key], format)}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    );
  },
});

export const FollowUps = defineComponent({
  name: "FollowUps",
  description: "Suggested next questions. Each one sends @Ask(text).",
  props: z.object({
    suggestions: z.array(z.string()),
  }),
  component: ({ props }) => {
    const fire = useAction();
    return (
      <ul className="oy-follows">
        {props.suggestions.map((suggestion) => (
          <li key={suggestion}>
            <button
              type="button"
              data-action="ask"
              onClick={() => fire("Ask", { text: suggestion }, suggestion)}
            >
              {suggestion}
            </button>
          </li>
        ))}
      </ul>
    );
  },
});

export const FallbackMessage = defineComponent({
  name: "FallbackMessage",
  description: "Shown when the generated screen could not be validated.",
  props: z.object({
    text: z.string(),
  }),
  component: ({ props }) => <p className="oy-fallback">{props.text}</p>,
});

const customerOption = z.object({
  customer_id: z.string(),
  label: z.string(),
  hint: z.string().optional(),
});

export const CustomerPicker = defineComponent({
  name: "CustomerPicker",
  description:
    "Ask the owner to pick a customer. Each option sends @Ask with that customer.",
  props: z.object({
    query: z.string(),
    options: z.array(customerOption),
  }),
  component: ({ props }) => {
    const fire = useAction();
    return (
      <section className="oy-card">
        <h3>Customers matching {props.query}</h3>
        {props.options.length === 0 ? (
          <p className="oy-muted">No customers matched.</p>
        ) : (
          <ul className="oy-follows">
            {props.options.map((option) => (
              <li key={option.customer_id}>
                <button
                  type="button"
                  data-action="ask"
                  onClick={() =>
                    fire(
                      "Ask",
                      {
                        text: `Use customer ${option.customer_id}: ${option.label}`,
                      },
                      option.label,
                    )
                  }
                >
                  {option.label}
                  {option.hint !== undefined ? (
                    <span className="oy-muted"> {option.hint}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  },
});

export const DeadlineList = defineComponent({
  name: "DeadlineList",
  description:
    "Upcoming filings. Pass items, or the object returned by Query(list_deadlines).",
  props: z.object({
    items: z
      .union([z.array(deadline), z.object({ deadlines: z.array(deadline) })])
      .optional(),
  }),
  component: ({ props }) => {
    const items = readDeadlines(props.items);
    if (items.length === 0) {
      return <p className="oy-muted">No deadlines in this window.</p>;
    }
    return (
      <ul className="oy-timeline">
        {items.map((item) => (
          <li key={`${item.kind}-${item.due}`}>
            <span>{item.kind}</span>
            <time dateTime={item.due}>{item.due}</time>
          </li>
        ))}
      </ul>
    );
  },
});

type ColumnType = "money" | "text" | "date" | "pct";
type Tone = "info" | "warn" | "success" | "danger";

function toneClass(tone: Tone): string {
  switch (tone) {
    case "info":
      return "oy-callout oy-callout-info";
    case "warn":
      return "oy-callout oy-callout-warn";
    case "success":
      return "oy-callout oy-callout-success";
    case "danger":
      return "oy-callout oy-callout-danger";
    default: {
      const unexpected: never = tone;
      return unexpected;
    }
  }
}

function formatMetric(
  value: number | string | undefined,
  format: (cents: number) => string,
): string {
  if (value === undefined) {
    return "—";
  }
  if (typeof value === "string") {
    return value;
  }
  return format(value);
}

function formatDelta(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value}%`;
}

function cellText(
  type: ColumnType,
  value: string | number | null | undefined,
  format: (cents: number) => string,
): string {
  if (value === undefined || value === null) {
    return "—";
  }
  switch (type) {
    case "money":
      return typeof value === "number" ? format(value) : value;
    case "pct":
      return typeof value === "number" ? `${value}%` : value;
    case "text":
    case "date":
      return String(value);
    default: {
      const unexpected: never = type;
      return String(unexpected);
    }
  }
}

function readDeadlines(
  items:
    | readonly { kind: string; due: string }[]
    | { deadlines: readonly { kind: string; due: string }[] }
    | undefined,
): readonly { kind: string; due: string }[] {
  if (items === undefined) {
    return [];
  }
  if ("deadlines" in items) {
    return items.deadlines;
  }
  return items;
}
