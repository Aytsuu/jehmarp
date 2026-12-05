import { formatRecordCount } from "@/lib/admin-dashboard/pagination";

export type InteractiveTableOptions = {
  root?: ParentNode;
  syncBoardColumns?: (board: HTMLElement) => void;
};

export function initInteractiveTables(
  options: InteractiveTableOptions = {},
) {
  const root = options.root ?? document;
  const syncBoardColumns = options.syncBoardColumns ?? (() => {});
  const interactiveTables = root.querySelectorAll<HTMLElement>(
    "[data-interactive-table]",
  );
  interactiveTables.forEach((container) => {
    if (container.dataset.serverPagination === "true") {
      return;
    }

    const tableGeneration = String(
      Number(container.dataset.interactiveTableGeneration || "0") + 1,
    );
    container.dataset.interactiveTableGeneration = tableGeneration;
    const searchInput = container.querySelector<HTMLInputElement>(
      "[data-search-input]",
    );
    const statusSelect = container.querySelector<HTMLSelectElement>(
      "[data-status-select]",
    );
    const limitSelect = container.querySelector<HTMLSelectElement>(
      "[data-limit-select]",
    );
    const prevBtn = container.querySelector<HTMLButtonElement>(
      "[data-pagination-prev]",
    );
    const nextBtn = container.querySelector<HTMLButtonElement>(
      "[data-pagination-next]",
    );
    const pageInput = container.querySelector<HTMLInputElement>(
      "[data-pagination-page-input]",
    );
    const totalPagesEl = container.querySelector<HTMLElement>(
      "[data-total-pages]",
    );
    const totalRecordsEl = container.querySelector<HTMLElement>(
      "[data-total-records]",
    );
    const cardsContainer = container.querySelector<HTMLElement>(
      "[data-interactive-cards]",
    );
    const tbody =
      container.querySelector<HTMLTableSectionElement>("tbody");

    if (!cardsContainer && !tbody) {
      return;
    }

    // Re-query on every update so rows rendered after init are filtered too.
    function queryRows(): HTMLElement[] {
      if (cardsContainer) {
        return Array.from(
          cardsContainer.querySelectorAll<HTMLElement>("[data-interactive-row]"),
        );
      }

      return Array.from(
        tbody!.querySelectorAll<HTMLTableRowElement>("tr"),
      ).filter(
        (row) =>
          !row.classList.contains("empty-row") && row.querySelector("td"),
      );
    }

    let filteredRows = queryRows();
    let currentPage = 1;
    let limit = parseInt(limitSelect?.value || "10", 10);

    function isCurrentGeneration() {
      return container.dataset.interactiveTableGeneration === tableGeneration;
    }

    function updateTable() {
      if (!isCurrentGeneration()) return;

      const query = searchInput?.value.toLowerCase().trim() || "";
      const statusQuery = statusSelect?.value || "";

      // Filter rows
      const allRows = queryRows();
      filteredRows = allRows.filter((row) => {
        // Text Search filter (check text content of the row)
        const textMatch =
          query === "" || row.textContent?.toLowerCase().includes(query);

        // Status filter
        const rowStatus = row.dataset.status || "";
        const statusMatch =
          statusQuery === "" ||
          rowStatus.toLowerCase() === statusQuery.toLowerCase();

        return textMatch && statusMatch;
      });

      const totalRows = filteredRows.length;
      const totalPages = Math.ceil(totalRows / limit) || 1;

      if (currentPage > totalPages) {
        currentPage = totalPages;
      }

      const start = (currentPage - 1) * limit;
      const end = start + limit;

      if (pageInput && document.activeElement !== pageInput) {
        pageInput.value = String(currentPage);
      }
      if (totalPagesEl) {
        totalPagesEl.textContent = String(totalPages);
      }
      if (totalRecordsEl) {
        totalRecordsEl.textContent = formatRecordCount(totalRows);
      }

      // Hide/Show rows
      allRows.forEach((row) => {
        row.style.display = "none";
      });

      filteredRows.slice(start, end).forEach((row) => {
        row.style.display = "";
      });

      if (prevBtn) {
        prevBtn.disabled = currentPage === 1;
        prevBtn.dataset.page = String(Math.max(currentPage - 1, 1));
      }
      if (nextBtn) {
        nextBtn.disabled = currentPage === totalPages;
        nextBtn.dataset.page = String(Math.min(currentPage + 1, totalPages));
      }

      window.requestAnimationFrame(() => {
        container
          .querySelectorAll<HTMLElement>(".dashboard-table-board")
          .forEach((board) => {
            syncBoardColumns(board);
          });
      });

      container.dispatchEvent(
        new CustomEvent("dashboard:interactive-table-page-changed", {
          bubbles: true,
        }),
      );
    }

    function applySearch() {
      if (!isCurrentGeneration()) return;
      currentPage = 1;
      updateTable();
    }

    searchInput?.addEventListener("input", applySearch);
    // Fired by type="search" inputs on Enter and when the clear button is used.
    searchInput?.addEventListener("search", applySearch);
    searchInput?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      applySearch();
    });

    statusSelect?.addEventListener("change", () => {
      if (!isCurrentGeneration()) return;
      currentPage = 1;
      updateTable();
    });

    limitSelect?.addEventListener("change", () => {
      if (!isCurrentGeneration()) return;
      limit = parseInt(limitSelect.value, 10);
      currentPage = 1;
      updateTable();
    });

    prevBtn?.addEventListener("click", () => {
      if (!isCurrentGeneration()) return;
      if (currentPage > 1) {
        currentPage--;
        updateTable();
      }
    });

    nextBtn?.addEventListener("click", () => {
      if (!isCurrentGeneration()) return;
      const totalPages = Math.ceil(filteredRows.length / limit) || 1;
      if (currentPage < totalPages) {
        currentPage++;
        updateTable();
      }
    });

    function applyPageInput() {
      if (!isCurrentGeneration() || !pageInput) return;

      const totalPages = Math.ceil(filteredRows.length / limit) || 1;
      const requestedPage = Number(pageInput.value);
      const nextPage = Number.isInteger(requestedPage) && requestedPage > 0
        ? Math.min(requestedPage, totalPages)
        : 1;

      currentPage = nextPage;
      pageInput.value = String(nextPage);
      updateTable();
    }

    pageInput?.addEventListener("change", applyPageInput);
    pageInput?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      applyPageInput();
    });

    // Initial update
    updateTable();
  });
}
