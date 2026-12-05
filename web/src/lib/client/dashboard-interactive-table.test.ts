import { beforeEach, describe, expect, it } from "vitest";

import { initInteractiveTables } from "./dashboard-interactive-table";

function renderOrderCards() {
  document.body.innerHTML = `
    <div data-interactive-table>
      <div role="search">
        <input type="search" data-search-input aria-label="Search orders" />
      </div>
      <div data-interactive-cards>
        <article data-interactive-row data-status="pending_customers">
          <h3>0 customers</h3><span>Pending customers</span>
        </article>
        <article data-interactive-row data-status="processing">
          <h3>QA Test Customer</h3><span>Processing</span>
        </article>
      </div>
      <footer>
        <button type="button" data-pagination-prev></button>
        <input type="text" data-pagination-page-input value="1" />
        <span data-total-pages>1</span>
        <button type="button" data-pagination-next></button>
      </footer>
    </div>
  `;
}

function getSearchInput() {
  return document.querySelector<HTMLInputElement>("[data-search-input]")!;
}

function typeSearch(value: string) {
  const input = getSearchInput();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function visibleRowTitles() {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-interactive-row]"))
    .filter((row) => row.style.display !== "none")
    .map((row) => row.querySelector("h3")?.textContent);
}

describe("initInteractiveTables", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("hides every row when the search matches nothing", () => {
    renderOrderCards();
    initInteractiveTables();

    typeSearch("zzzz");

    expect(visibleRowTitles()).toEqual([]);
  });

  it("shows only the rows whose text matches a partial search", () => {
    renderOrderCards();
    initInteractiveTables();

    typeSearch("qa tes");

    expect(visibleRowTitles()).toEqual(["QA Test Customer"]);
  });

  it("filters rows that were added to the list after initialisation", () => {
    renderOrderCards();
    initInteractiveTables();
    document.querySelector("[data-interactive-cards]")!.insertAdjacentHTML(
      "beforeend",
      `<article data-interactive-row data-status="pending"><h3>Late Order</h3></article>`,
    );

    typeSearch("zzzz");

    expect(visibleRowTitles()).toEqual([]);
  });

  it("filters on Enter without letting the key submit anything", () => {
    renderOrderCards();
    initInteractiveTables();
    const input = getSearchInput();
    input.value = "zzzz";

    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(enter);

    expect(enter.defaultPrevented).toBe(true);
    expect(visibleRowTitles()).toEqual([]);
  });
});
