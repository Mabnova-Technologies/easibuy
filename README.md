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
| `logoUrl` | Optional logo picture: a link starting with `https://`, or a picture in the site's `images/` folder. Empty shows the diamond icon | `'images/logo.webp'` |
| `facebookUrl`, `instagramUrl`, `tiktokUrl`, `xUrl` | Social page links for the footer icons (must start with `https://`). `'#'` shows a placeholder icon, `''` hides it | `'https://instagram.com/yourshop'` |

Keep the quote marks and commas exactly as they are. Only change the text between the quotes.

If the admin dashboard is connected (see [Google Sheets (optional)](#google-sheets-optional)), values filled in on the Sheet's **Settings** tab take priority over this file.

**WhatsApp number tip:** a Nigerian number `0801 234 5678` becomes `2348012345678` (drop the first 0, add 234 at the front).

### Changing business details (admin dashboard)

Once the admin dashboard is connected, you do not need to edit any file to change your business details. Sign in at `admin.html` and open the **Settings** tab:

- **Business:** name, tagline and logo (tap **Upload logo**; the picture is made smaller and saved in your Google Drive).
- **Contact:** WhatsApp number (you can type `0801 234 5678` or `+234 801 234 5678`; it is saved as `2348012345678`), phone number, email, address, city and opening hours.
- **Social links:** Facebook, Instagram, TikTok and X. An empty box hides that icon in the footer.

Leave a box empty to use the value from `js/config.js` (shown in grey in the empty box). Press **Save settings**. The website shows the change within about 5 minutes, for new visits: a browser tab that is already open keeps the old details until it is closed.

These stay in `js/config.js` only, because the dashboard cannot change them: `country`, `apiUrl` and `googleClientId`. `phoneLink` (the number used when someone taps to call) is worked out from the phone number you enter in Settings. Keep the rest of `js/config.js` up to date too: the website uses it whenever the Google Sheet cannot be reached.

### The Contact page message form

The form on the Contact page works through the admin dashboard (see [Admin dashboard setup](#admin-dashboard-setup)). No other service or account is needed.

- **Until `apiUrl` is filled in** in `js/config.js`, the Contact page shows **WhatsApp**, **Call us** and **Email us** buttons where the form would be, so customers can still reach you.
- **Once it is connected**, each message is saved in the Sheet's **Messages** tab, shows up in the dashboard's **Messages** tab, and you get an email about it (see [Message emails](#message-emails)).
- Customers give their name, an email and/or a phone number (at least one, so you can reply), and their message.
- Spam protection is built in: a hidden trap field for robots, a limit of 10 messages a minute for the whole site, and repeated identical messages within 5 minutes are saved only once.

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

1. **`js/config.js`**: business name, WhatsApp, phone, email, address, hours (section 2 above).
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
3. Leave all settings as they are (no build command, no framework) and click **Deploy**. Keep `vercel.json` in the repository: it protects the admin page (see "Security notes").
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
- [ ] **Contact form**: send one real test message from the Contact page. Check it appears in the dashboard's **Messages** tab and that the notification email reaches your inbox (look in Spam the first time and mark it "Not spam").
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
| `apps-script/Code.gs` | Admin dashboard backend, pasted into the Google Sheet (see "Admin dashboard setup") |
| `sitemap.xml`, `robots.txt` | Help Google find the site |

---

## Google Sheets (optional)

You can manage products and business details from a Google Sheet instead of editing files. This is done through the **admin dashboard**: follow [Admin dashboard setup](#admin-dashboard-setup) below.

Once `apiUrl` in `js/config.js` is filled in:

- Products come from the Sheet's **Products** tab. Rows with `visible` set to `FALSE` are hidden; rows with `inStock` set to `FALSE` show as "Out of stock".
- Any value filled in on the **Settings** tab (business name, phone, WhatsApp, email, address, social links, logo) replaces the one in `js/config.js`. Change them from the dashboard's Settings tab (see [Changing business details](#changing-business-details-admin-dashboard)). Empty values keep the `js/config.js` value, except social links: an empty link hides that icon.
- Changes can take up to about 5 minutes to appear. A visitor who already has the site open sees them on their next visit (or after closing the tab).
- If the Sheet cannot be reached, the site automatically uses `js/config.js` and `data/products.json`, so keep those files up to date as a backup.

---

## Admin dashboard setup

> A fuller step-by-step version of this section, written for this site's Vercel deployment and with a test checklist and troubleshooting table, is in [docs/admin-setup-guide.md](docs/admin-setup-guide.md) (also as a [PDF](docs/admin-setup-guide.pdf)).

The admin dashboard lets you manage products, stock, order requests, messages and business details from a web page instead of editing files. Behind it is a **Google Sheet** (your database) and a small **Google Apps Script** program (the file `apps-script/Code.gs`) that runs inside that Sheet. You do this setup **once**. It takes about 30 minutes.

Use the Google account that should own the shop data (for example the business Gmail) for every step below.

### Step 1: Create the Google Sheet

1. Go to [sheets.new](https://sheets.new). A new, empty spreadsheet opens.
2. Click **Untitled spreadsheet** at the top left and name it, for example `Shop database`.

### Step 2: Paste the script

1. In the Sheet, click **Extensions > Apps Script**. A code editor opens in a new tab.
2. Click **Untitled project** at the top and rename it, for example `Shop backend`.
3. In the editor, select all the code in `Code.gs` (Ctrl+A) and delete it.
4. Open `apps-script/Code.gs` from this website folder in a text editor (Notepad is fine), copy **everything** (Ctrl+A, Ctrl+C) and paste it into the Apps Script editor.
5. Click the **Save** icon (or Ctrl+S).

### Step 3 (optional): Bring in your current products

Skip this if you want to start with an empty product list.

1. In the Apps Script editor, find the line `const IMPORT_PRODUCTS = [` (near the top).
2. Open `data/products.json`, copy everything, and paste it on the empty line between `const IMPORT_PRODUCTS = [` and `];`.
3. Click **Save**.

The import only runs while the **Products** tab is empty, so running setup again never creates duplicates.

### Step 4: Run `setup`

1. At the top of the editor, in the drop-down next to **Debug**, choose **setup**.
2. Click **Run**.
3. Google asks for permission the first time:
   - Click **Review permissions** and choose your account.
   - You may see "Google hasn't verified this app". This is normal because it is your own script. Click **Advanced**, then **Go to Shop backend (unsafe)**, then **Allow**.
   - The list includes **Send email as you**. That is for the "new message" emails sent to you (never to customers); allow it.
4. At the bottom, the **Execution log** should end with `Setup complete.`
5. Go back to the Sheet tab. You now have the tabs **Products**, **Orders**, **Messages** and **Settings**, and your Google Drive has a new folder called **Shop product images**. Do not rename or delete these tabs.

You can leave the values in the **Settings** tab empty for now. Empty means "use the details from `js/config.js`".

### Step 5: Create the Google sign-in key (OAuth Client ID)

This lets the dashboard show a "Sign in with Google" button.

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and sign in.
2. At the top, click the project picker, then **New project**. Name it `Shop admin` and click **Create**. Make sure the new project is selected.
3. Open the menu (three lines, top left) and go to **APIs & Services > OAuth consent screen** (on newer screens this is called **Google Auth Platform**). Click **Get started** and fill in:
   - **App name**: your shop name. **User support email**: your email.
   - **Audience**: **External**.
   - **Contact information**: your email. Agree to the policy and click **Create**.
4. Still in that area, open **Audience**. Either add every admin's Gmail address under **Test users**, or click **Publish app** (no Google review is needed, because the dashboard only asks for name and email).
5. Open **Clients** (or **APIs & Services > Credentials**) and click **Create client** (or **Create credentials > OAuth client ID**):
   - **Application type**: **Web application**. **Name**: `Shop admin`.
   - Under **Authorised JavaScript origins**, click **Add URI** and add each of these:
     - your website address, for example `https://www.yourshop.com` (no `/` at the end; add the `netlify.app` / `github.io` / `vercel.app` address too if you use it)
     - `http://localhost`
     - `http://localhost:8000` (for testing on your computer)
   - Leave **Authorised redirect URIs** empty. Click **Create**.
6. Copy the **Client ID**. It ends with `.apps.googleusercontent.com`. You do not need the client secret.

### Step 6: Set the Script Properties (admin emails and Client ID)

These are kept inside Google, not in the website files, so nobody can read or change them.

1. Back in the Apps Script editor, click the **gear icon (Project Settings)** on the left.
2. Scroll down to **Script Properties** and click **Edit script properties**, then **Add script property** for each:

   | Property | Value |
   |---|---|
   | `ADMIN_EMAILS` | The Google accounts allowed into the dashboard, separated by commas, e.g. `owner@gmail.com, manager@gmail.com` |
   | `GOOGLE_CLIENT_ID` | The Client ID from Step 5 |
   | `NOTIFY_EMAIL` | *Optional.* Where "new message" emails go, e.g. `orders@yourshop.com` (several: separate with commas). Leave it out to use the **email** on the Sheet's Settings tab, or else the first `ADMIN_EMAILS` address |
   | `SITE_URL` | *Optional.* Your website address, e.g. `https://www.yourshop.com`. The emails then include a link straight to the Messages tab of the dashboard. Leave it out and the link is simply not shown |

3. You will also see `IMAGE_FOLDER_ID` (created by `setup`). Do not change it.
4. Click **Save script properties**.

To add or remove an admin later, just edit `ADMIN_EMAILS` here. It takes effect straight away; no redeploy needed. The same goes for `NOTIFY_EMAIL` and `SITE_URL`.

### Message emails

When a customer sends a message from the Contact page:

1. It is saved in the **Messages** tab first, so it is never lost.
2. Then you get a plain-text email with their name, email, phone and message. If they gave an email address, just press **Reply** in your mail app to answer them. If `SITE_URL` is set, the email also has a link to the dashboard's Messages tab.

If the email cannot be sent (for example the daily limit is reached: about 100 emails a day on a free Gmail account, 1,500 on Google Workspace), the customer still sees "message sent" and the message is still in the dashboard. Problems are listed in Apps Script under **Executions** (left menu).

### Step 7: Deploy the web app

1. In the Apps Script editor, click **Deploy > New deployment**.
2. Click the **gear icon** next to "Select type" and choose **Web app**.
3. Fill in:
   - **Description**: `Shop backend`
   - **Execute as**: **Me**
   - **Who has access**: **Anyone**
4. Click **Deploy** (allow permissions again if asked).
5. Copy the **Web app URL**. It ends with `/exec`.

"Anyone" is correct: the public website needs to read the product list. Admin actions are still refused unless the request comes from a signed-in Google account listed in `ADMIN_EMAILS`.

### Step 8: Connect the website

Open `js/config.js` and fill in:

```js
apiUrl: 'https://script.google.com/macros/s/.../exec',
googleClientId: '1234567890-abc.apps.googleusercontent.com'
```

Both values are safe to be public. Never put admin email addresses in any website file.

### Step 9: Test

Paste your Web app URL into the browser with `?action=getCatalog` added to the end, for example `https://script.google.com/macros/s/.../exec?action=getCatalog`. You should see text starting with `{"ok":true,"data":{"products":[`.

Then open `admin.html` on your website (for example `https://www.yourshop.com/admin.html`) and click **Sign in with Google**. An account listed in `ADMIN_EMAILS` sees the dashboard; any other account sees **Access denied**. The admin page is not linked from the shop's menu, so bookmark it.

### After changing `Code.gs` later

Pasting new code is not enough; you must publish a new version, otherwise the old code keeps running:

1. Paste the new code and **Save**.
2. Run **setup** once (choose `setup` next to **Debug**, click **Run**). It only adds what is missing, for example new columns, and never deletes anything. If Google asks for permission again, click **Review permissions** and **Allow** (see Step 4). Do this **before** step 3: until you allow a new permission, the live website cannot use the new code.
3. Click **Deploy > Manage deployments**, select your deployment and click the **pencil (Edit)** icon.
4. Under **Version**, choose **New version**, then click **Deploy**.

The Web app URL stays the same, so `js/config.js` does not need to change. (Choosing **New deployment** instead would create a new URL.)

**Updating to the version with contact messages:** follow the 4 steps above. Running `setup` adds the `email` and `phone` columns to the **Messages** tab and asks for the new **Send email as you** permission. Optionally add `NOTIFY_EMAIL` and `SITE_URL` (Step 6). Then send yourself a test message from the Contact page (section 7 checklist).

## Using the admin dashboard

The dashboard is a private page of your website. There you manage your products, order requests, messages and business details. Open it by adding **/admin.html** to your website address, for example **www.yourshop.com/admin.html**. It is not in the shop's menu, so save it as a bookmark on your phone.

### Signing in

1. Open the dashboard page.
2. Tap **Sign in with Google** and choose your Google account.
3. Wait a few seconds. You see the **Overview** tab, and your email at the top.
4. When you finish, tap **Sign out**, especially on a shared phone or computer.

What the messages on the sign-in screen mean:

- **Access denied**: this Google account is not on the admin list. Tap the Google button again and pick the right account, or ask the owner to add this email (see "Adding or removing an admin" below).
- **Please sign in again**: your sign-in has ended. A Google sign-in lasts about one hour. Tap the Google button to carry on. A few minutes before the hour is up, a notice at the top lets you sign in again without losing your place.
- **Could not sign you in**: the internet or Google was slow. Tap **Try again**.
- **Open the dashboard in its own tab**: the page was opened inside another website. Type the address yourself instead.

### Adding a product

1. Open the **Products** tab and tap **Add product**.
2. Fill in the **Name**, **Category** and **Price (Naira)**. Type the price as a plain number, for example 15000.
3. For the photo, tap **Upload photo** and choose a picture from your phone. The dashboard makes it smaller for you and keeps it in the **Shop product images** folder in your Google Drive. You can also paste a photo link instead.
4. Add a short description if you like.
5. Leave **In stock** and **Show on the website** ticked.
6. Tap **Add product**.

### Editing, out of stock, hiding and deleting

- **Edit**: tap **Edit** next to the product, make your changes, then tap **Save changes**.
- **Out of stock**: tap the **In stock** switch in the list. The product stays on the website with an "Out of stock" label, and customers can still ask about it. Use this when you expect to restock.
- **Hide**: tap **Edit**, untick **Show on the website**, then tap **Save changes**. The product disappears from the website but stays in your list, with its sales history. Use this for seasonal items, or when you are not sure yet.
- **Delete**: tap **Delete**, then confirm. The product is removed from your list for good. Its photo stays in your Drive folder, and old order requests keep its name. If you might sell it again, hide it instead.

### Handling order requests

When a customer taps **Order on WhatsApp** on the order page, a request is saved in the **Orders** tab as **Requested**. The price always comes from your own product list. A request is not a sale yet: the customer may never send the WhatsApp message.

1. Open the **Orders** tab. The newest requests are at the top. Use the filter to see only **Requested** ones.
2. When you have agreed the sale on WhatsApp, tap **Complete**. If the final quantity or price was different (a discount, or more pieces), change **Quantity** and **Total (Naira)**. Then tap **Mark completed**.
3. If the customer did not buy, tap **Cancel**.
4. If you marked an order by mistake, tap **Reopen**. It goes back to **Requested**.

### Reading the Overview

- **Completed sales**: the money from orders you marked **Completed**, for the period you choose (**7 days**, **30 days** or **All time**).
- **Products**, **Out of stock**, **Open requests** (waiting for you) and **Unread messages**.
- **Best sellers**: products ranked by how many pieces were sold (Completed), then by how many times customers asked. Only orders you mark **Completed** count as sales, so keep the Orders tab up to date.
- Tap the round-arrow button to refresh the numbers.

### Reading and replying to messages

1. Open the **Messages** tab. The newest messages are at the top, and unread ones are in bold.
2. Tap a message to read it. This marks it as read. Tap **Mark unread** if you want to come back to it later.
3. Tap **Reply by email** or **Reply on WhatsApp**. Your email app or WhatsApp opens with a greeting ready. If neither button shows, the customer did not leave a usable email or phone number.
4. To remove a message for good, tap **Delete**, then confirm.

**Email alerts:** each new message is also emailed to you. The email is sent from the Google account that owns the shop's Google Sheet. It goes to the **NOTIFY_EMAIL** address if you set one, otherwise to the email in your Settings tab, otherwise to the first admin. Press **Reply** in your email app to answer the customer. Messages come from strangers, so do not open links in them unless you trust them. Free Gmail accounts can send about 100 alert emails a day. After that, messages are still saved in the dashboard; only the email is skipped.

### Changing business details and social links

1. Open the **Settings** tab.
2. Change what you need: business name, tagline, phone number, email, address, city, opening hours.
3. **WhatsApp number**: digits only, country code first, with no + and no leading 0. For example, 0801 234 5678 in Nigeria becomes 2348012345678.
4. **Social links**: paste the full address of your page. It must start with https:// and be on Facebook, Instagram, TikTok or X. Leave a box empty to hide that icon.
5. **Logo**: tap **Upload logo**, or tap **Remove** to go back to the default icon.
6. Tap **Save settings**.

**Why changes can take a little while to show:** to load quickly, the website keeps a copy of your products and details.

- Changes saved in the dashboard show straight away for new visits. Someone who already has the website open keeps the old details until they close it and come back.
- Changes typed directly into the Google Sheet can take up to about 5 minutes.
- To check a change yourself, open the website in a new private (incognito) tab.

### Adding or removing an admin

1. Open the shop's Google Sheet, then **Extensions > Apps Script**.
2. Click the **gear icon (Project Settings)** on the left.
3. Under **Script Properties**, click **Edit script properties**.
4. In **ADMIN_EMAILS**, add the person's Gmail address after a comma, or delete an address.
5. Click **Save script properties**.

This works straight away, with no redeploy. A new admin can sign in at once. A removed admin gets **Access denied** on their very next action, even if they are signed in at that moment. If your Google sign-in setup is still in testing (Step 5 of the setup), also add a new admin under **Test users**.

### After any change to the script (Code.gs)

Pasting new code is not enough on its own. Follow "After changing Code.gs later" above:

1. Paste the new code and click **Save**.
2. Run **setup** once. If Google asks for permission, click **Review permissions** and **Allow**.
3. Click **Deploy > Manage deployments**, then the **pencil (Edit)** icon. Under **Version**, choose **New version**, then click **Deploy**.

Until you do step 3, the website keeps using the old code. The web address stays the same.

### Staying safe

- Keep **2-Step Verification** turned on for every admin's Google account (Google Account > Security). Anyone who gets into an admin's Google account can get into the dashboard.
- Only add people you trust as admins, and remove them when they stop working with you.
- Sign out on shared phones and computers.
- Share the Google Sheet for editing only with people who really need it, and never as "Anyone with the link can edit". Anyone who can edit the Sheet can change products, prices, orders and settings directly, without the dashboard's checks. Anyone who can edit the script can change the rules themselves.

### Fake requests and spam

The order button and the contact form are open to everyone, so someone could send fake requests. The site accepts at most 30 order requests and 10 messages a minute in total. Signs of a problem: many requests within a few minutes, often for the same product, with no WhatsApp message from anyone. To clean up, open the Google Sheet and go to the **Orders** (or **Messages**) tab. Use **Data > Create a filter** on the **createdAt** column to find the fake rows, then delete those rows. Do not change the first (title) row. Tell your developer if it keeps happening.

## Security notes (for the developer)

**Auth model.** Sign in with Google (GIS) gives the browser an ID token. `js/admin.js` keeps it in `sessionStorage` (tab-scoped, memory fallback), never logs it, and sends it only in the POST body. In `apps-script/Code.gs` the router runs `requireAdmin` before every `access: 'admin'` handler. GET is allowed only for actions marked `get: true` (just `getCatalog`); `logOrder` and `submitMessage` are POST only. `requireAdmin` works in three stages:

1. A cheap, unverified JWT pre-check (shape, `aud`, `iss`, `exp`) refuses junk without spending UrlFetch quota.
2. Google's tokeninfo endpoint verifies the token: `aud` = `GOOGLE_CLIENT_ID`, Google `iss`, not expired, `email_verified`.
3. The email is checked against `ADMIN_EMAILS` on every call.

The verified identity is cached in CacheService (key: SHA-256 of the token, TTL no longer than the token's expiry). The allowlist is never cached. `admin.html` shows nothing until `whoami` succeeds, and the browser makes no access decisions. `admin.js` also refuses to show sign-in inside a frame.

**Secrets.** Secrets live only in Script Properties: `ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`, `IMAGE_FOLDER_ID`, `NOTIFY_EMAIL` and `SITE_URL`. The repo holds only public values (`apiUrl`, `googleClientId`); no OAuth client secret is used. Unexpected errors return a generic message, and stack traces go to `console.error` (Executions log, visible to script editors only). The ID token goes to tokeninfo as a query parameter, which is Google's documented usage, and is redacted from failure logs.

**Input.** Every Sheet write is validated (types, lengths, enums, ids by pattern). Text cells go through the formula-injection guard (`safeCell_` / `textCell_`), and rows are found by id inside the script lock. Limits: request body 3 MB, picture 2 MB decoded and magic-byte checked, field lengths in `PRODUCT_LIMITS`, `MESSAGE_LIMITS` and `SETTING_RULES`. All Sheet data is rendered with `textContent`. `href` and `src` values are limited to `https:`, `images/`, `mailto:`, `tel:` and `wa.me`. The public site re-validates settings and images, because Sheet editors bypass the API.

**Known limits.**

- Apps Script cannot see client IPs, so rate limits are global: `logOrder` 30/min, `submitMessage` 10/min. Dedupe windows are 60 s and 300 s, keyed on a client-chosen reference. The honeypot and the 3 s minimum fill time are client-reported, so scripts bypass them. An attacker can cheaply add about 43,000 fake order rows or 14,000 messages a day. While a flood runs, real customers' logs and messages get BUSY (WhatsApp ordering itself is unaffected). Spot it by a jump in Open requests, bursts of identical product and quantity in Orders, or an inbox flood. Clean up by filtering on `createdAt` in the Sheet and deleting the rows.
- Each stored message sends one email, so a flood can use up the MailApp daily quota (about 100 on consumer Gmail, 1,500 on Workspace). Messages are still stored.
- CacheService is best-effort: entries can be evicted early, and each value must be under 100 KB. Dedupe and rate counters are approximate, and a catalog over about 90 KB is simply not cached.
- A JWT-shaped token with the public client ID and a future `exp` still reaches tokeninfo. A determined attacker could burn the daily UrlFetch quota and keep admins out for the rest of the day.
- The web app runs "as me", with the owner's Sheet, Drive and Mail rights. Anyone with edit access to the Sheet or the script is effectively a full admin. Uploaded pictures are public ("anyone with the link").

**Hosting headers.** The site is hosted on Vercel. The `vercel.json` file in the project root makes Vercel send `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'` for `/admin.html` and `/admin`, so no other website can show the dashboard inside a frame (a `<meta>` tag can't do this). The JS frame check in `admin.js` is a second guard. After deploying, open DevTools > Network on `admin.html` and check both headers are in the response. A full CSP for the admin page is possible with the Bootstrap CDN and Google sign-in, but try it as `Content-Security-Policy-Report-Only` first. If the site ever moves off Vercel, set the same headers on the new host (GitHub Pages can't set headers, so there the JS check is the only guard).

## Licence

Proprietary, all rights reserved. See [LICENSE](LICENSE). Built for a client; not open source.
