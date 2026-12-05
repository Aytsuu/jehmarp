import { describe, expect, it, vi } from "vitest";

import {
  formatOrderItemQuantityChange,
  loadRecentOrderItemQuantityChanges,
  type OrderItemQuantityChange,
} from "./order-item-quantity-history";

const change: OrderItemQuantityChange = {
  id: "6f0f8a0e-0000-4000-8000-000000000001",
  order_id: "dc3abf7d-c681-45f4-b39f-487ebe43a9a8",
  order_kind: "customer",
  product_name: "Pork Belly",
  unit_label: "kg",
  from_quantity: 10,
  to_quantity: 12.5,
  changed_by: "0b6c4c1e-0000-4000-8000-000000000002",
  changed_by_name: "Paolo Araneta",
  changed_at: "2026-12-05T10:00:00.000Z",
};

function fakeClient(result: { data: unknown; error: { message: string } | null }) {
  const query = {
    select: vi.fn(() => query),
    order: vi.fn(() => query),
    or: vi.fn(() => query),
    limit: vi.fn(() => Promise.resolve(result)),
  };

  return { client: { from: vi.fn(() => query) }, query };
}

describe("order item quantity history", () => {
  it("describes who changed which product on which order from X to Y", () => {
    expect(formatOrderItemQuantityChange(change)).toBe(
      "Paolo Araneta changed Pork Belly on Order-DC3ABF from 10 kg to 12.5 kg.",
    );
  });

  it("falls back to System and a generic product when names are missing", () => {
    expect(
      formatOrderItemQuantityChange({
        ...change,
        changed_by_name: null,
        product_name: null,
        unit_label: null,
        from_quantity: 3,
        to_quantity: 2,
      }),
    ).toBe("System changed a product on Order-DC3ABF from 3 unit to 2 unit.");
  });

  it("loads the most recent changes newest first", async () => {
    const { client, query } = fakeClient({ data: [change], error: null });

    await expect(loadRecentOrderItemQuantityChanges(client, { limit: 20 })).resolves.toEqual([
      change,
    ]);
    expect(client.from).toHaveBeenCalledWith("order_item_quantity_history");
    expect(query.order).toHaveBeenCalledWith("changed_at", { ascending: false });
    expect(query.limit).toHaveBeenCalledWith(20);
    expect(query.or).not.toHaveBeenCalled();
  });

  it("can leave out the viewer's own changes", async () => {
    const { client, query } = fakeClient({ data: [], error: null });

    await loadRecentOrderItemQuantityChanges(client, {
      limit: 20,
      excludeChangedBy: "0b6c4c1e-0000-4000-8000-000000000002",
    });

    expect(query.or).toHaveBeenCalledWith(
      "changed_by.is.null,changed_by.neq.0b6c4c1e-0000-4000-8000-000000000002",
    );
  });

  it("returns no changes when the history table is unavailable", async () => {
    const { client } = fakeClient({
      data: null,
      error: { message: 'relation "public.order_item_quantity_history" does not exist' },
    });

    await expect(loadRecentOrderItemQuantityChanges(client, { limit: 20 })).resolves.toEqual([]);
  });
});
