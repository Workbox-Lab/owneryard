import { createLibrary } from "@openuidev/react-lang";

import { libraryActions } from "./actions.js";
import { Chart } from "./chart.js";
import { Screen, Section } from "./chrome.js";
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

/** OpenUI library. The model only sees these components. */
export const tallyhandLibrary = createLibrary({
  components: [
    Screen,
    Section,
    Text,
    Callout,
    Kpi,
    KpiRow,
    MoneyTable,
    Chart,
    ProposalCard,
    ProposalList,
    InvoicePreview,
    InvoiceEditor,
    ReviewTable,
    SlipViewer,
    CustomerPicker,
    Vat201View,
    Emp201View,
    DeadlineList,
    AuditTimeline,
    FollowUps,
    FallbackMessage,
  ],
  actions: libraryActions,
  root: "Screen",
});
