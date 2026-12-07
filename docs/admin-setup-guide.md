# Admin Dashboard Setup Guide

**Site:** https://easibuy.vercel.app · **Repository:** `Mabnova-Technologies/easibuy` · **Hosting:** Vercel (deploys automatically on every push to `main`)

This guide connects the live website to its admin dashboard. You do it **once**, and it takes about 30 to 45 minutes. When you finish:

- the shop's products, order requests, contact messages and business details live in a **Google Sheet**;
- a small **Google Apps Script** program inside that Sheet serves the data to the website;
- `https://easibuy.vercel.app/admin.html` opens a dashboard that only the Google accounts you list can use.

Nothing here costs money. Everything runs on a free Google account and the existing Vercel project.

---

## Before you start

**Use one Google account for every Google step.** Pick the account that should own the shop's data, ideally a business Gmail rather than a personal one. That account owns the Sheet and the photos folder, and the "new message" emails are sent from it.

You also need:

- the project folder on your computer, with the latest code (`git pull`);
- permission to push to `Mabnova-Technologies/easibuy` on GitHub.

**Write these down as you go.** You collect three values and paste them in later steps:

| Value | Where it comes from | Where it goes |
|---|---|---|
| **Client ID** (ends in `.apps.googleusercontent.com`) | Step 5 | Step 6 (Script Properties) **and** Step 8 (`js/config.js`) |
| **Admin emails** | You decide | Step 6 (Script Properties only) |
| **Web app URL** (ends in `/exec`) | Step 7 | Step 8 (`js/config.js`) |

The Client ID and Web app URL are safe to be public. **Admin email addresses never go in any website file.**

---

## Part A: The Sheet and the script

### Step 1: Create the Google Sheet

1. Go to **sheets.new** while signed in to the shop's Google account. A new, empty spreadsheet opens.
2. Click **Untitled spreadsheet** at the top left and rename it **Easibuy database**.

### Step 2: Paste the script

1. In the Sheet, click **Extensions → Apps Script**. A code editor opens in a new tab.
2. Click **Untitled project** at the top and rename it **Easibuy backend**.
3. In the editor, click inside `Code.gs`, select everything (**Ctrl+A**) and delete it.
4. On your computer, open `apps-script/Code.gs` from the project folder in a text editor (VS Code or Notepad). Select everything (**Ctrl+A**), copy it (**Ctrl+C**), and paste it into the Apps Script editor.
5. Click the **Save** icon (or press **Ctrl+S**).

### Step 3 (optional): Import the current products

Do this if you want the 15 sample products from the website in the Sheet as a starting point. Skip it to start with an empty product list.

1. In the Apps Script editor, find this line near the top:
    `const IMPORT_PRODUCTS = [`
2. On your computer, open `data/products.json`, select everything and copy it.
3. Paste it on the empty line between `const IMPORT_PRODUCTS = [` and `];`. The pasted text starts with its own `[`; that is fine.
4. Click **Save**.

The import only runs while the **Products** tab is empty, so running setup again never creates duplicates.

> **Important:** if you skip this step, the website shows **no products** once it is connected (Step 8), until you add some in the dashboard.

### Step 4: Run setup

1. At the top of the editor, open the function drop-down next to **Debug** and choose **setup**.
2. Click **Run**.
3. The first time, Google asks for permission:
    - Click **Review permissions** and choose the shop account.
    - You will probably see **"Google hasn't verified this app"**. This is normal for your own script. Click **Advanced**, then **Go to Easibuy backend (unsafe)**.
    - Review the list and click **Allow**. It includes:
        - **See, edit, create and delete your spreadsheets**, for the database;
        - **Google Drive**, for product photos;
        - **Connect to an external service**, to check admin sign-ins with Google;
        - **Send email as you**, for "new message" alerts sent **to you**, never to customers.
