import {
  confirmAgentOrderQuantityIncrease,
  optionalDatasetNumber,
} from "./agent-order-quantity-increase-confirm";
import { clearInlineFieldError, showInlineFieldError } from "./inline-field-error";

const initializedFlag = "orderProductQuantityValidationInitialized";
const paymentCoverageMessage =
  "Order product quantities cannot be reduced below the recorded payment total.";
const positiveQuantityMessage = "Quantity must be greater than zero.";
const requiredQuantityMessage = "Quantity is required.";

export function initOrderProductQuantityForms(root: ParentNode = document) {
  root
    .querySelectorAll<HTMLFormElement>("[data-order-product-quantity-form]")
    .forEach((form) => {
      if (form.dataset[initializedFlag] === "true") return;

      const input = form.querySelector<HTMLInputElement>(
        "[data-order-product-quantity-input], input[name='quantity']",
      );
      const submitButton = form.querySelector<HTMLButtonElement>(
        "[data-order-product-quantity-save], button[type='submit']",
      );

      if (!input || !submitButton) return;

      form.dataset[initializedFlag] = "true";
      initQuantityForm(form, input, submitButton);
    });
}

function initQuantityForm(
  form: HTMLFormElement,
  input: HTMLInputElement,
  submitButton: HTMLButtonElement,
) {
  const originalQuantity = numberFromDataset(
    form.dataset.orderQuantityOriginal ?? input.dataset.initialQuantity,
    Number(input.value),
  );
  const lineTotal =
    form
      .closest(".agent-order-products-modal__item")
      ?.querySelector<HTMLElement>("[data-order-product-line-total]") ??
    form.querySelector<HTMLElement>("[data-order-product-line-total]");
  // Save is rendered disabled as the "unchanged" default; only a disabled input means read-only.
  const isReadonly = input.disabled;
  let confirmationPending = false;
  let confirmedQuantity: string | null = null;

  function quantityError() {
    const quantityText = input.value.trim();

    if (!quantityText) {
      return requiredQuantityMessage;
    }

    const quantity = Number(quantityText);

    if (!Number.isFinite(quantity)) {
      return null;
    }

    if (quantity <= 0) {
      return positiveQuantityMessage;
    }

    if (!projectedReceivableCoversRecordedPayments(form, quantity)) {
      return paymentCoverageMessage;
    }

    return null;
  }

  function refreshValidity() {
    const error = quantityError();
    input.setCustomValidity(error ?? "");

    if (error) {
      showInlineFieldError(input, error, form);
    } else {
      clearInlineFieldError(input);
    }

    const quantity = Number(input.value);
    const isChanged = !sameQuantity(quantity, originalQuantity);

    submitButton.disabled = isReadonly || !isChanged || error !== null;
    syncLineTotal(lineTotal, error === null ? quantity : Number.NaN);

    return error;
  }

  input.addEventListener("input", refreshValidity);
  input.addEventListener("change", refreshValidity);
  form.noValidate = true;
  form.addEventListener("submit", (event) => {
    if (refreshValidity()) {
      event.preventDefault();
      input.focus();
      return;
    }

    // Agent order products keep their distributed minimum through the input's min attribute,
    // reported natively (no inline explanation).
    if (input.validity.rangeUnderflow) {
      event.preventDefault();
      input.reportValidity();
      return;
    }

    if (confirmedQuantity === input.value) {
      confirmedQuantity = null;
      return;
    }
    confirmedQuantity = null;
    if (confirmationPending) {
      event.preventDefault();
      return;
    }
    const result = confirmCustomerOrderAgentIncrease(form, Number(input.value));
    if (result === true) return;
    event.preventDefault();
    confirmationPending = true;
    const submittedQuantity = input.value;
    const submitter = event.submitter;
    void result.then((confirmed) => {
      confirmationPending = false;
      if (!confirmed || input.value !== submittedQuantity || !form.isConnected) {
        const flag = form.querySelector<HTMLInputElement>("[data-confirm-quantity-increase]");
        if (flag) flag.value = "";
        return;
      }
      confirmedQuantity = submittedQuantity;
      if (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) {
        form.requestSubmit(submitter);
      } else {
        form.requestSubmit();
      }
      if (confirmedQuantity !== null) {
        confirmedQuantity = null;
        const flag = form.querySelector<HTMLInputElement>("[data-confirm-quantity-increase]");
        if (flag) flag.value = "";
      }
    }).catch((error: unknown) => {
      confirmationPending = false;
      confirmedQuantity = null;
      const flag = form.querySelector<HTMLInputElement>("[data-confirm-quantity-increase]");
      if (flag) flag.value = "";
      console.error("Unable to confirm agent order quantity increase", error);
    });
  });

  refreshValidity();
}

