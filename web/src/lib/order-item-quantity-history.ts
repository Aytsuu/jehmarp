import { formatOrderCode } from "@/lib/order-detail-nav";

/** Admin notification id prefix for a quantity change (read state lives in admin_notification_read). */
export const orderQuantityChangeNotificationPrefix = "order-quantity-change-";

/** One row of public.order_item_quantity_history (written by a trigger on order_item). */
export type OrderItemQuantityChange = {
  id: string;
  order_id: string;
  order_kind: string | null;
  product_name: string | null;
  unit_label: string | null;
  from_quantity: number | null;
  to_quantity: number;
  changed_by: string | null;
  changed_by_name: string | null;
  changed_at: string;
};

type QuantityHistoryResult = {
  data: unknown;
  error: { message: string } | null;
};

type QuantityHistoryQuery = {
  select: (columns: string) => QuantityHistoryQuery;
  order: (column: string, options: { ascending: boolean }) => QuantityHistoryQuery;
  or: (filters: string) => QuantityHistoryQuery;
  limit: (count: number) => PromiseLike<QuantityHistoryResult>;
};

type QuantityHistoryClient = {
  from: (table: string) => unknown;
};

const quantityHistoryColumns =
  "id, order_id, order_kind, product_name, unit_label, from_quantity, to_quantity, changed_by, changed_by_name, changed_at";

export function formatOrderItemQuantityChange(change: OrderItemQuantityChange): string {
  const unitLabel = change.unit_label || "unit";
  const actor = change.changed_by_name || "System";
  const product = change.product_name || "a product";

  return `${actor} changed ${product} on ${formatOrderCode(change.order_id)} from ${formatQuantity(change.from_quantity)} ${unitLabel} to ${formatQuantity(change.to_quantity)} ${unitLabel}.`;
}

/**
 * Loads the latest quantity changes the caller may read (RLS decides which orders).
 * Returns [] when the history table is unavailable (e.g. migration not applied yet) so
 * dashboards and notifications keep working.
 */
export async function loadRecentOrderItemQuantityChanges(
  supabase: QuantityHistoryClient,
  options: { limit: number; excludeChangedBy?: string | null },
): Promise<OrderItemQuantityChange[]> {
  let query = (supabase.from("order_item_quantity_history") as QuantityHistoryQuery)
    .select(quantityHistoryColumns)
    .order("changed_at", { ascending: false });

  if (options.excludeChangedBy) {
    query = query.or(`changed_by.is.null,changed_by.neq.${options.excludeChangedBy}`);
  }

  const { data, error } = await query.limit(options.limit);

  if (error || !Array.isArray(data)) {
    return [];
  }

  return (data as OrderItemQuantityChange[]).map((row) => ({
    ...row,
    from_quantity: row.from_quantity === null ? null : Number(row.from_quantity),
    to_quantity: Number(row.to_quantity),
  }));
}

function formatQuantity(value: number | null) {
  if (value === null || !Number.isFinite(Number(value))) return "—";

  return String(Number(Number(value).toFixed(3)));
}
