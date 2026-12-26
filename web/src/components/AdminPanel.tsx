import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Download,
  Edit3,
  Megaphone,
  MessageCircle,
  Package,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShoppingBag,
  Tag,
  Truck,
  Upload,
  Users,
} from 'lucide-react';
import {
  buildCatalogCsv,
  buildShippingCsv,
  dataService,
  downloadTextFile,
} from '../lib/dataService';
import {
  applyDiscount,
  buildDirectChatUrl,
  buildDiscordPromoText,
  buildSellerPaymentRequestUrl,
  buildSellerShippedNotifyUrl,
  buildStoreShareUrl,
  buildWhatsAppBroadcastText,
  formatDateTime,
  formatMoney,
  formatPercent,
} from '../lib/whatsapp';
import { formatPhoneDisplay } from '../lib/phone';
import { AdminOrderModal } from './AdminOrderModal';
import { AdminProductModal } from './AdminProductModal';
import {
  ORDER_STATUS_META,
  type Order,
  type OrderStatus,
  type Product,
  type StoreSettings,
  type UserProfile,
} from '../types';

interface AdminPanelProps {
  products: Product[];
  settings: StoreSettings;
  onRefreshCatalog: () => Promise<void>;
  onSettingsUpdated: (s: StoreSettings) => void;
  onBackToStore: () => void;
}

type AdminTab = 'orders' | 'products' | 'customers' | 'settings';

const DISCOUNT_PRESETS = [0, 10, 15, 20, 25, 30, 50];

