import { beforeEach, describe, expect, it } from "vitest";

import { initOrderPaymentFormToggle } from "./order-payment-form";

function renderPaymentPanel() {
  document.body.innerHTML = `
    <section>
      <button type="button" data-toggle-payment-form>
        Create Payment Record
      </button>
      <form data-payment-form hidden></form>
    </section>
  `;
}

function renderPaymentPanelWithPricing() {
  document.body.innerHTML = `
    <section class="payment-panel">
      <button type="button" data-toggle-payment-form>
        Create Payment Record
      </button>
      <form
        data-payment-form
        hidden
        data-payment-paid-total="50"
        data-payment-order-total="350"
      >
        <select name="customerType" data-payment-customer-type>
          <option value="regular" selected>Regular</option>
          <option value="wholesale">Wholesale</option>
          <option value="reseller">Reseller</option>
        </select>
        <input name="amount" type="number" data-payment-amount />
        <div data-payment-pricing-items>
          <span data-payment-pricing-item data-final-quantity="2" data-default-price="100" data-reseller-price="80"></span>
          <span data-payment-pricing-item data-final-quantity="3" data-default-price="50" data-reseller-price="40"></span>
        </div>
      </form>
    </section>
  `;
}

function getToggleButton() {
  return document.querySelector<HTMLButtonElement>("[data-toggle-payment-form]")!;
}

function getPaymentForm() {
  return document.querySelector<HTMLFormElement>("[data-payment-form]")!;
}

describe("initOrderPaymentFormToggle", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("reveals the payment form when the create payment record button is clicked", () => {
    renderPaymentPanel();

    initOrderPaymentFormToggle();
    getToggleButton().click();

    expect(getPaymentForm().hidden).toBe(false);
  });

  it("does not install duplicate click listeners when initialized repeatedly", () => {
    renderPaymentPanel();

    initOrderPaymentFormToggle();
    initOrderPaymentFormToggle();

    getToggleButton().click();

    expect(getPaymentForm().hidden).toBe(false);
  });

  it("keeps payment amount at zero by default and updates max when customer type changes", () => {
    renderPaymentPanelWithPricing();

    initOrderPaymentFormToggle();

    const form = getPaymentForm();
    const customerType = form.querySelector<HTMLSelectElement>("[data-payment-customer-type]")!;
    const amount = form.querySelector<HTMLInputElement>("[data-payment-amount]")!;

    expect(amount.value).toBe("0.00");
    expect(amount.max).toBe("300.00");

    customerType.value = "reseller";
    customerType.dispatchEvent(new Event("change"));

    expect(amount.value).toBe("0.00");
    expect(amount.max).toBe("230.00");
  });

  it("keeps payment amount at zero and caps it to the commission-adjusted remaining receivable", () => {
    document.body.innerHTML = `
      <section class="payment-panel">
        <button type="button" data-toggle-payment-form>
          Create Payment Record
        </button>
        <form
          data-payment-form
          hidden
          data-payment-paid-total="100"
          data-payment-order-total="900"
          data-payment-commission-total="60"
        >
          <input name="amount" type="number" data-payment-amount />
          <div data-payment-pricing-items>
            <span data-payment-pricing-item data-final-quantity="3" data-default-price="300" data-reseller-price="300"></span>
          </div>
        </form>
      </section>
    `;

    initOrderPaymentFormToggle();

    const amount = document.querySelector<HTMLInputElement>("[data-payment-amount]")!;

    expect(amount.value).toBe("0.00");
    expect(amount.max).toBe("740.00");
  });
});

function renderPaymentPanelWithBalance() {
  document.body.innerHTML = `
    <section class="payment-panel">
      <button type="button" data-toggle-payment-form>
        Create Payment Record
      </button>
      <form
        data-payment-form
        hidden
        data-payment-paid-total="0"
        data-payment-order-total="1000"
      >
        <input name="amount" type="number" data-payment-amount />
        <div aria-live="polite">
          <p data-payment-remaining-balance></p>
          <p data-payment-overpayment hidden></p>
        </div>
        <div data-payment-pricing-items>
          <span data-payment-pricing-item data-final-quantity="10" data-default-price="100" data-reseller-price="80"></span>
        </div>
      </form>
    </section>
  `;
}

