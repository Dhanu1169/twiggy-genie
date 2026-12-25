import { EventEmitter } from 'node:events';
import { config } from '../config.js';
import { DbAdapter } from '../db/database.js';
import { OrderRecord, OrderStatus } from '../types.js';

export const ORDER_STAGES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const STAGE_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order received by Twiggy.',
  ACCEPTED: 'Restaurant confirmed your order.',
  PREPARING: 'Chef is preparing your dishes fresh.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order cancelled.',
};

// Elapsed seconds from placed_at for automatic lifecycle transitions
function getStageOffsetsSeconds(): Record<Exclude<OrderStatus, 'CANCELLED'>, number> {
  if (config.orderSimFast) {
    return {
      PLACED: 0,
      ACCEPTED: 8,
      PREPARING: 18,
      OUT_FOR_DELIVERY: 30,
      DELIVERED: 46,
    };
  }
  return {
    PLACED: 0,
    ACCEPTED: 30,
    PREPARING: 120,
    OUT_FOR_DELIVERY: 480,
    DELIVERED: 900,
  };
}

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(200);

interface OrderRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  delivery_address: string;
  items_json: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number;
  status: OrderStatus;
  notes: string | null;
  timeline_json: string;
  placed_at: string;
  updated_at: string;
}

export function rowToOrder(row: OrderRow): OrderRecord {
  return {
    id: row.id,
    user_id: row.user_id,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    city: row.city,
    delivery_address: row.delivery_address,
    items: JSON.parse(row.items_json || '[]'),
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    total: Number(row.total),
    estimated_eta_minutes: Number(row.estimated_eta_minutes),
    status: row.status,
    notes: row.notes,
    timeline: JSON.parse(row.timeline_json || '[]'),
    placed_at: row.placed_at,
    updated_at: row.updated_at,
  };
}

export async function syncOrderProgress(db: DbAdapter, order: OrderRecord): Promise<OrderRecord> {
  if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
    return order;
  }

  const offsets = getStageOffsetsSeconds();
  const elapsedSec = Math.max(0, (Date.now() - new Date(order.placed_at).getTime()) / 1000);
  const currentIdx = ORDER_STAGES.indexOf(order.status);

  let targetIdx = currentIdx;
  for (let i = currentIdx + 1; i < ORDER_STAGES.length; i++) {
    const stage = ORDER_STAGES[i] as Exclude<OrderStatus, 'CANCELLED'>;
    if (elapsedSec >= offsets[stage]) {
      targetIdx = i;
    }
  }

  if (targetIdx <= currentIdx) {
    return order;
  }

  const nextTimeline = [...order.timeline];
  const nowIso = new Date().toISOString();
  for (let i = currentIdx + 1; i <= targetIdx; i++) {
    const stage = ORDER_STAGES[i];
    if (!nextTimeline.some((t) => t.status === stage)) {
      nextTimeline.push({
        status: stage,
        timestamp: nowIso,
        note: STAGE_NOTES[stage],
      });
    }
  }

  const nextStatus = ORDER_STAGES[targetIdx];
  await db.run(
    'UPDATE orders SET status = ?, timeline_json = ?, updated_at = ? WHERE id = ?',
    [nextStatus, JSON.stringify(nextTimeline), nowIso, order.id]
  );

  const updated: OrderRecord = {
    ...order,
    status: nextStatus,
    timeline: nextTimeline,
    updated_at: nowIso,
  };

  orderEvents.emit(`user:${order.user_id}`, {
    type: 'order_status',
    order: updated,
  });

  return updated;
}

export async function advanceOrderManually(
  db: DbAdapter,
  userId: string,
  orderId: string
): Promise<OrderRecord> {
  const row = await db.get<OrderRow>('SELECT * FROM orders WHERE id = ? AND user_id = ?', [
    orderId,
    userId,
  ]);
  if (!row) throw new Error('ORDER_NOT_FOUND');

  const current = rowToOrder(row);
  if (current.status === 'DELIVERED' || current.status === 'CANCELLED') {
    return current;
  }

  const idx = ORDER_STAGES.indexOf(current.status);
  const nextStatus = ORDER_STAGES[Math.min(ORDER_STAGES.length - 1, idx + 1)];
  const nowIso = new Date().toISOString();
  const nextTimeline = [
    ...current.timeline,
    { status: nextStatus, timestamp: nowIso, note: STAGE_NOTES[nextStatus] },
  ];

  await db.run(
    'UPDATE orders SET status = ?, timeline_json = ?, updated_at = ? WHERE id = ?',
    [nextStatus, JSON.stringify(nextTimeline), nowIso, current.id]
  );

  const updated: OrderRecord = {
    ...current,
    status: nextStatus,
    timeline: nextTimeline,
    updated_at: nowIso,
  };

  orderEvents.emit(`user:${userId}`, {
    type: 'order_status',
    order: updated,
  });

  return updated;
}

export function startOrderSimulator(db: DbAdapter): () => void {
  const timer = setInterval(async () => {
    try {
      const activeRows = await db.all<OrderRow>(
        "SELECT * FROM orders WHERE status NOT IN ('DELIVERED', 'CANCELLED')"
      );
      for (const row of activeRows) {
        await syncOrderProgress(db, rowToOrder(row));
      }
    } catch {
      // Ignore transient shutdown/lock ticks
    }
  }, 2000);

  return () => clearInterval(timer);
}