function confirmCustomerOrderAgentIncrease(form: HTMLFormElement, quantity: number) {
  const totalQuantity = optionalDatasetNumber(form.dataset.agentOrderTotal);

  if (totalQuantity === null) return true;

  return confirmAgentOrderQuantityIncrease(form, {
    productName: form.dataset.agentOrderProductName?.trim() || "This product",
    unitLabel: form.dataset.agentOrderUnitLabel?.trim() || "unit",
    totalQuantity,
    distributedQuantity: optionalDatasetNumber(form.dataset.agentOrderDistributed) ?? 0,
    requestedQuantity: quantity,
  });
}

function syncLineTotal(lineTotal: HTMLElement | null, quantity: number) {
  if (!lineTotal) return;

  const unitPrice = Number(lineTotal.dataset.unitPrice);

  if (!Number.isFinite(unitPrice)) return;

  lineTotal.textContent =
    Number.isFinite(quantity) && quantity > 0 ? formatCurrency(quantity * unitPrice) : "—";
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function projectedReceivableCoversRecordedPayments(form: HTMLFormElement, quantity: number) {
  const paidTotal = numberFromDataset(form.dataset.orderQuantityPaidTotal, 0);

  if (paidTotal <= 0) {
    return true;
  }

  const subtotalWithoutItem = numberFromDataset(form.dataset.orderQuantitySubtotalWithoutItem, 0);
  const commissionWithoutItem = numberFromDataset(form.dataset.orderQuantityCommissionWithoutItem, 0);
  const unitPrice = numberFromDataset(form.dataset.orderQuantityUnitPrice, 0);
  const targetCommission = targetCommissionForQuantity(form, quantity);
  const projectedSubtotal = subtotalWithoutItem + quantity * unitPrice;
  const projectedCommissionTotal = commissionWithoutItem + targetCommission;
  const shouldDeductCommission =
    form.dataset.orderQuantityCommissionTrigger === "true" || projectedCommissionTotal > 0;
  const projectedReceivable = roundCurrency(
    projectedSubtotal - (shouldDeductCommission ? projectedCommissionTotal : 0),
  );

  return projectedReceivable + 0.005 >= paidTotal;
}

function targetCommissionForQuantity(form: HTMLFormElement, quantity: number) {
  const fixedCommission = numberFromDataset(form.dataset.orderQuantityAgentCommissionAmount, 0);

  if (fixedCommission > 0) {
    return Math.max(roundCurrency(fixedCommission), 0);
  }

  const commissionValue = numberFromDataset(form.dataset.orderQuantityAgentCommissionValue, 0);
  const commissionType = form.dataset.orderQuantityAgentCommissionType;
  const unitPrice = numberFromDataset(form.dataset.orderQuantityUnitPrice, 0);

  if (commissionType === "percentage") {
    return roundCurrency(quantity * unitPrice * commissionValue / 100);
  }

  if (commissionType === "value") {
    return roundCurrency(quantity * commissionValue);
  }

  return 0;
}

function numberFromDataset(value: string | undefined, fallback: number) {
  const numberValue = Number(value);

  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function sameQuantity(left: number, right: number) {
  return Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) < 0.000001;
}

function roundCurrency(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
