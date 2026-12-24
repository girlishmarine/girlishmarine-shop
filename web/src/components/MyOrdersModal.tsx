import { useEffect, useState } from 'react';
import { ExternalLink, MessageCircle, Package, Truck } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { dataService } from '../lib/dataService';
import {
  buildCustomerOrderWhatsAppUrl,
  formatDateTime,
  formatMoney,
} from '../lib/whatsapp';
import { ORDER_STATUS_META, type Order, type StoreSettings, type UserProfile } from '../types';

interface MyOrdersModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile | null;
  settings: StoreSettings;
}

export function MyOrdersModal({ open, onClose, user, settings }: MyOrdersModalProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    setLoading(true);
    dataService
      .getMyOrders(user.id)
      .then(setOrders)
      .finally(() => setLoading(false));
  }, [open, user]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="My Orders"
      subtitle="Track your reserved stock, payment status, and shipping numbers"
      titleId="my-orders-title"
      maxWidthClass="max-w-3xl"
    >
      {loading ? (
        <p className="py-10 text-center text-sm text-slate-500">Loading orders...</p>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center py-12 text-center">
          <Package className="h-12 w-12 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-600">No orders yet</p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const meta = ORDER_STATUS_META[order.status];
            return (
              <article
                key={order.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="font-mono text-sm font-extrabold text-slate-900">
                      {order.order_code}
                    </div>
                    <div className="text-xs text-slate-500">
                      Placed on: {formatDateTime(order.created_at)}
                    </div>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-bold ${meta.badgeClass}`}
                  >
                    {meta.label}
                  </span>
                </div>

                <ul className="my-3 space-y-2">
                  {order.items.map((item) => (
                    <li key={item.id} className="flex items-center gap-3 text-sm">
                      <img
                        src={item.image}
                        alt=""
                        className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-900">
                          {item.product_name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {item.variant_name !== 'Standard' ? `${item.variant_name} · ` : ''}
                          {formatMoney(item.unit_price_myr)} × {item.qty}
                        </div>
                      </div>
                      <div className="shrink-0 font-bold text-slate-800 tabular-nums">
                        {formatMoney(item.line_total_myr)}
                      </div>
                    </li>
                  ))}
                </ul>

                {order.tracking_number && (
                  <div className="mb-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                    <Truck className="h-4 w-4 text-emerald-600" />
                    <span>
                      Courier: {order.courier || 'Standard'} · Tracking:{' '}
                      <span className="font-mono">{order.tracking_number}</span>
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div className="text-sm">
                    <span className="text-slate-500">Total: </span>
                    <span className="text-base font-extrabold text-rose-600 tabular-nums">
                      {formatMoney(order.total_myr)}
                    </span>
                    <span className="ms-2 text-xs text-slate-500">
                      (Shipping {formatMoney(order.shipping_fee_myr)}
                      {order.discount_myr > 0 ? `, -${formatMoney(order.discount_myr)}` : ''})
                    </span>
                  </div>

                  {order.status === 'pending_payment' && (
                    <a
                      href={buildCustomerOrderWhatsAppUrl(order, settings)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Confirm Payment via WhatsApp
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </ModalDialog>
  );
}
