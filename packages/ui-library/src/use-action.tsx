import { useTriggerAction } from "@openuidev/react-lang";

import { actionPlan } from "./action-plan.js";

export function useAction(): (
  name: string,
  params: Record<string, unknown>,
  message: string,
) => void {
  const trigger = useTriggerAction();
  return (name, params, message) => {
    void trigger(message, undefined, actionPlan(name, params));
  };
}
