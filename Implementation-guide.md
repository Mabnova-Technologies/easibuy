# Implementation Guide

Build in this order, one step at a time. Each step has a **Prompt** (the task) and a **Check** (acceptance criteria). Visual direction and motion rules live in `Project-brief.md`; follow them throughout.

---

## Phase 0: Foundation

### Step 0.1: Project skeleton
**Prompt:** Create the folder structure from CLAUDE.md: `index.html`, `about.html`, `contact.html`, `css/style.css`, `js/config.js`, `js/products.js`, `js/main.js`, `data/products.json` (empty array `[]`), `images/` (with a `.gitkeep`). Each HTML page is a valid HTML5 skeleton with viewport meta, title, Bootstrap 5 CSS/JS CDN, Bootstrap Icons CDN, the two Google Fonts from the brief, links to `css/style.css` and `js/main.js` (defer), and empty `<header>`, `<main>`, `<footer>` landmarks plus a placeholder `<h1>`. Add a `.gitignore`. No styling or features yet.
**Check:** all three pages open via `python3 -m http.server 8000` with no console errors; paths all resolve.

### Step 0.2: Config & brand variables
**Prompt:** In `js/config.js` define `SITE_CONFIG` (business name, WhatsApp number, phone, email, city, Formspree id placeholder). In `css/style.css` define `:root` variables for the palette, fonts, spacing, radius, shadows, and animation easing/duration from the brief. Add base styles (body, headings, links, buttons `.btn-brand`), the reusable African pattern utilities (`.pattern-kente`, `.pattern-adire`, `.divider-kente`) and the scroll-reveal system: `.reveal`, `.reveal-left`, `.reveal-scale`, `.is-visible`, stagger via `--i`, `prefers-reduced-motion` override, and an `IntersectionObserver` initializer in `js/main.js` (hidden state only when `html.js`).
**Check:** a temporary element with `.reveal` fades up on scroll; reduced-motion shows it instantly; patterns render; no numbers repeated outside `config.js`.

---

## Phase 1: Layout

### Step 1.1: Navbar
**Prompt:** Responsive Bootstrap navbar: logo/brand text, links (Home, Shop, About, Contact), WhatsApp CTA button, patterned kente bottom border, becomes solid with shadow after scrolling a little. Active link highlighting.
**Check:** collapses to hamburger at 375px; keyboard accessible; looks African-styled, not default Bootstrap.

### Step 1.2: Footer
**Prompt:** Footer with brand, short blurb, quick links, contact details (from config), social icon placeholders, patterned top border, copyright with current year.
**Check:** renders well on mobile and desktop; contact values come from `config.js`.

### Step 1.3: Share navbar & footer across pages
**Prompt:** Put the navbar and footer markup in one place (JS-injected partials in `js/main.js`, or `partials/` HTML fetched at load; prefer one JS template) so all three pages share it. Keep active-link logic.
**Check:** editing the template changes all pages; no flash of missing nav; works with local server.

---

## Phase 2: Home page

### Step 2.1: Hero section
**Prompt:** Full-width hero with warm gradient plus kente/adire pattern overlay, bold headline, subtext, two CTAs (Shop now, Order on WhatsApp), arch-framed hero image placeholder, subtle parallax and staggered entrance animation. Hero image is not lazy.
**Check:** readable contrast; animation under 600ms to first content; fine at 375px.

### Step 2.2: Category cards
**Prompt:** Three category cards (Caps, Fabrics, Luggage) with pattern-filled image areas, icons, hover lift, scroll-reveal stagger. Each links to the shop section filtered by that category (`#shop` + query/hash).
**Check:** cards stack on mobile, 3-up on desktop; links work.

---

## Phase 3: Products

