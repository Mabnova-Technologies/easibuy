# Product Catalogue Website

A simple website for a seller of **caps, fabrics, readymade clothes and luggage**. Visitors browse the products, search and filter them, then tap **Order now**. That opens a short order page (`cart.html`) where they choose a quantity, see the total, and tap **Order on WhatsApp**, which opens WhatsApp with the product, quantity and total already typed in. There is also a Contact page with a message form, phone and email.

There is no payment and no database: the order page only confirms one item before WhatsApp. It is just a folder of files, so it is cheap and easy to host.

---

## 1. See the site on your computer

Browsers will not load the product list if you simply double-click `index.html`. You need to start a tiny local server first.

1. Install [Python](https://www.python.org/downloads/) if you do not have it (on Windows, tick "Add Python to PATH" during install).
2. Open a terminal **inside this folder**.
   - Windows: right-click in the folder and choose **Git Bash Here**.
   - Mac: open Terminal, type `cd ` and drag the folder into the window, press Enter.
3. Type ONE of these and press Enter:

   | Computer | Command |
   |---|---|
   | Windows (Git Bash) | `python -m http.server 8000` (or `py -m http.server 8000`) |
   | Mac | `python3 -m http.server 8000` |

4. Open your browser and go to **http://localhost:8000**
5. The terminal will print nothing. That is normal. Leave it open while you work.
6. Press **Ctrl+C** in the terminal to stop the server.

After you change a file, refresh the browser page (Ctrl+Shift+R forces a full refresh).

---

## 2. Change contact details

Open **`js/config.js`**. This is the only file you edit for contact details. The whole site (buttons, footer, Contact page) updates from it.

| Setting | What to put | Example |
|---|---|---|
| `businessName` | Shop name | `"Adaeze & Sons Trading"` |
| `tagline` | Short line under the name | `"Caps, Fabrics, Readymade & Luggage"` |
| `whatsappNumber` | Number in international format: country code, no `+`, no spaces, no leading 0 | `"2348012345678"` |
| `phoneDisplay` | How the number looks on screen | `"+234 801 234 5678"` |
| `phoneLink` | Number used when someone taps to call (with `+`, no spaces) | `"+2348012345678"` |
| `email` | Email address | `"hello@example.com"` |
| `city`, `country` | Location | `"Lagos"`, `"Nigeria"` |
| `address` | Shop address | `"Shop 12, Balogun Market"` |
| `hours` | Opening hours | `"Mon to Sat, 8am to 6pm"` |
| `formspreeId` | Code that makes the Contact form send you email (see below) | `"xyzabcde"` |

Keep the quote marks and commas exactly as they are. Only change the text between the quotes.

**WhatsApp number tip:** a Nigerian number `0801 234 5678` becomes `2348012345678` (drop the first 0, add 234 at the front).

### Getting a Formspree ID (so the Contact form works)

1. Go to [formspree.io](https://formspree.io) and create a free account.
2. Click **New Form**, give it a name and enter the email where you want messages delivered.
3. Formspree shows a form link like `https://formspree.io/f/xyzabcde`. The last part (`xyzabcde`) is your ID.
4. Paste it into `formspreeId` in `js/config.js`.
5. The first real submission asks you to confirm your email in Formspree. Do this once.

---

## 3. Add, edit or remove products

Products live in **`data/products.json`**. Each product looks like this:

```json
{
  "id": 1,
  "name": "Fila Cap – Classic Red",
  "category": "caps",
  "price": 6500,
  "description": "Short description shown on the card.",
  "image": "images/products/fila-cap-classic-red.webp",
  "inStock": true
}
```

| Field | Meaning |
|---|---|
| `id` | A unique number. Never reuse one. |
| `name` | Product name (also used in the WhatsApp message). |
| `category` | Must be exactly `"caps"`, `"fabrics"`, `"readymade"` or `"luggage"` (lowercase). |
| `price` | A plain number in Naira. Write `6500`, not `₦6,500` and not `"6500"`. |
| `description` | One or two sentences. |
| `image` | Path to the picture (see below). |
| `inStock` | `true` or `false` (no quotes). When `false`, the card shows "Out of stock". |

**To add a product:** copy a whole product block (from `{` to `}`), paste it after the last one, add a comma between blocks, and change the values. Do not put a comma after the very last block.

**To remove a product:** delete its whole block, and fix the commas.

**Check your work:** a missing comma is the most common mistake and makes the product list disappear. Paste the file into [jsonlint.com](https://jsonlint.com) if the products stop showing.

### Product photos

- Save pictures in **`images/products/`** (create the folder if it is not there).
- Use the **WebP** format (small and fast). Free converter: [squoosh.app](https://squoosh.app).
- Recommended size: **640 x 480 pixels** (landscape).
- The file name must match the `image` path in `products.json` exactly, including capitals and hyphens. Example: `images/products/fila-cap-classic-red.webp`.
- If a picture is missing, the site shows a coloured pattern instead, so nothing breaks.

---

## 4. Change the brand colours

Open **`css/style.css`**. Near the top is a block called `:root` with the colours:

```css
--earth: #2B1810;
--terracotta: #C1440E;
--gold: #E4A11B;
--green: #1F6B3A;
--indigo: #1B2A5C;
--cream: #FBF4E6;
```

Change the code after the colon (for example `#C1440E`) to a new colour code. Find codes at [htmlcolorcodes.com](https://htmlcolorcodes.com). Change only these lines and the whole site follows.

---

## 5. Before you launch: replace the placeholder content (Step 6.1)

The site comes with sample text. Replace it with the real business details:

1. **`js/config.js`**: business name, WhatsApp, phone, email, address, hours, Formspree ID (section 2 above).
2. **The business name in the 3 pages** (`index.html`, `about.html`, `contact.html`). Search for `Adaeze` in each file and replace it in:
   - the `<title>` line,
   - the `description` and `og:title` / `og:description` / `og:site_name` lines at the top,
   - the `index.html` block starting `<script type="application/ld+json">` (name, description, city). This is what Google reads about your business.
3. **Hero and About page wording**: edit the text directly in `index.html` and `about.html`.
4. **Social media links**: open `js/main.js`, find the footer section with `aria-label="Facebook"`, `"Instagram"` and `"TikTok"`. Replace each `href="#"` with the real page link, for example `href="https://instagram.com/yourshop"`. Delete a whole `<li>...</li>` line if you do not use that platform.
5. **Real product photos and products** (section 3).

---

## 6. Put the site on the internet

Every option below is free for a site like this. You upload the whole folder; there is nothing to install or build.

### Option A: Netlify (easiest, drag and drop)

1. Create a free account at [netlify.com](https://www.netlify.com).
2. Go to **Add new site** and choose **Deploy manually** (the drag-and-drop box).
3. Drag this whole project folder into the box.
4. In about a minute you get a link like `https://something.netlify.app`. To update the site later, drag the folder in again from the site's **Deploys** tab.

### Option B: GitHub Pages

1. Create a free account at [github.com](https://github.com) and make a new repository.
2. Upload all the files of this folder to it (keep `index.html` at the top level, not inside another folder).
3. Open the repository **Settings**, then **Pages**.
4. Under **Branch**, choose `main` and the `/ (root)` folder, then **Save**.
5. After a minute or two the site is live at `https://<your-username>.github.io/<repository-name>/`.

### Option C: Vercel

1. Create a free account at [vercel.com](https://vercel.com) (signing in with GitHub is simplest).
2. Click **Add New**, then **Project**, and import your GitHub repository.
3. Leave all settings as they are (no build command, no framework) and click **Deploy**.
4. You get a link like `https://something.vercel.app`.

All three can use your own domain name (for example `www.yourshop.com`) from their settings pages.

---

## 7. After the site is live: checklist

Do these once you know your final web address (for example `https://www.yourshop.com`).

- [ ] **`sitemap.xml`**: replace every `https://YOUR-DOMAIN.example` with your real address (3 places).
- [ ] **`robots.txt`**: replace the `# TODO` comment line with `Sitemap: https://www.yourshop.com/sitemap.xml`.
- [ ] **`index.html`, `about.html`, `contact.html`**: near the top of each file (line 14) a comment says `TODO (deploy): add og:url and og:image`. Replace it with these lines, using that page's own address and a real picture (a 1200 x 630 image works best):

  ```html
  <meta property="og:url" content="https://www.yourshop.com/">
  <meta property="og:image" content="https://www.yourshop.com/images/share.jpg">
  <link rel="canonical" href="https://www.yourshop.com/">
  ```

  For `about.html` and `contact.html` use `https://www.yourshop.com/about.html` and `.../contact.html`. These make links look good when shared on WhatsApp and Facebook.
- [ ] **WhatsApp**: on your phone, tap every "Order on WhatsApp" button (hero, product cards, About, Contact) and confirm the right chat opens with the product name filled in.
- [ ] **Contact form**: send one real test message and confirm it reaches your email (confirm the Formspree email first, see section 2).
- [ ] **Phone and email links**: tap "Call us" and "Send email" on your phone.
- [ ] Look at the site on a phone and on a computer and check every page.

---

## What is in the folder

| File or folder | Purpose |
|---|---|
| `index.html`, `about.html`, `contact.html` | The main pages |
| `cart.html` | Order page: one product, quantity and total, then WhatsApp |
| `css/style.css` | Look and colours |
| `js/config.js` | **Your contact details** |
| `js/products.js` | Shows, filters and searches products |
| `js/cart.js` | The order page (`cart.html`) |
| `js/main.js` | Menu, footer, contact form behaviour |
| `data/products.json` | **Your product list** |
| `images/` | Pictures (product photos go in `images/products/`) |
| `sitemap.xml`, `robots.txt` | Help Google find the site |

---

## Google Sheets (optional)

You can edit products in a Google Sheet instead of the JSON file.

1. Make a sheet with these headings in row 1, in any order: `id`, `name`, `category`, `price`, `description`, `image`, `inStock`.
   - `category` must be `caps`, `fabrics`, `readymade` or `luggage`.
   - `price` can be `15000` or `₦15,000`.
   - `inStock` is `TRUE` or `FALSE` (`yes`/`1` also work).
   - `image` can be left blank (the site then looks for `images/products/<product-name>.webp`).
   - Rows without a name or a valid category/price are ignored.
2. In Google Sheets: **File > Share > Publish to web**, choose the sheet tab and **Comma-separated values (.csv)**, then **Publish**. Copy the link.
3. Paste the link into `productsSheetUrl` in `js/config.js`.
4. Changes in the sheet can take a few minutes to appear on the site.

If the sheet is empty or cannot be reached, the site automatically uses `data/products.json`. To switch the sheet off, set `productsSheetUrl: ''`.

## Licence

Proprietary, all rights reserved. See [LICENSE](LICENSE). Built for a client; not open source.
