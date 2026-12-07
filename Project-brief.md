# Project Brief

## Client
A Nigerian businessman selling **caps, fabrics (textiles) and luggage**. Brand name is a placeholder: **"Adaeze & Sons Trading"** (swap in Step 6.1).

## Goal
A fast, beautiful product-catalogue website. Visitors browse products, then order by **WhatsApp, phone or email**. No payments, cart, checkout, accounts or backend.

## Audience
Mostly Nigerian shoppers on phones (Android, mobile data). Pages must be light and fast.

## Pages
1. `index.html`: hero, category cards, featured/all products grid with filter and search, short "why us" strip, call-to-action.
2. `about.html`: story, values, photo.
3. `contact.html`: contact details, WhatsApp/phone/email buttons, contact form (saved to the Google Sheet with an email alert, via Apps Script).

## Core features
- Product grid rendered from `data/products.json` (name, category, price in ₦, description, image, availability).
- Category filter (All, Caps, Fabrics, Luggage) and text search.
- Product details modal (Bootstrap modal).
- "Order on WhatsApp" button per product (rule in CLAUDE.md).
- Floating WhatsApp button on every page.
- Shared navbar and footer on every page (loaded by JS from one source).

## Design direction: African style and ancestry
The look must feel unmistakably African, warm, proud and premium, never generic.
- **Palette (CSS variables):** deep earth brown `#2B1810`, terracotta `#C1440E`, kente gold `#E4A11B`, forest/Nigerian green `#1F6B3A`, indigo (adire) `#1B2A5C`, warm cream `#FBF4E6`, charcoal text.
- **Patterns:** Kente-inspired and Adire/Ankara-inspired geometric patterns built with CSS (`repeating-linear-gradient`, `conic-gradient`, inline SVG data-URIs). Use them as section dividers, navbar bottom border, footer top border, card corner accents and hero overlays. Keep patterns subtle behind text.
- **Typography:** bold display serif/slab for headings (e.g. "Playfair Display" or "Cormorant Garamond"), clean sans for body (e.g. "Poppins" or "DM Sans"). Google Fonts is allowed (ask-first rule satisfied by this brief).
- **Shapes:** arch-shaped image frames, rounded cards, patterned borders, adinkra-style small icons where useful.
- **Imagery:** warm, high-contrast photography; placeholders must use pattern-filled or gradient blocks, not grey boxes.
- **Tone of copy:** warm, confident, welcoming ("Wear your heritage", "From our loom to your wardrobe"). Light Nigerian-friendly touches (e.g. "Welcome", "E kaabo") sparingly.

## Motion: scroll animation best practice
- Use **`IntersectionObserver`** (no scroll listeners, no libraries) to add a `.is-visible` class once, then unobserve.
- Animate **only `opacity` and `transform`** (GPU-friendly); never animate width/height/top/left.
- Short, purposeful: 500–700ms, `cubic-bezier(.2,.7,.2,1)` easing; **stagger** siblings (60–100ms steps via a CSS variable `--i`).
- Patterns: fade-up for text and cards, scale-in for images, slide-in from sides for alternating rows, gentle parallax on hero pattern using CSS only or a throttled `requestAnimationFrame`.
- Default state hidden **only when JS is running** (add `js` class to `<html>`); content must stay visible without JS.
- **Respect `prefers-reduced-motion: reduce`**: disable transforms and show content immediately.
- No layout shift, no jank; hero content is never delayed behind an animation longer than 600ms.

## Technical constraints
See `CLAUDE.md`: HTML5, Bootstrap 5 CDN, Bootstrap Icons CDN, vanilla JS, no build tools. Google Fonts allowed for the two fonts above only.

## Contact details (placeholders in `js/config.js`)
WhatsApp `2348012345678`, phone `+234 801 234 5678`, email `hello@example.com`, city Lagos.

## Success criteria
Looks stunning on a 375px phone; loads fast; every product orderable in two taps; no console errors; passes basic accessibility (contrast, alt text, keyboard focus).