### Step 3.1: Product data
**Prompt:** Fill `data/products.json` with 12 realistic sample products (4 per category): id, name, category, price (number), description, image path, inStock. Use Nigerian-relevant items (Aso-oke fabric, Ankara, Adire, Fila/Gele/Zanna caps, travel bags). Add placeholder image handling (pattern block) when image missing.
**Check:** valid JSON (`python3 -m json.tool`).

### Step 3.2: Render product grid
**Prompt:** In `js/products.js` fetch JSON with async/await and render cards into `#product-grid`, price via `Intl.NumberFormat('en-NG')` as `₦15,000`, lazy images with alt text, loading and error states, scroll-reveal stagger.
**Check:** no hard-coded cards; prices formatted; error message if fetch fails.

### Step 3.3: WhatsApp order button
**Prompt:** Each card gets "Order on WhatsApp" button following the WhatsApp rule in CLAUDE.md, number from `config.js`.
**Check:** opens `wa.me` link in new tab with pre-filled message including name and price.

### Step 3.4: Category filter
**Prompt:** Filter pills (All, Caps, Fabrics, Luggage), active state, reads initial category from URL hash/query, animates grid change smoothly.
**Check:** filtering works and combines with search later.

### Step 3.5: Search
**Prompt:** Search input filtering by name/description (debounced), combined with category filter, "no results" empty state with a WhatsApp "ask us" link.
**Check:** works together with filter; clear button.

### Step 3.6: Product details modal
**Prompt:** Clicking a card opens a Bootstrap modal with larger image, description, price, stock badge, and the WhatsApp/phone/email order buttons.
**Check:** accessible (focus trap, Esc closes); works at 375px.

---

## Phase 4: Other pages

### Step 4.1: About page
**Prompt:** Story section, values (3 icons), pattern dividers, photo placeholder in arch frame, CTA band; scroll-reveal with alternating left/right slides.
**Check:** matches African design language; responsive.

### Step 4.2: Contact page
**Prompt:** Contact cards (WhatsApp, phone, email, address/hours from config), Formspree form (name, email, message) with validation and success/error messages, map placeholder.
**Check:** form validates; submits to Formspree endpoint placeholder; buttons work.

---

## Phase 5: Polish

### Step 5.1: Floating WhatsApp button
**Prompt:** Fixed bottom-right WhatsApp button on all pages, gentle pulse (disabled for reduced motion), safe-area aware, no overlap with content.
**Check:** opens WhatsApp with a greeting; doesn't cover key buttons on mobile.

### Step 5.2: Performance & images
**Prompt:** Image sizing (`width`/`height` to prevent layout shift), `loading="lazy"`, WebP guidance, preconnect for CDNs/fonts, `font-display: swap`, remove unused CSS.
**Check:** no layout shift; hero fast.

### Step 5.3: SEO & sharing
**Prompt:** Unique titles/meta descriptions, Open Graph/Twitter tags, favicon, `lang="en-NG"`, JSON-LD LocalBusiness, `robots.txt`, `sitemap.xml`.
**Check:** tags present on all pages.

### Step 5.4: Accessibility & final review
**Prompt:** Audit contrast, focus styles, alt text, landmarks, heading order, skip link, reduced motion, touch target sizes; fix issues; run through the Definition of Done on all pages.
**Check:** keyboard-only navigation works; no console errors.

---

## Phase 6: Launch

### Step 6.1: Swap in real content
Done by the user with real client content: logo, name, contact numbers, photos, products, prices.

### Step 6.2: README & deploy
**Prompt:** Write `README.md` (how to run, edit products, change contact details, deploy to Netlify/Vercel/GitHub Pages) and add deploy config if needed.
**Check:** a non-developer can follow it.

---

## Phase 7 (optional)

### Step 7.1: Google Sheets product source
**Prompt:** Let the client edit products in Google Sheets (published CSV/JSON) with `products.json` as fallback.
**Check:** site works if the sheet is unreachable.

---

## Phase 8: Admin dashboard (Google Sheet + Apps Script)

