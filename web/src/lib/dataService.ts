import { isSupabaseConfigured, supabase } from './supabase';
import { phoneToAuthEmail } from './phone';
import { applyDiscount } from './whatsapp';
import type {
  Order,
  OrderItem,
  OrderStatus,
  Product,
  ProductVariant,
  StoreSettings,
  UserProfile,
} from '../types';

const LS_KEYS = {
  SETTINGS: 'tcg_vault_demo_settings_v2',
  PRODUCTS: 'tcg_vault_demo_products_v2',
  USERS: 'tcg_vault_demo_users_v2',
  SESSION: 'tcg_vault_demo_session_v2',
  ORDERS: 'tcg_vault_demo_orders_v2',
};

export const DEFAULT_SETTINGS: StoreSettings = {
  store_name: 'Girlish Marine TCG',
  store_tagline: 'DIY Custom Anime TCG Cards & Accessories · Instant Stock Lock · WhatsApp Checkout',
  whatsapp_number: '601169567098',
  payment_instructions:
    'Your stock is now reserved! Tap the green WhatsApp button below to send us your order code. We will confirm final shipping and share our DuitNow QR / Bank Transfer details. Orders ship within 1–2 working days after payment.',
  payment_qr_url: '',
  discord_url: 'https://discord.com/invite/mxafEUbUhd',
  hold_hours: 24,
  default_shipping_myr: 6.0,
  free_shipping_threshold_myr: 150.0,
  global_discount_percent: 0,
  sale_banner_text: '',
};

interface DemoUserRecord extends UserProfile {
  password: string;
}

function recomputeProductSummary(p: Product): Product {
  const variants = (p.variants || []).map((v) => {
    const myr = Number(v.price_myr || 0);
    return {
      ...v,
      price_myr: myr,
      price_sg: Number(v.price_sg || 0) || Math.round((myr / 3.3) * 100) / 100,
      price_ph: Number(v.price_ph || 0) || Math.round(myr * 13.5),
      price_th: Number(v.price_th || 0) || Math.round(myr * 8.2),
      stock: Math.max(0, Number(v.stock || 0)),
      weight_kg: Number(v.weight_kg || 0.05),
    };
  });
  const prices = variants.map((v) => v.price_myr);
  const pricesSg = variants.map((v) => v.price_sg);
  const pricesPh = variants.map((v) => v.price_ph);
  const pricesTh = variants.map((v) => v.price_th);
  const totalStock = variants.reduce((sum, v) => sum + v.stock, 0);
  return {
    ...p,
    variants,
    min_price_myr: prices.length ? Math.min(...prices) : 0,
    max_price_myr: prices.length ? Math.max(...prices) : 0,
    min_price_sg: pricesSg.length ? Math.min(...pricesSg) : 0,
    min_price_ph: pricesPh.length ? Math.min(...pricesPh) : 0,
    min_price_th: pricesTh.length ? Math.min(...pricesTh) : 0,
    total_stock: totalStock,
  };
}

let demoCatalogMemoryCache: Product[] | null = null;

function getDemoUsers(): DemoUserRecord[] {
  const raw = localStorage.getItem(LS_KEYS.USERS);
  if (raw) {
    try {
      return JSON.parse(raw) as DemoUserRecord[];
    } catch {
      // fall through
    }
  }
  const initial: DemoUserRecord[] = [
    {
      id: 'demo-admin-001',
      phone: '601169567098',
      display_name: 'Shop Owner (Admin)',
      default_address: 'Malaysia',
      role: 'admin',
      password: 'admin123',
      created_at: new Date().toISOString(),
    },
  ];
  localStorage.setItem(LS_KEYS.USERS, JSON.stringify(initial));
  return initial;
}

function saveDemoUsers(users: DemoUserRecord[]): void {
  localStorage.setItem(LS_KEYS.USERS, JSON.stringify(users));
}

function getDemoOrders(): Order[] {
  const raw = localStorage.getItem(LS_KEYS.ORDERS);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Order[];
  } catch {
    return [];
  }
}

function saveDemoOrders(orders: Order[]): void {
  localStorage.setItem(LS_KEYS.ORDERS, JSON.stringify(orders));
}

