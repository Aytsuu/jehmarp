import { beforeEach, describe, expect, it, vi } from "vitest";
import * as dialogs from "./dashboard-alert-dialog";

import { initOrderProductQuantityForms } from "./order-product-quantity-form";

function renderQuantityForm() {
  document.body.innerHTML = `
    <form
      data-order-product-quantity-form
      data-order-quantity-original="3"
      data-order-quantity-paid-total="600"
      data-order-quantity-subtotal-without-item="0"
      data-order-quantity-commission-without-item="0"
      data-order-quantity-unit-price="300"
      data-order-quantity-agent-commission-amount="0"
      data-order-quantity-agent-commission-type="value"
      data-order-quantity-agent-commission-value="0"
    >
      <input name="quantity" type="number" min="0.001" step="0.001" value="3" required />
      <button type="submit">Save</button>
    </form>
  `;
}

function renderAgentOrderProductForm() {
  document.body.innerHTML = `
    <ul>
      <li class="agent-order-products-modal__item">
        <strong data-order-product-line-total data-unit-price="300">₱3,000.00</strong>
        <form method="post" data-order-product-quantity-form>
          <input
            name="quantity"
            type="number"
            min="10"
            step="0.001"
            value="10"
            required
            data-order-product-quantity-input
            data-initial-quantity="10"
          />
          <button type="submit" data-order-product-quantity-save disabled>Save</button>
        </form>
      </li>
    </ul>
  `;
}

function renderChildOrderProductForm(mode: "immediate" | "approval" = "immediate") {
  document.body.innerHTML = `
    <form
      method="post"
      data-order-product-quantity-form
      data-order-quantity-original="6"
      data-order-quantity-paid-total="0"
      data-order-quantity-unit-price="300"
      data-agent-order-code="Order-7FB1C7"
      data-agent-order-increase-mode="${mode}"
      data-agent-order-total="6"
      data-agent-order-distributed="0"
      data-agent-order-product-name="Chicken Breast"
      data-agent-order-unit-label="kg"
    >
      <input name="quantity" type="number" min="0.001" step="0.001" value="6" required />
      <input type="hidden" name="confirmQuantityIncrease" value="" data-confirm-quantity-increase />
      <button type="submit">Save</button>
    </form>
  `;
}

function confirmFlag() {
  return document.querySelector<HTMLInputElement>("[data-confirm-quantity-increase]")!.value;
}

const commissionNotice =
  "The agent order commission will be recalculated for the new quantity, replacing any manual commission.";

function getLineTotal() {
  return document.querySelector<HTMLElement>("[data-order-product-line-total]")!;
}

function getForm() {
  return document.querySelector<HTMLFormElement>("[data-order-product-quantity-form]")!;
}

function getQuantityInput() {
  return document.querySelector<HTMLInputElement>('input[name="quantity"]')!;
}

function getSaveButton() {
  return document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
}

function dispatchQuantityInput(value: string) {
  const input = getQuantityInput();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return input;
}

function inlineError() {
  return getForm().querySelector<HTMLElement>("small.field-row__error[role='alert']");
}

function submitForm() {
  const form = getForm();
  const event = new SubmitEvent("submit", { cancelable: true });
  const reportValidity = vi.spyOn(getQuantityInput(), "reportValidity").mockReturnValue(false);

  form.dispatchEvent(event);

  return { event, reportValidity };
}

