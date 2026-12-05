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

  it("confirms the agent order increase when an added product outgrows it", () => {
    renderChildOrderAddProductForm();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

    initOrderProductsList();
    const event = submitAddForm("product-1", "3");

    expect(confirm).toHaveBeenCalledWith(
      "Chicken Breast needs 2 kg more than remains on Order-7FB1C7. The agent order will increase from 5 kg to 7 kg."
        + "\n\nThe agent order commission will be recalculated for the new quantity, replacing any manual commission."
        + "\n\nIncrease the agent order and continue?",
    );
    expect(confirmFlag()).toBe("true");
    expect(event.defaultPrevented).toBe(false);
  });

  it("keeps the product unadded when the agent order increase is declined", () => {
    renderChildOrderAddProductForm();
    vi.spyOn(window, "confirm").mockReturnValue(false);

    initOrderProductsList();
    const event = submitAddForm("product-1", "3");

    expect(confirmFlag()).toBe("");
    expect(event.defaultPrevented).toBe(true);
  });

  it("adds products that fit or are not on the agent order without asking", () => {
    renderChildOrderAddProductForm();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

    initOrderProductsList();

    expect(submitAddForm("product-1", "1").defaultPrevented).toBe(false);
    expect(submitAddForm("product-2", "40").defaultPrevented).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });
});
