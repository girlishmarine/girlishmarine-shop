import type { Order, StoreSettings } from '../types';
import { formatPhoneDisplay } from './phone';

function cleanWaDigits(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export function applyDiscount(basePrice: number, discountPercent: number): number {
  const pct = Math.min(90, Math.max(0, Number(discountPercent || 0)));
  const base = Number(basePrice || 0);
  if (pct <= 0) return Math.round(base * 100) / 100;
  return Math.round(base * ((100 - pct) / 100) * 100) / 100;
}

export function formatPercent(pct: number): string {
  const clean = Math.min(90, Math.max(0, Number(pct || 0)));
  return Number.isInteger(clean) ? String(clean) : clean.toFixed(1).replace(/\.0$/, '');
}

export function formatMoney(amount: number, currency: 'MYR' | 'SGD' = 'MYR'): string {
  const prefix = currency === 'SGD' ? 'S$' : 'RM';
  return `${prefix} ${Number(amount || 0).toFixed(2)}`;
}

export function formatDateTime(iso: string): string {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('en-MY', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function buildCustomerOrderMessage(order: Order, settings: StoreSettings): string {
  const lines: string[] = [
    `Hi! I just placed a new order at ${settings.store_name} (Stock Reserved):`,
    `━━━━━━━━━━━━━━━━`,
    `📦 Order ID: ${order.order_code}`,
    `👤 Name: ${order.customer_name}`,
    `📱 WhatsApp: ${formatPhoneDisplay(order.customer_phone)}`,
    `📍 Address: ${order.shipping_address}`,
  ];

  if (order.customer_note) {
    lines.push(`📝 Note: ${order.customer_note}`);
  }

  lines.push(`━━━━━━━━━━━━━━━━`, `🛒 Order Items:`);
  order.items.forEach((item, idx) => {
    const variantPart =
      item.variant_name && item.variant_name !== 'Standard'
        ? ` [${item.variant_name}]`
        : '';
    const skuPart = item.sku ? ` (${item.sku})` : '';
    lines.push(
      `${idx + 1}. ${item.product_name}${variantPart}${skuPart} x${item.qty} = RM ${item.line_total_myr.toFixed(2)}`
    );
  });

  lines.push(`━━━━━━━━━━━━━━━━`);
  lines.push(`Subtotal: RM ${order.subtotal_myr.toFixed(2)}`);
  lines.push(
    `Est. Shipping: ${order.shipping_fee_myr > 0 ? `RM ${order.shipping_fee_myr.toFixed(2)}` : 'FREE / To confirm'}`
  );
  if (order.discount_myr > 0) {
    lines.push(`Extra Discount: -RM ${order.discount_myr.toFixed(2)}`);
  }
  lines.push(`💰 Total Payable: RM ${order.total_myr.toFixed(2)}`);
  lines.push(`⏳ Stock Reserved Until: ${formatDateTime(order.hold_expires_at)}`);
  lines.push(``, `Please send me the payment details (DuitNow QR / Bank Transfer). Thank you!`);

  return lines.join('\n');
}

export function buildCustomerOrderWhatsAppUrl(order: Order, settings: StoreSettings): string {
  const sellerPhone = cleanWaDigits(settings.whatsapp_number);
  const text = encodeURIComponent(buildCustomerOrderMessage(order, settings));
  return `https://wa.me/${sellerPhone}?text=${text}`;
}

export function buildSellerPaymentRequestUrl(order: Order, settings: StoreSettings): string {
  const customerPhone = cleanWaDigits(order.customer_phone);
  const text = encodeURIComponent(
    [
      `Hi ${order.customer_name}, thank you for ordering from ${settings.store_name}!`,
      `📦 Order ID: ${order.order_code}`,
      `Subtotal: RM ${order.subtotal_myr.toFixed(2)}`,
      `Shipping: RM ${order.shipping_fee_myr.toFixed(2)}`,
      order.discount_myr > 0 ? `Discount: -RM ${order.discount_myr.toFixed(2)}` : null,
      `✅ Final Total: RM ${order.total_myr.toFixed(2)}`,
      ``,
      `Your items are reserved. Please share your payment receipt once paid and we will ship your parcel right away!`,
    ]
      .filter(Boolean)
      .join('\n')
  );
  return `https://wa.me/${customerPhone}?text=${text}`;
}

export function buildSellerShippedNotifyUrl(order: Order, settings: StoreSettings): string {
  const customerPhone = cleanWaDigits(order.customer_phone);
  const text = encodeURIComponent(
    [
      `Hi ${order.customer_name}, your order from ${settings.store_name} has been shipped!`,
      `📦 Order ID: ${order.order_code}`,
      `🚚 Courier: ${order.courier || 'Standard Courier'}`,
      `🔎 Tracking No.: ${order.tracking_number || 'Pending update'}`,
      ``,
      `Feel free to WhatsApp us if you need anything. Thank you for your support!`,
    ].join('\n')
  );
  return `https://wa.me/${customerPhone}?text=${text}`;
}

export function buildDirectChatUrl(phone: string, prefill = ''): string {
  const digits = cleanWaDigits(phone);
  return prefill
    ? `https://wa.me/${digits}?text=${encodeURIComponent(prefill)}`
    : `https://wa.me/${digits}`;
}
