import { useEffect, useState, type FormEvent } from 'react';
import { MessageCircle, RotateCcw, Save, Truck } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { dataService } from '../lib/dataService';
import {
  buildSellerPaymentRequestUrl,
  buildSellerShippedNotifyUrl,
  formatDateTime,
  formatMoney,
} from '../lib/whatsapp';
import { formatPhoneDisplay } from '../lib/phone';
import { ORDER_STATUS_META, type Order, type OrderStatus, type StoreSettings } from '../types';

interface AdminOrderModalProps {
  order: Order | null;
  settings: StoreSettings;
  onClose: () => void;
  onSaved: () => void;
}

const COURIER_PRESETS = [
  'J&T Express',
  'Flash Express',
  'PosLaju',
  'NinjaVan',
  'DHL eCommerce',
  'City-Link',
  'Lalamove / Self-Pickup',
];

export function AdminOrderModal({ order, settings, onClose, onSaved }: AdminOrderModalProps) {
  const [status, setStatus] = useState<OrderStatus>('pending_payment');
  const [shippingFee, setShippingFee] = useState('6.00');
  const [discount, setDiscount] = useState('0.00');
  const [courier, setCourier] = useState('');
  const [trackingNo, setTrackingNo] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [editableItems, setEditableItems] = useState<
    { id: string; product_name: string; variant_name: string; qty: number; unit_price_myr: number }[]
  >([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!order) return;
    setStatus(order.status);
    setShippingFee(order.shipping_fee_myr.toFixed(2));
    setDiscount(order.discount_myr.toFixed(2));
    setCourier(order.courier || '');
    setTrackingNo(order.tracking_number || '');
    setShippingAddress(order.shipping_address || '');
    setAdminNote(order.admin_note || '');
    setEditableItems(
      order.items.map((it) => ({
        id: it.id,
        product_name: it.product_name,
        variant_name: it.variant_name,
        qty: it.qty,
        unit_price_myr: it.unit_price_myr,
      }))
    );
    setError('');
  }, [order]);

  if (!order) {
    return (
      <ModalDialog open={false} onClose={onClose} title="" titleId="admin-order-title">
        <div />
      </ModalDialog>
    );
  }

  const calcSubtotal =
    Math.round(
      editableItems.reduce((s, it) => s + Math.max(0, it.qty) * Math.max(0, it.unit_price_myr), 0) *
        100
    ) / 100;
  const calcShip = Math.max(0, Number(shippingFee) || 0);
  const calcDisc = Math.max(0, Number(discount) || 0);
  const calcTotal = Math.max(0, Math.round((calcSubtotal + calcShip - calcDisc) * 100) / 100);

  const previewOrder: Order = {
    ...order,
    status,
    subtotal_myr: calcSubtotal,
    shipping_fee_myr: calcShip,
    discount_myr: calcDisc,
    total_myr: calcTotal,
    courier,
    tracking_number: trackingNo,
    shipping_address: shippingAddress,
    admin_note: adminNote,
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await dataService.adminUpdateOrder(order.id, {
        status,
        shipping_fee_myr: calcShip,
        discount_myr: calcDisc,
        courier,
        tracking_number: trackingNo,
        admin_note: adminNote,
        shipping_address: shippingAddress,
        items: editableItems.map((it) => ({
          id: it.id,
          qty: Math.max(0, Math.floor(it.qty)),
          unit_price_myr: Math.max(0, it.unit_price_myr),
        })),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelRelease = async () => {
    if (!window.confirm(`Cancel order ${order.order_code} and release locked stock back to inventory?`))
      return;
    setError('');
    setSaving(true);
    try {
      await dataService.adminCancelOrderReleaseStock(order.id, 'Cancelled by admin');
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={Boolean(order)}
      onClose={onClose}
      title={`Edit Order ${order.order_code}`}
      subtitle={`Customer: ${order.customer_name} (${formatPhoneDisplay(order.customer_phone)}) · ${formatDateTime(order.created_at)}`}
      titleId="admin-order-title"
      maxWidthClass="max-w-3xl"
    >
      <form onSubmit={handleSave} className="space-y-5">
        <div className="flex flex-wrap gap-2 rounded-xl bg-emerald-50 p-3">
          <a
            href={buildSellerPaymentRequestUrl(previewOrder, settings)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp Payment Request
          </a>
          <a
            href={buildSellerShippedNotifyUrl(previewOrder, settings)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700"
          >
            <Truck className="h-4 w-4" />
            WhatsApp Tracking Notice
          </a>
          {order.status !== 'cancelled' && (
            <button
              type="button"
              disabled={saving}
              onClick={handleCancelRelease}
              className="ms-auto inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 text-xs font-bold text-rose-700 hover:bg-rose-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Cancel &amp; Release Stock
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="ord-status" className="block text-xs font-bold text-slate-700">
              Order Status
            </label>
            <select
              id="ord-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as OrderStatus)}
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
            >
              {(Object.keys(ORDER_STATUS_META) as OrderStatus[]).map((st) => (
                <option key={st} value={st}>
                  {ORDER_STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ord-ship-fee" className="block text-xs font-bold text-slate-700">
              Shipping Fee (RM)
            </label>
            <input
              id="ord-ship-fee"
              type="number"
              step="0.01"
              min="0"
              value={shippingFee}
              onChange={(e) => setShippingFee(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="ord-discount" className="block text-xs font-bold text-slate-700">
              Extra Discount (RM)
            </label>
            <input
              id="ord-discount"
              type="number"
              step="0.01"
              min="0"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
            />
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-bold text-slate-700 uppercase">
              Line Items (qty changes sync inventory automatically; set 0 to remove)
            </h2>
            <span className="text-sm font-extrabold text-rose-600 tabular-nums">
              New Total: {formatMoney(calcTotal)}
            </span>
          </div>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
            {editableItems.map((it, idx) => (
              <div key={it.id} className="grid items-center gap-2 p-3 sm:grid-cols-12">
                <div className="min-w-0 sm:col-span-6">
                  <div className="truncate text-sm font-semibold text-slate-900">
                    {it.product_name}
                  </div>
                  <div className="text-xs text-slate-500">{it.variant_name}</div>
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-3">
                  <span className="text-xs text-slate-500">RM</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    aria-label="Unit price"
                    value={it.unit_price_myr}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setEditableItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, unit_price_myr: val } : x))
                      );
                    }}
                    className="min-h-10 w-24 rounded-lg border border-slate-300 bg-white px-2 text-sm tabular-nums"
                  />
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-3">
                  <span className="text-xs text-slate-500">Qty</span>
                  <input
                    type="number"
                    min="0"
                    aria-label="Quantity"
                    value={it.qty}
                    onChange={(e) => {
                      const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      setEditableItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, qty: val } : x))
                      );
                    }}
                    className="min-h-10 w-20 rounded-lg border border-slate-300 bg-white px-2 text-sm tabular-nums"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ord-courier" className="block text-xs font-bold text-slate-700">
              Courier
            </label>
            <input
              id="ord-courier"
              list="courier-presets"
              value={courier}
              onChange={(e) => setCourier(e.target.value)}
              placeholder="e.g. J&T Express / Flash / PosLaju"
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
            <datalist id="courier-presets">
              {COURIER_PRESETS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="ord-tracking" className="block text-xs font-bold text-slate-700">
              Tracking Number
            </label>
            <input
              id="ord-tracking"
              value={trackingNo}
              onChange={(e) => setTrackingNo(e.target.value)}
              placeholder="Enter tracking number to notify buyer on WhatsApp"
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ord-addr" className="block text-xs font-bold text-slate-700">
            Shipping Address
          </label>
          <textarea
            id="ord-addr"
            rows={2}
            value={shippingAddress}
            onChange={(e) => setShippingAddress(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm"
          />
        </div>

        <div>
          <label htmlFor="ord-note" className="block text-xs font-bold text-slate-700">
            Internal Admin Note (Private)
          </label>
          <textarea
            id="ord-note"
            rows={2}
            placeholder="e.g. Paid via DuitNow RM 56, shipping Tuesday via J&T"
            value={adminNote}
            onChange={(e) => setAdminNote(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm"
          />
          {order.customer_note && (
            <p className="mt-1 text-xs text-amber-800">Customer Note: {order.customer_note}</p>
          )}
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-600 px-5 text-sm font-bold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Order Changes'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