function typeAmount(value: string) {
  const amount = document.querySelector<HTMLInputElement>("[data-payment-amount]")!;
  amount.value = value;
  amount.dispatchEvent(new Event("input", { bubbles: true }));
}

function remainingBalanceText() {
  return document.querySelector("[data-payment-remaining-balance]")!.textContent;
}

describe("payment record remaining balance", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("shows the remaining balance after the typed amount", () => {
    renderPaymentPanelWithBalance();
    initOrderPaymentFormToggle();

    typeAmount("500");

    expect(remainingBalanceText()).toBe("Remaining balance: ₱500.00");
  });

  it("shows the full remaining balance before any amount is typed", () => {
    renderPaymentPanelWithBalance();
    initOrderPaymentFormToggle();

    expect(remainingBalanceText()).toBe("Remaining balance: ₱1,000.00");
  });

  it("shows zero remaining and an overpayment note when the amount exceeds the balance", () => {
    renderPaymentPanelWithBalance();
    initOrderPaymentFormToggle();

    typeAmount("1200");

    const overpayment = document.querySelector<HTMLElement>("[data-payment-overpayment]")!;
    expect(remainingBalanceText()).toBe("Remaining balance: ₱0.00");
    expect(overpayment.hidden).toBe(false);
    expect(overpayment.textContent).toBe("Overpayment: ₱200.00");
  });

  it("treats an empty amount as zero and hides the overpayment note again", () => {
    renderPaymentPanelWithBalance();
    initOrderPaymentFormToggle();

    typeAmount("1200");
    typeAmount("");

    const overpayment = document.querySelector<HTMLElement>("[data-payment-overpayment]")!;
    expect(remainingBalanceText()).toBe("Remaining balance: ₱1,000.00");
    expect(overpayment.hidden).toBe(true);
  });

  it("updates on change events too", () => {
    renderPaymentPanelWithBalance();
    initOrderPaymentFormToggle();

    const amount = document.querySelector<HTMLInputElement>("[data-payment-amount]")!;
    amount.value = "250.50";
    amount.dispatchEvent(new Event("change", { bubbles: true }));

    expect(remainingBalanceText()).toBe("Remaining balance: ₱749.50");
  });

  it("recomputes the remaining balance when the customer type changes the order total", () => {
    renderPaymentPanelWithBalance();
    const form = getPaymentForm();
    form.insertAdjacentHTML(
      "afterbegin",
      `<select name="customerType" data-payment-customer-type>
        <option value="regular" selected>Regular</option>
        <option value="reseller">Reseller</option>
      </select>`,
    );
    initOrderPaymentFormToggle();

    typeAmount("100");
    const customerType = form.querySelector<HTMLSelectElement>("[data-payment-customer-type]")!;
    customerType.value = "reseller";
    customerType.dispatchEvent(new Event("change", { bubbles: true }));

    expect(remainingBalanceText()).toBe("Remaining balance: ₱700.00");
  });

  it("returns to the full remaining balance when the form is reset", async () => {
    renderPaymentPanelWithBalance();
    const form = getPaymentForm();
    form.querySelector<HTMLInputElement>("[data-payment-amount]")!.setAttribute("value", "0.00");
    initOrderPaymentFormToggle();

    typeAmount("500");
    form.reset();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(remainingBalanceText()).toBe("Remaining balance: ₱1,000.00");
  });

  it("re-syncs the remaining balance when the form is reopened", () => {
    renderPaymentPanelWithBalance();
    initOrderPaymentFormToggle();

    document.querySelector<HTMLInputElement>("[data-payment-amount]")!.value = "400";
    getToggleButton().click();

    expect(remainingBalanceText()).toBe("Remaining balance: ₱600.00");
  });
});
