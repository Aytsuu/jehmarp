import { describe, expect, it } from "vitest";

import {
  attachCustomerBlockMessage,
  buildAgentOrderProductDistributions,
  buildDistributionCustomerOrderStatusCounts,
  canAttachCustomerToAgentOrder,
  agentOrderCapacityForCustomerOrderItem,
  buildAttachCustomerProductOptions,
  canDecreaseAgentOrderItemQuantity,
  computeAgentOrderQuantityIncrease,
  formatAgentOrderDistributionStatus,
  formatAgentOrderQuantityIncreaseConfirmation,
  getAgentOrderProductDistribution,
  minimumAgentOrderItemQuantity,
  sumPendingCustomerOrderAmount,
} from "./agent-order-distribution";

const agentOrder = {
  agent_order_item: [
    { product_id: "product-a", quantity: 10 },
    { product_id: "product-b", quantity: 5 },
  ],
  customer_order: [
    {
      order_status: "processing",
      customer_order_item: [
        { product_id: "product-a", partial_quantity: 7, unit_price: 100 },
      ],
    },
    {
      order_status: "pending",
      customer_order_item: [
        {
          product_id: "product-a",
          partial_quantity: 5,
          agent_order_quantity_increase: 2,
          unit_price: 100,
        },
        {
          product_id: "product-b",
          partial_quantity: 1,
          agent_order_quantity_increase: 0,
          unit_price: 50,
        },
      ],
    },
  ],
};

