export interface ProductVariant {
  id: string;
  product_id?: string;
  name: string;
  sku: string;
  price_myr: number;
  price_sg: number;
  price_ph: number;
  price_th: number;
  stock: number;
  weight_kg: number;
  image: string;
}

export interface Product {
  id: string;
  parent_sku: string;
  code: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  is_nsfw: boolean;
  cover_image: string;
  images: string[];
  variation_label: string;
  variants: ProductVariant[];
  min_price_myr: number;
  max_price_myr: number;
  min_price_sg: number;
  min_price_ph: number;
  min_price_th: number;
  total_stock: number;
  sort_order: number;
  is_active: boolean;
}

export interface CartItem {
  productId: string;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  code: string;
  image: string;
  priceMyr: number;
  priceSg: number;
  pricePh: number;
  priceTh: number;
  qty: number;
  maxStock: number;
}

export type UserRole = 'customer' | 'admin';

export interface UserProfile {
  id: string;
  phone: string;
  display_name: string;
  default_address: string;
  role: UserRole;
  created_at?: string;
}

export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'shipped'
  | 'completed'
  | 'cancelled';

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  variant_name: string;
  sku: string;
  image: string;
  unit_price_myr: number;
  qty: number;
  line_total_myr: number;
}

export interface Order {
  id: string;
  order_code: string;
  user_id: string | null;
  customer_name: string;
  customer_phone: string;
  shipping_address: string;
  customer_note: string;
  status: OrderStatus;
  subtotal_myr: number;
  shipping_fee_myr: number;
  discount_myr: number;
  total_myr: number;
  courier: string;
  tracking_number: string;
  admin_note: string;
  stock_locked: boolean;
  hold_expires_at: string;
  created_at: string;
  updated_at?: string;
  items: OrderItem[];
}

export interface StoreSettings {
  store_name: string;
  store_tagline: string;
  whatsapp_number: string;
  payment_instructions: string;
  payment_qr_url: string;
  discord_url: string;
  hold_hours: number;
  default_shipping_myr: number;
  free_shipping_threshold_myr: number;
  global_discount_percent: number;
  sale_banner_text: string;
}

export type CurrencyMode = 'MYR' | 'SGD' | 'PHP' | 'THB';

export const CURRENCY_META: Record<
  CurrencyMode,
  { flag: string; shortLabel: string; symbol: string; regionName: string; decimals: number }
> = {
  MYR: { flag: '🇲🇾', shortLabel: 'MY RM', symbol: 'RM', regionName: 'Malaysia', decimals: 2 },
  SGD: { flag: '🇸🇬', shortLabel: 'SG S$', symbol: 'S$', regionName: 'Singapore', decimals: 2 },
  PHP: { flag: '🇵🇭', shortLabel: 'PH ₱', symbol: '₱', regionName: 'Philippines', decimals: 0 },
  THB: { flag: '🇹🇭', shortLabel: 'TH ฿', symbol: '฿', regionName: 'Thailand', decimals: 0 },
};

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; badgeClass: string }
> = {
  pending_payment: {
    label: 'Pending Payment (Stock Locked)',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  paid: {
    label: 'Paid · Ready to Ship',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  shipped: {
    label: 'Shipped',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  completed: {
    label: 'Completed',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  cancelled: {
    label: 'Cancelled (Stock Released)',
    badgeClass: 'bg-rose-100 text-rose-700 border-rose-200',
  },
};