4. The **Execution log** at the bottom should end with **`Setup complete.`**
5. Go back to the Sheet's browser tab and check that you now have:
    - four tabs: **Products**, **Orders**, **Messages**, **Settings**;
    - in Google Drive, a new folder called **Shop product images**.

**Don't rename or delete these tabs or the folder.** You can leave the **Settings** tab values empty for now. An empty value means "use the website's built-in details". You'll edit them later from the dashboard.

---

## Part B: The Google sign-in key

### Step 5: Create the OAuth Client ID

This is what makes the **Sign in with Google** button work on the admin page.

> Google renames the Cloud Console's screens from time to time. If a name below doesn't match, look for the closest one. The newer console calls this area **Google Auth Platform**.

1. Go to **console.cloud.google.com** and sign in with the shop account.
2. Create a project:
    1. Click the project picker at the top, then **New project**.
    2. Name it **Easibuy admin** and click **Create**.
    3. Make sure **Easibuy admin** is now selected in the picker.
3. Set up the consent screen:
    1. Open the menu (☰) and go to **APIs & Services → OAuth consent screen** (or **Google Auth Platform**).
    2. Click **Get started** and fill in:
        - **App name:** `Easibuy`
        - **User support email:** the shop email
        - **Audience:** **External**
        - **Contact information:** the shop email
    3. Agree to the policy and click **Create**.
4. Let the admins sign in. Open **Audience** and do **one** of these:
    - **Publish app** (recommended): any Google account can see the button, but only accounts in `ADMIN_EMAILS` (Step 6) get into the dashboard. No Google review is needed, because the dashboard only asks for name and email.
    - **Or** stay in Testing and add every admin's Gmail address under **Test users**. Any account not on that list is blocked by Google before it reaches your dashboard.
5. Create the client:
    1. Open **Clients** (or **APIs & Services → Credentials**) and click **Create client** (or **Create credentials → OAuth client ID**).
    2. **Application type:** **Web application**. **Name:** `Easibuy admin`.
    3. Under **Authorised JavaScript origins**, click **Add URI** once for each of these, typed exactly, with **no `/` at the end**:

        | Origin | Why |
        |---|---|
        | `https://easibuy.vercel.app` | the live site |
        | `http://localhost:8000` | testing on your computer |
        | `http://localhost` | testing on your computer |

        If you add a custom domain to Vercel later (for example `https://www.easibuy.com`), come back and add it here too.
    4. Leave **Authorised redirect URIs** empty.
    5. Click **Create**.
6. Copy the **Client ID**, which ends with `.apps.googleusercontent.com`. You **don't** need the client secret; ignore it.

> New origins can take a few minutes to start working, sometimes longer. If sign-in fails with an "origin" error straight after this step, wait and try again.

---

## Part C: Private settings inside Google

### Step 6: Set the Script Properties

These values live inside Google, never in the website files, so nobody can read or change them from the website.

1. Go back to the Apps Script editor and click the **gear icon (Project Settings)** on the left.
2. Scroll down to **Script Properties**, click **Edit script properties**, then **Add script property** for each row:

    | Property | Value | Required? |
    |---|---|---|
    | `ADMIN_EMAILS` | Google accounts allowed into the dashboard, separated by commas, e.g. `owner@gmail.com, manager@gmail.com` | **Yes** |
    | `GOOGLE_CLIENT_ID` | The Client ID from Step 5 | **Yes** |
    | `NOTIFY_EMAIL` | Where "new message" alerts go. Without it, they go to the **email** on the Settings tab, or else the first admin | Optional |
    | `SITE_URL` | `https://easibuy.vercel.app`. Alert emails then include a link straight to the dashboard's Messages tab | Recommended |

3. You'll also see **`IMAGE_FOLDER_ID`**, which setup created. **Don't change it.**
4. Click **Save script properties**.

**Adding or removing an admin later:** edit `ADMIN_EMAILS` here. The change takes effect straight away, with no redeploy. Someone you remove is locked out on their next action.

---

## Part D: Publish the backend

### Step 7: Deploy the web app