describe("agent-order-distribution", () => {
  it("calculates approved distributed and pending increases per product", () => {
    expect(buildAgentOrderProductDistributions(agentOrder)).toEqual([
      {
        productId: "product-a",
        totalQuantity: 10,
        approvedDistributedQuantity: 7,
        remainingQuantity: 3,
        pendingQuantityIncrease: 2,
        displayQuantity: 12,
      },
      {
        productId: "product-b",
        totalQuantity: 5,
        approvedDistributedQuantity: 0,
        remainingQuantity: 5,
        pendingQuantityIncrease: 0,
        displayQuantity: 5,
      },
    ]);
  });

  it("blocks decreases that exceed remaining undistributed quantity", () => {
    const distribution = getAgentOrderProductDistribution(agentOrder, "product-a");

    expect(canDecreaseAgentOrderItemQuantity({
      currentQuantity: distribution.totalQuantity,
      newQuantity: 8,
      approvedDistributedQuantity: distribution.approvedDistributedQuantity,
    })).toBe(true);

    expect(canDecreaseAgentOrderItemQuantity({
      currentQuantity: distribution.totalQuantity,
      newQuantity: 6,
      approvedDistributedQuantity: distribution.approvedDistributedQuantity,
    })).toBe(false);
  });

  it("uses approved distributed quantity as the minimum editable quantity", () => {
    expect(minimumAgentOrderItemQuantity(7)).toBe(7);
  });

  it("formats fully distributed product status", () => {
    expect(formatAgentOrderDistributionStatus({
      remainingQuantity: 0,
      unitLabel: "kg",
    })).toBe("Fully Distributed");
  });

  it("formats remaining product quantity for distribution", () => {
    expect(formatAgentOrderDistributionStatus({
      remainingQuantity: 3,
      unitLabel: "kg",
    })).toBe("3 kg remaining for distribution");
  });

  it("sums pending customer order amounts only", () => {
    expect(sumPendingCustomerOrderAmount(agentOrder)).toBe(550);
  });

  it("blocks attaching customers when the agent order is closed and fully paid", () => {
    expect(canAttachCustomerToAgentOrder({
      order_status: "pending_order",
      customer_order: [],
    })).toBe(false);
    expect(attachCustomerBlockMessage({
      order_status: "pending_order",
      customer_order: [],
    })).toBe("This distribution order is awaiting admin approval.");

    expect(canAttachCustomerToAgentOrder({
      order_status: "closed",
      customer_order: [
        { payment_status: "paid" },
        { payment_status: "paid" },
      ],
    })).toBe(false);

    expect(canAttachCustomerToAgentOrder({
      order_status: "closed",
      customer_order: [{ payment_status: "partial" }],
    })).toBe(true);

    expect(canAttachCustomerToAgentOrder({
      order_status: "processing",
      customer_order: [{ payment_status: "paid" }],
    })).toBe(true);
  });

  it("builds mutually exclusive distribution customer order status counts", () => {
    expect(buildDistributionCustomerOrderStatusCounts([
      { order_status: "pending", payment_status: "unpaid" },
      { order_status: "processing", payment_status: "paid" },
      { order_status: "processing", payment_status: "partial" },
      { order_status: "processing", payment_status: "unpaid" },
    ])).toEqual({
      pending: 1,
      unpaid: 1,
      partial: 1,
      paid: 1,
    });
  });

  it("increases the agent total only by the overflow a new customer needs", () => {
    expect(computeAgentOrderQuantityIncrease({
      totalQuantity: 5,
      distributedQuantity: 0,
      requestedQuantity: 6,
    })).toEqual({ increase: 1, nextTotal: 6 });
  });

  it("increases the agent total by the added quantity when a linked customer edits upward", () => {
    // Agent total 6, the edited customer currently holds all 6; others hold 0.
    expect(computeAgentOrderQuantityIncrease({
      totalQuantity: 6,
      distributedQuantity: 0,
      requestedQuantity: 7,
    })).toEqual({ increase: 1, nextTotal: 7 });
  });

  it("needs no increase when the request fits the remaining quantity", () => {
    expect(computeAgentOrderQuantityIncrease({
      totalQuantity: 10,
      distributedQuantity: 7,
      requestedQuantity: 3,
    })).toEqual({ increase: 0, nextTotal: 10 });
  });

  it("rounds fractional increases to three decimals", () => {
    expect(computeAgentOrderQuantityIncrease({
      totalQuantity: 0.3,
      distributedQuantity: 0.1,
      requestedQuantity: 0.25,
    })).toEqual({ increase: 0.05, nextTotal: 0.35 });
  });

  it("asks to increase the agent order and warns that commission is recalculated", () => {
    expect(formatAgentOrderQuantityIncreaseConfirmation({
      orderCode: "Order-7FB1C7",
      increases: [
        { productName: "pork", unitLabel: "kg", increase: 3, fromQuantity: 11, toQuantity: 14 },
      ],
      awaitsApproval: false,
    })).toBe([
      "pork needs 3 kg more than remains on Order-7FB1C7. The agent order will increase from 11 kg to 14 kg.",
      "The agent order commission will be recalculated for the new quantity, replacing any manual commission.",
      "Increase the agent order and continue?",
    ].join("\n\n"));
  });

  it("tells agents the increase applies once an admin approves, one line per product", () => {
    expect(formatAgentOrderQuantityIncreaseConfirmation({
      orderCode: "Order-7FB1C7",
      increases: [
        { productName: "pork", unitLabel: "kg", increase: 3, fromQuantity: 11, toQuantity: 14 },
        { productName: "liempo", unitLabel: "kg", increase: 2, fromQuantity: 0, toQuantity: 2 },
      ],
      awaitsApproval: true,
    })).toBe([
      "pork needs 3 kg more than remains on Order-7FB1C7. The agent order will increase from 11 kg to 14 kg once an admin approves this customer order.\nliempo needs 2 kg more than remains on Order-7FB1C7. The agent order will increase from 0 kg to 2 kg once an admin approves this customer order.",
      "The agent order commission will be recalculated for the new quantity, replacing any manual commission.",
      "Increase the agent order and continue?",
    ].join("\n\n"));
  });

  it("exposes each product's agent total for attach-customer overflow checks", () => {
    expect(buildAttachCustomerProductOptions({
      agentOrder,
      products: [
        { id: "product-a", name: "pork", unit_label: "kg", default_price: 300 },
      ],
    })).toEqual([
      {
        id: "product-a",
        name: "pork",
        unitLabel: "kg",
        defaultPrice: 300,
        remainingQuantity: 3,
        totalQuantity: 10,
      },
    ]);
  });

  it("leaves the agent order total empty for products the agent order does not carry yet", () => {
    expect(buildAttachCustomerProductOptions({
      agentOrder,
      products: [
        { id: "product-c", name: "beef", unit_label: "kg", default_price: 400 },
      ],
    })).toEqual([
      {
        id: "product-c",
        name: "beef",
        unitLabel: "kg",
        defaultPrice: 400,
        remainingQuantity: 0,
        totalQuantity: null,
      },
    ]);
  });

  it("flags over-distributed products instead of calling them fully distributed", () => {
    expect(formatAgentOrderDistributionStatus({
      remainingQuantity: 0,
      unitLabel: "kg",
      totalQuantity: 10,
      approvedDistributedQuantity: 11,
    })).toBe("Over-distributed by 1 kg");
  });

  it("excludes an approved customer order's own quantity from the distributed amount it edits", () => {
    expect(agentOrderCapacityForCustomerOrderItem({
      agentOrder,
      productId: "product-a",
      customerOrderStatus: "processing",
      currentQuantity: 7,
    })).toEqual({ totalQuantity: 10, distributedQuantity: 0 });
  });

  it("uses only approved allocations for a pending customer order", () => {
    expect(agentOrderCapacityForCustomerOrderItem({
      agentOrder,
      productId: "product-a",
      customerOrderStatus: "pending",
      currentQuantity: 5,
    })).toEqual({ totalQuantity: 10, distributedQuantity: 7 });
  });

  it("has no agent order capacity for products the agent order does not carry", () => {
    expect(agentOrderCapacityForCustomerOrderItem({
      agentOrder,
      productId: "product-c",
      customerOrderStatus: "processing",
      currentQuantity: 0,
    })).toBeNull();
  });
});
