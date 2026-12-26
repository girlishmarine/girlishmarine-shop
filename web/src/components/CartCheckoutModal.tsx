import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Copy,
  Lock,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  applyDiscount,
  buildCustomerOrderMessage,
  buildCustomerOrderWhatsAppUrl,
  formatDateTime,
  formatMoney,
  formatPercent,
} from '../lib/whatsapp';
import { formatPhoneDisplay } from '../lib/phone';
import { dataService } from '../lib/dataService';
import {
  CURRENCY_META,
  type CartItem,
  type CurrencyMode,
  type Order,
  type StoreSettings,
  type UserProfile,
} from '../types';

interface CartCheckoutModalProps {
  open: boolean;
  onClose: () => void;
  cart: CartItem[];
  currency: CurrencyMode;
  user: UserProfile | null;
  settings: StoreSettings;
  onUpdateQty: (variantId: string, nextQty: number) => void;
  onRemoveItem: (variantId: string) => void;
  onClearCart: () => void;
  onOpenAuth: () => void;
  onOrderCreated: (order: Order) => void;
}

export function CartCheckoutModal({
  open,
  onClose,
  cart,
  currency,
  user,
  settings,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOpenAuth,
  onOrderCreated,
}: CartCheckoutModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.display_name || '');
      setShippingAddress((prev) => prev || user.default_address || '');
    }
  }, [user]);

  useEffect(() => {
    if (!open) {
      setError('');
      setCopied(false);
    }
  }, [open]);

  const discPct = settings.global_discount_percent || 0;
  const subtotal =
    Math.round(
      cart.reduce((s, i) => s + applyDiscount(i.priceMyr, discPct) * i.qty, 0) * 100
    ) / 100;
  const freeThreshold = settings.free_shipping_threshold_myr;
  const shippingFee =
    cart.length === 0
      ? 0
      : freeThreshold > 0 && subtotal >= freeThreshold
        ? 0
        : settings.default_shipping_myr;
  const total = Math.round((subtotal + shippingFee) * 100) / 100;

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!user) {
      onOpenAuth();
      return;
    }
    if (cart.length === 0) return;

    setSubmitting(true);
    try {
      const order = await dataService.createOrderAndLockStock({
        user,
        customerName,
        customerPhone: user.phone,
        shippingAddress,
        customerNote,
        items: cart.map((c) => ({ variantId: c.variantId, qty: c.qty })),
      });
      setCreatedOrder(order);
      onClearCart();
      onOrderCreated(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to lock stock. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyMessage = async () => {
    if (!createdOrder) return;
    try {
      await navigator.clipboard.writeText(buildCustomerOrderMessage(createdOrder, settings, currency));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCloseAll = () => {
    setCreatedOrder(null);
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={handleCloseAll}
      title={createdOrder ? 'Order Placed · Stock Reserved!' : `Cart & Stock-Lock Checkout (${cart.length})`}
      subtitle={
        createdOrder
          ? `Order ${createdOrder.order_code} · Send to WhatsApp below to complete payment`
          : `Placing an order locks your items for ${settings.hold_hours} hours while you arrange payment via WhatsApp`
      }
      titleId="cart-checkout-title"
      maxWidthClass="max-w-2xl"
    >
      {createdOrder ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
              <div className="min-w-0 flex-1">
                <div className="text-base font-extrabold text-emerald-950">
                  Stock Locked: {createdOrder.order_code}
                </div>
                <p className="mt-1 text-sm text-emerald-900">
                  Total Payable:{' '}
                  <strong className="tabular-nums">{formatMoney(createdOrder.total_myr)}</strong>{' '}
                  (Items {formatMoney(createdOrder.subtotal_myr)} + Shipping{' '}
                  {formatMoney(createdOrder.shipping_fee_myr)})
                </p>
                <p className="mt-1 text-xs text-emerald-800">
                  ⏳ Reserved until: {formatDateTime(createdOrder.hold_expires_at)} (unpaid orders may be released after expiry)
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            <div className="font-bold text-slate-900">Payment &amp; Shipping Instructions</div>
            <p className="mt-1 whitespace-pre-wrap leading-relaxed">
              {settings.payment_instructions}
            </p>
            {settings.payment_qr_url && (
              <div className="mt-3 flex justify-center">
                <img
                  src={settings.payment_qr_url}
                  alt="Payment QR Code"
                  className="max-h-56 rounded-xl border border-slate-200 bg-white p-2"
                />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <a
              href={buildCustomerOrderWhatsAppUrl(createdOrder, settings, currency)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-13 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-base font-bold text-white shadow-sm transition hover:bg-emerald-700"
            >
              <MessageCircle className="h-5 w-5" />
              Send Order to WhatsApp
            </a>
            <button
              type="button"
              onClick={handleCopyMessage}
              className="flex min-h-13 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Copy className="h-4 w-4" />
              {copied ? 'Copied!' : 'Copy Details'}
            </button>
          </div>

          <button
            type="button"
            onClick={handleCloseAll}
            className="min-h-11 w-full rounded-xl bg-slate-100 text-sm font-semibold text-slate-700 hover:bg-slate-200"
          >
            Continue Shopping
          </button>
        </div>
      ) : cart.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <ShoppingBag className="h-12 w-12 text-slate-300" />
          <p className="mt-3 text-base font-bold text-slate-700">Your cart is empty</p>
          <p className="mt-1 text-sm text-slate-500">
            Add your favorite TCG cards or accessories to reserve stock and checkout via WhatsApp
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {cart.map((item) => {
              const unitSale = applyDiscount(item.priceMyr, discPct);
              return (
                <li key={item.variantId} className="flex items-center gap-3 p-3">
                  <img
                    src={item.image}
                    alt={item.productName}
                    className="h-16 w-16 shrink-0 rounded-xl border border-slate-200 bg-slate-50 object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-sm font-semibold text-slate-900">
                      {item.productName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      {item.variantName !== 'Standard' && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                          {item.variantName}
                        </span>
                      )}
                      <span className="font-bold text-rose-600 tabular-nums">
                        {formatMoney(unitSale)}
                      </span>
                      {discPct > 0 && (
                        <span className="text-slate-400 line-through tabular-nums">
                          {formatMoney(item.priceMyr)}
                        </span>
                      )}
                      <span className="tabular-nums">({item.maxStock} in stock)</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <div className="inline-flex items-center rounded-lg border border-slate-300">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => onUpdateQty(item.variantId, item.qty - 1)}
                        className="flex h-9 w-8 items-center justify-center text-slate-700 hover:bg-slate-100"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-7 text-center text-xs font-bold tabular-nums">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() =>
                          onUpdateQty(item.variantId, Math.min(item.maxStock, item.qty + 1))
                        }
                        className="flex h-9 w-8 items-center justify-center text-slate-700 hover:bg-slate-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove item"
                      onClick={() => onRemoveItem(item.variantId)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="rounded-2xl bg-slate-50 p-4 text-sm">
            {discPct > 0 && (
              <div className="mb-2 inline-flex rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-700">
                🔥 Storewide Sale: -{formatPercent(discPct)}% OFF Applied
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {formatMoney(subtotal)}
              </span>
            </div>
            <div className="mt-1.5 flex justify-between text-slate-600">
              <span>
                Est. Shipping
                {freeThreshold > 0 && subtotal < freeThreshold && (
                  <span className="ms-1 text-xs text-emerald-700">
                    (Free over RM {freeThreshold.toFixed(0)})
                  </span>
                )}
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {shippingFee === 0 ? 'FREE (RM 0.00)' : formatMoney(shippingFee)}
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline justify-between border-t border-slate-200 pt-2.5">
              <span className="font-bold text-slate-900">Estimated Total (MYR)</span>
              <span className="text-xl font-extrabold text-rose-600 tabular-nums">
                {formatMoney(total)}
              </span>
            </div>
            {currency !== 'MYR' && (
              <p className="mt-2 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-900">
                🌏 International buyer ({CURRENCY_META[currency].regionName}): Final overseas shipping &amp; PayNow/Wise details will be confirmed on WhatsApp right after stock lock.
              </p>
            )}
          </div>

          {!user ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center">
              <p className="text-sm font-bold text-amber-950">
                Sign in with your phone number to reserve stock (takes 3 seconds)
              </p>
              <p className="mt-1 text-xs text-amber-800">
                Your WhatsApp number lets us confirm shipping fast and gives you full order &amp; tracking history.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-xl bg-rose-600 px-6 text-sm font-bold text-white shadow-sm hover:bg-rose-700"
              >
                <UserCheck className="h-4 w-4" />
                Sign In / Quick Register to Lock Stock
              </button>
            </div>
          ) : (
            <form onSubmit={handlePlaceOrder} className="space-y-3.5">
              <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900">
                <span>Account WhatsApp: {formatPhoneDisplay(user.phone)}</span>
              </div>

              <div>
                <label htmlFor="checkout-name" className="block text-sm font-semibold text-slate-800">
                  Recipient Full Name <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <input
                  id="checkout-name"
                  name="full_name"
                  type="text"
                  autoComplete="name"
                  required
                  placeholder="Enter recipient name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-slate-900 focus-visible:outline-2 focus-visible:outline-rose-600"
                />
              </div>

              <div>
                <label
                  htmlFor="checkout-address"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Full Shipping Address (with Postcode &amp; State){' '}
                  <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <textarea
                  id="checkout-address"
                  name="address"
                  autoComplete="street-address"
                  required
                  rows={3}
                  placeholder="e.g. No. 12, Jalan SS15/4, 47500 Subang Jaya, Selangor"
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 focus-visible:outline-2 focus-visible:outline-rose-600"
                />
              </div>

              <div>
                <label htmlFor="checkout-note" className="block text-sm font-semibold text-slate-800">
                  Order Note (Optional)
                </label>
                <input
                  id="checkout-note"
                  name="note"
                  type="text"
                  placeholder="e.g. East Malaysia / Combine with previous order / Urgent"
                  value={customerNote}
                  onChange={(e) => setCustomerNote(e.target.value)}
                  className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-slate-900 focus-visible:outline-2 focus-visible:outline-rose-600"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-base font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-60"
              >
                <Lock className="h-4 w-4" />
                {submitting
                  ? 'Reserving Stock...'
                  : `Place Order & Lock Stock · ${formatMoney(total)}`}
              </button>
            </form>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
