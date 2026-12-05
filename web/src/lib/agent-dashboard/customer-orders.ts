type OrderWithStatus = { order_status: string };

/** Splits a customer's orders into open (anything not closed) and closed. */
export function splitCustomerOrders<T extends OrderWithStatus>(orders: readonly T[]) {
  return {
    open: orders.filter((order) => order.order_status !== "closed"),
    closed: orders.filter((order) => order.order_status === "closed"),
  };
}