describe("initOrderProductQuantityForms", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("disables save while the quantity is unchanged", () => {
    renderQuantityForm();

    initOrderProductQuantityForms();

    expect(getSaveButton().disabled).toBe(true);
  });

  it("enables save when the quantity changes and disables it again when reverted", () => {
    renderQuantityForm();

    initOrderProductQuantityForms();
    dispatchQuantityInput("4");

    expect(getSaveButton().disabled).toBe(false);

    dispatchQuantityInput("3");

    expect(getSaveButton().disabled).toBe(true);
  });

  it("enables save for a changed quantity even though the server renders Save disabled", () => {
    renderQuantityForm();
    getSaveButton().setAttribute("disabled", "");

    initOrderProductQuantityForms();
    dispatchQuantityInput("4");

    expect(getSaveButton().disabled).toBe(false);
  });

  it("explains a blank quantity inline and keeps Save disabled", () => {
    renderQuantityForm();

    initOrderProductQuantityForms();
    const input = dispatchQuantityInput("");

    expect(inlineError()?.textContent).toBe("Quantity is required.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(getSaveButton().disabled).toBe(true);
  });

  it.each(["0", "-1"])("explains a quantity of %s inline instead of a native popup", (quantity) => {
    renderQuantityForm();

    initOrderProductQuantityForms();
    const input = dispatchQuantityInput(quantity);
    const { event, reportValidity } = submitForm();

    expect(inlineError()?.textContent).toBe("Quantity must be greater than zero.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(getSaveButton().disabled).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(reportValidity).not.toHaveBeenCalled();
  });

  it("blocks reductions that would make receivable lower than recorded payments", () => {
    renderQuantityForm();

    initOrderProductQuantityForms();
    const input = dispatchQuantityInput("1.5");
    const { event, reportValidity } = submitForm();

    expect(input.validationMessage).toBe(
      "Order product quantities cannot be reduced below the recorded payment total.",
    );
    expect(inlineError()?.textContent).toBe(
      "Order product quantities cannot be reduced below the recorded payment total.",
    );
    expect(event.defaultPrevented).toBe(true);
    expect(reportValidity).not.toHaveBeenCalled();
  });

  it("allows changed quantities when projected receivable still covers payments", () => {
    renderQuantityForm();

    initOrderProductQuantityForms();
    const input = dispatchQuantityInput("2");
    const { event, reportValidity } = submitForm();

    expect(input.validationMessage).toBe("");
    expect(event.defaultPrevented).toBe(false);
    expect(reportValidity).not.toHaveBeenCalled();
  });

  it("deducts projected commission before checking payment coverage", () => {
    renderQuantityForm();
    const form = getForm();
    form.dataset.orderQuantityPaidTotal = "840";
    form.dataset.orderQuantityAgentCommissionType = "value";
    form.dataset.orderQuantityAgentCommissionValue = "20";
    form.dataset.orderQuantityCommissionTrigger = "true";

    initOrderProductQuantityForms();
    const input = dispatchQuantityInput("2.8");
    const { event } = submitForm();

    expect(input.validationMessage).toBe(
      "Order product quantities cannot be reduced below the recorded payment total.",
    );
    expect(event.defaultPrevented).toBe(true);
  });

  it("keeps the agent order distributed minimum without explanatory text", () => {
    renderAgentOrderProductForm();

    initOrderProductQuantityForms();
    dispatchQuantityInput("9");
    const { event, reportValidity } = submitForm();

    expect(inlineError()).toBeNull();
    expect(document.body.textContent).not.toContain("already distributed");
    expect(reportValidity).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("updates the line total from the typed quantity and enables Save", () => {
    renderAgentOrderProductForm();

    initOrderProductQuantityForms();
    dispatchQuantityInput("12.5");

    expect(getLineTotal().textContent).toBe("₱3,750.00");
    expect(inlineError()).toBeNull();
    expect(getSaveButton().disabled).toBe(false);
  });

  it("shows a dash instead of a stale line total while the quantity is invalid", () => {
    renderAgentOrderProductForm();

    initOrderProductQuantityForms();
    dispatchQuantityInput("0");

    expect(getLineTotal().textContent).toBe("—");
  });

  it("accepts fractional quantities when nothing is distributed yet", () => {
    renderAgentOrderProductForm();
    const input = getQuantityInput();
    input.min = "0.001";

    initOrderProductQuantityForms();
    dispatchQuantityInput("0.5");

    expect(inlineError()).toBeNull();
    expect(getLineTotal().textContent).toBe("₱150.00");
    expect(getSaveButton().disabled).toBe(false);
  });

  it("confirms the agent order increase when a customer order quantity outgrows it", async () => {
    renderChildOrderProductForm();
    const confirm = vi.spyOn(dialogs, "confirmDashboardAction").mockResolvedValue(true);

    initOrderProductQuantityForms();
    dispatchQuantityInput("7");
    const { event } = submitForm();

    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message:
      "Chicken Breast needs 1 kg more than remains on Order-7FB1C7. The agent order will increase from 6 kg to 7 kg."
        + `\n\n${commissionNotice}\n\nIncrease the agent order and continue?`,
    }));
    await vi.waitFor(() => expect(confirmFlag()).toBe("true"));
    expect(event.defaultPrevented).toBe(true);
    confirm.mockRestore();
  });

  it("keeps the customer order quantity unsaved when the agent order increase is declined", () => {
    renderChildOrderProductForm();
    const confirm = vi.spyOn(dialogs, "confirmDashboardAction").mockResolvedValue(false);

    initOrderProductQuantityForms();
    dispatchQuantityInput("7");
    const { event } = submitForm();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirmFlag()).toBe("");
    expect(event.defaultPrevented).toBe(true);
    confirm.mockRestore();
  });

  it("does not reuse a confirmation when the quantity changes while the dialog is open", async () => {
    renderChildOrderProductForm();
    let resolveConfirmation!: (confirmed: boolean) => void;
    const confirm = vi.spyOn(dialogs, "confirmDashboardAction").mockReturnValue(new Promise((resolve) => {
      resolveConfirmation = resolve;
    }));
    initOrderProductQuantityForms();
    const requestSubmit = vi.spyOn(getForm(), "requestSubmit");
    dispatchQuantityInput("7");
    submitForm();
    dispatchQuantityInput("8");
    resolveConfirmation(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(confirmFlag()).toBe("");
    expect(requestSubmit).not.toHaveBeenCalled();
    confirm.mockRestore();
    requestSubmit.mockRestore();
  });

  it("saves customer order quantities that fit the agent order without asking", () => {
    renderChildOrderProductForm();
    const confirm = vi.spyOn(dialogs, "confirmDashboardAction").mockResolvedValue(true);

    initOrderProductQuantityForms();
    dispatchQuantityInput("5");
    const { event } = submitForm();

    expect(confirm).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    confirm.mockRestore();
  });

  it("says a pending customer order increases the agent order once approved", () => {
    renderChildOrderProductForm("approval");
    const confirm = vi.spyOn(dialogs, "confirmDashboardAction").mockResolvedValue(true);

    initOrderProductQuantityForms();
    dispatchQuantityInput("6.5");
    submitForm();

    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining(
      "Chicken Breast needs 0.5 kg more than remains on Order-7FB1C7. The agent order will increase from 6 kg to 6.5 kg once an admin approves this customer order.",
    ) }));
    confirm.mockRestore();
  });
});