export function AdminPanel({
  products,
  settings,
  onRefreshCatalog,
  onSettingsUpdated,
  onBackToStore,
}: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('orders');
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');

  // Orders filters & modal
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  // Products filters, inline draft edits, storewide sale & modal
  const [prodSearch, setProdSearch] = useState('');
  const [prodStockFilter, setProdStockFilter] = useState<
    'all' | 'in_stock' | 'out_of_stock' | 'hidden'
  >('all');
  const [prodPage, setProdPage] = useState(1);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [inlineDrafts, setInlineDrafts] = useState<
    Record<string, { stock: string; price: string }>
  >({});
  const [savingVariantId, setSavingVariantId] = useState<string | null>(null);

  // Storewide One-Click Discount controls
  const [quickDiscountInput, setQuickDiscountInput] = useState(
    String(settings.global_discount_percent || 0)
  );
  const [quickBannerInput, setQuickBannerInput] = useState(settings.sale_banner_text || '');
  const [savingDiscount, setSavingDiscount] = useState(false);
  const [importingCloud, setImportingCloud] = useState(false);
  const [importProgress, setImportProgress] = useState('');

  // Settings form
  const [settingsForm, setSettingsForm] = useState<StoreSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const loadAdminData = async () => {
    setLoading(true);
    try {
      const [ordList, custList] = await Promise.all([
        dataService.getAllOrders(),
        dataService.getAllCustomers(),
      ]);
      setOrders(ordList);
      setCustomers(custList);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load admin data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminData();
  }, []);

  useEffect(() => {
    setSettingsForm(settings);
    setQuickDiscountInput(String(settings.global_discount_percent || 0));
    setQuickBannerInput(settings.sale_banner_text || '');
  }, [settings]);

  const handleApplyStorewideDiscount = async (pct: number, customBanner?: string) => {
    const cleanPct = Math.min(90, Math.max(0, Math.round(pct * 100) / 100));
    setSavingDiscount(true);
    try {
      const next: StoreSettings = {
        ...settings,
        global_discount_percent: cleanPct,
        sale_banner_text: customBanner !== undefined ? customBanner.trim() : quickBannerInput.trim(),
      };
      const saved = await dataService.saveSettings(next);
      onSettingsUpdated(saved);
      showToast(
        cleanPct > 0
          ? `Storewide sale active: -${formatPercent(cleanPct)}% OFF applied to all ${products.length} products!`
          : 'Storewide discount cleared — all products restored to normal pricing.'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update discount');
    } finally {
      setSavingDiscount(false);
    }
  };

  const orderStats = useMemo(() => {
    const now = Date.now();
    let pending = 0;
    let paid = 0;
    let expired = 0;
    let revenue = 0;
    for (const o of orders) {
      if (o.status === 'pending_payment') {
        pending++;
        if (new Date(o.hold_expires_at).getTime() < now) expired++;
      } else if (o.status === 'paid') {
        paid++;
        revenue += o.total_myr;
      } else if (o.status === 'shipped' || o.status === 'completed') {
        revenue += o.total_myr;
      }
    }
    return { pending, paid, expired, revenue };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      if (!q) return true;
      return (
        o.order_code.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.customer_phone.toLowerCase().includes(q) ||
        o.tracking_number.toLowerCase().includes(q)
      );
    });
  }, [orders, orderStatusFilter, orderSearch]);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))).sort(),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (prodStockFilter === 'in_stock' && p.total_stock <= 0) return false;
      if (prodStockFilter === 'out_of_stock' && p.total_stock > 0) return false;
      if (prodStockFilter === 'hidden' && p.is_active) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.variants.some((v) => v.sku.toLowerCase().includes(q) || v.name.toLowerCase().includes(q))
      );
    });
  }, [products, prodSearch, prodStockFilter]);

  const PAGE_SIZE = 25;
  const totalProdPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const pagedProducts = filteredProducts.slice((prodPage - 1) * PAGE_SIZE, prodPage * PAGE_SIZE);

  useEffect(() => {
    setProdPage(1);
  }, [prodSearch, prodStockFilter]);

  const handleQuickSaveVariant = async (
    productId: string,
    variantId: string,
    fallbackStock: number,
    fallbackPrice: number
  ) => {
    const draft = inlineDrafts[variantId];
    const nextStock = draft ? Number(draft.stock) : fallbackStock;
    const nextPrice = draft ? Number(draft.price) : fallbackPrice;
    if (Number.isNaN(nextStock) || Number.isNaN(nextPrice)) return;
    setSavingVariantId(variantId);
    try {
      await dataService.adminQuickUpdateVariant(productId, variantId, nextStock, nextPrice);
      await onRefreshCatalog();
      setInlineDrafts((prev) => {
        const copy = { ...prev };
        delete copy[variantId];
        return copy;
      });
      showToast('Stock & base price saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingVariantId(null);
    }
  };

  const handleBulkCsvUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await dataService.adminBulkImportStockCsv(text);
      await onRefreshCatalog();
      showToast(`CSV import complete: ${res.updated} updated, ${res.skipped} skipped.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const saved = await dataService.saveSettings(settingsForm);
      onSettingsUpdated(saved);
      showToast('Store settings saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUploadQr = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await dataService.uploadImage(file);
      setSettingsForm((prev) => ({ ...prev, payment_qr_url: url }));
      showToast('QR image uploaded — click Save Settings to publish.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      e.target.value = '';
    }
  };

  const activeDisc = settings.global_discount_percent || 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToStore}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Store
          </button>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">Admin Dashboard</h1>
            <p className="text-xs text-slate-500">
              Manage reserved orders, storewide % sales, stock updates, CSV sync &amp; WhatsApp alerts
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={async () => {
            await Promise.all([loadAdminData(), onRefreshCatalog()]);
            showToast('Refreshed latest orders & inventory.');
          }}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-900"
        >
          {toast}
        </div>
      )}

      {/* Admin Tabs */}
      <nav aria-label="Admin sections" className="mt-5 flex flex-wrap gap-2">
        {(
          [
            { id: 'orders', label: `Orders (${orders.length})`, icon: ShoppingBag },
            { id: 'products', label: `Products & Stock (${products.length})`, icon: Package },
            { id: 'customers', label: `Customers (${customers.length})`, icon: Users },
            { id: 'settings', label: 'Store Settings', icon: Settings },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition ${
              tab === id
                ? 'bg-rose-600 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </nav>

      {/* ==================== TAB 1: ORDERS ==================== */}
      {tab === 'orders' && (
        <section className="mt-5 space-y-4">
          {/* 1-Click Traffic & Promo Kit for Discord / WhatsApp */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-emerald-50 p-4 shadow-xs">
            <div className="flex items-start gap-2.5">
              <Megaphone className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  1-Click Promo Kit (Bring Customers Directly to Your 0% Fee Store!)
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  Auto-includes your live store link, in-stock count, MY/SG/PH/TH support &amp; active{' '}
                  {activeDisc > 0 ? `-${formatPercent(activeDisc)}% OFF sale` : 'direct pricing'}.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const inStockCount = products.filter((p) => p.is_active && p.total_stock > 0).length;
                  await navigator.clipboard.writeText(buildDiscordPromoText(settings, inStockCount));
                  showToast('Copied Discord announcement! Paste directly into your Discord channel.');
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Copy className="h-3.5 w-3.5" /> Copy Discord Post
              </button>
              <button
                type="button"
                onClick={async () => {
                  const inStockCount = products.filter((p) => p.is_active && p.total_stock > 0).length;
                  await navigator.clipboard.writeText(
                    buildWhatsAppBroadcastText(settings, inStockCount)
                  );
                  showToast('Copied WhatsApp broadcast! Paste to your WhatsApp Status or customer chats.');
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" /> Copy WhatsApp Blast
              </button>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(buildStoreShareUrl());
                  showToast('Copied store URL!');
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                Copy URL
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="text-xs font-bold text-amber-800">Pending Payment (Locked)</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-950 tabular-nums">
                {orderStats.pending}
              </div>
              {orderStats.expired > 0 && (
                <div className="mt-1 text-xs font-semibold text-rose-700">
                  {orderStats.expired} past hold expiry
                </div>
              )}
            </div>
            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4">
              <div className="text-xs font-bold text-blue-800">Paid · Ready to Ship</div>
              <div className="mt-1 text-2xl font-extrabold text-blue-950 tabular-nums">
                {orderStats.paid}
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="text-xs font-bold text-emerald-800">Paid Revenue</div>
              <div className="mt-1 text-2xl font-extrabold text-emerald-950 tabular-nums">
                {formatMoney(orderStats.revenue)}
              </div>
            </div>
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-bold text-slate-600">Bulk Shipping Export</div>
              <button
                type="button"
                onClick={() => {
                  const csv = buildShippingCsv(orders);
                  downloadTextFile(
                    `pending-shipping-${new Date().toISOString().slice(0, 10)}.csv`,
                    csv
                  );
                  showToast('Exported paid orders CSV (ready for EasyParcel).');
                }}
                className="mt-2 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                Export Paid CSV (EasyParcel)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-60 flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                placeholder="Search order ID, buyer name, phone, tracking..."
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white ps-9 pe-3 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['pending_payment', 'Locked / Pending'],
                  ['paid', 'Paid'],
                  ['shipped', 'Shipped'],
                  ['completed', 'Completed'],
                  ['cancelled', 'Cancelled'],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setOrderStatusFilter(st)}
                  className={`min-h-10 rounded-xl px-3 text-xs font-bold transition ${
                    orderStatusFilter === st
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center text-sm text-slate-500">
              No orders match this filter yet. Orders placed by customers appear here instantly.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((order) => {
                const meta = ORDER_STATUS_META[order.status];
                const isExpired =
                  order.status === 'pending_payment' &&
                  new Date(order.hold_expires_at).getTime() < Date.now();
                return (
                  <article
                    key={order.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-base font-extrabold text-slate-900">
                            {order.order_code}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          {isExpired && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white">
                              <Clock className="h-3 w-3" /> Hold Expired
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-600">
                          <strong>{order.customer_name}</strong> ·{' '}
                          <a
                            href={buildDirectChatUrl(order.customer_phone)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-emerald-700 underline"
                          >
                            {formatPhoneDisplay(order.customer_phone)}
                          </a>{' '}
                          · {formatDateTime(order.created_at)}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          Address: {order.shipping_address}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-extrabold text-rose-600 tabular-nums">
                          {formatMoney(order.total_myr)}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          Items {formatMoney(order.subtotal_myr)} + Ship{' '}
                          {formatMoney(order.shipping_fee_myr)}
                          {order.discount_myr > 0 ? ` - Disc ${formatMoney(order.discount_myr)}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="my-3 flex flex-wrap gap-2">
                      {order.items.map((it) => (
                        <div
                          key={it.id}
                          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                        >
                          <img src={it.image} alt="" className="h-8 w-8 rounded object-cover" />
                          <div className="max-w-56">
                            <div className="truncate font-semibold text-slate-800">
                              {it.product_name}
                            </div>
                            <div className="text-slate-500 tabular-nums">
                              {it.variant_name !== 'Standard' ? `${it.variant_name} · ` : ''}
                              {formatMoney(it.unit_price_myr)} × <strong>{it.qty}</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {(order.tracking_number || order.admin_note || order.customer_note) && (
                      <div className="mb-3 space-y-1 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        {order.tracking_number && (
                          <div className="font-semibold text-emerald-800">
                            🚚 {order.courier || 'Courier'}: {order.tracking_number}
                          </div>
                        )}
                        {order.customer_note && <div>Buyer Note: {order.customer_note}</div>}
                        {order.admin_note && (
                          <div className="text-slate-500">Admin Note: {order.admin_note}</div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingOrder(order)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-700"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit Order / Tracking
                      </button>

                      {order.status === 'pending_payment' && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              await dataService.adminUpdateOrder(order.id, {
                                status: 'paid',
                                shipping_fee_myr: order.shipping_fee_myr,
                                discount_myr: order.discount_myr,
                                courier: order.courier,
                                tracking_number: order.tracking_number,
                                admin_note: order.admin_note,
                                shipping_address: order.shipping_address,
                              });
                              await loadAdminData();
                              showToast(`Order ${order.order_code} marked as Paid.`);
                            }}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-bold text-white hover:bg-blue-700"
                          >
                            <Check className="h-3.5 w-3.5" /> Mark Paid
                          </button>

                          <a
                            href={buildSellerPaymentRequestUrl(order, settings)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" /> WhatsApp Payment
                          </a>

                          <button
                            type="button"
                            onClick={async () => {
                              if (
                                !window.confirm(
                                  `Cancel ${order.order_code} and restore locked stock back to inventory?`
                                )
                              )
                                return;
                              await dataService.adminCancelOrderReleaseStock(
                                order.id,
                                'Unpaid hold released'
                              );
                              await Promise.all([loadAdminData(), onRefreshCatalog()]);
                              showToast(`Order ${order.order_code} cancelled — stock restored.`);
                            }}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Cancel &amp; Release Stock
                          </button>
                        </>
                      )}

                      {(order.status === 'paid' || order.status === 'shipped') && (
                        <a
                          href={buildSellerShippedNotifyUrl(order, settings)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          <Truck className="h-3.5 w-3.5" /> WhatsApp Tracking
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 2: PRODUCTS & STOCK ==================== */}
      {tab === 'products' && (
        <section className="mt-5 space-y-4">
          {/* 1-Click Cloud Import Banner when live Supabase DB doesn't have full 1,152 catalog yet */}
          {dataService.isLiveMode() && products.length < 100 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
              <div>
                <div className="text-sm font-extrabold text-emerald-950">
                  Sync All 1,152 Shopee Products to Live Cloud Database
                </div>
                <p className="mt-0.5 text-xs text-emerald-800">
                  {importProgress ||
                    `Currently ${products.length} products in cloud DB. Click once to upload all 1,152 products & 1,884 SKUs from your Shopee export (~5 seconds).`}
                </p>
              </div>
              <button
                type="button"
                disabled={importingCloud}
                onClick={async () => {
                  setImportingCloud(true);
                  setImportProgress('Starting import...');
                  try {
                    const res = await dataService.adminImportBundledShopeeCatalog(setImportProgress);
                    await onRefreshCatalog();
                    showToast(
                      `Successfully imported ${res.products} products & ${res.variants} variants to live Supabase!`
                    );
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Cloud import failed.');
                  } finally {
                    setImportingCloud(false);
                    setImportProgress('');
                  }
                }}
                className="min-h-11 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                {importingCloud ? 'Importing...' : '1-Click Import All 1,152 Products'}
              </button>
            </div>
          )}

          {/* ONE-CLICK STOREWIDE % DISCOUNT CONTROL PANEL */}
          <div className="rounded-2xl border border-rose-200 bg-gradient-to-r from-rose-50 via-white to-amber-50 p-4 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Tag className="h-4 w-4 text-rose-600" />
                  <h2 className="text-sm font-extrabold text-slate-900">
                    One-Click Storewide % Discount (Non-Destructive)
                  </h2>
                  {activeDisc > 0 ? (
                    <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-extrabold text-white">
                      ACTIVE: -{formatPercent(activeDisc)}% OFF ALL
                    </span>
                  ) : (
                    <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                      Normal Pricing (0%)
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Instantly discount all {products.length} products by a percentage (e.g. -20%). Original base prices stay untouched — switch back to 0% anytime!
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {DISCOUNT_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  disabled={savingDiscount}
                  onClick={() => handleApplyStorewideDiscount(pct)}
                  className={`min-h-10 rounded-xl px-3.5 text-xs font-extrabold transition ${
                    activeDisc === pct
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'border border-slate-300 bg-white text-slate-800 hover:border-rose-400 hover:text-rose-700'
                  }`}
                >
                  {pct === 0 ? 'Normal (0%)' : `-${pct}% OFF`}
                </button>
              ))}

              <div className="flex flex-wrap items-center gap-1.5 border-s border-slate-200 ps-2">
                <label htmlFor="custom-disc-pct" className="visually-hidden">
                  Custom discount percentage
                </label>
                <div className="relative">
                  <input
                    id="custom-disc-pct"
                    type="number"
                    min="0"
                    max="90"
                    step="1"
                    value={quickDiscountInput}
                    onChange={(e) => setQuickDiscountInput(e.target.value)}
                    className="min-h-10 w-20 rounded-xl border border-slate-300 bg-white ps-3 pe-7 text-xs font-bold tabular-nums"
                  />
                  <Percent className="pointer-events-none absolute end-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>
                <input
                  type="text"
                  aria-label="Optional custom sale banner text"
                  placeholder="Optional banner (e.g. Grand Opening -20%!)"
                  value={quickBannerInput}
                  onChange={(e) => setQuickBannerInput(e.target.value)}
                  className="min-h-10 w-56 rounded-xl border border-slate-300 bg-white px-3 text-xs"
                />
                <button
                  type="button"
                  disabled={savingDiscount}
                  onClick={() =>
                    handleApplyStorewideDiscount(Number(quickDiscountInput) || 0, quickBannerInput)
                  }
                  className="min-h-10 rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  {savingDiscount ? 'Applying...' : 'Apply'}
                </button>
              </div>
            </div>
          </div>

          {/* Product Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingProduct(null);
                  setProductModalOpen(true);
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-rose-700"
              >
                <Plus className="h-4 w-4" /> Add Product
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile(
                    `catalog-stock-${new Date().toISOString().slice(0, 10)}.csv`,
                    buildCatalogCsv(products)
                  );
                  showToast('Exported catalog CSV. Edit stock/price_myr in Excel and re-import.');
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" /> Export Stock CSV
              </button>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-100">
                <Upload className="h-4 w-4" /> Import CSV Stock/Price
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleBulkCsvUpload}
                  className="visually-hidden"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  placeholder="Search title / code W0415 / SKU..."
                  value={prodSearch}
                  onChange={(e) => setProdSearch(e.target.value)}
                  className="min-h-10 w-60 rounded-xl border border-slate-300 ps-9 pe-3 text-sm"
                />
              </div>
              <select
                aria-label="Filter by stock status"
                value={prodStockFilter}
                onChange={(e) => setProdStockFilter(e.target.value as typeof prodStockFilter)}
                className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
              >
                <option value="all">All Products ({products.length})</option>
                <option value="in_stock">In Stock</option>
                <option value="out_of_stock">Out of Stock (0)</option>
                <option value="hidden">Hidden / Inactive</option>
              </select>
            </div>
          </div>

          {/* Responsive Product Table */}
          <div
            tabIndex={0}
            role="region"
            aria-label="Product and inventory table"
            className="admin-table-region rounded-2xl border border-slate-200 bg-white shadow-xs"
          >
            <table className="admin-table admin-table-stack text-left text-sm">
              <thead className="bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-4 py-3">Product</th>
                  <th className="border-b border-slate-200 px-3 py-3">
                    Quick Stock &amp; Base Price Edit
                    {activeDisc > 0 && (
                      <span className="ms-1.5 text-rose-600">
                        (Store shows -{formatPercent(activeDisc)}%)
                      </span>
                    )}
                  </th>
                  <th className="border-b border-slate-200 px-3 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedProducts.map((p) => (
                  <tr key={p.id} className={!p.is_active ? 'bg-slate-50/70 opacity-65' : ''}>
                    <td data-label="Product" className="max-w-sm px-4 py-3 align-top">
                      <div className="flex gap-3">
                        <img
                          src={p.cover_image}
                          alt=""
                          loading="lazy"
                          className="h-14 w-14 shrink-0 rounded-xl border border-slate-200 object-cover"
                        />
                        <div className="min-w-0">
                          <div className="line-clamp-2 font-semibold text-slate-900">{p.name}</div>
                          <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-slate-500">
                            {p.code && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-700">
                                {p.code}
                              </span>
                            )}
                            <span>{p.category}</span>
                            {p.is_nsfw && <span className="font-bold text-amber-700">18+</span>}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td data-label="Inventory & Price" className="px-3 py-3 align-top">
                      <div className="space-y-1.5">
                        {p.variants.slice(0, 6).map((v) => {
                          const draft = inlineDrafts[v.id];
                          const stockVal = draft ? draft.stock : String(v.stock);
                          const priceVal = draft ? draft.price : v.price_myr.toFixed(2);
                          const isDirty = Boolean(draft);
                          const liveSalePrice = applyDiscount(Number(priceVal) || 0, activeDisc);
                          return (
                            <div
                              key={v.id}
                              className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                            >
                              <span className="max-w-32 truncate font-semibold text-slate-700">
                                {v.name}
                              </span>
                              <label className="inline-flex items-center gap-1 text-slate-500">
                                Base RM
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={priceVal}
                                  onChange={(e) =>
                                    setInlineDrafts((prev) => ({
                                      ...prev,
                                      [v.id]: { stock: stockVal, price: e.target.value },
                                    }))
                                  }
                                  className="h-8 w-20 rounded border border-slate-300 bg-white px-1.5 text-xs font-semibold text-slate-900 tabular-nums"
                                />
                              </label>
                              {activeDisc > 0 && (
                                <span className="font-bold text-rose-600 tabular-nums">
                                  → RM {liveSalePrice.toFixed(2)}
                                </span>
                              )}
                              <label className="inline-flex items-center gap-1 text-slate-500">
                                Stock
                                <input
                                  type="number"
                                  min="0"
                                  value={stockVal}
                                  onChange={(e) =>
                                    setInlineDrafts((prev) => ({
                                      ...prev,
                                      [v.id]: { stock: e.target.value, price: priceVal },
                                    }))
                                  }
                                  className="h-8 w-16 rounded border border-slate-300 bg-white px-1.5 text-xs font-bold text-slate-900 tabular-nums"
                                />
                              </label>
                              {isDirty && (
                                <button
                                  type="button"
                                  disabled={savingVariantId === v.id}
                                  onClick={() =>
                                    handleQuickSaveVariant(p.id, v.id, v.stock, v.price_myr)
                                  }
                                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                                >
                                  <Save className="h-3 w-3" /> Save
                                </button>
                              )}
                            </div>
                          );
                        })}
                        {p.variants.length > 6 && (
                          <p className="text-xs text-slate-500">
                            +{p.variants.length - 6} more options — click Edit to view all
                          </p>
                        )}
                      </div>
                    </td>

                    <td data-label="Actions" className="px-3 py-3 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProduct(p);
                            setProductModalOpen(true);
                          }}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await dataService.adminToggleProductActive(p.id, !p.is_active);
                            await onRefreshCatalog();
                            showToast(p.is_active ? 'Product hidden from store.' : 'Product is now active.');
                          }}
                          className="min-h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          {p.is_active ? 'Hide' : 'Publish'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalProdPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                {filteredProducts.length} products · Page {prodPage} / {totalProdPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={prodPage <= 1}
                  onClick={() => setProdPage((x) => Math.max(1, x - 1))}
                  className="min-h-10 rounded-xl border border-slate-300 bg-white px-3.5 font-bold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={prodPage >= totalProdPages}
                  onClick={() => setProdPage((x) => Math.min(totalProdPages, x + 1))}
                  className="min-h-10 rounded-xl border border-slate-300 bg-white px-3.5 font-bold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 3: CUSTOMERS ==================== */}
      {tab === 'customers' && (
        <section className="mt-5">
          <div
            tabIndex={0}
            role="region"
            aria-label="Registered customers directory"
            className="admin-table-region rounded-2xl border border-slate-200 bg-white shadow-xs"
          >
            <table className="admin-table admin-table-stack text-left text-sm">
              <thead className="bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-4 py-3">WhatsApp Phone</th>
                  <th className="border-b border-slate-200 px-4 py-3">Name</th>
                  <th className="border-b border-slate-200 px-4 py-3">Saved Address</th>
                  <th className="border-b border-slate-200 px-4 py-3">Role</th>
                  <th className="border-b border-slate-200 px-4 py-3">Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td data-label="Phone" className="px-4 py-3 font-mono font-bold text-slate-900">
                      {formatPhoneDisplay(c.phone)}
                    </td>
                    <td data-label="Name" className="px-4 py-3 text-slate-800">
                      {c.display_name || '-'}
                    </td>
                    <td data-label="Address" className="max-w-xs px-4 py-3 text-xs text-slate-600">
                      {c.default_address || 'Not saved yet'}
                    </td>
                    <td data-label="Role" className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          c.role === 'admin'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {c.role === 'admin' ? 'Admin' : 'Customer'}
                      </span>
                    </td>
                    <td data-label="Contact" className="px-4 py-3">
                      <a
                        href={buildDirectChatUrl(c.phone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ==================== TAB 4: SETTINGS ==================== */}
      {tab === 'settings' && (
        <section className="mt-5 max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="set-name" className="block text-xs font-bold text-slate-700">
                  Store Name
                </label>
                <input
                  id="set-name"
                  required
                  value={settingsForm.store_name}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, store_name: e.target.value }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label htmlFor="set-wa" className="block text-xs font-bold text-slate-700">
                  Seller WhatsApp Number (with country code, e.g. 601169567098)
                </label>
                <input
                  id="set-wa"
                  required
                  value={settingsForm.whatsapp_number}
                  onChange={(e) =>
                    setSettingsForm((p) => ({
                      ...p,
                      whatsapp_number: e.target.value.replace(/[^\d]/g, ''),
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="set-tag" className="block text-xs font-bold text-slate-700">
                Store Tagline
              </label>
              <input
                id="set-tag"
                value={settingsForm.store_tagline}
                onChange={(e) => setSettingsForm((p) => ({ ...p, store_tagline: e.target.value }))}
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="set-disc" className="block text-xs font-bold text-slate-700">
                  Storewide Discount (% OFF, 0–90)
                </label>
                <input
                  id="set-disc"
                  type="number"
                  min="0"
                  max="90"
                  step="1"
                  value={settingsForm.global_discount_percent}
                  onChange={(e) =>
                    setSettingsForm((p) => ({
                      ...p,
                      global_discount_percent: Math.min(90, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="set-banner" className="block text-xs font-bold text-slate-700">
                  Custom Sale Banner Text (Optional)
                </label>
                <input
                  id="set-banner"
                  placeholder="e.g. Grand Opening Sale — 20% OFF All Cards!"
                  value={settingsForm.sale_banner_text}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, sale_banner_text: e.target.value }))
                  }
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="set-hold" className="block text-xs font-bold text-slate-700">
                  Stock Hold Duration (Hours)
                </label>
                <input
                  id="set-hold"
                  type="number"
                  min="1"
                  max="168"
                  value={settingsForm.hold_hours}
                  onChange={(e) =>
                    setSettingsForm((p) => ({
                      ...p,
                      hold_hours: Math.max(1, Number(e.target.value) || 24),
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="set-ship" className="block text-xs font-bold text-slate-700">
                  Default Shipping (RM)
                </label>
                <input
                  id="set-ship"
                  type="number"
                  step="0.5"
                  min="0"
                  value={settingsForm.default_shipping_myr}
                  onChange={(e) =>
                    setSettingsForm((p) => ({
                      ...p,
                      default_shipping_myr: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="set-free" className="block text-xs font-bold text-slate-700">
                  Free Shipping Over (RM, 0=Off)
                </label>
                <input
                  id="set-free"
                  type="number"
                  step="1"
                  min="0"
                  value={settingsForm.free_shipping_threshold_myr}
                  onChange={(e) =>
                    setSettingsForm((p) => ({
                      ...p,
                      free_shipping_threshold_myr: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="set-pay" className="block text-xs font-bold text-slate-700">
                Payment Instructions (Shown After Checkout)
              </label>
              <textarea
                id="set-pay"
                rows={3}
                value={settingsForm.payment_instructions}
                onChange={(e) =>
                  setSettingsForm((p) => ({ ...p, payment_instructions: e.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="set-qr" className="block text-xs font-bold text-slate-700">
                DuitNow / TNG Payment QR Image (Optional)
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="set-qr"
                  placeholder="Paste QR image URL or upload directly"
                  value={settingsForm.payment_qr_url}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, payment_qr_url: e.target.value }))
                  }
                  className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-sm"
                />
                <label className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-800 hover:bg-slate-100">
                  <Upload className="h-4 w-4" /> Upload QR
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadQr}
                    className="visually-hidden"
                  />
                </label>
              </div>
            </div>

            <div>
              <label htmlFor="set-discord" className="block text-xs font-bold text-slate-700">
                Discord Invite URL
              </label>
              <input
                id="set-discord"
                value={settingsForm.discord_url}
                onChange={(e) => setSettingsForm((p) => ({ ...p, discord_url: e.target.value }))}
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              {!dataService.isLiveMode() && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('Reset local demo data to initial Shopee catalog?')) {
                      dataService.resetDemoData();
                      window.location.reload();
                    }
                  }}
                  className="min-h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Reset Local Demo Data
                </button>
              )}
              <button
                type="submit"
                disabled={savingSettings}
                className="ms-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-600 px-6 text-sm font-bold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingSettings ? 'Saving...' : 'Save Store Settings'}
              </button>
            </div>
          </form>
        </section>
      )}

      <AdminOrderModal
        order={editingOrder}
        settings={settings}
        onClose={() => setEditingOrder(null)}
        onSaved={async () => {
          await Promise.all([loadAdminData(), onRefreshCatalog()]);
          showToast('Order updated and inventory synced.');
        }}
      />

      <AdminProductModal
        open={productModalOpen}
        product={editingProduct}
        categories={categories}
        onClose={() => setProductModalOpen(false)}
        onSaved={async () => {
          await onRefreshCatalog();
          showToast('Product saved.');
        }}
      />
    </div>
  );
}