Decisions (approved by the user): the Google Sheet is the database; one **Google Apps Script web app** (`apps-script/Code.gs`, deployed "Execute as: me", "Who has access: Anyone") is the only backend. Admin login is **Sign in with Google**: the browser gets an ID token and sends it with every admin request. Apps Script verifies it on every call (tokeninfo endpoint: `aud` = our client ID, `iss` is Google, not expired, `email_verified`, email on the `ADMIN_EMAILS` allowlist in Script Properties). **All protection is server-side.** `admin.html` itself is public but shows nothing until the server confirms the admin. Images and the logo go to a Google Drive folder. Contact messages replace Formspree. Best-sellers come from logged order requests that the admin marks Completed or Cancelled.

Rules for every Phase 8 step:
- Requests from the site to Apps Script use `fetch(apiUrl, { method: 'POST', body: JSON.stringify({ action, idToken?, ...data }) })` **without** a JSON Content-Type (plain text avoids a CORS preflight, which Apps Script can't answer). Responses are `{ ok: true, data }` or `{ ok: false, error }`.
- Never trust input: validate types and lengths server-side, and prefix any cell value that starts with `= + - @` with `'` (formula injection). In the admin UI, render all Sheet data with `textContent` or escaping, never as raw HTML (messages come from strangers).
- Secrets and allowlists live only in Apps Script **Script Properties**, never in the repo. `js/config.js` gets only public values (`apiUrl`, `googleClientId`).
- The public site must keep working if the API is down (fallback to `config.js` + `data/products.json`).

### Step 8.1: Apps Script backend foundation
**Prompt:** Create `apps-script/Code.gs` (source we paste into the Sheet's Apps Script editor) with: a `setup()` function that creates the tabs `Products`, `Orders`, `Messages`, `Settings` with header rows, creates the Drive image folder (id saved to Script Properties), and optionally imports the current `data/products.json` rows (a pasted JSON string); a `doPost` router + `doGet` for public reads; JSON response helpers; `requireAdmin(idToken)` that verifies the Google ID token as described above; a sheet-to-objects helper; the public `getCatalog` action (products + settings) cached in `CacheService` for ~5 minutes and cleared on any admin write; admin action `whoami`. Add `apiUrl` and `googleClientId` (empty placeholders) to `js/config.js`. Add a "Admin dashboard setup" section to `README.md`: create the Sheet, paste the script, run `setup()`, set Script Properties (`ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`), deploy the web app, create the OAuth Client ID (authorised JavaScript origins = the site's domain + localhost).
**Check:** `node --check` passes on a `.js` copy of Code.gs; no secrets in the repo; README steps can be followed by a non-developer; public site unchanged.

### Step 8.2: Public site reads from the Sheet
**Prompt:** In `js/products.js`, load products from `getCatalog` when `apiUrl` is set, falling back to `data/products.json` (this replaces the Step 7.1 published-CSV source; remove `productsSheetUrl` and its CSV code). Settings from the catalog (business name, tagline, logo URL, phone, WhatsApp, email, address, hours, social links) override `SITE_CONFIG` at runtime, then the navbar, footer (incl. social links: hide icons with no URL), contact page, floating WhatsApp button and cart page render from the merged config. Products with `inStock = false` still show as "Out of stock" (existing behaviour); products with `visible = false` are hidden. Cache the catalog in `sessionStorage` for the visit.
**Check:** with `apiUrl` empty the site behaves exactly as before; with the API down the site falls back without errors; no flash of wrong business name longer than the first load.

### Step 8.3: Admin login & dashboard shell
**Prompt:** Create `admin.html` + `js/admin.js` (+ admin styles in `css/style.css`). Load Google's script `https://accounts.google.com/gsi/client`, render the Sign in with Google button, send the credential to `whoami`; only on `ok` show the dashboard shell: sidebar/tab nav (Overview, Products, Orders, Messages, Settings), signed-in email, Sign out (`google.accounts.id.disableAutoSelect`, clear token). Keep the token in memory/`sessionStorage` only; when any call returns "unauthorised"/expired, return to the sign-in screen with a message. Add `<meta name="robots" content="noindex">`, keep `admin.html` out of `sitemap.xml`, and add `Disallow: /admin.html` to `robots.txt`. Not linked from the public navbar.
**Check:** a non-allowlisted Google account sees "Access denied" and no data; an allowlisted account sees the shell; works at 375px.

### Step 8.4: Product management
**Prompt:** Products tab: searchable/filterable table (cards on mobile) with image, name, category, price, stock, visibility; Add/Edit form in a modal (name, category from the 4 categories, price, description, image, in stock, visible); delete with confirmation; one-tap In stock / Out of stock toggle. Image upload: resize in the browser with `<canvas>` to max 1200px WebP (~0.8 quality), send base64 to an `uploadImage` admin action that saves to the Drive folder, shares it "anyone with the link: view" and returns a public image URL. Backend actions: `listProducts`, `saveProduct` (create/update, server assigns ids), `deleteProduct`, `setStock`, `uploadImage`; all through `requireAdmin` and the validation rules.
**Check:** add, edit, stock toggle and delete show up on the public site (after cache refresh); bad input is rejected server-side with a clear message.

### Step 8.5: Order tracking & best-sellers
**Prompt:** On `cart.html`, when the customer taps "Order on WhatsApp", fire-and-forget a public `logOrder` call (product id, name, quantity, unit price, total, timestamp) without delaying WhatsApp (`navigator.sendBeacon` or a non-awaited fetch). Server re-reads the price from the Products sheet (never trusts the client price) and stores status `Requested`. Admin Orders tab: list newest first, filter by status, mark `Completed` / `Cancelled`. Overview tab: cards for total products, out-of-stock count, open order requests, unread messages, completed-sales revenue; a "Best sellers" list ranked by completed quantity (with request counts), period filter (7 days / 30 days / all).
**Check:** an order tap creates a row even if WhatsApp opens immediately; best-sellers update after marking orders Completed; WhatsApp ordering still works with the API down.

### Step 8.6: Contact messages
**Prompt:** Switch the contact form from Formspree to a public `submitMessage` action (name, email/phone, message; length limits; hidden honeypot field; simple global rate limit with `CacheService`). Save to the `Messages` sheet and send a notification email to the business email with `MailApp`. Remove `formspreeId` and the Formspree code. Admin Messages tab: list (newest first, unread bold), open to read (marks read), mark unread, delete with confirmation, quick-reply links (mailto / WhatsApp). Render message text safely.
**Check:** a test message appears in the dashboard and the inbox; HTML in a message shows as plain text; the form shows success/error states.

### Step 8.7: Business settings
**Prompt:** Settings tab form: business name, tagline, logo (upload via `uploadImage`), WhatsApp number (validated: digits only, international format), phone display, email, address, city, hours, social links (Facebook, Instagram, TikTok, X; validated `https://` URLs, empty = hidden). `getSettings` / `saveSettings` admin actions write the `Settings` sheet (key/value rows). Public site picks them up via Step 8.2. Update footer markup to support the four social networks and the logo image.
**Check:** changing the business name, WhatsApp number and a social link in the dashboard updates the public site after cache refresh; invalid values are rejected.

### Step 8.8: Security review & admin guide
**Prompt:** Audit Phase 8: every admin action calls `requireAdmin`; no admin data in public responses (orders/messages never in `getCatalog`); input validation and formula-injection guard everywhere; safe rendering in `admin.js`; no secrets in the repo; error messages don't leak internals. Write the "Using the admin dashboard" section in `README.md` for the business owner (sign in, add a product, mark out of stock, handle orders, read messages, change settings, add another admin email, redeploy after script changes).
**Check:** a request with a missing, expired, wrong-audience or non-allowlisted token is refused for every admin action; README is understandable by a non-developer.
