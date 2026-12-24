# Girlish Marine TCG — Live Storefront & GitHub Pages Guide

Your live Supabase project (**`girlishmarine-shop`** / `ap-southeast-1` Singapore) and local storefront are already connected and ready!

## Live Project Summary
- **Supabase Project URL**: `https://faykoicvhrxlprmmagho.supabase.co`
- **Seller WhatsApp & Auto-Admin Phone**: `+60 11-6956 7098` (`601169567098`)
- **Shopee Images Backed Up Locally**: `backup_images/` (3,390 / 3,391 images safely archived)

---

## Step 1 (30 seconds): Turn OFF "Confirm email" for Instant Phone + Password Sign-Up

1. Open Supabase Auth Providers directly:
   https://supabase.com/dashboard/project/faykoicvhrxlprmmagho/auth/providers
2. Click **Email** → Toggle **OFF** `Confirm email` → Click **Save**.
3. Now anyone can sign up with just their **WhatsApp phone number + password** in 3 seconds with RM 0 SMS fees!

---

## Step 2 (1 minute): Claim Your Admin Account & Import All 1,152 Products

1. Open your storefront (`http://localhost:4173/` locally, or your GitHub Pages URL once deployed).
2. Click **Sign In → New Account**, register with your WhatsApp number **`01169567098`** (Malaysia `+60`) and choose your admin password.
   - Because `601169567098` matches your seller WhatsApp in `store_settings`, you are **automatically granted Admin access**!
3. Click **Admin** in the top header → **Products & Stock** → Click the green **`1-Click Import All 1,152 Products`** button.
   - All 1,152 products & 1,884 SKUs from your Shopee export upload straight into Supabase in ~5 seconds!

---

## Step 3: Using One-Click Storewide % Discount (e.g. -20% OFF)

1. Go to **Admin → Products & Stock**.
2. At the top card (**One-Click Storewide % Discount**), click **`-20% OFF`** (or type any custom percentage `0–90%` + optional promo banner text and click **Apply**).
3. Every product card, product modal, cart subtotal, and server-side checkout RPC immediately applies the discount with original prices crossed out — and your original base prices remain untouched so switching back to `Normal (0%)` restores exact original prices anytime!

---

## Step 4: Free GitHub Pages Deployment (+ Optional ~RM 50/yr Custom Domain)

1. Create a GitHub repository (e.g. `girlishmarine-shop`) and push this project:
   ```powershell
   cd "d:\shoppe reversed shop"
   git init
   git add .
   git commit -m "Launch Girlish Marine TCG Store"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/girlishmarine-shop.git
   git push -u origin main
   ```
2. In your GitHub repo: **Settings → Secrets and variables → Actions → New repository secret**, add:
   - `VITE_SUPABASE_URL` = `https://faykoicvhrxlprmmagho.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = `sb_publishable_W8Z8c40aesqY7a3dy705DA_QZw8_79H`
3. In **Settings → Pages → Source**, choose **GitHub Actions**.
4. Wait ~1 minute and your free live store goes online at `https://YOUR_USERNAME.github.io/girlishmarine-shop/`!
5. *(Optional)* To bind a ~RM 50/yr custom domain (Cloudflare Registrar / Porkbun / Namecheap), enter it under **Settings → Pages → Custom domain** and add a `CNAME` record pointing to `YOUR_USERNAME.github.io`.

---

## Optional: Migrate Backed-Up Images to Cloudflare R2 (Free 10 GB)

Your 3,390 Shopee images are already saved in `backup_images/`. If you upload that folder to a public Cloudflare R2 bucket (e.g. `https://img.yourdomain.com`), run:

```powershell
python scripts/backup_images.py --rewrite-base https://img.yourdomain.com
```
Then click **1-Click Import All 1,152 Products** in Admin (or run `scripts/import_to_supabase.py`) to update all URLs to your own domain.
