import {
  confirmAgentOrderQuantityIncrease,
  optionalDatasetNumber,
} from "./agent-order-quantity-increase-confirm";
import { initOrderProductQuantityForms } from "./order-product-quantity-form";

function resetOrderProductAddForm(
  container: HTMLElement,
  form: HTMLFormElement,
  trigger?: HTMLButtonElement | null,
) {
  const isInlineAdd = container.hasAttribute("data-order-product-add-inline");

  form.reset();
  form.hidden = true;

  if (!isInlineAdd) {
    const emptyState = container.querySelector<HTMLElement>("[data-order-product-empty]");
    if (emptyState) {
      emptyState.hidden = false;
    }
  }

  const panel = container.closest<HTMLElement>("[data-order-products-panel]");
  const resolvedTrigger =
    trigger ??
    container.querySelector<HTMLButtonElement>("[data-order-product-add-trigger]") ??
    panel?.querySelector<HTMLButtonElement>("[data-order-product-add-trigger]") ??
    null;

  if (resolvedTrigger) {
    resolvedTrigger.hidden = false;
  }

  syncOrderProductAddUnitLabel(form);
}

function syncOrderProductAddUnitLabel(form: HTMLFormElement) {
  const select = form.querySelector<HTMLSelectElement>("[data-order-product-add-select]");
  const unitLabel = form.querySelector<HTMLElement>("[data-order-product-add-unit]");

  if (!select || !unitLabel) {
    return;
  }

  const selectedOption = select.selectedOptions[0];
  const nextUnitLabel = selectedOption?.dataset.unitLabel ?? "unit";
  unitLabel.textContent = nextUnitLabel;
}

/** Customer orders under an agent order: adding a product the agent order carries may grow it. */
function confirmAddedProductAgentIncrease(form: HTMLFormElement) {
  if (!form.dataset.agentOrderCode) return true;

  const option = form.querySelector<HTMLSelectElement>("[data-order-product-add-select]")?.selectedOptions[0];
  const totalQuantity = optionalDatasetNumber(option?.dataset.agentOrderTotal);
  const quantity = Number(form.querySelector<HTMLInputElement>("[data-order-product-add-quantity]")?.value);

  if (!option || totalQuantity === null || !Number.isFinite(quantity) || quantity <= 0) return true;

  return confirmAgentOrderQuantityIncrease(form, {
    productName: option.dataset.productName?.trim() || "This product",
    unitLabel: option.dataset.unitLabel?.trim() || "unit",
    totalQuantity,
    distributedQuantity: optionalDatasetNumber(option.dataset.agentOrderDistributed) ?? 0,
    requestedQuantity: quantity,
  });
}

function initOrderProductAddRow(container: HTMLElement) {
  const form = container.querySelector<HTMLFormElement>("[data-order-product-add-form]");
  const panel = container.closest<HTMLElement>("[data-order-products-panel]");
  const trigger =
    container.querySelector<HTMLButtonElement>("[data-order-product-add-trigger]") ??
    panel?.querySelector<HTMLButtonElement>("[data-order-product-add-trigger]") ??
    null;

  if (!form || !trigger) {
    return;
  }

  if (form.dataset.orderProductAddInitialized !== "true") {
    form.dataset.orderProductAddInitialized = "true";

    const select = form.querySelector<HTMLSelectElement>("[data-order-product-add-select]");
    select?.addEventListener("change", () => {
      syncOrderProductAddUnitLabel(form);
    });

    trigger.addEventListener("click", () => {
      form.hidden = false;
      trigger.hidden = true;

      if (!container.hasAttribute("data-order-product-add-inline")) {
        const emptyState = container.querySelector<HTMLElement>("[data-order-product-empty]");
        if (emptyState) {
          emptyState.hidden = true;
        }
      }

      select?.focus();
    });

    let confirmationPending = false;
    let confirmedSubmission = false;
    let formRevision = 0;

    form.addEventListener("submit", (event) => {
      if (confirmedSubmission) {
        confirmedSubmission = false;
        return;
      }
      if (confirmationPending) {
        event.preventDefault();
        return;
      }

      const confirmation = confirmAddedProductAgentIncrease(form);
      if (confirmation === true) return;

      event.preventDefault();
      confirmationPending = true;
      const quantity = form.querySelector<HTMLInputElement>("[data-order-product-add-quantity]");
      const productId = select?.value;
      const quantityValue = quantity?.value;
      const submittedRevision = formRevision;
      const submitter = event.submitter;
      const flag = form.querySelector<HTMLInputElement>("[data-confirm-quantity-increase]");

      void confirmation.then((confirmed) => {
        if (!confirmed || !form.isConnected || formRevision !== submittedRevision || select?.value !== productId || quantity?.value !== quantityValue) {
          if (flag) flag.value = "";
          return;
        }
        confirmedSubmission = true;
        if (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) {
          form.requestSubmit(submitter);
        } else {
          form.requestSubmit();
        }
        if (confirmedSubmission && flag) flag.value = "";
        confirmedSubmission = false;
      }).catch((error: unknown) => {
        confirmedSubmission = false;
        if (flag) flag.value = "";
        console.error("Unable to confirm agent order quantity increase", error);
      }).finally(() => {
        confirmationPending = false;
      });
    });

    form.querySelector<HTMLButtonElement>("[data-order-product-add-cancel]")?.addEventListener(
      "click",
      () => {
        formRevision += 1;
        resetOrderProductAddForm(container, form, trigger);
      },
    );
  }

  syncOrderProductAddUnitLabel(form);
}

export function initOrderProductsList(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("[data-order-products-list]").forEach((container) => {
    initOrderProductAddRow(container);
    initOrderProductQuantityForms(container);
  });
}
