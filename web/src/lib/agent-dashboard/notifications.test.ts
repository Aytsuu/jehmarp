import { describe, expect, it } from "vitest";

import { buildAgentNotifications, getAgentUnreadNotificationIds } from "./notifications";

describe("agent notifications", () => {
  it("builds unread notification ids from agent order and earnings alerts", () => {
    const data = {
      orders: [
        {
          id: "order-1",
          order_status: "pending",
          payment_status: "unpaid",
          created_at: "2026-07-07T00:00:00.000Z",
          customer: {
            first_name: "Jane",
            last_name: "Doe",
          },
        },
        {
          id: "order-2",
          order_status: "processing",
          payment_status: "unpaid",
          created_at: "2026-07-07T00:00:00.000Z",
          customer: null,
        },
      ],
      summary: {
        monthlyEarnings: 1500,
      },
    } as unknown as Parameters<typeof getAgentUnreadNotificationIds>[0];

    expect(getAgentUnreadNotificationIds(data)).toEqual([
      "agent-order-pending-order-1",
      "agent-order-unpaid-order-2",
      "earnings-summary",
    ]);
  });

  it("returns a system notification when there are no actionable records", () => {
    const data = {
      orders: [],
      summary: {
        monthlyEarnings: 0,
      },
    } as unknown as Parameters<typeof getAgentUnreadNotificationIds>[0];

    const notifications = buildAgentNotifications(data);

    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.id).toBe("agent-welcome");
    expect(getAgentUnreadNotificationIds(data)).toEqual([]);
  });

  it("labels order notifications with the shared Order-XXXXXX code", () => {
    const data = {
      orders: [
        {
          id: "dc3abf7d-c681-45f4-b39f-487ebe43a9a8",
          order_status: "processing",
          payment_status: "unpaid",
          created_at: "2026-12-05T08:27:49.217Z",
          customer: { first_name: "QA Test", last_name: "Customer" },
        },
        {
          id: "49d07a2e-a8bb-4dc9-8df5-8ee5464286fb",
          order_status: "pending",
          payment_status: "unpaid",
          created_at: "2026-12-05T08:00:00.000Z",
          customer: null,
        },
      ],
      summary: {
        monthlyEarnings: 0,
      },
    } as unknown as Parameters<typeof buildAgentNotifications>[0];

    const messages = buildAgentNotifications(data).map((notification) => notification.message);

    expect(messages[0]).toMatch(/^Order-DC3ABF for customer /);
    expect(messages[1]).toMatch(/^Order-49D07A for customer Guest/);
    expect(messages.join(" ")).not.toContain("#");
  });

  it("tells the agent who changed a product quantity on their orders", () => {
    const data = {
      orders: [],
      summary: {
        monthlyEarnings: 0,
      },
      orderItemQuantityChanges: [
        {
          id: "change-1",
          order_id: "dc3abf7d-c681-45f4-b39f-487ebe43a9a8",
          order_kind: "customer",
          product_name: "Pork Belly",
          unit_label: "kg",
          from_quantity: 10,
          to_quantity: 12.5,
          changed_by: "admin-1",
          changed_by_name: "Paolo Araneta",
          changed_at: "2026-12-05T10:00:00.000Z",
        },
        {
          id: "change-2",
          order_id: "7fb1c7aa-0000-4000-8000-000000000000",
          order_kind: "distribution",
          product_name: "Liempo",
          unit_label: "kg",
          from_quantity: 9,
          to_quantity: 11,
          changed_by: "admin-1",
          changed_by_name: "Paolo Araneta",
          changed_at: "2026-12-05T09:00:00.000Z",
        },
      ],
    } as unknown as Parameters<typeof buildAgentNotifications>[0];

    expect(buildAgentNotifications(data)).toEqual([
      {
        id: "agent-order-quantity-change-change-1",
        type: "Order Update",
        title: "Product quantity changed",
        message: "Paolo Araneta changed Pork Belly on Order-DC3ABF from 10 kg to 12.5 kg.",
        date: "2026-12-05T10:00:00.000Z",
        link: "/agent/orders/dc3abf7d-c681-45f4-b39f-487ebe43a9a8",
        severity: "info",
      },
      {
        id: "agent-order-quantity-change-change-2",
        type: "Order Update",
        title: "Product quantity changed",
        message: "Paolo Araneta changed Liempo on Order-7FB1C7 from 9 kg to 11 kg.",
        date: "2026-12-05T09:00:00.000Z",
        link: "/agent/orders/multi-customers/7fb1c7aa-0000-4000-8000-000000000000",
        severity: "info",
      },
    ]);
    expect(getAgentUnreadNotificationIds(data)).toEqual([
      "agent-order-quantity-change-change-1",
      "agent-order-quantity-change-change-2",
    ]);
  });
});
