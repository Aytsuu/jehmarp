import { describe, expect, it } from "vitest";

import { splitCustomerOrders } from "./customer-orders";

describe("splitCustomerOrders", () => {
  it("counts processing and pending orders as open and only closed orders as closed", () => {
    const orders = [
      { id: "dc3abf7d", order_status: "processing" },
      { id: "a1b2c3d4", order_status: "pending" },
      { id: "e5f6a7b8", order_status: "closed" },
    ];

    const { open, closed } = splitCustomerOrders(orders);

    expect(open.map((order) => order.id)).toEqual(["dc3abf7d", "a1b2c3d4"]);
    expect(closed.map((order) => order.id)).toEqual(["e5f6a7b8"]);
  });
});
