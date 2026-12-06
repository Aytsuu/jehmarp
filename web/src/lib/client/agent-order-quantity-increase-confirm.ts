import {
  computeAgentOrderQuantityIncrease,
  formatAgentOrderQuantityIncreaseConfirmation,
} from "@/lib/agent-order-distribution";
import { confirmDashboardAction } from "./dashboard-alert-dialog";

/**
 * Asks before a customer order quantity grows its agent order past the current total.
 * The form carries data-agent-order-code / data-agent-order-increase-mode and a hidden
 * [data-confirm-quantity-increase] input the server requires before increasing the agent order.
 * Returns a promise when confirmation is needed, or true when it is not.
 */
export function confirmAgentOrderQuantityIncrease(
  form: HTMLFormElement,
  input: {
    productName: string;
    unitLabel: string;
    totalQuantity: number;
    distributedQuantity: number;
    requestedQuantity: number;
  },
) {
  const flag = form.querySelector<HTMLInputElement>("[data-confirm-quantity-increase]");
  if (flag) flag.value = "";

  const { increase, nextTotal } = computeAgentOrderQuantityIncrease(input);
  if (increase <= 0) return true;

  return confirmDashboardAction({
    title: "Increase agent order quantity?",
    confirmLabel: "Increase and continue",
    message: formatAgentOrderQuantityIncreaseConfirmation({
    orderCode: form.dataset.agentOrderCode?.trim() || "the agent order",
    increases: [{
      productName: input.productName,
      unitLabel: input.unitLabel,
      increase,
      fromQuantity: input.totalQuantity,
      toQuantity: nextTotal,
    }],
    awaitsApproval: form.dataset.agentOrderIncreaseMode === "approval",
    }),
  }).then((confirmed) => {
    if (confirmed && flag) flag.value = "true";
    return confirmed;
  });
}

export function optionalDatasetNumber(value: string | undefined) {
  if (value === undefined || value.trim() === "") return null;

  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}
