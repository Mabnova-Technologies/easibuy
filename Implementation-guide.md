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
