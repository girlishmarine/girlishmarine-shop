import {
  CURRENCY_META,
  type CurrencyMode,
  type Order,
  type Product,
  type ProductVariant,
  type StoreSettings,
} from '../types';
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

export function formatMoney(amount: number, currency: CurrencyMode = 'MYR'): string {
  const meta = CURRENCY_META[currency] || CURRENCY_META.MYR;
  const val = Number(amount || 0);
  const formatted = meta.decimals === 0 ? Math.round(val).toLocaleString('en-US') : val.toFixed(2);
  return `${meta.symbol} ${formatted}`;
}

export function getVariantBasePrice(variant: ProductVariant | undefined, currency: CurrencyMode): number {
  if (!variant) return 0;
  if (currency === 'SGD') return variant.price_sg > 0 ? variant.price_sg : Math.round((variant.price_myr / 3.3) * 100) / 100;
  if (currency === 'PHP') return variant.price_ph > 0 ? variant.price_ph : Math.round(variant.price_myr * 13.5);
  if (currency === 'THB') return variant.price_th > 0 ? variant.price_th : Math.round(variant.price_myr * 8.2);
  return variant.price_myr;
}

export function getProductMinBasePrice(product: Product, currency: CurrencyMode): number {
  if (currency === 'SGD') return product.min_price_sg > 0 ? product.min_price_sg : Math.round((product.min_price_myr / 3.3) * 100) / 100;
  if (currency === 'PHP') return product.min_price_ph > 0 ? product.min_price_ph : Math.round(product.min_price_myr * 13.5);
  if (currency === 'THB') return product.min_price_th > 0 ? product.min_price_th : Math.round(product.min_price_myr * 8.2);
  return product.min_price_myr;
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

export function buildProductShareUrl(productId: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#/product/${encodeURIComponent(productId)}`;
}

export function buildStoreShareUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export function buildCustomerOrderMessage(
  order: Order,
  settings: StoreSettings,
  currency: CurrencyMode = 'MYR'
): string {
  const isIntl = currency !== 'MYR';
  const lines: string[] = [
    `Hi! I just placed a new order at ${settings.store_name} (Stock Reserved):`,
    `━━━━━━━━━━━━━━━━`,
    `📦 Order ID: ${order.order_code}`,
    `👤 Name: ${order.customer_name}`,
    `📱 WhatsApp: ${formatPhoneDisplay(order.customer_phone)}`,
    `📍 Address: ${order.shipping_address}`,
  ];

  if (isIntl) {
    lines.push(`🌏 Region: ${CURRENCY_META[currency].regionName} (${currency} — International Shipping)`);
  }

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
    `Est. Shipping: ${
      isIntl
        ? 'International shipping to be confirmed'
        : order.shipping_fee_myr > 0
          ? `RM ${order.shipping_fee_myr.toFixed(2)}`
          : 'FREE / To confirm'
    }`
  );
  if (order.discount_myr > 0) {
    lines.push(`Extra Discount: -RM ${order.discount_myr.toFixed(2)}`);
  }
  lines.push(`💰 Total Payable (MYR): RM ${order.total_myr.toFixed(2)}`);
  lines.push(`⏳ Stock Reserved Until: ${formatDateTime(order.hold_expires_at)}`);
  lines.push(
    ``,
    isIntl
      ? `Please confirm international shipping to ${CURRENCY_META[currency].regionName} and payment method (PayNow / Wise / Transfer). Thank you!`
      : `Please send me the payment details (DuitNow QR / Bank Transfer). Thank you!`
  );

  return lines.join('\n');
}

export function buildCustomerOrderWhatsAppUrl(
  order: Order,
  settings: StoreSettings,
  currency: CurrencyMode = 'MYR'
): string {
  const sellerPhone = cleanWaDigits(settings.whatsapp_number);
  const text = encodeURIComponent(buildCustomerOrderMessage(order, settings, currency));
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

export function buildDiscordPromoText(settings: StoreSettings, inStockCount: number): string {
  const url = buildStoreShareUrl();
  const disc = settings.global_discount_percent || 0;
  return [
    `🔥 **${settings.store_name} Official Direct Store is NOW LIVE!** 🔥`,
    disc > 0
      ? `🎉 **SPECIAL LAUNCH PROMO: -${formatPercent(disc)}% OFF ALL ITEMS** (Cheaper than Shopee — 0% platform fees passed straight to you!)`
      : `✨ Direct collector pricing — cheaper than marketplace fees!`,
    ``,
    `✅ **${inStockCount}+ Ready-Stock Anime TCG Cards & Sleeves** (including exclusive & 18+ collector sets)`,
    `🔒 **Instant Stock Lock** — Checkout locks your card immediately so nobody snipes it`,
    `🌏 **MY / SG / PH / TH Buyers Welcome** — Switch currency anytime at top right`,
    `💬 **Fast WhatsApp Checkout** — DuitNow QR / Bank Transfer / International Transfer`,
    ``,
    `🛒 **Browse & Lock Stock Now:**`,
    url,
  ].join('\n');
}

export function buildWhatsAppBroadcastText(settings: StoreSettings, inStockCount: number): string {
  const url = buildStoreShareUrl();
  const disc = settings.global_discount_percent || 0;
  return [
    `Hi! Our official direct web store *${settings.store_name}* is now live! 🎉`,
    disc > 0
      ? `🔥 *STOREWIDE -${formatPercent(disc)}% OFF* on ALL ${inStockCount}+ ready-stock cards & accessories (no marketplace markup!).`
      : `✨ Browse all ${inStockCount}+ ready-stock anime cards & accessories directly.`,
    ``,
    `✅ Search by card code (e.g. W0415)`,
    `✅ Checkout locks your stock immediately (${settings.hold_hours}h hold)`,
    `✅ MY / SG / PH / TH currency switcher + direct WhatsApp payment & fast dispatch`,
    ``,
    `👉 Shop here: ${url}`,
  ].join('\n');
}
