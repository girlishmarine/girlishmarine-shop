import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Plus, Save, Trash2, Upload } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { dataService } from '../lib/dataService';
import type { Product, ProductVariant } from '../types';

interface AdminProductModalProps {
  open: boolean;
  product: Product | null;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_CATEGORIES = [
  'One Piece TCG',
  'Pokemon PTCG',
  'Yu-Gi-Oh! TCG',
  'Weiß Schwarz',
  'Classic Anime',
  'Other Anime TCG',
  'Accessories & Sleeves',
  'Badges & Merch',
  'Collectibles & Others',
];

export function AdminProductModal({
  open,
  product,
  categories,
  onClose,
  onSaved,
}: AdminProductModalProps) {
  const isNew = !product;
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [category, setCategory] = useState('One Piece TCG');
  const [description, setDescription] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [extraImagesText, setExtraImagesText] = useState('');
  const [isNsfw, setIsNsfw] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [variationLabel, setVariationLabel] = useState('Option');
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const allCategories = Array.from(new Set([...DEFAULT_CATEGORIES, ...categories]));

  useEffect(() => {
    if (!open) return;
    setError('');
    if (product) {
      setName(product.name);
      setCode(product.code);
      setCategory(product.category || 'One Piece TCG');
      setDescription(product.description);
      setCoverImage(product.cover_image);
      setExtraImagesText(
        product.images.filter((u) => u && u !== product.cover_image).join('\n')
      );
      setIsNsfw(product.is_nsfw);
      setIsActive(product.is_active);
      setVariationLabel(product.variation_label || 'Option');
      setVariants(product.variants.map((v) => ({ ...v })));
    } else {
      const pid = `p-${Date.now()}`;
      setName('');
      setCode('');
      setCategory('One Piece TCG');
      setDescription('This is a custom DIY card, not official.');
      setCoverImage('');
      setExtraImagesText('');
      setIsNsfw(false);
      setIsActive(true);
      setVariationLabel('Option');
      setVariants([
        {
          id: `${pid}-v1`,
          name: 'Standard',
          sku: '',
          price_myr: 50,
          price_sg: 16,
          price_ph: 675,
          price_th: 410,
          stock: 1,
          weight_kg: 0.05,
          image: '',
        },
      ]);
    }
  }, [open, product]);

  const handleUploadCover = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const url = await dataService.uploadImage(file);
      setCoverImage(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAddVariant = () => {
    const id = `v-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setVariants((prev) => [
      ...prev,
      {
        id,
        name: `Option ${prev.length + 1}`,
        sku: code || '',
        price_myr: prev[0]?.price_myr ?? 50,
        price_sg: prev[0]?.price_sg ?? 16,
        price_ph: prev[0]?.price_ph ?? 675,
        price_th: prev[0]?.price_th ?? 410,
        stock: 1,
        weight_kg: 0.05,
        image: '',
      },
    ]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a product title.');
      return;
    }
    if (variants.length === 0) {
      setError('At least one variant/option is required.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const pid = product?.id || `p-${Date.now()}`;
      const extraImgs = extraImagesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const allImgs = Array.from(new Set([coverImage.trim(), ...extraImgs].filter(Boolean)));
      const extractedTags = Array.from(name.matchAll(/\[([^\]]+)\]/g)).map((m) => m[1].trim());

      const payload: Product = {
        id: pid,
        parent_sku: product?.parent_sku || code.trim(),
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim(),
        category,
        tags: extractedTags.length ? extractedTags : product?.tags || [category],
        is_nsfw: isNsfw,
        cover_image: coverImage.trim() || allImgs[0] || '',
        images: allImgs,
        variation_label: variationLabel.trim(),
        variants: variants.map((v) => {
          const myr = Math.max(0, Number(v.price_myr) || 0);
          return {
            ...v,
            product_id: pid,
            name: v.name.trim() || 'Standard',
            price_myr: myr,
            price_sg: Number(v.price_sg) > 0 ? Number(v.price_sg) : Math.round((myr / 3.3) * 100) / 100,
            price_ph: Number(v.price_ph) > 0 ? Number(v.price_ph) : Math.round(myr * 13.5),
            price_th: Number(v.price_th) > 0 ? Number(v.price_th) : Math.round(myr * 8.2),
            stock: Math.max(0, Math.floor(Number(v.stock) || 0)),
            image: v.image.trim() || coverImage.trim(),
          };
        }),
        min_price_myr: 0,
        max_price_myr: 0,
        min_price_sg: 0,
        min_price_ph: 0,
        min_price_th: 0,
        total_stock: 0,
        sort_order: product?.sort_order ?? -Date.now() % 100000,
        is_active: isActive,
      };

      await dataService.adminSaveProduct(payload, isNew);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={isNew ? 'Add New Product' : `Edit Product · ${product?.code || product?.id}`}
      subtitle="Upload cover photos directly or paste image URLs; manage per-variant pricing and stock"
      titleId="admin-product-title"
      maxWidthClass="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="prod-name" className="block text-xs font-bold text-slate-700">
              Product Title <span className="text-rose-600">*</span>
            </label>
            <input
              id="prod-name"
              required
              placeholder="e.g. [DIY CARD][One Piece TCG] Bunny Girl BOA-W0415"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="prod-code" className="block text-xs font-bold text-slate-700">
              Item Code (for search)
            </label>
            <input
              id="prod-code"
              placeholder="e.g. W0415"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="prod-cat" className="block text-xs font-bold text-slate-700">
              Category
            </label>
            <select
              id="prod-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            >
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-5 pb-2 sm:col-span-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 accent-rose-600"
              />
              Visible in Store (Active)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={isNsfw}
                onChange={(e) => setIsNsfw(e.target.checked)}
                className="h-4 w-4 accent-amber-600"
              />
              18+ Blur Shield (NSFW)
            </label>
          </div>
        </div>

        <div>
          <label htmlFor="prod-cover" className="block text-xs font-bold text-slate-700">
            Cover Image URL or Direct Upload
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="prod-cover"
              type="url"
              placeholder="https://... or upload from device"
              value={coverImage}
              onChange={(e) => setCoverImage(e.target.value)}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <label className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-100">
              <Upload className="h-4 w-4" />
              {uploading ? 'Uploading...' : 'Upload'}
              <input
                type="file"
                accept="image/*"
                onChange={handleUploadCover}
                className="visually-hidden"
              />
            </label>
          </div>
          {coverImage && (
            <img
              src={coverImage}
              alt="Cover preview"
              className="mt-2 h-24 w-24 rounded-xl border border-slate-200 object-cover"
            />
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-xs font-bold text-slate-700 uppercase">
              Options / Base Price (RM) / Stock ({variants.length})
            </label>
            <button
              type="button"
              onClick={handleAddVariant}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add Option
            </button>
          </div>
          <div className="space-y-2">
            {variants.map((v, idx) => (
              <div
                key={v.id}
                className="grid items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-12"
              >
                <div className="sm:col-span-4">
                  <span className="block text-[11px] font-semibold text-slate-500">Option Name</span>
                  <input
                    value={v.name}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                      )
                    }
                    className="mt-0.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <span className="block text-[11px] font-semibold text-slate-500">SKU</span>
                  <input
                    value={v.sku}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, sku: e.target.value } : x))
                      )
                    }
                    className="mt-0.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <span className="block text-[11px] font-semibold text-slate-500">Base Price (RM)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={v.price_myr}
                    onChange={(e) => {
                      const rm = Number(e.target.value) || 0;
                      setVariants((prev) =>
                        prev.map((x, i) =>
                          i === idx
                            ? { ...x, price_myr: rm, price_sg: Math.round((rm / 3.3) * 100) / 100 }
                            : x
                        )
                      );
                    }}
                    className="mt-0.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <span className="block text-[11px] font-semibold text-slate-500">Stock</span>
                  <input
                    type="number"
                    min="0"
                    value={v.stock}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, stock: Math.max(0, Number(e.target.value) || 0) } : x
                        )
                      )
                    }
                    className="mt-0.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold tabular-nums"
                  />
                </div>
                <div className="flex justify-end sm:col-span-1">
                  {variants.length > 1 && (
                    <button
                      type="button"
                      aria-label="Delete option"
                      onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                      className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="prod-desc" className="block text-xs font-bold text-slate-700">
            Description
          </label>
          <textarea
            id="prod-desc"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
        </div>

        <div>
          <label htmlFor="prod-extra-imgs" className="block text-xs font-bold text-slate-700">
            Gallery Image URLs (one URL per line, optional)
          </label>
          <textarea
            id="prod-extra-imgs"
            rows={2}
            value={extraImagesText}
            onChange={(e) => setExtraImagesText(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 font-mono text-xs"
          />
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
            disabled={saving || uploading}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-600 px-5 text-sm font-bold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Product'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
