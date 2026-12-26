import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Flame,
  Lock,
  LogOut,
  MessageCircle,
  Package,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  User,
} from 'lucide-react';
import { DEFAULT_SETTINGS, dataService } from './lib/dataService';
import { formatPhoneDisplay } from './lib/phone';
import {
  applyDiscount,
  buildDirectChatUrl,
  formatMoney,
  formatPercent,
  getProductMinBasePrice,
} from './lib/whatsapp';
import { AuthModal } from './components/AuthModal';
import { ProductDetailModal } from './components/ProductDetailModal';
import { CartCheckoutModal } from './components/CartCheckoutModal';
import { MyOrdersModal } from './components/MyOrdersModal';
import { AdminPanel } from './components/AdminPanel';
import {
  CURRENCY_META,
  type CartItem,
  type CurrencyMode,
  type Product,
  type ProductVariant,
  type StoreSettings,
  type UserProfile,
} from './types';

const CART_LS_KEY = 'tcg_vault_cart_v2';
const PAGE_SIZE = 36;

export function App() {
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [user, setUser] = useState<UserProfile | null>(null);

  const [view, setView] = useState<'store' | 'admin'>(() =>
    window.location.hash === '#/admin' ? 'admin' : 'store'
  );

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [inStockOnly, setInStockOnly] = useState(true);
  const [sortBy, setSortBy] = useState<'default' | 'price_asc' | 'price_desc' | 'stock_desc'>(
    'default'
  );
  const [currency, setCurrency] = useState<CurrencyMode>('MYR');
  const [nsfwUnlocked, setNsfwUnlocked] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Modals
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [myOrdersOpen, setMyOrdersOpen] = useState(false);
  const [quickAddedId, setQuickAddedId] = useState<string | null>(null);

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_LS_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(CART_LS_KEY, JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    const syncHash = () => {
      const h = window.location.hash;
      if (h === '#/admin') {
        setView('admin');
        setSelectedProduct(null);
      } else {
        setView('store');
        const m = h.match(/^#\/product\/(.+)$/);
        if (m && products.length > 0) {
          const targetId = decodeURIComponent(m[1]);
          const found = products.find((p) => p.id === targetId);
          setSelectedProduct(found || null);
        } else if (!m) {
          setSelectedProduct(null);
        }
      }
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, [products]);

  const openProduct = (product: Product) => {
    setSelectedProduct(product);
    window.location.hash = `#/product/${encodeURIComponent(product.id)}`;
  };

  const closeProduct = () => {
    setSelectedProduct(null);
    if (window.location.hash.startsWith('#/product/')) {
      window.location.hash = '#/';
    }
  };

  const navigate = (next: 'store' | 'admin') => {
    window.location.hash = next === 'admin' ? '#/admin' : '#/';
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const refreshCatalog = useCallback(async () => {
    const list = await dataService.getCatalog();
    setProducts(list);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingCatalog(true);
      try {
        const [setData, prodData, currUser] = await Promise.all([
          dataService.getSettings(),
          dataService.getCatalog(),
          dataService.getCurrentUser(),
        ]);
        if (!active) return;
        setSettings(setData);
        setProducts(prodData);
        setUser(currUser);
        document.title = `${setData.store_name} — Ready-Stock Anime TCG Store`;
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : 'Failed to load store.');
      } finally {
        if (active) setLoadingCatalog(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Re-sync cart maxStock whenever catalog updates
  useEffect(() => {
    if (products.length === 0) return;
    const stockMap = new Map<string, ProductVariant>();
    for (const p of products) {
      for (const v of p.variants) stockMap.set(v.id, v);
    }
    setCart((prev) =>
      prev
        .map((it) => {
          const live = stockMap.get(it.variantId);
          if (!live) return it;
          return {
            ...it,
            priceMyr: live.price_myr,
            priceSg: live.price_sg,
            pricePh: live.price_ph,
            priceTh: live.price_th,
            maxStock: live.stock,
            qty: Math.min(it.qty, Math.max(1, live.stock)),
          };
        })
        .filter((it) => it.maxStock > 0)
    );
  }, [products]);

  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of activeProducts) {
      if (inStockOnly && p.total_stock <= 0) continue;
      map.set(p.category, (map.get(p.category) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [activeProducts, inStockOnly]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeProducts.filter((p) => {
      if (inStockOnly && p.total_stock <= 0) return false;
      if (selectedCategory !== 'ALL' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        p.variants.some((v) => v.name.toLowerCase().includes(q) || v.sku.toLowerCase().includes(q))
      );
    });

    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.min_price_myr - b.min_price_myr);
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.min_price_myr - a.min_price_myr);
    }
    if (sortBy === 'stock_desc') {
      return [...list].sort((a, b) => b.total_stock - a.total_stock);
    }
    return list;
  }, [activeProducts, inStockOnly, selectedCategory, searchQuery, sortBy]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchQuery, selectedCategory, inStockOnly, sortBy]);

  const displayedProducts = filteredProducts.slice(0, visibleCount);
  const totalCartItems = cart.reduce((s, i) => s + i.qty, 0);
  const discPct = settings.global_discount_percent || 0;
  const cartSubtotalMyr =
    Math.round(cart.reduce((s, i) => s + applyDiscount(i.priceMyr, discPct) * i.qty, 0) * 100) / 100;

  const handleAddToCart = (product: Product, variant: ProductVariant, qty: number) => {
    if (variant.stock <= 0) return;
    setCart((prev) => {
      const existing = prev.find((i) => i.variantId === variant.id);
      if (existing) {
        const nextQty = Math.min(variant.stock, existing.qty + qty);
        return prev.map((i) =>
          i.variantId === variant.id ? { ...i, qty: nextQty, maxStock: variant.stock } : i
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          variantId: variant.id,
          productName: product.name,
          variantName: variant.name,
          sku: variant.sku,
          code: product.code,
          image: variant.image || product.cover_image,
          priceMyr: variant.price_myr,
          priceSg: variant.price_sg,
          pricePh: variant.price_ph,
          priceTh: variant.price_th,
          qty: Math.min(variant.stock, qty),
          maxStock: variant.stock,
        },
      ];
    });
    setQuickAddedId(product.id);
    setTimeout(() => setQuickAddedId((curr) => (curr === product.id ? null : curr)), 1400);
  };

  const handleUpdateCartQty = (variantId: string, nextQty: number) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((i) => i.variantId !== variantId));
    } else {
      setCart((prev) =>
        prev.map((i) =>
          i.variantId === variantId ? { ...i, qty: Math.min(i.maxStock, nextQty) } : i
        )
      );
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[#f7f6f2] text-slate-900">
      {/* Storewide Sale Top Banner */}
      {discPct > 0 && (
        <div className="bg-gradient-to-r from-rose-600 via-red-600 to-amber-600 px-4 py-2 text-center text-xs font-extrabold tracking-wide text-white shadow-xs sm:text-sm">
          <span className="inline-flex items-center gap-1.5">
            <Flame className="h-4 w-4 shrink-0" />
            {settings.sale_banner_text ||
              `STOREWIDE SALE — ${formatPercent(discPct)}% OFF ALL ITEMS! Discount applied automatically at checkout.`}
          </span>
        </div>
      )}

      {/* Demo notice only when Supabase env vars are absent */}
      {!dataService.isLiveMode() && (
        <div className="bg-slate-900 px-4 py-1.5 text-center text-xs text-slate-200">
          Local Demo Mode ({products.length} imported products) · Connect Supabase env keys for live multi-device sync
        </div>
      )}

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => navigate('store')}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-sm">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
                {settings.store_name}
              </div>
              <div className="hidden truncate text-xs text-slate-500 sm:block">
                {settings.store_tagline}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <select
              aria-label="Display currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyMode)}
              className="min-h-10 rounded-xl border border-slate-200 bg-slate-50 px-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              {(Object.keys(CURRENCY_META) as CurrencyMode[]).map((cur) => (
                <option key={cur} value={cur}>
                  {CURRENCY_META[cur].flag} {CURRENCY_META[cur].shortLabel}
                </option>
              ))}
            </select>

            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={() => navigate(view === 'admin' ? 'store' : 'admin')}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition ${
                  view === 'admin'
                    ? 'bg-slate-900 text-white'
                    : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{view === 'admin' ? 'Storefront' : 'Admin'}</span>
              </button>
            )}

            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => setMyOrdersOpen(true)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Package className="h-4 w-4 text-rose-600" />
                  <span className="hidden sm:inline">My Orders</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await dataService.signOut();
                    setUser(null);
                    if (view === 'admin') navigate('store');
                  }}
                  title={`Signed in as ${formatPhoneDisplay(user.phone)} · Sign out`}
                  className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden md:inline">{formatPhoneDisplay(user.phone)}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                <User className="h-4 w-4" />
                <span>Sign In</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`Open cart with ${totalCartItems} items`}
              className="relative inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700"
            >
              <ShoppingCart className="h-4 w-4" />
              <span className="hidden sm:inline">Cart</span>
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-[11px] font-extrabold text-rose-600 tabular-nums">
                {totalCartItems}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {view === 'admin' && user?.role === 'admin' ? (
          <AdminPanel
            products={products}
            settings={settings}
            onRefreshCatalog={refreshCatalog}
            onSettingsUpdated={(s) => {
              setSettings(s);
              document.title = `${s.store_name} — Ready-Stock Anime TCG Store`;
            }}
            onBackToStore={() => navigate('store')}
          />
        ) : (
          <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
            {/* Compact Store Flow Strip */}
            <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-semibold text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-rose-600" />
                  1. Checkout to <strong>lock stock for {settings.hold_hours}h</strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                  2. Send order to WhatsApp for payment
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Package className="h-3.5 w-3.5 text-blue-600" />
                  3. Fast dispatch with tracking number
                </span>
              </div>
              <div className="flex items-center gap-2">
                {settings.discord_url && (
                  <a
                    href={settings.discord_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-8 items-center rounded-lg bg-indigo-50 px-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                  >
                    Discord
                  </a>
                )}
                <a
                  href={buildDirectChatUrl(settings.whatsapp_number, 'Hi, I have a question about a card in your store!')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp Us
                </a>
              </div>
            </section>

            {/* Semantic <search> Filter Bar */}
            <search className="mb-5 space-y-3">
              <form
                onSubmit={(e) => e.preventDefault()}
                className="flex flex-wrap items-center gap-2.5"
              >
                <div className="relative min-w-64 flex-1">
                  <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <label htmlFor="store-search" className="visually-hidden">
                    Search cards by code, title, or series
                  </label>
                  <input
                    id="store-search"
                    name="q"
                    type="search"
                    enterKeyHint="search"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="Search card code (e.g. W0415), character, One Piece, Pokemon, sleeves..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="min-h-12 w-full rounded-xl border border-slate-300 bg-white ps-10 pe-4 text-sm text-slate-900 shadow-2xs placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-rose-600"
                  />
                </div>

                <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 shadow-2xs">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => setInStockOnly(e.target.checked)}
                    className="h-4 w-4 accent-rose-600"
                  />
                  In Stock Only
                </label>

                <select
                  aria-label="Sort products"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="min-h-12 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 shadow-2xs"
                >
                  <option value="default">Newest First</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="stock_desc">Most Stock First</option>
                </select>

                <button
                  type="button"
                  onClick={() => setNsfwUnlocked((v) => !v)}
                  className={`inline-flex min-h-12 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition ${
                    nsfwUnlocked
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {nsfwUnlocked ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                  {nsfwUnlocked ? '18+ Shown' : '18+ Blur On'}
                </button>
              </form>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  className={`min-h-9 rounded-full px-3.5 text-xs font-bold transition ${
                    selectedCategory === 'ALL'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                  }`}
                >
                  All Series ({activeProducts.filter((p) => !inStockOnly || p.total_stock > 0).length})
                </button>
                {categoryCounts.map(([cat, count]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-9 rounded-full px-3.5 text-xs font-bold transition ${
                      selectedCategory === cat
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    {cat} <span className="opacity-75 tabular-nums">({count})</span>
                  </button>
                ))}
              </div>
            </search>

            {/* Product Grid */}
            {loadingCatalog ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {Array.from({ length: 10 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : loadError ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-700">
                {loadError}
              </div>
            ) : displayedProducts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
                <p className="text-base font-bold text-slate-700">No matching products found</p>
                <p className="mt-1 text-sm text-slate-500">
                  Try another search keyword or turn off &quot;In Stock Only&quot; to browse the full archive.
                </p>
                {inStockOnly && (
                  <button
                    type="button"
                    onClick={() => setInStockOnly(false)}
                    className="mt-4 min-h-10 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white"
                  >
                    Show All Products (Including Sold Out)
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="mb-3 text-xs font-medium text-slate-500">
                  Showing{' '}
                  <strong className="text-slate-800 tabular-nums">{filteredProducts.length}</strong>{' '}
                  items
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                  {displayedProducts.map((product, index) => {
                    const isBlurred = product.is_nsfw && !nsfwUnlocked;
                    const singleVariant =
                      product.variants.length === 1 ? product.variants[0] : null;
                    const soldOut = product.total_stock <= 0;

                    const baseMin = getProductMinBasePrice(product, currency);
                    const saleMin = applyDiscount(baseMin, discPct);
                    const hasRange =
                      currency === 'MYR' && product.min_price_myr !== product.max_price_myr;

                    return (
                      <article
                        key={product.id}
                        className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
                      >
                        <button
                          type="button"
                          onClick={() => openProduct(product)}
                          className="relative aspect-square w-full overflow-hidden bg-slate-100 text-left"
                        >
                          {product.cover_image ? (
                            <img
                              src={product.cover_image}
                              alt={product.name}
                              {...(index < 2
                                ? { fetchPriority: 'high' as const }
                                : index >= 10
                                  ? { loading: 'lazy' as const }
                                  : {})}
                              className={`h-full w-full object-cover transition duration-300 group-hover:scale-[1.03] ${
                                isBlurred ? 'scale-110 blur-lg' : ''
                              } ${soldOut ? 'opacity-65 grayscale-[30%]' : ''}`}
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-xs text-slate-400">
                              No Image
                            </div>
                          )}

                          <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                            <div className="flex flex-col gap-1">
                              {product.code && (
                                <span className="rounded-lg bg-slate-900/80 px-2 py-0.5 font-mono text-[11px] font-bold text-white backdrop-blur-xs">
                                  {product.code}
                                </span>
                              )}
                              {discPct > 0 && !soldOut && (
                                <span className="w-fit rounded-lg bg-rose-600 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-xs">
                                  -{formatPercent(discPct)}%
                                </span>
                              )}
                            </div>
                            {soldOut ? (
                              <span className="rounded-lg bg-slate-800/85 px-2 py-0.5 text-[11px] font-bold text-white">
                                Sold Out
                              </span>
                            ) : (
                              <span className="rounded-lg bg-emerald-600/90 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                                Stock {product.total_stock}
                              </span>
                            )}
                          </div>

                          {isBlurred && (
                            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-slate-900/40 text-white">
                              <ShieldAlert className="h-6 w-6 text-amber-300" />
                              <span className="mt-1 rounded bg-slate-950/75 px-2 py-0.5 text-[11px] font-bold">
                                18+ Tap to View
                              </span>
                            </div>
                          )}

                          {product.variants.length > 1 && (
                            <span className="pointer-events-none absolute bottom-2 start-2 rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-bold text-slate-800 shadow-2xs">
                              {product.variants.length} Options
                            </span>
                          )}
                        </button>

                        <div className="flex flex-1 flex-col justify-between p-3">
                          <div>
                            <div className="text-[11px] font-semibold text-slate-500">
                              {product.category}
                            </div>
                            <button
                              type="button"
                              onClick={() => openProduct(product)}
                              className="mt-0.5 line-clamp-2 text-left text-xs leading-snug font-bold text-slate-900 hover:text-rose-600 sm:text-sm"
                            >
                              {product.name}
                            </button>
                          </div>

                          <div className="mt-3 flex items-end justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-base font-extrabold text-rose-600 tabular-nums">
                                {formatMoney(saleMin, currency)}
                                {hasRange ? '+' : ''}
                              </div>
                              {discPct > 0 && (
                                <div className="text-[11px] font-semibold text-slate-400 line-through tabular-nums">
                                  {formatMoney(baseMin, currency)}
                                </div>
                              )}
                            </div>

                            {soldOut ? (
                              <span className="text-xs font-semibold text-slate-400">Out</span>
                            ) : singleVariant ? (
                              <button
                                type="button"
                                onClick={() => handleAddToCart(product, singleVariant, 1)}
                                className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition ${
                                  quickAddedId === product.id
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-900 text-white hover:bg-rose-600'
                                }`}
                              >
                                {quickAddedId === product.id ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" /> Added
                                  </>
                                ) : (
                                  <>
                                    <ShoppingCart className="h-3.5 w-3.5" /> Add
                                  </>
                                )}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openProduct(product)}
                                className="inline-flex h-9 shrink-0 items-center rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:border-rose-500 hover:text-rose-600"
                              >
                                Options
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {visibleCount < filteredProducts.length && (
                  <div className="mt-8 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                      className="min-h-12 rounded-xl border border-slate-300 bg-white px-8 text-sm font-bold text-slate-800 shadow-2xs transition hover:border-slate-500 hover:bg-slate-50"
                    >
                      Load More ({filteredProducts.length - visibleCount} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>

      <footer className={`mt-10 border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500 ${totalCartItems > 0 && view === 'store' ? 'pb-24 sm:pb-6' : ''}`}>
        <div className="mx-auto max-w-7xl px-4">
          <p className="font-semibold text-slate-700">{settings.store_name}</p>
          <p className="mt-1">
            Instant Stock Reservation · WhatsApp Payment Confirmation · MY / SG / PH / TH Shipping
          </p>
        </div>
      </footer>

      {/* Mobile Floating Sticky Checkout Bar */}
      {view === 'store' && totalCartItems > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-md sm:hidden">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex min-h-12 w-full items-center justify-between rounded-xl bg-rose-600 px-4 text-sm font-extrabold text-white shadow-sm active:bg-rose-700"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              {totalCartItems} {totalCartItems === 1 ? 'item' : 'items'} ·{' '}
              <span className="tabular-nums">{formatMoney(cartSubtotalMyr, 'MYR')}</span>
            </span>
            <span>Checkout &amp; Lock →</span>
          </button>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => setUser(u)}
      />

      <ProductDetailModal
        product={selectedProduct}
        currency={currency}
        discountPercent={discPct}
        nsfwUnlocked={nsfwUnlocked}
        onUnlockNsfw={() => setNsfwUnlocked(true)}
        onClose={closeProduct}
        onAddToCart={handleAddToCart}
        onOpenCart={() => setCartOpen(true)}
      />

      <CartCheckoutModal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        currency={currency}
        user={user}
        settings={settings}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={(vid) => setCart((prev) => prev.filter((i) => i.variantId !== vid))}
        onClearCart={() => setCart([])}
        onOpenAuth={() => {
          setCartOpen(false);
          setAuthModalOpen(true);
        }}
        onOrderCreated={async () => {
          await refreshCatalog();
        }}
      />

      <MyOrdersModal
        open={myOrdersOpen}
        onClose={() => setMyOrdersOpen(false)}
        user={user}
        settings={settings}
      />
    </div>
  );
}
export default App;