1. In the Apps Script editor, click **Deploy → New deployment**.
2. Click the **gear icon** next to *Select type* and choose **Web app**.
3. Fill in:
    - **Description:** `Easibuy backend`
    - **Execute as:** **Me** (the shop account)
    - **Who has access:** **Anyone**. Not "Anyone with a Google account": the public website must be able to read the product list without signing in.
4. Click **Deploy** (allow permissions again if asked).
5. Copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec` and **must end in `/exec`**, not `/dev`.

**Check it now.** Paste the Web app URL into a new browser tab with `?action=getCatalog` added to the end:

```
https://script.google.com/macros/s/AKfy…/exec?action=getCatalog
```

You should see text that starts with `{"ok":true,"data":{"products":[`. If you see a Google sign-in page or an error instead, check **Who has access** (see Troubleshooting).

> "Anyone" is safe. It only lets the public read the visible product list and business details, log order requests and send contact messages. Every admin action is refused unless it comes from a signed-in account listed in `ADMIN_EMAILS`, and that is checked by Google's servers on every request.

---

## Part E: Connect the website

### Step 8: Add the two values to `js/config.js` and deploy

1. On your computer, open `js/config.js` in the project folder.
2. Fill in the two empty values near the bottom, keeping the quotes:

    ```js
    apiUrl: 'https://script.google.com/macros/s/AKfy…/exec',
    googleClientId: '1234567890-abc123.apps.googleusercontent.com'
    ```

3. **Optional, test on your computer first:**
    1. In the project folder, run `python -m http.server 8000`.
    2. Open `http://localhost:8000` (the shop) and `http://localhost:8000/admin.html` (the dashboard).
4. Commit and push:

    ```
    git add js/config.js
    git commit -m "Connect admin dashboard backend"
    git push origin main
    ```

5. Vercel deploys automatically within about a minute. To watch it, open the **easibuy** project on vercel.com and look under **Deployments**.

---

## Part F: Test everything

### Step 9: Run through this checklist

Do this on your computer **and** on your phone. Open the public site in a **new tab or private window** for each check: the site keeps the product list for the whole visit, and the Sheet's answer is kept for up to 5 minutes.

| # | Do this | You should see |
|---|---|---|
| 1 | Open `https://easibuy.vercel.app` | The shop with the products from the Sheet |
| 2 | Open `https://easibuy.vercel.app/admin.html` and click **Sign in with Google** with an account in `ADMIN_EMAILS` | The dashboard opens on **Overview**, with your email at the top. **Bookmark this page**: it isn't linked from the shop menu |
| 3 | Sign out, then sign in with a Google account **not** in `ADMIN_EMAILS` | **Access denied**, with that email shown. No data is visible |
| 4 | **Products → Add product**, with an uploaded photo, then **Save** | The product appears in the list. Within about 5 minutes it shows on the public site, **photo included** (see note below) |
| 5 | Tap a product's **stock switch** | It shows "Out of stock" on the public site after the refresh |
| 6 | On the public site, open a product, tap **Order**, then **Order on WhatsApp** | WhatsApp opens at once. In the dashboard, **Orders** has a new **Requested** row with the Sheet's price |
| 7 | In **Orders**, tap **Complete** on that order and save | **Overview** shows it under best sellers and revenue |
| 8 | Send a message from the **Contact** page | "Thank you" on the site. A new unread message in **Messages**, and an alert email (check **Spam** the first time and mark it "Not spam") |
| 9 | **Settings:** change the tagline and add a social link, then **Save** | Both appear on the public site after the refresh |
| 10 | On `admin.html`, open DevTools (**F12**) → **Network**, reload, click `admin.html` → **Headers** | Response headers include `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'` |

> **Photo check (test 4):** uploaded photos use a Google Drive link format that works today but is not an official Google API. If a photo uploads but doesn't show on the public site, tell the developer: it's a one-line change in `Code.gs` (`DRIVE_IMAGE_URL_PREFIX`).

When all 10 pass, the dashboard is live. You can now enter the real products, photos and business details (website build Step 6.1) through the dashboard instead of editing files.

---

## Troubleshooting

| What you see | Likely cause | Fix |
|---|---|---|
| Admin page says **"Admin isn't set up yet"** | `apiUrl` or `googleClientId` is empty on the live site | Check Step 8 was pushed and Vercel finished deploying. Then hard-refresh (**Ctrl+F5**) |
| Contact page shows **WhatsApp / Call / Email buttons** instead of the form | Same: `apiUrl` is empty | Same as above |
| Google button shows an error, or the browser console says **the origin is not allowed for the client ID** | The site address isn't in **Authorised JavaScript origins** | Step 5.5: add the exact address with no trailing `/`. Wait a few minutes |
| Google says **access blocked / app is in testing** | The consent screen is in Testing and the account isn't a test user | Step 5.4: publish the app, or add the account as a test user |
| **"Admin sign-in is not set up yet"** | `GOOGLE_CLIENT_ID` Script Property is missing | Step 6 |
| **"Please sign in again"** straight after signing in | The Client ID in Script Properties doesn't match `googleClientId` in `js/config.js` | Make both identical (copy-paste, no spaces) |
| **"Access denied"** for someone who should be an admin | Their email isn't in `ADMIN_EMAILS`, or it's misspelled | Step 6: fix the list. It works straight away |
| Opening the Web app URL shows a **Google sign-in page or "unable to open the file"** | **Who has access** isn't **Anyone**, or you copied the `/dev` URL | Step 7: edit the deployment and set **Anyone**. Use the `/exec` URL |
| Dashboard shows **"Unknown action"** | The live deployment is running older code | See *After changing Code.gs* below: deploy a **New version** |
| The shop shows **no products** | The Products tab is empty (Step 3 skipped), or rows have an invalid category or price | Add products in the dashboard, or fix the rows. Categories are `caps`, `fabrics`, `readymade`, `luggage` |
| Changes don't show on the public site | Caching | Wait 5 minutes, then open the site in a **new** tab or private window |
| **No alert email** for a new message | Spam folder, permission not allowed, or daily limit | Check Spam. In Apps Script open **Executions** (left menu) for errors. Free Gmail sends about 100 emails a day. The message is always saved in **Messages** anyway |
| **"The server is busy"** or **"Too many … right now"** | Too many requests in one minute, or Google is slow | Wait a minute and tap **Try again** |

---

## Later: when `Code.gs` changes

Pasting new code isn't enough: the live site keeps running the old version until you publish a new one.

1. Paste the new `Code.gs` into the Apps Script editor and **Save**.
2. Run **setup** once (choose `setup` next to **Debug**, click **Run**).
    - It only adds what's missing, such as new columns, and never deletes anything.
    - If Google asks for permission again, click **Review permissions → Allow**.
    - Do this **before** step 3.
3. Click **Deploy → Manage deployments**, select the deployment, and click the **pencil (Edit)** icon.
4. Under **Version**, choose **New version**, then click **Deploy**.

The Web app URL stays the same, so `js/config.js` doesn't change. **Don't** use **New deployment** for updates: it creates a new URL.

---

## Keep it safe

- Turn on **2-Step Verification** for every admin's Google account. The dashboard is only as safe as those accounts.
- Only add people you trust to `ADMIN_EMAILS`, and remove them when they leave.
- **Don't share the Google Sheet** with edit access more widely than needed. Anyone who can edit the Sheet can change shop data directly, without the dashboard's checks.
- Never put admin emails or anything secret in the website files. Only `apiUrl` and `googleClientId` belong in `js/config.js`.
- Order requests and messages come from the public. If fake ones appear, delete them in the dashboard, or delete the rows in the Sheet.

For day-to-day use of the dashboard (adding products, handling orders, replying to messages), see **"Using the admin dashboard"** in `README.md`.
