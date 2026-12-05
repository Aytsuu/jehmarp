import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  initAgentOrderFormValidation,
  validateAgentOrderForm,
} from "./agent-order-form-validation";

function renderAgentOrderForm(options: { quantity?: string; productId?: string } = {}) {
  document.body.innerHTML = `
    <form id="agent-create-order-form" method="post" data-agent-order-form>
      <div data-order-items>
        <details class="ui-accordion order-item-accordion">
          <summary>Select product</summary>
          <div class="order-item-accordion__fields" data-order-item-row>
            <label class="field-row">
              <span>Product</span>
              <select name="productId" required data-order-product-select>
                <option value="">Select product</option>
                <option value="4f65578f-3f1f-4216-9fc2-013ef06661d1">Pork</option>
              </select>
            </label>
            <label class="field-row">
              <span>Quantity</span>
              <input name="quantity" type="number" min="0.001" step="0.001" required />
            </label>
          </div>
        </details>
      </div>
      <label class="field-row">
        <span>Release date</span>
        <input name="releaseDate" type="date" required />
      </label>
      <label class="field-row">
        <span>Release time</span>
        <input name="releaseTime" type="time" required />
      </label>
    </form>
    <button type="submit" form="agent-create-order-form">Submit for review</button>
  `;

  const form = document.querySelector<HTMLFormElement>("#agent-create-order-form")!;
  form.querySelector<HTMLSelectElement>("select[name='productId']")!.value = options.productId ?? "";
  form.querySelector<HTMLInputElement>("input[name='quantity']")!.value = options.quantity ?? "";
  return form;
}

function errorSummary(form: HTMLFormElement) {
  return validateAgentOrderForm(form).map((error) => [error.field.getAttribute("name"), error.message]);
}

describe("validateAgentOrderForm", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("returns an error for each missing required field in form order", () => {
    const form = renderAgentOrderForm();

    expect(errorSummary(form)).toEqual([
      ["productId", "Select a product."],
      ["quantity", "Quantity is required."],
      ["releaseDate", "Release date is required."],
      ["releaseTime", "Release time is required."],
    ]);
  });

  it.each(["-1", "0"])("rejects a quantity of %s with a greater-than-zero message", (quantity) => {
    const form = renderAgentOrderForm({
      productId: "4f65578f-3f1f-4216-9fc2-013ef06661d1",
      quantity,
    });
    form.querySelector<HTMLInputElement>("input[name='releaseDate']")!.value = "2026-12-06";
    form.querySelector<HTMLInputElement>("input[name='releaseTime']")!.value = "09:30";

    expect(errorSummary(form)).toEqual([
      ["quantity", "Quantity must be greater than zero."],
    ]);
  });

  it("blocks submit and shows inline errors, opening and focusing the first invalid field", () => {
    const form = renderAgentOrderForm();
    const productSelect = form.querySelector<HTMLSelectElement>("select[name='productId']")!;
    const scrollIntoView = vi.fn();
    productSelect.scrollIntoView = scrollIntoView;
    initAgentOrderFormValidation(form);

    const submit = new SubmitEvent("submit", { cancelable: true });
    form.dispatchEvent(submit);

    expect(form.noValidate).toBe(true);
    expect(submit.defaultPrevented).toBe(true);
    expect(
      Array.from(form.querySelectorAll("small.field-row__error[role='alert']")).map((node) => node.textContent),
    ).toEqual([
      "Select a product.",
      "Quantity is required.",
      "Release date is required.",
      "Release time is required.",
    ]);
    expect(productSelect).toHaveAttribute("aria-invalid", "true");
    expect(form.querySelector<HTMLDetailsElement>("details.order-item-accordion")!.open).toBe(true);
    expect(document.activeElement).toBe(productSelect);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("clears a field's inline error as soon as the agent edits it", () => {
    const form = renderAgentOrderForm();
    initAgentOrderFormValidation(form);
    form.dispatchEvent(new SubmitEvent("submit", { cancelable: true }));
    const releaseDate = form.querySelector<HTMLInputElement>("input[name='releaseDate']")!;

    releaseDate.value = "2026-12-06";
    releaseDate.dispatchEvent(new Event("input", { bubbles: true }));

    expect(releaseDate).not.toHaveAttribute("aria-invalid");
    expect(releaseDate.closest(".field-row")!.querySelector(".field-row__error")).toBeNull();
    expect(form.querySelectorAll(".field-row__error")).toHaveLength(3);
  });
});