async function loadDemoProducts(): Promise<Product[]> {
  if (demoCatalogMemoryCache) return demoCatalogMemoryCache;
  const saved = localStorage.getItem(LS_KEYS.PRODUCTS);
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as Product[];
      demoCatalogMemoryCache = parsed.map(recomputeProductSummary);
      return demoCatalogMemoryCache;
    } catch {
      // reload base catalog
    }
  }
  const resp = await fetch('./data/catalog.json');
  if (!resp.ok) throw new Error('Unable to load local catalog.json');
  const json = (await resp.json()) as { products: Product[] };
  const list = (json.products || []).map(recomputeProductSummary);
  demoCatalogMemoryCache = list;
  return list;
}

function saveDemoProducts(products: Product[]): void {
  const recomputed = products.map(recomputeProductSummary);
  demoCatalogMemoryCache = recomputed;
  try {
    localStorage.setItem(LS_KEYS.PRODUCTS, JSON.stringify(recomputed));
  } catch {
    console.warn('localStorage quota reached; keeping catalog changes in memory.');
  }
}

async function fetchAllRows<T>(table: string, orderBy?: { col: string; asc?: boolean }): Promise<T[]> {
  if (!supabase) return [];
  const pageSize = 1000;
  let from = 0;
  const all: T[] = [];

  while (true) {
    let query = supabase.from(table).select('*').range(from, from + pageSize - 1);
    if (orderBy) {
      query = query.order(orderBy.col, { ascending: orderBy.asc ?? true });
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

export const dataService = {
  isLiveMode(): boolean {
    return isSupabaseConfigured && supabase !== null;
  },

  async getSettings(): Promise<StoreSettings> {
    if (this.isLiveMode() && supabase) {
      const { data, error } = await supabase
        .from('store_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (error || !data) return DEFAULT_SETTINGS;
      return {
        store_name: data.store_name ?? DEFAULT_SETTINGS.store_name,
        store_tagline: data.store_tagline ?? DEFAULT_SETTINGS.store_tagline,
        whatsapp_number: data.whatsapp_number ?? DEFAULT_SETTINGS.whatsapp_number,
        payment_instructions: data.payment_instructions ?? DEFAULT_SETTINGS.payment_instructions,
        payment_qr_url: data.payment_qr_url ?? '',
        discord_url: data.discord_url ?? DEFAULT_SETTINGS.discord_url,
        hold_hours: Number(data.hold_hours ?? 24),
        default_shipping_myr: Number(data.default_shipping_myr ?? 6),
        free_shipping_threshold_myr: Number(data.free_shipping_threshold_myr ?? 150),
        global_discount_percent: Number(data.global_discount_percent ?? 0),
        sale_banner_text: data.sale_banner_text ?? '',
      };
    }

    const raw = localStorage.getItem(LS_KEYS.SETTINGS);
    if (raw) {
      try {
        return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<StoreSettings>) };
      } catch {
        return DEFAULT_SETTINGS;
      }
    }
    return DEFAULT_SETTINGS;
  },

  async saveSettings(settings: StoreSettings): Promise<StoreSettings> {
    const clean: StoreSettings = {
      ...settings,
      global_discount_percent: Math.min(90, Math.max(0, Number(settings.global_discount_percent || 0))),
    };
    if (this.isLiveMode() && supabase) {
      const { error } = await supabase
        .from('store_settings')
        .upsert({ id: 1, ...clean }, { onConflict: 'id' });
      if (error) throw new Error(error.message);
      return clean;
    }
    localStorage.setItem(LS_KEYS.SETTINGS, JSON.stringify(clean));
    return clean;
  },

  async getCatalog(): Promise<Product[]> {
    if (this.isLiveMode() && supabase) {
      const [productsRaw, variantsRaw] = await Promise.all([
        fetchAllRows<Omit<Product, 'variants' | 'min_price_myr' | 'max_price_myr' | 'min_price_sg' | 'total_stock'>>(
          'products',
          { col: 'sort_order', asc: true }
        ),
        fetchAllRows<ProductVariant>('product_variants', { col: 'id', asc: true }),
      ]);

      const byProduct = new Map<string, ProductVariant[]>();
      for (const v of variantsRaw) {
        const pid = v.product_id || '';
        const list = byProduct.get(pid) || [];
        const myr = Number(v.price_myr || 0);
        list.push({
          ...v,
          price_myr: myr,
          price_sg: Number(v.price_sg || 0) || Math.round((myr / 3.3) * 100) / 100,
          price_ph: Number(v.price_ph || 0) || Math.round(myr * 13.5),
          price_th: Number(v.price_th || 0) || Math.round(myr * 8.2),
          stock: Number(v.stock || 0),
          weight_kg: Number(v.weight_kg || 0.05),
        });
        byProduct.set(pid, list);
      }

      return productsRaw.map((p) =>
        recomputeProductSummary({
          ...p,
          tags: Array.isArray(p.tags) ? p.tags : [],
          images: Array.isArray(p.images) ? p.images : [],
          variants: byProduct.get(p.id) || [],
          min_price_myr: 0,
          max_price_myr: 0,
          min_price_sg: 0,
          min_price_ph: 0,
          min_price_th: 0,
          total_stock: 0,
        })
      );
    }

    return loadDemoProducts();
  },

  async getCurrentUser(): Promise<UserProfile | null> {
    if (this.isLiveMode() && supabase) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) return null;

      const { data: profile, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .maybeSingle();

      if (error || !profile) {
        return {
          id: session.user.id,
          phone: (session.user.user_metadata?.phone as string) || '',
          display_name: (session.user.user_metadata?.display_name as string) || '',
          default_address: '',
          role: 'customer',
        };
      }
      return profile as UserProfile;
    }

    const uid = localStorage.getItem(LS_KEYS.SESSION);
    if (!uid) return null;
    const found = getDemoUsers().find((u) => u.id === uid);
    if (!found) return null;
    const { password: _pw, ...profile } = found;
    return profile;
  },

  async signUpWithPhone(
    normalizedPhone: string,
    password: string,
    displayName: string
  ): Promise<UserProfile> {
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    if (this.isLiveMode() && supabase) {
      const email = phoneToAuthEmail(normalizedPhone);
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            phone: normalizedPhone,
            display_name: displayName.trim(),
          },
        },
      });
      if (error) {
        if (error.message.toLowerCase().includes('already registered')) {
          throw new Error('This phone number is already registered. Please switch to Sign In.');
        }
        throw new Error(error.message);
      }
      if (!data.user) throw new Error('Registration failed. Please try again.');
      if (!data.session) {
        throw new Error(
          'Account created, but "Confirm email" must be disabled in Supabase Auth -> Providers -> Email for instant phone sign-up.'
        );
      }
      const user = await this.getCurrentUser();
      if (!user) throw new Error('Account created. Please sign in again.');
      return user;
    }

    const users = getDemoUsers();
    if (users.some((u) => u.phone === normalizedPhone)) {
      throw new Error('This phone number is already registered. Please switch to Sign In.');
    }
    const created: DemoUserRecord = {
      id: `demo-user-${Date.now()}`,
      phone: normalizedPhone,
      display_name: displayName.trim() || `Customer ${normalizedPhone.slice(-4)}`,
      default_address: '',
      role: normalizedPhone === '601169567098' ? 'admin' : 'customer',
      password,
      created_at: new Date().toISOString(),
    };
    users.push(created);
    saveDemoUsers(users);
    localStorage.setItem(LS_KEYS.SESSION, created.id);
    const { password: _pw, ...profile } = created;
    return profile;
  },

  async signInWithPhone(normalizedPhone: string, password: string): Promise<UserProfile> {
    if (this.isLiveMode() && supabase) {
      const email = phoneToAuthEmail(normalizedPhone);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        throw new Error('Invalid phone number or password. Please check your country code and password.');
      }
      const user = await this.getCurrentUser();
      if (!user) throw new Error('Could not load user profile.');
      return user;
    }

    const users = getDemoUsers();
    const found = users.find((u) => u.phone === normalizedPhone && u.password === password);
    if (!found) {
      throw new Error('Invalid phone number or password.');
    }
    localStorage.setItem(LS_KEYS.SESSION, found.id);
    const { password: _pw, ...profile } = found;
    return profile;
  },

  async signOut(): Promise<void> {
    if (this.isLiveMode() && supabase) {
      await supabase.auth.signOut();
      return;
    }
    localStorage.removeItem(LS_KEYS.SESSION);
  },

  async createOrderAndLockStock(payload: {
    user: UserProfile;
    customerName: string;
    customerPhone: string;
    shippingAddress: string;
    customerNote: string;
    items: { variantId: string; qty: number }[];
  }): Promise<Order> {
    if (this.isLiveMode() && supabase) {
      const { data, error } = await supabase.rpc('create_order_and_lock_stock', {
        p_customer_name: payload.customerName.trim(),
        p_customer_phone: payload.customerPhone.trim(),
        p_shipping_address: payload.shippingAddress.trim(),
        p_customer_note: payload.customerNote.trim(),
        p_items: payload.items.map((it) => ({ variant_id: it.variantId, qty: it.qty })),
      });
      if (error) throw new Error(error.message);

      const createdId = (data as { id: string }).id;
      const { data: fullOrder, error: fetchErr } = await supabase
        .from('orders')
        .select('*, items:order_items(*)')
        .eq('id', createdId)
        .single();
      if (fetchErr || !fullOrder) throw new Error(fetchErr?.message || 'Order created but failed to load.');
      return fullOrder as Order;
    }

    const products = await loadDemoProducts();
    const settings = await this.getSettings();
    const variantLookup = new Map<string, { product: Product; variant: ProductVariant }>();
    for (const p of products) {
      for (const v of p.variants) {
        variantLookup.set(v.id, { product: p, variant: v });
      }
    }

    for (const req of payload.items) {
      const entry = variantLookup.get(req.variantId);
      if (!entry || !entry.product.is_active) {
        throw new Error('An item in your cart is no longer available.');
      }
      if (entry.variant.stock < req.qty) {
        throw new Error(
          `Insufficient stock for "${entry.product.name}" (${entry.variant.name}): only ${entry.variant.stock} left.`
        );
      }
    }

    const orderId = `ord-${Date.now()}`;
    const now = new Date();
    const yymmdd = now.toISOString().slice(2, 10).replace(/-/g, '');
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const orderCode = `ORD-${yymmdd}-${suffix}`;
    const discPct = settings.global_discount_percent || 0;

    const orderItems: OrderItem[] = [];
    let subtotal = 0;

    for (const req of payload.items) {
      const entry = variantLookup.get(req.variantId)!;
      entry.variant.stock -= req.qty;
      const unitPrice = applyDiscount(entry.variant.price_myr, discPct);
      const lineTotal = Math.round(unitPrice * req.qty * 100) / 100;
      subtotal = Math.round((subtotal + lineTotal) * 100) / 100;
      orderItems.push({
        id: `oi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        order_id: orderId,
        product_id: entry.product.id,
        variant_id: entry.variant.id,
        product_name: entry.product.name,
        variant_name: entry.variant.name,
        sku: entry.variant.sku,
        image: entry.variant.image || entry.product.cover_image,
        unit_price_myr: unitPrice,
        qty: req.qty,
        line_total_myr: lineTotal,
      });
    }

    saveDemoProducts(products);

    const shippingFee =
      settings.free_shipping_threshold_myr > 0 && subtotal >= settings.free_shipping_threshold_myr
        ? 0
        : settings.default_shipping_myr;
    const total = Math.round((subtotal + shippingFee) * 100) / 100;
    const holdExpires = new Date(now.getTime() + settings.hold_hours * 3600 * 1000).toISOString();

    const newOrder: Order = {
      id: orderId,
      order_code: orderCode,
      user_id: payload.user.id,
      customer_name: payload.customerName.trim(),
      customer_phone: payload.customerPhone.trim(),
      shipping_address: payload.shippingAddress.trim(),
      customer_note: payload.customerNote.trim(),
      status: 'pending_payment',
      subtotal_myr: subtotal,
      shipping_fee_myr: shippingFee,
      discount_myr: 0,
      total_myr: total,
      courier: '',
      tracking_number: '',
      admin_note: discPct > 0 ? `[Storewide Sale -${discPct}% applied]` : '',
      stock_locked: true,
      hold_expires_at: holdExpires,
      created_at: now.toISOString(),
      items: orderItems,
    };

    const orders = getDemoOrders();
    orders.unshift(newOrder);
    saveDemoOrders(orders);

    const users = getDemoUsers();
    const u = users.find((x) => x.id === payload.user.id);
    if (u) {
      u.display_name = payload.customerName.trim();
      u.default_address = payload.shippingAddress.trim();
      saveDemoUsers(users);
    }

    return newOrder;
  },

  async getMyOrders(userId: string): Promise<Order[]> {
    if (this.isLiveMode() && supabase) {
      const { data, error } = await supabase
        .from('orders')
        .select('*, items:order_items(*)')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as Order[];
    }
    return getDemoOrders().filter((o) => o.user_id === userId);
  },

  async getAllOrders(): Promise<Order[]> {
    if (this.isLiveMode() && supabase) {
      const { data, error } = await supabase
        .from('orders')
        .select('*, items:order_items(*)')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as Order[];
    }
    return getDemoOrders();
  },

  async getAllCustomers(): Promise<UserProfile[]> {
    if (this.isLiveMode() && supabase) {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as UserProfile[];
    }
    return getDemoUsers().map(({ password: _pw, ...u }) => u);
  },

  async adminCancelOrderReleaseStock(orderId: string, reason = ''): Promise<void> {
    if (this.isLiveMode() && supabase) {
      const { error } = await supabase.rpc('admin_cancel_order_release_stock', {
        p_order_id: orderId,
        p_reason: reason,
      });
      if (error) throw new Error(error.message);
      return;
    }

    const orders = getDemoOrders();
    const order = orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order not found.');

    if (order.stock_locked) {
      const products = await loadDemoProducts();
      for (const item of order.items) {
        if (!item.variant_id) continue;
        for (const p of products) {
          const v = p.variants.find((x) => x.id === item.variant_id);
          if (v) {
            v.stock += item.qty;
            break;
          }
        }
      }
      saveDemoProducts(products);
    }

    order.status = 'cancelled';
    order.stock_locked = false;
    if (reason.trim()) {
      order.admin_note = [order.admin_note, `[Cancelled] ${reason.trim()}`]
        .filter(Boolean)
        .join('\n');
    }
    order.updated_at = new Date().toISOString();
    saveDemoOrders(orders);
  },

  async adminUpdateOrder(
    orderId: string,
    patch: {
      status: OrderStatus;
      shipping_fee_myr: number;
      discount_myr: number;
      courier: string;
      tracking_number: string;
      admin_note: string;
      shipping_address: string;
      items?: { id: string; qty: number; unit_price_myr: number }[];
    }
  ): Promise<void> {
    if (this.isLiveMode() && supabase) {
      const { error } = await supabase.rpc('admin_update_order', {
        p_order_id: orderId,
        p_status: patch.status,
        p_shipping_fee_myr: patch.shipping_fee_myr,
        p_discount_myr: patch.discount_myr,
        p_courier: patch.courier,
        p_tracking_number: patch.tracking_number,
        p_admin_note: patch.admin_note,
        p_shipping_address: patch.shipping_address,
        p_items: patch.items ?? null,
      });
      if (error) throw new Error(error.message);
      return;
    }

    if (patch.status === 'cancelled') {
      await this.adminCancelOrderReleaseStock(orderId, '');
      const orders = getDemoOrders();
      const target = orders.find((o) => o.id === orderId);
      if (target) {
        target.admin_note = patch.admin_note;
        saveDemoOrders(orders);
      }
      return;
    }

    const orders = getDemoOrders();
    const order = orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order not found.');

    const products = await loadDemoProducts();
    const findVariant = (vid: string | null) => {
      if (!vid) return null;
      for (const p of products) {
        const v = p.variants.find((x) => x.id === vid);
        if (v) return v;
      }
      return null;
    };

    if (order.status === 'cancelled' && !order.stock_locked) {
      for (const it of order.items) {
        const v = findVariant(it.variant_id);
        if (v && v.stock < it.qty) {
          throw new Error(`Cannot reactivate: "${it.product_name}" only has ${v.stock} left.`);
        }
      }
      for (const it of order.items) {
        const v = findVariant(it.variant_id);
        if (v) v.stock -= it.qty;
      }
      order.stock_locked = true;
    }

    if (patch.items) {
      const nextItems: OrderItem[] = [];
      for (const edit of patch.items) {
        const existing = order.items.find((x) => x.id === edit.id);
        if (!existing) continue;
        const delta = edit.qty - existing.qty;
        if (order.stock_locked && delta !== 0) {
          const v = findVariant(existing.variant_id);
          if (v) {
            if (delta > 0 && v.stock < delta) {
              throw new Error(`"${existing.product_name}" only has ${v.stock} more available.`);
            }
            v.stock -= delta;
          }
        }
        if (edit.qty > 0) {
          const price = Math.max(0, edit.unit_price_myr);
          nextItems.push({
            ...existing,
            qty: edit.qty,
            unit_price_myr: price,
            line_total_myr: Math.round(price * edit.qty * 100) / 100,
          });
        }
      }
      order.items = nextItems;
    }

    saveDemoProducts(products);

    const subtotal =
      Math.round(order.items.reduce((sum, it) => sum + it.line_total_myr, 0) * 100) / 100;
    const ship = Math.max(0, patch.shipping_fee_myr);
    const disc = Math.max(0, patch.discount_myr);
    order.status = patch.status;
    order.subtotal_myr = subtotal;
    order.shipping_fee_myr = ship;
    order.discount_myr = disc;
    order.total_myr = Math.max(0, Math.round((subtotal + ship - disc) * 100) / 100);
    order.courier = patch.courier.trim();
    order.tracking_number = patch.tracking_number.trim();
    order.admin_note = patch.admin_note;
    order.shipping_address = patch.shipping_address.trim();
    order.updated_at = new Date().toISOString();
    saveDemoOrders(orders);
  },

  async adminQuickUpdateVariant(
    productId: string,
    variantId: string,
    stock: number,
    priceMyr: number
  ): Promise<void> {
    const cleanStock = Math.max(0, Math.floor(stock));
    const cleanPrice = Math.max(0, Math.round(priceMyr * 100) / 100);
    const cleanSg = Math.round((cleanPrice / 3.3) * 100) / 100;
    const cleanPh = Math.round(cleanPrice * 13.5);
    const cleanTh = Math.round(cleanPrice * 8.2);

    if (this.isLiveMode() && supabase) {
      const { error } = await supabase
        .from('product_variants')
        .update({
          stock: cleanStock,
          price_myr: cleanPrice,
          price_sg: cleanSg,
          price_ph: cleanPh,
          price_th: cleanTh,
        })
        .eq('id', variantId);
      if (error) throw new Error(error.message);
      return;
    }

    const products = await loadDemoProducts();
    const p = products.find((x) => x.id === productId);
    if (!p) throw new Error('Product not found.');
    const v = p.variants.find((x) => x.id === variantId);
    if (!v) throw new Error('Variant not found.');
    v.stock = cleanStock;
    v.price_myr = cleanPrice;
    v.price_sg = cleanSg;
    saveDemoProducts(products);
  },

  async adminSaveProduct(product: Product, isNew: boolean): Promise<Product> {
    const clean = recomputeProductSummary(product);

    if (this.isLiveMode() && supabase) {
      const { error: pErr } = await supabase.from('products').upsert(
        {
          id: clean.id,
          parent_sku: clean.parent_sku,
          code: clean.code,
          name: clean.name,
          description: clean.description,
          category: clean.category,
          tags: clean.tags,
          is_nsfw: clean.is_nsfw,
          cover_image: clean.cover_image,
          images: clean.images,
          variation_label: clean.variation_label,
          sort_order: clean.sort_order,
          is_active: clean.is_active,
        },
        { onConflict: 'id' }
      );
      if (pErr) throw new Error(pErr.message);

      const variantRows = clean.variants.map((v) => {
        const myr = Number(v.price_myr || 0);
        return {
          id: v.id,
          product_id: clean.id,
          name: v.name || 'Standard',
          sku: v.sku || '',
          price_myr: myr,
          price_sg: Number(v.price_sg || 0) || Math.round((myr / 3.3) * 100) / 100,
          price_ph: Number(v.price_ph || 0) || Math.round(myr * 13.5),
          price_th: Number(v.price_th || 0) || Math.round(myr * 8.2),
          stock: Math.max(0, Math.floor(Number(v.stock || 0))),
          weight_kg: Number(v.weight_kg || 0.05),
          image: v.image || clean.cover_image,
        };
      });

      const { error: vErr } = await supabase
        .from('product_variants')
        .upsert(variantRows, { onConflict: 'id' });
      if (vErr) throw new Error(vErr.message);

      if (!isNew && variantRows.length > 0) {
        const keepIds = new Set(variantRows.map((v) => v.id));
        const { data: existingVars } = await supabase
          .from('product_variants')
          .select('id')
          .eq('product_id', clean.id);
        const toDelete = (existingVars || [])
          .map((x: { id: string }) => x.id)
          .filter((id: string) => !keepIds.has(id));
        if (toDelete.length > 0) {
          await supabase.from('product_variants').delete().in('id', toDelete);
        }
      }
      return clean;
    }

    const products = await loadDemoProducts();
    if (isNew) {
      products.unshift(clean);
    } else {
      const idx = products.findIndex((p) => p.id === clean.id);
      if (idx >= 0) products[idx] = clean;
      else products.unshift(clean);
    }
    saveDemoProducts(products);
    return clean;
  },

  async adminToggleProductActive(productId: string, isActive: boolean): Promise<void> {
    if (this.isLiveMode() && supabase) {
      const { error } = await supabase
        .from('products')
        .update({ is_active: isActive })
        .eq('id', productId);
      if (error) throw new Error(error.message);
      return;
    }
    const products = await loadDemoProducts();
    const p = products.find((x) => x.id === productId);
    if (p) {
      p.is_active = isActive;
      saveDemoProducts(products);
    }
  },

  async uploadImage(file: File): Promise<string> {
    if (this.isLiveMode() && supabase) {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await supabase.storage.from('shop-media').upload(path, file, {
        cacheControl: '31536000',
        upsert: false,
      });
      if (error) throw new Error(`Image upload failed: ${error.message}`);
      const { data } = supabase.storage.from('shop-media').getPublicUrl(path);
      return data.publicUrl;
    }

    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });
  },

  async adminBulkImportStockCsv(csvText: string): Promise<{ updated: number; skipped: number }> {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) throw new Error('CSV is empty or invalid.');

    const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/^\ufeff/, ''));
    const idxVariant = headers.indexOf('variant_id');
    const idxPrice = headers.indexOf('price_myr');
    const idxStock = headers.indexOf('stock');

    if (idxVariant === -1 || (idxPrice === -1 && idxStock === -1)) {
      throw new Error('CSV must include variant_id plus stock or price_myr columns.');
    }

    const updates: { id: string; stock?: number; price_myr?: number }[] = [];
    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i];
      const vid = (cols[idxVariant] || '').trim();
      if (!vid) continue;
      const item: { id: string; stock?: number; price_myr?: number } = { id: vid };
      if (idxStock !== -1 && cols[idxStock]?.trim() !== '') {
        const s = Number(cols[idxStock]);
        if (!Number.isNaN(s) && s >= 0) item.stock = Math.floor(s);
      }
      if (idxPrice !== -1 && cols[idxPrice]?.trim() !== '') {
        const pr = Number(cols[idxPrice]);
        if (!Number.isNaN(pr) && pr >= 0) item.price_myr = Math.round(pr * 100) / 100;
      }
      if (item.stock !== undefined || item.price_myr !== undefined) {
        updates.push(item);
      }
    }

    if (this.isLiveMode() && supabase) {
      let updated = 0;
      let skipped = 0;
      for (const u of updates) {
        const patch: Record<string, number> = {};
        if (u.stock !== undefined) patch.stock = u.stock;
        if (u.price_myr !== undefined) {
          patch.price_myr = u.price_myr;
          patch.price_sg = Math.round((u.price_myr / 3.3) * 100) / 100;
        }
        const { error } = await supabase.from('product_variants').update(patch).eq('id', u.id);
        if (error) skipped++;
        else updated++;
      }
      return { updated, skipped };
    }

    const products = await loadDemoProducts();
    const map = new Map<string, ProductVariant>();
    for (const p of products) {
      for (const v of p.variants) map.set(v.id, v);
    }
    let updated = 0;
    let skipped = 0;
    for (const u of updates) {
      const v = map.get(u.id);
      if (!v) {
        skipped++;
        continue;
      }
      if (u.stock !== undefined) v.stock = u.stock;
      if (u.price_myr !== undefined) {
        v.price_myr = u.price_myr;
        v.price_sg = Math.round((u.price_myr / 3.3) * 100) / 100;
      }
      updated++;
    }
    saveDemoProducts(products);
    return { updated, skipped };
  },

  async adminImportBundledShopeeCatalog(
    onProgress?: (msg: string) => void
  ): Promise<{ products: number; variants: number }> {
    const resp = await fetch('./data/catalog.json');
    if (!resp.ok) throw new Error('Could not load bundled catalog.json.');
    const json = (await resp.json()) as { products: Product[] };
    const allProducts = json.products || [];

    if (!this.isLiveMode() || !supabase) {
      saveDemoProducts(allProducts);
      return {
        products: allProducts.length,
        variants: allProducts.reduce((s, p) => s + p.variants.length, 0),
      };
    }

    const pRows = allProducts.map((p) => ({
      id: p.id,
      parent_sku: p.parent_sku || '',
      code: p.code || '',
      name: p.name,
      description: p.description || '',
      category: p.category || 'Collectibles & Others',
      tags: Array.isArray(p.tags) ? p.tags : [],
      is_nsfw: Boolean(p.is_nsfw),
      cover_image: p.cover_image || '',
      images: Array.isArray(p.images) ? p.images : [],
      variation_label: p.variation_label || '',
      sort_order: Number(p.sort_order || 0),
      is_active: true,
    }));

    const vRows = allProducts.flatMap((p) =>
      (p.variants || []).map((v) => ({
        id: v.id,
        product_id: p.id,
        name: v.name || 'Standard',
        sku: v.sku || '',
        price_myr: Number(v.price_myr || 0),
        price_sg: Number(v.price_sg || 0),
        stock: Math.max(0, Math.floor(Number(v.stock || 0))),
        weight_kg: Number(v.weight_kg || 0.05),
        image: v.image || p.cover_image || '',
      }))
    );

    const pBatchSize = 150;
    for (let i = 0; i < pRows.length; i += pBatchSize) {
      const slice = pRows.slice(i, i + pBatchSize);
      onProgress?.(`Uploading products ${Math.min(i + pBatchSize, pRows.length)} / ${pRows.length}...`);
      const { error } = await supabase.from('products').upsert(slice, { onConflict: 'id' });
      if (error) throw new Error(`Product import failed: ${error.message}`);
    }

    const vBatchSize = 200;
    for (let i = 0; i < vRows.length; i += vBatchSize) {
      const slice = vRows.slice(i, i + vBatchSize);
      onProgress?.(`Uploading variants ${Math.min(i + vBatchSize, vRows.length)} / ${vRows.length}...`);
      const { error } = await supabase
        .from('product_variants')
        .upsert(slice, { onConflict: 'id' });
      if (error) throw new Error(`Variant import failed: ${error.message}`);
    }

    return { products: pRows.length, variants: vRows.length };
  },

  resetDemoData(): void {
    Object.values(LS_KEYS).forEach((k) => localStorage.removeItem(k));
    demoCatalogMemoryCache = null;
  },
};

function csvEscape(value: string | number | boolean): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildCatalogCsv(products: Product[]): string {
  const header = [
    'product_id',
    'variant_id',
    'code',
    'category',
    'product_name',
    'variant_name',
    'sku',
    'price_myr',
    'price_sg',
    'stock',
    'is_active',
  ];
  const lines = [header.join(',')];
  for (const p of products) {
    for (const v of p.variants) {
      lines.push(
        [
          p.id,
          v.id,
          p.code,
          p.category,
          p.name,
          v.name,
          v.sku,
          v.price_myr.toFixed(2),
          v.price_sg.toFixed(2),
          v.stock,
          p.is_active ? 'TRUE' : 'FALSE',
        ]
          .map(csvEscape)
          .join(',')
      );
    }
  }
  return '\ufeff' + lines.join('\r\n');
}

export function buildShippingCsv(orders: Order[]): string {
  const paidOrders = orders.filter((o) => o.status === 'paid');
  const header = [
    'order_code',
    'receiver_name',
    'receiver_phone',
    'shipping_address',
    'items_summary',
    'total_myr',
    'customer_note',
    'admin_note',
  ];
  const lines = [header.join(',')];
  for (const o of paidOrders) {
    const summary = o.items
      .map((i) => `${i.product_name}${i.variant_name !== 'Standard' ? `[${i.variant_name}]` : ''} x${i.qty}`)
      .join(' | ');
    lines.push(
      [
        o.order_code,
        o.customer_name,
        o.customer_phone,
        o.shipping_address,
        summary,
        o.total_myr.toFixed(2),
        o.customer_note,
        o.admin_note,
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return '\ufeff' + lines.join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  }
  return rows;
}
