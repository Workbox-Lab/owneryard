import type { ActionPlan } from "@openuidev/react-lang";

/** A one-step plan. `onAction` receives `{ type: name, params }`. */
export function actionPlan(
  name: string,
  params: Record<string, unknown>,
): ActionPlan {
  return {
    steps: [
      {
        type: "custom_action",
        name,
        params,
      },
    ],
  };
}
