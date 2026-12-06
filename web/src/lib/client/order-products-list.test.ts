import { afterEach, describe, expect, it, vi } from "vitest";

import { initOrderProductsList } from "./order-products-list";

function renderChildOrderAddProductForm() {
  document.body.innerHTML = `
    <div data-order-products-list data-order-product-add-inline>
      <button type="button" data-order-product-add-trigger>Add Product</button>
      <form
        method="post"
        data-order-product-add-form
        data-agent-order-code="Order-7FB1C7"
        data-agent-order-increase-mode="immediate"
        hidden
      >
        <select name="productId" data-order-product-add-select required>
          <option value="">Select product</option>
          <option
            value="product-1"
            data-unit-label="kg"
            data-product-name="Chicken Breast"
            data-agent-order-total="5"
            data-agent-order-distributed="4"
          >Chicken Breast</option>
          <option value="product-2" data-unit-label="pc" data-product-name="Eggs">Eggs</option>
        </select>
        <input type="number" name="quantity" min="0.001" step="0.001" value="1" required data-order-product-add-quantity />
        <span data-order-product-add-unit></span>
        <input type="hidden" name="confirmQuantityIncrease" value="" data-confirm-quantity-increase />
        <button type="submit">Add</button>
        <button type="button" data-order-product-add-cancel>Cancel</button>
      </form>
    </div>
  `;
}

function submitAddForm(productId: string, quantity: string) {
  const form = document.querySelector<HTMLFormElement>("[data-order-product-add-form]")!;
  form.querySelector<HTMLSelectElement>("select")!.value = productId;
  form.querySelector<HTMLInputElement>("[data-order-product-add-quantity]")!.value = quantity;
  const event = new SubmitEvent("submit", { cancelable: true });
  form.dispatchEvent(event);
  return event;
}

function confirmFlag() {
  return document.querySelector<HTMLInputElement>("[data-confirm-quantity-increase]")!.value;
}

describe("initOrderProductsList add product", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("confirms the agent order increase when an added product outgrows it", async () => {
    renderChildOrderAddProductForm();
    const form = document.querySelector<HTMLFormElement>("form")!;
    const requestSubmit = vi.spyOn(form, "requestSubmit").mockImplementation(() => {
      expect(confirmFlag()).toBe("true");
    });

    initOrderProductsList();
    const event = submitAddForm("product-1", "3");

    expect(document.querySelector(".alert-dialog__description")?.textContent).toBe(
      "Chicken Breast needs 2 kg more than remains on Order-7FB1C7. The agent order will increase from 5 kg to 7 kg."
        + "\n\nThe agent order commission will be recalculated for the new quantity, replacing any manual commission."
        + "\n\nIncrease the agent order and continue?",
    );
    expect(event.defaultPrevented).toBe(true);
    expect(requestSubmit).not.toHaveBeenCalled();
    expect(submitAddForm("product-1", "3").defaultPrevented).toBe(true);
    document.querySelector<HTMLButtonElement>("[data-alert-dialog-confirm]")!.click();
    await vi.waitFor(() => expect(requestSubmit).toHaveBeenCalledOnce());
  });

  it("keeps the product unadded when the agent order increase is declined", async () => {
    renderChildOrderAddProductForm();
    const requestSubmit = vi.spyOn(document.querySelector<HTMLFormElement>("form")!, "requestSubmit");

    initOrderProductsList();
    const event = submitAddForm("product-1", "3");

    document.querySelector<HTMLButtonElement>("[data-alert-dialog-cancel]")!.click();
    await vi.waitFor(() => expect(document.querySelector("[data-alert-dialog]")).toBeNull());
    expect(confirmFlag()).toBe("");
    expect(event.defaultPrevented).toBe(true);
    expect(requestSubmit).not.toHaveBeenCalled();
  });

  it("adds products that fit or are not on the agent order without asking", () => {
    renderChildOrderAddProductForm();

    initOrderProductsList();

    expect(submitAddForm("product-1", "1").defaultPrevented).toBe(false);
    expect(submitAddForm("product-2", "40").defaultPrevented).toBe(false);
    expect(document.querySelector("[data-alert-dialog]")).toBeNull();
  });

  it("does not submit after the add form is cancelled while confirmation is open", async () => {
    renderChildOrderAddProductForm();
    const form = document.querySelector<HTMLFormElement>("form")!;
    const requestSubmit = vi.spyOn(form, "requestSubmit").mockImplementation(() => {});
    initOrderProductsList();
    submitAddForm("product-1", "3");
    form.querySelector<HTMLButtonElement>("[data-order-product-add-cancel]")!.click();
    form.querySelector<HTMLSelectElement>("select")!.value = "product-1";
    form.querySelector<HTMLInputElement>("[data-order-product-add-quantity]")!.value = "3";
    document.querySelector<HTMLButtonElement>("[data-alert-dialog-confirm]")!.click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(confirmFlag()).toBe("");
    expect(requestSubmit).not.toHaveBeenCalled();
  });
});
