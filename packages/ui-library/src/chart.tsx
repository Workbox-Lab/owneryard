import { defineComponent } from "@openuidev/react-lang";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { z } from "zod";

import { formatCents } from "./money.js";

const SERIES_COLOURS = ["#1f4b3a", "#c4552a", "#8a6a2f", "#3d5a80"] as const;

const series = z.object({
  name: z.string(),
  values_cents: z.array(z.number()),
});

export const Chart = defineComponent({
  name: "Chart",
  description:
    "A bar, line, area, or pie chart. Series values are integer cents. The component formats them.",
  props: z.object({
    type: z.enum(["bar", "line", "area", "pie"]),
    labels: z.array(z.string()),
    series: z.array(series),
    title: z.string().optional(),
  }),
  component: ({ props }) => (
    <figure className="oy-chart" aria-label={props.title ?? "Chart"}>
      {props.title !== undefined ? (
        <figcaption>{props.title}</figcaption>
      ) : null}
      <ChartBody
        type={props.type}
        labels={props.labels}
        series={props.series}
      />
    </figure>
  ),
});

type ChartType = "bar" | "line" | "area" | "pie";
type Series = { name: string; values_cents: readonly number[] };

function ChartBody({
  type,
  labels,
  series: seriesList,
}: {
  type: ChartType;
  labels: readonly string[];
  series: readonly Series[];
}) {
  if (seriesList.length === 0 || labels.length === 0) {
    return <p className="oy-muted">No chart data.</p>;
  }
  switch (type) {
    case "bar":
      return <Bars labels={labels} series={seriesList} />;
    case "line":
      return <Lines labels={labels} series={seriesList} />;
    case "area":
      return <Areas labels={labels} series={seriesList} />;
    case "pie":
      return <Slices labels={labels} series={seriesList} />;
    default: {
      const unexpected: never = type;
      return <p className="oy-muted">{String(unexpected)}</p>;
    }
  }
}

function Bars({
  labels,
  series: seriesList,
}: {
  labels: readonly string[];
  series: readonly Series[];
}) {
  return (
    <BarChart width={640} height={280} data={chartRows(labels, seriesList)}>
      {axes()}
      {seriesList.map((item, index) => (
        <Bar
          key={item.name}
          dataKey={item.name}
          fill={colour(index)}
          isAnimationActive={false}
        />
      ))}
    </BarChart>
  );
}

function Lines({
  labels,
  series: seriesList,
}: {
  labels: readonly string[];
  series: readonly Series[];
}) {
  return (
    <LineChart width={640} height={280} data={chartRows(labels, seriesList)}>
      {axes()}
      {seriesList.map((item, index) => (
        <Line
          key={item.name}
          dataKey={item.name}
          stroke={colour(index)}
          dot={false}
          isAnimationActive={false}
        />
      ))}
    </LineChart>
  );
}

function Areas({
  labels,
  series: seriesList,
}: {
  labels: readonly string[];
  series: readonly Series[];
}) {
  return (
    <AreaChart width={640} height={280} data={chartRows(labels, seriesList)}>
      {axes()}
      {seriesList.map((item, index) => (
        <Area
          key={item.name}
          dataKey={item.name}
          stroke={colour(index)}
          fill={colour(index)}
          isAnimationActive={false}
        />
      ))}
    </AreaChart>
  );
}

function Slices({
  labels,
  series: seriesList,
}: {
  labels: readonly string[];
  series: readonly Series[];
}) {
  const first = seriesList[0];
  const data = labels.map((label, index) => ({
    name: label,
    value: first?.values_cents[index] ?? 0,
  }));
  return (
    <PieChart width={640} height={280}>
      <Pie
        data={data}
        dataKey="value"
        nameKey="name"
        outerRadius={100}
        isAnimationActive={false}
      >
        {data.map((entry, index) => (
          <Cell key={entry.name} fill={colour(index)} />
        ))}
      </Pie>
      <Tooltip formatter={formatTick} />
      <Legend />
    </PieChart>
  );
}

function axes() {
  return (
    <>
      <CartesianGrid stroke="#e4ddd0" />
      <XAxis dataKey="label" />
      <YAxis width={96} tickFormatter={formatTick} />
      <Tooltip formatter={formatTick} />
      <Legend />
    </>
  );
}

function chartRows(labels: readonly string[], seriesList: readonly Series[]) {
  return labels.map((label, index) => {
    const row: Record<string, string | number> = { label };
    for (const item of seriesList) {
      row[item.name] = item.values_cents[index] ?? 0;
    }
    return row;
  });
}

function colour(index: number): string {
  return SERIES_COLOURS[index % SERIES_COLOURS.length] ?? "#1f4b3a";
}

function formatTick(value: unknown): string {
  const cents = typeof value === "number" ? value : Number(value);
  return formatCents(cents);
}
