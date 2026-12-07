# CLAUDE.md

Instructions for Claude Code when working in this repository.

## Project summary

A simple product-catalogue website for a Nigerian businessman who sells **caps, fabrics (textiles) and luggage**. Customers browse products and order by contacting the seller on **WhatsApp, phone or email**. Categories: caps, fabrics, readymade, luggage. A product's Order button opens a one-item **order confirmation page** (`cart.html`: quantity + total) whose button opens WhatsApp. There is **no payment gateway, no multi-item cart, no checkout**. The only backend is a **Google Apps Script web app over a Google Sheet** (Phase 8), which powers a Google-sign-in-protected **admin dashboard** (`admin.html`) for products, stock, order requests, contact messages and business settings.

Full details: see `Project-brief.md`. Build order: see `Implementation-guide.md`.

## Build workflow: main agent + site-builder subagent (IMPORTANT)

The **main agent orchestrates**; the **`site-builder` subagent** (`.claude/agents/site-builder.md`) writes the code. The main agent does not write site code itself during the build.

For every step in `Implementation-guide.md`:

1. **Pick the step.** Read `PROGRESS.md` and choose the first step that isn't ✅ (or the step I name). Mark it 🔄.
2. **Delegate.** Hand the step to the `site-builder` subagent: *"Build Step <number> from Implementation-guide.md. Follow your instructions and return your report."* Give it **one step only**.
3. **Review the report.** Check the subagent stayed in scope, followed CLAUDE.md, and that the files it lists really changed (quick look at the diff). If something is wrong or missing, send it back to `site-builder` with specific fixes. Don't fix it yourself.
4. **Report to me and STOP.** Show me the subagent's report (short), add your own review notes in 1–3 lines, and ask: *"Approve Step <number>?"* Wait for my answer.
5. **On my approval:** run `git add . && git commit -m "Step <number>: <name>"`, mark the step ✅ in `PROGRESS.md`, then immediately start the next step (back to 1).
6. **If I request changes:** send my feedback to `site-builder` as a revision of the same step, then repeat steps 3–4.
7. Continue until every step is ✅ (Step 6.1 is done by me with real client content, so ask me to confirm it rather than delegating it. Step 7.1 is optional; ask before doing it.)

Rules:
- **Never start a new step while one is 🔄 awaiting approval.** Never batch several steps into one delegation.
- If the subagent reports **BLOCKED** or has **Questions**, bring them to me before doing anything else.
- `/next-step` (or `/next-step 3.2`) is a shortcut to run steps 1–4.

## General rules

- **Work one step at a time.** Do not jump ahead or build future steps "while you're at it".
- **Ask before** adding any new library, CDN, file outside the folder structure, or changing an earlier step's design decisions.
- Keep changes small and readable. Prefer editing existing files over creating new ones.
- If something in the brief is unclear, ask, don't guess.

## Tech stack (do not change without asking)

- HTML5 (semantic tags: `header`, `nav`, `main`, `section`, `footer`)
- CSS3 + **Bootstrap 5 via CDN** (no Tailwind, no React, no shadcn/ui)
- **Vanilla JavaScript** (ES6+, no jQuery, no frameworks, no build tools, no npm)
- Bootstrap Icons via CDN
- Product data in `data/products.json`
- Contact form posts to the Apps Script `submitMessage` action (saved to the Sheet + email alert; Formspree removed in Step 8.6)
- Backend (Phase 8 only): Google Apps Script web app + Google Sheet + Google Drive for images
- Admin login: Sign in with Google (`https://accounts.google.com/gsi/client`, admin page only); ID token verified server-side in Apps Script on every admin call
- Hosting: Vercel (static; `vercel.json` for response headers)

## Folder structure

```
/CLAUDE.md, /Project-brief.md, /Implementation-guide.md, /PROGRESS.md
/.claude/agents/site-builder.md
/.claude/commands/next-step.md
/index.html
/about.html
/contact.html
/cart.html          # one-item order confirmation, then WhatsApp
/admin.html         # admin dashboard (noindex, Google sign-in)
/css/style.css
/js/config.js        # seller contact details (phone, WhatsApp, email)
/js/products.js      # loading, rendering, filtering, searching products
/js/cart.js          # order confirmation page (reuses products.js helpers)
/js/main.js          # navbar, general page behaviour
/js/admin.js         # admin dashboard
/apps-script/Code.gs # backend source, pasted into the Sheet's Apps Script editor
/vercel.json         # Vercel response headers (admin page anti-framing)
/docs/               # guides (admin-setup-guide.md + .pdf)
/data/products.json
/images/             # logo, hero photo, product images (WebP preferred)
```

## Coding conventions

- 2-space indentation. Lowercase, hyphenated file and class names (`product-card`).
- Custom CSS goes in `css/style.css`. Use CSS variables in `:root` for brand colours and fonts. Don't edit Bootstrap files.
- Mobile-first: everything must look good on a ~375px wide phone screen first.
- JS: use `const`/`let`, `async/await` with `fetch`, small named functions, no inline `onclick` in HTML (use `addEventListener`).
- Never hard-code product cards in HTML. Always render from `products.json`.
- Seller contact details live **only** in `js/config.js` (defaults) and, from Step 8.2, the Sheet's `Settings` tab (overrides). Never repeat the phone number across files.
- Admin security: every admin action must go through `requireAdmin` in Apps Script; secrets and admin emails live only in Script Properties; render Sheet data in the admin UI with `textContent`, never raw HTML.
- All images: meaningful `alt` text, `loading="lazy"` (except the hero image).
- Prices in Naira, formatted like `₦15,000` (use `Intl.NumberFormat('en-NG')`).

## WhatsApp ordering rule

"Order" buttons must open:

```
https://wa.me/<WHATSAPP_NUMBER>?text=<encodeURIComponent(message)>
```

- Number in international format without `+` or spaces, e.g. `2348012345678`.
- Message example: `Hello, I'm interested in "Ankara Fabric – Blue" (₦15,000). Is it available?`
- Open in a new tab with `target="_blank" rel="noopener"`.

## Definition of done (each step)

- Works in Chrome on desktop and on a mobile-sized viewport.
- No errors in the browser console.
- Links and buttons work, and the layout doesn't break when resized.

## Running locally

No build step. Serve the folder (needed for `fetch` to load JSON):

```
npx serve .        # or: python3 -m http.server 8000
```