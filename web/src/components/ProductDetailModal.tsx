import { useEffect, useState } from 'react';
import { Check, Eye, Minus, Plus, Share2, ShieldAlert, ShoppingCart } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  applyDiscount,
  buildProductShareUrl,
  formatMoney,
  formatPercent,
  getVariantBasePrice,
} from '../lib/whatsapp';
import type { CurrencyMode, Product, ProductVariant } from '../types';

interface ProductDetailModalProps {
  product: Product | null;
  currency: CurrencyMode;
  discountPercent: number;
  nsfwUnlocked: boolean;
  onUnlockNsfw: () => void;
  onClose: () => void;
  onAddToCart: (product: Product, variant: ProductVariant, qty: number) => void;
  onOpenCart: () => void;
}

export function ProductDetailModal({
  product,
  currency,
  discountPercent,
  nsfwUnlocked,
  onUnlockNsfw,
  onClose,
  onAddToCart,
  onOpenCart,
}: ProductDetailModalProps) {
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [activeImage, setActiveImage] = useState<string>('');
  const [qty, setQty] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!product) return;
    const firstInStock = product.variants.find((v) => v.stock > 0) || product.variants[0];
    setSelectedVariantId(firstInStock?.id || '');
    setActiveImage(firstInStock?.image || product.cover_image || product.images[0] || '');
    setQty(1);
    setJustAdded(false);
    setCopiedLink(false);
  }, [product]);

  if (!product) {
    return (
      <ModalDialog open={false} onClose={onClose} title="" titleId="product-detail-title">
        <div />
      </ModalDialog>
    );
  }

  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) || product.variants[0];
  const gallery = Array.from(
    new Set(
      [
        selectedVariant?.image,
        product.cover_image,
        ...product.images,
        ...product.variants.map((v) => v.image),
      ].filter((u): u is string => Boolean(u))
    )
  );
  const isBlurred = product.is_nsfw && !nsfwUnlocked;
  const maxQty = selectedVariant?.stock || 0;
  const hasDiscount = discountPercent > 0;

  const basePrice = getVariantBasePrice(selectedVariant, currency);
  const salePrice = applyDiscount(basePrice, discountPercent);
  const saleMyr = applyDiscount(selectedVariant?.price_myr || 0, discountPercent);

  const handleSelectVariant = (v: ProductVariant) => {
    setSelectedVariantId(v.id);
    if (v.image) setActiveImage(v.image);
    setQty((curr) => Math.max(1, Math.min(curr, Math.max(1, v.stock))));
    setJustAdded(false);
  };

  const handleAdd = () => {
    if (!selectedVariant || selectedVariant.stock <= 0) return;
    onAddToCart(product, selectedVariant, qty);
    setJustAdded(true);
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(buildProductShareUrl(product.id));
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <ModalDialog
      open={Boolean(product)}
      onClose={onClose}
      title={product.code ? `${product.code} · Product Details` : 'Product Details'}
      subtitle={product.category}
      titleId="product-detail-title"
      maxWidthClass="max-w-4xl"
    >
      <div className="grid gap-6 md:grid-cols-2">
        {/* Left: Image gallery */}
        <div className="space-y-3">
          <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            {activeImage ? (
              <img
                src={activeImage}
                alt={product.name}
                className={`h-full w-full object-contain transition duration-300 ${
                  isBlurred ? 'scale-105 blur-xl' : ''
                }`}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">
                No image available
              </div>
            )}

            {hasDiscount && (
              <span className="absolute top-3 start-3 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-extrabold text-white shadow">
                -{formatPercent(discountPercent)}% OFF
              </span>
            )}

            {isBlurred && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/55 p-6 text-center text-white">
                <ShieldAlert className="mb-2 h-8 w-8 text-amber-300" />
                <p className="text-sm font-bold">18+ Mature Collector Card</p>
                <p className="mt-1 text-xs text-slate-200">Confirm you are 18+ to reveal full artwork</p>
                <button
                  type="button"
                  onClick={onUnlockNsfw}
                  className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-bold text-slate-900 shadow hover:bg-slate-100"
                >
                  <Eye className="h-4 w-4" />
                  I am 18+, Reveal Artwork
                </button>
              </div>
            )}
          </div>

          {gallery.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {gallery.slice(0, 10).map((imgUrl) => (
                <button
                  key={imgUrl}
                  type="button"
                  onClick={() => setActiveImage(imgUrl)}
                  className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-slate-50 transition ${
                    activeImage === imgUrl
                      ? 'border-rose-600 ring-2 ring-rose-200'
                      : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <img
                    src={imgUrl}
                    alt=""
                    loading="lazy"
                    className={`h-full w-full object-cover ${isBlurred ? 'blur-md' : ''}`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Info, variant picker & add to cart */}
        <div className="flex min-w-0 flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {product.tags.slice(0, 4).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600"
                    >
                      {tag}
                    </span>
                  ))}
                  {product.is_nsfw && (
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                      18+ NSFW
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" /> Link Copied!
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" /> Share Link
                    </>
                  )}
                </button>
              </div>
              <h2 className="mt-2 text-lg leading-snug font-bold text-slate-900">
                {product.name}
              </h2>
            </div>

            {/* Price & Stock Banner */}
            <div className="flex items-baseline justify-between rounded-xl bg-slate-50 px-4 py-3">
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-rose-600 tabular-nums">
                    {formatMoney(salePrice, currency)}
                  </span>
                  {hasDiscount && (
                    <span className="text-sm font-semibold text-slate-400 line-through tabular-nums">
                      {formatMoney(basePrice, currency)}
                    </span>
                  )}
                </div>
                {hasDiscount && (
                  <div className="mt-0.5 text-xs font-bold text-rose-600">
                    Storewide Sale · {formatPercent(discountPercent)}% OFF applied
                  </div>
                )}
                {currency !== 'MYR' && selectedVariant && (
                  <div className="text-xs text-slate-500 tabular-nums">
                    Settlement reference: {formatMoney(saleMyr, 'MYR')} (Intl shipping via WhatsApp)
                  </div>
                )}
              </div>
              <div className="text-right">
                {maxQty > 0 ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 tabular-nums">
                    In Stock · {maxQty} left
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600">
                    Sold Out
                  </span>
                )}
              </div>
            </div>

            {/* Variant Selector */}
            {product.variants.length > 1 && (
              <div>
                <div className="mb-2 text-xs font-bold tracking-wide text-slate-600 uppercase">
                  {product.variation_label || 'Select Option'} ({product.variants.length})
                </div>
                <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto pe-1">
                  {product.variants.map((v) => {
                    const active = v.id === selectedVariant?.id;
                    const soldOut = v.stock <= 0;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => handleSelectVariant(v)}
                        className={`min-h-10 rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition ${
                          active
                            ? 'border-rose-600 bg-rose-50 text-rose-700 ring-1 ring-rose-600'
                            : soldOut
                              ? 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                              : 'border-slate-300 bg-white text-slate-800 hover:border-slate-500'
                        }`}
                      >
                        <span>{v.name}</span>
                        <span className="ms-1.5 text-[11px] opacity-75 tabular-nums">
                          ({v.stock > 0 ? `${v.stock} left` : 'Out'})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quantity Picker */}
            {maxQty > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-700">Quantity</span>
                <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="flex h-11 w-11 items-center justify-center text-slate-700 hover:bg-slate-100"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-10 text-center text-sm font-bold tabular-nums">{qty}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
                    className="flex h-11 w-11 items-center justify-center text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={maxQty <= 0}
                onClick={handleAdd}
                className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {justAdded ? (
                  <>
                    <Check className="h-4 w-4" /> Added to Cart
                  </>
                ) : (
                  <>
                    <ShoppingCart className="h-4 w-4" />{' '}
                    {maxQty > 0 ? 'Add to Cart (Locks at Checkout)' : 'Out of Stock'}
                  </>
                )}
              </button>

              {justAdded && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCart();
                  }}
                  className="min-h-12 rounded-xl border border-emerald-600 bg-emerald-50 px-4 text-sm font-bold text-emerald-700 transition hover:bg-emerald-100"
                >
                  Checkout Now →
                </button>
              )}
            </div>

            {/* Description */}
            {product.description && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <h3 className="mb-1.5 text-xs font-bold text-slate-600 uppercase">Description</h3>
                <p className="max-h-48 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-slate-700">
                  {product.description}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
