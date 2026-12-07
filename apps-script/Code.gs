/**
 * Shop backend: Google Apps Script web app over this Google Sheet.
 *
 * Paste this whole file into the Sheet's Apps Script editor
 * (Extensions > Apps Script), run setup() once, then deploy as a web app:
 *   Execute as: Me    Who has access: Anyone
 * Full instructions: README.md, "Admin dashboard setup".
 *
 * Script Properties (Project Settings > Script Properties), never in the repo:
 *   ADMIN_EMAILS      comma-separated Google accounts allowed into the dashboard
 *   GOOGLE_CLIENT_ID  OAuth Web Client ID used by Sign in with Google
 *   IMAGE_FOLDER_ID   Drive folder for product images (set by setup())
 *   NOTIFY_EMAIL      optional: where new contact messages are emailed
 *                     (default: the Settings tab "email", then the first ADMIN_EMAILS)
 *   SITE_URL          optional: the website address, e.g. https://www.yourshop.com,
 *                     used for the dashboard link in those emails
 *
 * Requests: POST body is plain-text JSON { action, idToken?, ...data }
 * (no JSON Content-Type, so the browser sends no CORS preflight).
 * GET ?action=<name> is allowed only for actions marked `get: true` (getCatalog).
 * Responses: { ok: true, data } or { ok: false, error, code }.
 *
 * Sections:
 *   1. Constants
 *   2. Action table (add new actions here)
 *   3. Web app entry points and router
 *   4. Responses and errors
 *   5. Admin authentication
 *   6. Sheet helpers (read, lock, formula-injection guard)
 *   7. Validation
 *   8. Public actions
 *   9. Admin actions
 *  10. Catalog cache
 *  11. One-time setup (run from the editor)
 */

// ===== 1. Constants =========================================================

const SHEETS = {
  products: 'Products',
  orders: 'Orders',
  messages: 'Messages',
  settings: 'Settings'
};

const HEADERS = {
  Products: ['id', 'name', 'category', 'price', 'description', 'image', 'inStock', 'visible', 'updatedAt'],
  Orders: ['id', 'createdAt', 'productId', 'productName', 'quantity', 'unitPrice', 'total', 'status', 'updatedAt'],
  // Older sheets also have a "contact" column: it is still read (see messageFromRow_).
  Messages: ['id', 'createdAt', 'name', 'email', 'phone', 'message', 'read'],
  Settings: ['key', 'value']
};

const CATEGORIES = ['caps', 'fabrics', 'readymade', 'luggage'];

// Settings keys that the public site may read (returned by getCatalog).
// Empty values are left out so the site keeps its js/config.js defaults.
const PUBLIC_SETTING_KEYS = [
  'businessName', 'tagline', 'logoUrl',
  'whatsappNumber', 'phoneDisplay', 'email',
  'address', 'city', 'hours',
  'facebookUrl', 'instagramUrl', 'tiktokUrl', 'xUrl'
];

// Business settings (Step 8.7): edited in the dashboard's Settings tab
// (getSettings / saveSettings). Same rules as SETTING_FIELDS in js/admin.js;
// js/main.js accepts every value these rules allow, so a saved value is never
// ignored by the public site. Empty = use the website default (js/config.js),
// except social links: empty = that footer icon is hidden.
const SETTING_RULES = {
  businessName: { label: 'Business name', max: 80, required: true },
  tagline: { label: 'Tagline', max: 150 },
  logoUrl: { label: 'Logo', max: 300, type: 'image' },
  whatsappNumber: { label: 'WhatsApp number', max: 30, type: 'whatsapp' },
  phoneDisplay: { label: 'Phone number', max: 25, type: 'phone' },
  email: { label: 'Email', max: 254, type: 'email' },
  address: { label: 'Address', max: 150 },
  city: { label: 'City', max: 60 },
  hours: { label: 'Opening hours', max: 150 },
  facebookUrl: { label: 'Facebook link', max: 300, type: 'social', hosts: ['facebook.com', 'fb.com'] },
  instagramUrl: { label: 'Instagram link', max: 300, type: 'social', hosts: ['instagram.com'] },
  tiktokUrl: { label: 'TikTok link', max: 300, type: 'social', hosts: ['tiktok.com'] },
  xUrl: { label: 'X (Twitter) link', max: 300, type: 'social', hosts: ['x.com', 'twitter.com'] }
};
// International format: country code first, no + and no leading 0, 10 to 15 digits.
const WHATSAPP_PATTERN = /^[1-9][0-9]{9,14}$/;
// Shown phone number: digits, spaces, ( ) - and one + at the start.
const PHONE_DISPLAY_PATTERN = /^\+?[0-9 ()-]+$/;

const IMAGE_FOLDER_NAME = 'Shop product images';

// Product images uploaded from the dashboard (uploadImage).
const IMAGE_MIME_EXTENSIONS = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;                              // ~2 MB after decoding
const MAX_IMAGE_BASE64_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4;
// Public URL of a Drive image shared "anyone with the link". NOT an official
// Google API: if Google changes it, update this one place (see driveImageUrl_).
const DRIVE_IMAGE_URL_PREFIX = 'https://lh3.googleusercontent.com/d/';

const PRODUCT_LIMITS = { name: 120, description: 1000, image: 500, maxPrice: 100000000 };

// Orders (Step 8.5). Customers log a request from cart.html (public logOrder);
// the admin marks it Completed or Cancelled.
const ORDER_STATUSES = ['Requested', 'Completed', 'Cancelled'];
const ORDER_LIMITS = {
  maxQuantity: 99,              // same as MAX_QUANTITY in js/cart.js
  maxAdjustedQuantity: 999,     // admin may record a bigger final deal
  maxTotal: 10000000000         // ₦10 billion: anything above is a typo
};
const ORDER_RATE_LIMIT_PER_MINUTE = 30;     // all customers together (Apps Script cannot see IPs)
const ORDER_DEDUPE_SECONDS = 60;            // same browser + product + quantity = one request
const ORDER_CLIENT_REF_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const ORDER_LIST_DEFAULT_LIMIT = 200;
const ORDER_LIST_MAX_LIMIT = 500;
const STATS_PERIODS = { '7d': 7, '30d': 30, all: null };   // days
const BEST_SELLERS_LIMIT = 10;

// Contact messages (Step 8.6). Sent from contact.html (public submitMessage),
// read in the dashboard. Limits match the form in contact.html / js/main.js.
const MESSAGE_LIMITS = { name: 100, email: 254, phone: 30, message: 2000 };
const MESSAGE_RATE_LIMIT_PER_MINUTE = 10;   // all visitors together (Apps Script cannot see IPs)
const MESSAGE_DEDUPE_SECONDS = 300;         // same name + message within 5 minutes = stored once
const MESSAGE_MIN_FILL_MS = 3000;           // sent faster than this after the page opened = a bot
const MESSAGE_LIST_DEFAULT_LIMIT = 200;
const MESSAGE_LIST_MAX_LIMIT = 500;
// Simple, strict email check (also keeps ? & # out of mailto: links in the dashboard).
const EMAIL_PATTERN = /^[A-Za-z0-9._+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,63}$/;
const PHONE_PATTERN = /^\+?[0-9][0-9 ().-]*$/;

const CATALOG_CACHE_KEY = 'catalog_v1';
const CATALOG_CACHE_SECONDS = 300;          // ~5 minutes
const CACHE_MAX_VALUE_LENGTH = 90000;       // CacheService values must stay under 100 KB
const TOKEN_CACHE_MAX_SECONDS = 21600;      // CacheService maximum (6 hours)

// Room for a 2 MB picture as base64 (~2.8 MB, uploadImage) plus the token.
// Checked before anything else, so oversized junk is refused cheaply.
const MAX_BODY_LENGTH = 3 * 1024 * 1024;
const MAX_ID_TOKEN_LENGTH = 4096;
const LOCK_TIMEOUT_MS = 10000;

const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo?id_token=';

// Optional one-time import for setup(). Paste the contents of
// data/products.json between the square brackets below, save, run setup().
// Import only happens while the Products tab has no product rows.
const IMPORT_PRODUCTS = [
];

// ===== 2. Action table ======================================================
// access: 'public' (anyone) or 'admin' (requireAdmin runs first).
// write:  true for admin actions that change the Sheet; clears the catalog cache.
// get:    true if the action may also be called with GET (read-only public data).
//         Everything else is POST only. Never mark an admin action get: true.

const ACTIONS = {
  getCatalog: { access: 'public', get: true, handler: actionGetCatalog_ },
  whoami: { access: 'admin', handler: actionWhoami_ },
  listProducts: { access: 'admin', handler: actionListProducts_ },
  saveProduct: { access: 'admin', write: true, handler: actionSaveProduct_ },
  deleteProduct: { access: 'admin', write: true, handler: actionDeleteProduct_ },
  setStock: { access: 'admin', write: true, handler: actionSetStock_ },
  // Saves to Drive only (the Sheet changes when the product is saved).
  uploadImage: { access: 'admin', handler: actionUploadImage_ },
  // Orders (Step 8.5). They never change the catalog, so no `write: true`.
  logOrder: { access: 'public', handler: actionLogOrder_ },
  listOrders: { access: 'admin', handler: actionListOrders_ },
  setOrderStatus: { access: 'admin', handler: actionSetOrderStatus_ },
  getStats: { access: 'admin', handler: actionGetStats_ },
  // Contact messages (Step 8.6). Never part of the catalog, so no `write: true`.
  submitMessage: { access: 'public', handler: actionSubmitMessage_ },
  listMessages: { access: 'admin', handler: actionListMessages_ },
  setMessageRead: { access: 'admin', handler: actionSetMessageRead_ },
  deleteMessage: { access: 'admin', handler: actionDeleteMessage_ },
  // Business settings (Step 8.7). saveSettings changes the catalog, so `write: true`.
  getSettings: { access: 'admin', handler: actionGetSettings_ },
  saveSettings: { access: 'admin', write: true, handler: actionSaveSettings_ }
};

// ===== 3. Web app entry points and router ===================================

function doPost(e) {
  try {
    return handleRequest_(parsePostBody_(e), 'POST');
  } catch (err) {
    return errorResponse_(err);
  }
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  return handleRequest_(Object.assign({}, params), 'GET');
}

function handleRequest_(request, method) {
  try {
    const name = typeof request.action === 'string' ? request.action : '';
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, name)) {
      throw new ApiError('Unknown action.', 'BAD_REQUEST');
    }
    const def = ACTIONS[name];
    if (method === 'GET' && (def.access !== 'public' || def.get !== true)) {
      throw new ApiError('This action must be sent as a POST request.', 'BAD_REQUEST');
    }

    const idToken = request.idToken;
    delete request.idToken; // handlers never see or log the token
    delete request.action;

    const ctx = { method: method, admin: null };
    if (def.access === 'admin') {
      ctx.admin = requireAdmin(idToken);
    }

    const data = def.handler(request, ctx);
    if (def.access === 'admin' && def.write) {
      clearCatalogCache_();
    }
    return jsonResponse_({ ok: true, data: data === undefined ? null : data });
  } catch (err) {
    return errorResponse_(err);
  }
}

function parsePostBody_(e) {
  const contents = e && e.postData && e.postData.contents;
  if (typeof contents !== 'string' || contents === '') {
    throw new ApiError('Empty request.', 'BAD_REQUEST');
  }
  if (contents.length > MAX_BODY_LENGTH) {
    throw new ApiError('Request is too large.', 'BAD_REQUEST');
  }
  let body;
  try {
    body = JSON.parse(contents);
  } catch (err) {
    throw new ApiError('Request is not valid JSON.', 'BAD_REQUEST');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError('Request must be a JSON object.', 'BAD_REQUEST');
  }
  return body;
}

// ===== 4. Responses and errors ==============================================

/**
 * Error whose message is safe to show to the user.
 * code: BAD_REQUEST | UNAUTHORISED | FORBIDDEN | NOT_CONFIGURED |
 *       NOT_FOUND | AUTH_UNAVAILABLE | BUSY | SERVER_ERROR
 */
class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'ApiError';
    this.code = code || 'BAD_REQUEST';
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function errorResponse_(err) {
  if (err instanceof ApiError) {
    return jsonResponse_({ ok: false, error: err.message, code: err.code });
  }
  // Unexpected error: log details for the owner, return a generic message.
  console.error(err && err.stack ? err.stack : String(err));
  return jsonResponse_({ ok: false, error: 'Something went wrong. Please try again.', code: 'SERVER_ERROR' });
}

// ===== 5. Admin authentication ==============================================

/**
 * Verifies a Google ID token and checks the ADMIN_EMAILS allowlist.
 * Every admin action goes through this (the router calls it).
 * Returns { email }. Throws ApiError UNAUTHORISED (bad/expired token)
 * or FORBIDDEN (valid Google account, not on the allowlist).
 */
function requireAdmin(idToken) {
  const identity = verifyIdToken_(idToken);
  if (getAdminEmails_().indexOf(identity.email) === -1) {
    throw new ApiError('Access denied. This Google account is not an admin.', 'FORBIDDEN');
  }
  return { email: identity.email };
}

function verifyIdToken_(idToken) {
  const clientId = getScriptProperty_('GOOGLE_CLIENT_ID');
  if (!clientId) {
    throw new ApiError('Admin sign-in is not set up yet.', 'NOT_CONFIGURED');
  }
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > MAX_ID_TOKEN_LENGTH) {
    throw unauthorised_();
  }

  // Cached result of an earlier successful check of this exact token.
  const cache = CacheService.getScriptCache();
  const cacheKey = 'idtok_' + sha256Hex_(idToken);
  const cached = cache.get(cacheKey);
  if (cached) {
    try {
      const hit = JSON.parse(cached);
      if (hit.aud === clientId && Number(hit.exp) * 1000 > Date.now() && hit.email) {
        return { email: hit.email };
      }
    } catch (err) {
      // fall through to a fresh check
    }
  }

  // Cheap first filter (no network): junk, expired or wrong-audience tokens are
  // refused without spending the daily UrlFetch quota. NOT a security check on
  // its own (the payload is not verified here): tokeninfo below decides.
  if (!tokenLooksUsable_(idToken, clientId)) {
    throw unauthorised_();
  }

  let response;
  try {
    response = UrlFetchApp.fetch(TOKENINFO_URL + encodeURIComponent(idToken), { muteHttpExceptions: true });
  } catch (err) {
    // The error text can include the request URL, which contains the token.
    console.error('tokeninfo request failed: ' + String(err).replace(/id_token=[^\s&"']*/g, 'id_token=[hidden]'));
    throw new ApiError('Could not check your sign-in. Please try again.', 'AUTH_UNAVAILABLE');
  }
  if (response.getResponseCode() !== 200) {
    throw unauthorised_();
  }

  let info;
  try {
    info = JSON.parse(response.getContentText());
  } catch (err) {
    throw unauthorised_();
  }

  const exp = Number(info.exp);
  const email = String(info.email || '').trim().toLowerCase();
  const emailVerified = info.email_verified === true || info.email_verified === 'true';

  if (info.aud !== clientId) throw unauthorised_();
  if (GOOGLE_ISSUERS.indexOf(info.iss) === -1) throw unauthorised_();
  if (!isFinite(exp) || exp * 1000 <= Date.now()) throw unauthorised_();
  if (!emailVerified || !email) throw unauthorised_();

  // Cache no longer than the token itself is valid.
  const ttl = Math.min(TOKEN_CACHE_MAX_SECONDS, Math.floor((exp * 1000 - Date.now()) / 1000));
  if (ttl > 0) {
    cache.put(cacheKey, JSON.stringify({ email: email, exp: exp, aud: clientId }), ttl);
  }
  return { email: email };
}

/**
 * True if the token is shaped like a Google ID token (header.payload.signature)
 * whose UNVERIFIED payload has our audience, a Google issuer and a future expiry.
 * Only used to skip the tokeninfo request for tokens that would fail anyway.
 */
function tokenLooksUsable_(idToken, clientId) {
  const parts = idToken.split('.');
  if (parts.length !== 3 || !parts.every(function (p) { return /^[A-Za-z0-9_-]+$/.test(p); })) {
    return false;
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '===='.slice(0, (4 - (base64.length % 4)) % 4);
    const json = Utilities.newBlob(Utilities.base64Decode(padded)).getDataAsString('UTF-8');
    const claims = JSON.parse(json);
    const exp = Number(claims && claims.exp);
    return claims.aud === clientId &&
      GOOGLE_ISSUERS.indexOf(claims.iss) !== -1 &&
      isFinite(exp) && exp * 1000 > Date.now();
  } catch (err) {
    return false;
  }
}

function unauthorised_() {
  return new ApiError('Your sign-in has expired or is not valid. Please sign in again.', 'UNAUTHORISED');
}

function getAdminEmails_() {
  return (getScriptProperty_('ADMIN_EMAILS') || '')
    .split(/[,;\s]+/)
    .map(function (s) { return s.trim().toLowerCase(); })
    .filter(function (s) { return s !== ''; });
}

function getScriptProperty_(key) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  return value ? String(value).trim() : '';
}

function sha256Hex_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

// ===== 6. Sheet helpers =====================================================

function getSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) {
    throw new ApiError('The shop data is not set up yet.', 'NOT_CONFIGURED');
  }
  return sheet;
}

/**
 * Reads a tab into an array of objects keyed by the header row.
 * Fully empty rows are skipped. Each object gets a `_row` (sheet row number)
 * for later updates; never send `_row` to the browser as-is.
 */
function readSheetObjects_(name) {
  const sheet = getSheet_(name);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(function (cell) { return cell === '' || cell === null; })) continue;
    const obj = {};
    headers.forEach(function (header, col) {
      if (header) obj[header] = row[col];
    });
    obj._row = i + 1;
    rows.push(obj);
  }
  return rows;
}

/** Runs fn while holding the script lock. Use around every Sheet write. */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_TIMEOUT_MS)) {
    throw new ApiError('The server is busy. Please try again.', 'BUSY');
  }
  try {
    const result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** Formula-injection guard: text starting with = + - @ (or tab/CR) is stored as plain text. */
function safeCell_(value) {
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(value)) {
    return "'" + value;
  }
  return value;
}

/**
 * Text typed by strangers (contact messages): always stored as plain text.
 * The leading ' is the safeCell_ guard applied to every value, so Sheets never
 * turns "0803...", "1/2" or "=..." into a number, a date or a formula.
 */
function textCell_(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return s === '' ? '' : "'" + s;
}

/** Adds any missing header names at the end of row 1. Returns the names added. */
function ensureColumns_(sheet, headers) {
  const width = sheet.getLastColumn();
  const current = width > 0
    ? sheet.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); })
    : [];
  const missing = headers.filter(function (h) { return current.indexOf(h) === -1; });
  if (missing.length) {
    const needed = width + missing.length - sheet.getMaxColumns();
    if (needed > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), needed);
    sheet.getRange(1, width + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return missing;
}

/** Removes one data row (call inside withLock_, with a row found fresh by id). */
function deleteSheetRow_(sheet, rowNumber) {
  if (sheet.getMaxRows() <= sheet.getFrozenRows() + 1) {
    // Sheets cannot delete the last unfrozen row: empty it instead (empty rows are skipped).
    sheet.getRange(rowNumber, 1, 1, sheet.getLastColumn()).clearContent();
  } else {
    sheet.deleteRow(rowNumber);
  }
}

function toBool_(value, fallback) {
  if (value === true || value === false) return value;
  const s = String(value === null || value === undefined ? '' : value).trim().toLowerCase();
  if (s === '') return fallback;
  return s === 'true' || s === 'yes' || s === '1';
}

// ===== 7. Validation ========================================================

function cleanString_(value, field, maxLength, required) {
  if (value === null || value === undefined) value = '';
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ApiError(field + ' must be text.', 'BAD_REQUEST');
  }
  const s = String(value).trim();
  if (required && s === '') {
    throw new ApiError(field + ' is required.', 'BAD_REQUEST');
  }
  if (s.length > maxLength) {
    throw new ApiError(field + ' must be ' + maxLength + ' characters or fewer.', 'BAD_REQUEST');
  }
  return s;
}

/** Image: empty, a site picture path (images/...) or an https:// URL. */
function cleanImage_(value) {
  const s = cleanString_(value, 'Image', PRODUCT_LIMITS.image, false);
  if (s === '' || isImageRef_(s)) return s;
  throw new ApiError('Image must be a picture path starting with images/ or an https:// link.', 'BAD_REQUEST');
}

/** An https:// link or a site picture path under images/ (products and the logo). */
function isImageRef_(s) {
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return true;
  return /^images\/[a-z0-9_\-./]+$/i.test(s) && s.indexOf('..') === -1 && s.indexOf('//') === -1;
}

/** Yes/no field: true/false (or "true"/"false"/"yes"/"no"/1/0); empty = fallback. */
function cleanBool_(value, field, fallback) {
  if (value === true || value === false) return value;
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ApiError(field + ' must be yes or no.', 'BAD_REQUEST');
  }
  const s = String(value).trim().toLowerCase();
  if (s === '') return fallback;
  if (s === 'true' || s === 'yes' || s === '1') return true;
  if (s === 'false' || s === 'no' || s === '0') return false;
  throw new ApiError(field + ' must be yes or no.', 'BAD_REQUEST');
}

/** Validates product input and returns a clean object (no id handling). */
function validateProduct_(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ApiError('Product data is missing.', 'BAD_REQUEST');
  }
  const name = cleanString_(input.name, 'Name', PRODUCT_LIMITS.name, true);
  const category = cleanString_(input.category, 'Category', 20, true).toLowerCase();
  if (CATEGORIES.indexOf(category) === -1) {
    throw new ApiError('Category must be one of: ' + CATEGORIES.join(', ') + '.', 'BAD_REQUEST');
  }
  const rawPrice = typeof input.price === 'string' ? input.price.trim() : input.price;
  const price = Number(rawPrice);
  if ((typeof rawPrice !== 'number' && typeof rawPrice !== 'string') || rawPrice === '' ||
      !isFinite(price) || price < 0 || price > PRODUCT_LIMITS.maxPrice) {
    throw new ApiError('Price must be a number in Naira, from 0 to 100,000,000.', 'BAD_REQUEST');
  }
  return {
    name: name,
    category: category,
    price: Math.round(price),
    description: cleanString_(input.description, 'Description', PRODUCT_LIMITS.description, false),
    image: cleanImage_(input.image),
    inStock: cleanBool_(input.inStock, 'In stock', true),
    visible: cleanBool_(input.visible, 'Visible', true)
  };
}

/**
 * Product id sent by the dashboard: a positive whole number (or the text id of
 * a row typed into the Sheet by hand). Rows are always found by this id inside
 * the lock, never by a row number from the browser.
 */
function cleanProductId_(value) {
  return cleanId_(value, 'Product id');
}

/** Order id (from listOrders): same rules as product ids. */
function cleanOrderId_(value) {
  return cleanId_(value, 'Order id');
}

/** Message id (from listMessages): same rules as product ids. */
function cleanMessageId_(value) {
  return cleanId_(value, 'Message id');
}

/**
 * Removes control characters (and the invisible bidi controls that can make
 * text display backwards). multiline keeps line breaks and tabs, as \n.
 */
function stripControls_(text, multiline) {
  let s = String(text);
  s = multiline
    ? s.replace(/\r\n?|[\u2028\u2029]/g, '\n')
    : s.replace(/[\r\n\t\u2028\u2029]+/g, ' ');
  const controls = multiline
    ? /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\uFEFF]/g
    : /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
  return s.replace(controls, '');
}

/** Like cleanString_, after removing control characters from text. */
function cleanText_(value, field, maxLength, required, multiline) {
  if (typeof value === 'string') value = stripControls_(value, multiline);
  return cleanString_(value, field, maxLength, required);
}

/**
 * Contact form input -> { name, email, phone, message }.
 * At least one way to reply (a valid email and/or phone) is required.
 */
function validateMessage_(input) {
  const name = cleanText_(input.name, 'Name', MESSAGE_LIMITS.name, true, false);
  const email = cleanText_(input.email, 'Email', MESSAGE_LIMITS.email, false, false);
  const phone = cleanText_(input.phone, 'Phone number', MESSAGE_LIMITS.phone, false, false);
  const message = cleanText_(input.message, 'Message', MESSAGE_LIMITS.message, true, true);

  if (email && !EMAIL_PATTERN.test(email)) {
    throw new ApiError('Please enter a valid email address.', 'BAD_REQUEST');
  }
  if (phone) {
    const digits = phone.replace(/\D/g, '').length;
    if (!PHONE_PATTERN.test(phone) || digits < 7 || digits > 15) {
      throw new ApiError('Please enter a valid phone number.', 'BAD_REQUEST');
    }
  }
  if (!email && !phone) {
    throw new ApiError('Please give an email address or a phone number so we can reply.', 'BAD_REQUEST');
  }
  return { name: name, email: email, phone: phone, message: message };
}

/**
 * One business setting (key from SETTING_RULES) -> clean text.
 * '' is allowed for every key except businessName (it means "website default").
 */
function validateSetting_(key, value) {
  const rule = SETTING_RULES[key];
  const s = cleanText_(value, rule.label, rule.max, Boolean(rule.required), false);
  if (s === '') return '';
  const fail = function (text) { throw new ApiError(text, 'BAD_REQUEST'); };

  if (rule.type === 'whatsapp' && !WHATSAPP_PATTERN.test(s)) {
    fail('WhatsApp number must be digits only, in international format: country code first, ' +
      'no + and no leading 0, 10 to 15 digits (for example 2348012345678).');
  }
  if (rule.type === 'phone') {
    const digits = s.replace(/\D/g, '').length;
    if (!PHONE_DISPLAY_PATTERN.test(s)) {
      fail('Phone number may only use digits, spaces, brackets, dashes and a + at the start.');
    }
    if (digits < 7 || digits > 15) fail('Phone number must have 7 to 15 digits.');
  }
  if (rule.type === 'email' && !EMAIL_PATTERN.test(s)) {
    fail('Email must be a valid email address, for example hello@yourshop.com.');
  }
  if (rule.type === 'image' && !isImageRef_(s)) {
    fail('Logo must be an https:// link or a picture path starting with images/.');
  }
  if (rule.type === 'social') {
    if (!/^https:\/\/[^\s"'<>]+$/i.test(s)) fail(rule.label + ' must start with https://');
    if (!urlHostMatches_(s, rule.hosts)) {
      fail(rule.label + ' must point to ' + rule.hosts.join(' or ') + ', for example https://' +
        rule.hosts[0] + '/yourshop');
    }
  }
  return s;
}

/** True if the https:// link's host is one of hosts (or a subdomain, e.g. www. or m.). */
function urlHostMatches_(url, hosts) {
  const match = /^https:\/\/([^\/?#]+)/i.exec(url);
  if (!match || match[1].indexOf('@') !== -1) return false; // no user@host tricks
  const host = match[1].replace(/:\d+$/, '').replace(/\.$/, '').toLowerCase();
  return hosts.some(function (h) {
    return host === h || host.slice(-(h.length + 1)) === '.' + h;
  });
}

function cleanId_(value, field) {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value.trim())) return value.trim();
  throw new ApiError(field + ' is missing or not valid.', 'BAD_REQUEST');
}

/** Whole number from min to max (a number, or digits as text). */
function cleanInt_(value, field, min, max) {
  const raw = typeof value === 'string' ? value.trim() : value;
  const n = typeof raw === 'number' || (typeof raw === 'string' && /^\d{1,12}$/.test(raw)) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ApiError(field + ' must be a whole number from ' + min + ' to ' + max + '.', 'BAD_REQUEST');
  }
  return n;
}

/** Order total in Naira: a number from 0 to ORDER_LIMITS.maxTotal, kept to kobo. */
function cleanTotal_(value) {
  const raw = typeof value === 'string' ? value.trim() : value;
  const n = (typeof raw === 'number' || (typeof raw === 'string' && raw !== '')) ? Number(raw) : NaN;
  if (!isFinite(n) || n < 0 || n > ORDER_LIMITS.maxTotal) {
    throw new ApiError('Total must be a number in Naira, 0 or more.', 'BAD_REQUEST');
  }
  return roundMoney_(n);
}

function roundMoney_(n) {
  return Math.round(n * 100) / 100;
}

// ===== 8. Public actions ====================================================

function actionGetCatalog_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(CATALOG_CACHE_KEY);
  if (hit) {
    try {
      return JSON.parse(hit);
    } catch (err) {
      // rebuild below
    }
  }

  const catalog = {
    products: readPublicProducts_(),
    settings: readPublicSettings_(),
    generatedAt: new Date().toISOString()
  };

  const json = JSON.stringify(catalog);
  if (json.length < CACHE_MAX_VALUE_LENGTH) {
    try {
      cache.put(CATALOG_CACHE_KEY, json, CATALOG_CACHE_SECONDS);
    } catch (err) {
      console.warn('Catalog not cached: ' + err);
    }
  }
  return catalog;
}

/** Visible, valid products only, with public fields only. */
function readPublicProducts_() {
  const products = [];
  readSheetObjects_(SHEETS.products).forEach(function (row) {
    const name = String(row.name || '').trim();
    const category = String(row.category || '').trim().toLowerCase();
    const price = Number(row.price);
    if (!name || CATEGORIES.indexOf(category) === -1) return;
    if (row.price === '' || !isFinite(price) || price < 0) return;
    if (!toBool_(row.visible, true)) return;

    const idNumber = Number(row.id);
    products.push({
      id: row.id !== '' && isFinite(idNumber) ? idNumber : String(row.id || ''),
      name: name,
      category: category,
      price: price,
      description: String(row.description || '').trim(),
      image: String(row.image || '').trim(),
      inStock: toBool_(row.inStock, true)
    });
  });
  return products;
}

/** Whitelisted, non-empty settings only. */
function readPublicSettings_() {
  const all = readAllSettings_();
  const settings = {};
  PUBLIC_SETTING_KEYS.forEach(function (key) {
    if (all[key] !== '') settings[key] = all[key];
  });
  return settings;
}

/**
 * Every known setting key with its Sheet value ('' if missing or empty).
 * If a key has several rows, the last non-empty one wins.
 */
function readAllSettings_() {
  const settings = {};
  PUBLIC_SETTING_KEYS.forEach(function (key) { settings[key] = ''; });
  readSheetObjects_(SHEETS.settings).forEach(function (row) {
    const key = cellText_(row.key);
    const value = settingText_(row.value);
    if (PUBLIC_SETTING_KEYS.indexOf(key) !== -1 && value !== '') settings[key] = value;
  });
  return settings;
}

/**
 * Settings cell -> text. The value column is plain text, where the ' added by
 * safeCell_ can be stored as a real character: drop it again ("'+234..." -> "+234...").
 */
function settingText_(value) {
  const s = cellText_(value);
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}

// ----- Order requests (Step 8.5) -----

/**
 * { productId, quantity, clientRef } -> { id, duplicate }
 * Sent by cart.html (sendBeacon) when a customer taps "Order on WhatsApp".
 * Name and price always come from the Products tab: any name, price or total
 * sent by the browser is ignored.
 * Abuse limits (this is the only public write): POST only; at most
 * ORDER_RATE_LIMIT_PER_MINUTE requests a minute for all customers together
 * (Apps Script cannot see IP addresses, so there is no per-person limit);
 * the same clientRef + product + quantity within ORDER_DEDUPE_SECONDS is
 * logged once (repeated taps).
 */
function actionLogOrder_(data, ctx) {
  if (ctx.method !== 'POST') {
    throw new ApiError('This action must be sent as a POST request.', 'BAD_REQUEST');
  }
  const productId = cleanProductId_(data.productId);
  const quantity = cleanInt_(data.quantity, 'Quantity', 1, ORDER_LIMITS.maxQuantity);
  const clientRef = typeof data.clientRef === 'string' ? data.clientRef.trim() : '';
  if (!ORDER_CLIENT_REF_PATTERN.test(clientRef)) {
    throw new ApiError('Request reference is missing or not valid.', 'BAD_REQUEST');
  }

  const cache = CacheService.getScriptCache();
  const rateKey = 'order_rate_' + Math.floor(Date.now() / 60000);
  const dedupeKey = 'order_dd_' + sha256Hex_([clientRef, idKey_(productId), quantity].join('|'));

  // Cheap checks first, so a flood never reaches the Sheet or the lock.
  const earlier = cache.get(dedupeKey);
  if (earlier) return { id: earlier, duplicate: true };
  if (readCount_(cache, rateKey) >= ORDER_RATE_LIMIT_PER_MINUTE) throw ordersBusy_();

  const product = findOrderableProduct_(productId);
  const total = roundMoney_(product.price * quantity);

  return withLock_(function () {
    // Checked again inside the lock, where requests run one at a time.
    const again = cache.get(dedupeKey);
    if (again) return { id: again, duplicate: true };
    const count = readCount_(cache, rateKey);
    if (count >= ORDER_RATE_LIMIT_PER_MINUTE) throw ordersBusy_();

    const sheet = getSheet_(SHEETS.orders);
    const columns = getColumnMap_(sheet, HEADERS.Orders);
    const now = new Date();
    const id = newOrderId_(now);
    writeCells_(sheet, sheet.getLastRow() + 1, columns, {
      id: id,
      createdAt: now,
      productId: safeCell_(product.id), // a hand-typed text id could start with -
      productName: safeCell_(product.name),
      quantity: quantity,
      unitPrice: product.price,
      total: total,
      status: 'Requested',
      updatedAt: now
    });
    cache.put(rateKey, String(count + 1), 120);
    cache.put(dedupeKey, id, ORDER_DEDUPE_SECONDS);
    return { id: id, duplicate: false };
  });
}

/** The product as the public site shows it: it must exist, be visible and have a name and price. */
function findOrderableProduct_(productId) {
  const key = idKey_(productId);
  const matches = readSheetObjects_(SHEETS.products).filter(function (row) {
    return idKey_(row.id) === key;
  });
  const notAvailable = new ApiError('This product is not available.', 'NOT_FOUND');
  if (matches.length !== 1) throw notAvailable;
  const row = matches[0];
  const name = cellText_(row.name);
  const price = Number(row.price);
  if (!name || CATEGORIES.indexOf(cellText_(row.category).toLowerCase()) === -1) throw notAvailable;
  if (row.price === '' || row.price === null || !isFinite(price) || price < 0) throw notAvailable;
  if (!toBool_(row.visible, true)) throw notAvailable;
  return { id: /^\d+$/.test(key) ? Number(key) : key, name: name, price: price };
}

/** "R261207-3FA9C1": R + date + 6 random characters (the letter keeps Sheets from reading it as a number). */
function newOrderId_(now) {
  return newId_('R', now);
}

/** prefix + yyMMdd + '-' + 6 random characters. R = order request, M = message. */
function newId_(prefix, now) {
  const day = Utilities.formatDate(now, scriptTimeZone_(), 'yyMMdd');
  return prefix + day + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
}

function scriptTimeZone_() {
  return Session.getScriptTimeZone() || 'Africa/Lagos';
}

function readCount_(cache, key) {
  const n = Number(cache.get(key));
  return isFinite(n) && n > 0 ? n : 0;
}

function ordersBusy_() {
  return new ApiError('Too many order requests right now. Please try again in a minute.', 'BUSY');
}

// ----- Contact messages (Step 8.6) -----

/**
 * { name, email?, phone?, message, website, elapsedMs } -> { received: true }
 * Sent by the Contact page form. Saved to the Messages tab, then the owner
 * gets a plain-text notification email.
 * Spam handling (this is a public write): POST only. Two silent traps answer
 * like a success but store nothing: the hidden "website" field (honeypot) is
 * filled in, or the form was sent less than MESSAGE_MIN_FILL_MS after the page
 * opened (elapsedMs, measured by the browser). At most
 * MESSAGE_RATE_LIMIT_PER_MINUTE messages a minute for everyone together
 * (then BUSY); the same name + message within MESSAGE_DEDUPE_SECONDS is
 * stored once (double taps).
 */
function actionSubmitMessage_(data, ctx) {
  if (ctx.method !== 'POST') {
    throw new ApiError('This action must be sent as a POST request.', 'BAD_REQUEST');
  }
  const received = { received: true };
  if (honeypotFilled_(data.website) || !sentAfterMinimumTime_(data.elapsedMs)) {
    return received; // a bot: same answer as a real success, nothing stored
  }

  const msg = validateMessage_(data);
  const cache = CacheService.getScriptCache();
  const rateKey = 'msg_rate_' + Math.floor(Date.now() / 60000);
  const dedupeKey = 'msg_dd_' + sha256Hex_(msg.name.toLowerCase() + '|' + msg.message);

  // Cheap checks first, so a flood never reaches the Sheet or the lock.
  if (cache.get(dedupeKey)) return received;
  if (readCount_(cache, rateKey) >= MESSAGE_RATE_LIMIT_PER_MINUTE) throw messagesBusy_();

  const saved = withLock_(function () {
    // Checked again inside the lock, where requests run one at a time.
    if (cache.get(dedupeKey)) return null;
    const count = readCount_(cache, rateKey);
    if (count >= MESSAGE_RATE_LIMIT_PER_MINUTE) throw messagesBusy_();

    const sheet = getSheet_(SHEETS.messages);
    ensureColumns_(sheet, HEADERS.Messages); // older sheets: adds email / phone
    const columns = getColumnMap_(sheet, HEADERS.Messages);
    const now = new Date();
    const id = newId_('M', now);
    writeCells_(sheet, sheet.getLastRow() + 1, columns, {
      id: id,
      createdAt: now,
      name: textCell_(msg.name),
      email: textCell_(msg.email),
      phone: textCell_(msg.phone),
      message: textCell_(msg.message),
      read: false
    });
    cache.put(rateKey, String(count + 1), 120);
    cache.put(dedupeKey, id, MESSAGE_DEDUPE_SECONDS);
    return { id: id, createdAt: now };
  });

  // After the lock: the message is already safe in the Sheet, so an email
  // problem is only logged and the visitor still gets a success.
  if (saved) notifyNewMessage_(Object.assign({}, msg, saved));
  return received;
}

function honeypotFilled_(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

/** Missing, not a number, or too quick = not sent by a person using the form. */
function sentAfterMinimumTime_(elapsedMs) {
  return typeof elapsedMs === 'number' && isFinite(elapsedMs) && elapsedMs >= MESSAGE_MIN_FILL_MS;
}

function messagesBusy_() {
  return new ApiError('Too many messages are being sent right now. Please try again in a minute.', 'BUSY');
}

/**
 * Emails the owner about a new message (plain text only, never HTML).
 * Returns true if sent. Never throws: problems are logged (Executions page).
 * Needs the "Send email as you" permission (script.send_mail): after pasting
 * this code, run setup() once in the editor and allow it.
 */
function notifyNewMessage_(msg) {
  try {
    const settings = readSettingsForEmail_();
    const to = getNotifyRecipients_(settings);
    if (!to) {
      console.warn('Message ' + msg.id + ' saved; no notification address (NOTIFY_EMAIL, Settings email or ADMIN_EMAILS).');
      return false;
    }
    if (MailApp.getRemainingDailyQuota() < 1) {
      console.warn('Message ' + msg.id + ' saved; daily email quota used up, no notification sent.');
      return false;
    }
    const business = oneLine_(settings.businessName || 'your website');
    const options = {
      to: to,
      subject: oneLine_('New message from ' + msg.name + ' (' + business + ')').slice(0, 150),
      body: buildNotificationBody_(msg, business),
      name: oneLine_(business + ' website').slice(0, 80)
    };
    if (msg.email && EMAIL_PATTERN.test(msg.email)) options.replyTo = msg.email;
    MailApp.sendEmail(options);
    return true;
  } catch (err) {
    console.error('Message ' + msg.id + ' saved; notification email failed: ' + err);
    return false;
  }
}

function readSettingsForEmail_() {
  try {
    return readPublicSettings_();
  } catch (err) {
    return {}; // no Settings tab: fall back to the Script Properties
  }
}

/** NOTIFY_EMAIL (one or more, comma-separated), else Settings email, else the first admin. */
function getNotifyRecipients_(settings) {
  const valid = function (list) {
    return list.map(function (s) { return s.trim(); })
      .filter(function (s) { return EMAIL_PATTERN.test(s); });
  };
  const notify = valid(getScriptProperty_('NOTIFY_EMAIL').split(/[,;\s]+/));
  if (notify.length) return notify.join(',');
  const shop = valid([String(settings.email || '')]);
  if (shop.length) return shop[0];
  const admins = valid(getAdminEmails_());
  return admins.length ? admins[0] : '';
}

/** Email header text: no line breaks (header injection) and no control characters. */
function oneLine_(text) {
  return stripControls_(String(text), false).replace(/\s+/g, ' ').trim();
}

function buildNotificationBody_(msg, business) {
  const when = Utilities.formatDate(msg.createdAt, scriptTimeZone_(), 'EEE d MMM yyyy, h:mm a');
  const lines = [
    'New message from the contact form on ' + business + '.',
    '',
    'Name: ' + msg.name,
    'Email: ' + (msg.email || '(not given)'),
    'Phone: ' + (msg.phone || '(not given)'),
    'Received: ' + when,
    '',
    'Message:',
    msg.message,
    '',
    '----',
    msg.email
      ? 'Reply to this email to answer ' + msg.name + ' directly.'
      : 'No email address was given: reply by phone or WhatsApp.'
  ];
  const link = adminMessagesLink_();
  if (link) lines.push('Read it in the admin dashboard: ' + link);
  return lines.join('\n');
}

/** SITE_URL + /admin.html#messages, or '' if SITE_URL is not set (or not a web address). */
function adminMessagesLink_() {
  const base = getScriptProperty_('SITE_URL');
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(base)) return '';
  return base.replace(/[?#].*$/, '').replace(/\/(index\.html|admin\.html)$/i, '').replace(/\/+$/, '') +
    '/admin.html#messages';
}

// ===== 9. Admin actions =====================================================

function actionWhoami_(data, ctx) {
  return { email: ctx.admin.email };
}

// ----- Products (Step 8.4) -----

/** All products, including hidden ones, for the dashboard. */
function actionListProducts_() {
  return { products: readSheetObjects_(SHEETS.products).map(productFromRow_) };
}

/**
 * { product: { id?, name, category, price, description, image, inStock, visible } }
 * No id = create (the server picks the next id), id = update that product.
 */
function actionSaveProduct_(data) {
  const input = data.product;
  const clean = validateProduct_(input);
  const hasId = input.id !== undefined && input.id !== null && input.id !== '';
  const id = hasId ? cleanProductId_(input.id) : null;

  return withLock_(function () {
    const sheet = getSheet_(SHEETS.products);
    const columns = getColumnMap_(sheet, HEADERS.Products);
    const rows = readSheetObjects_(SHEETS.products);
    const now = new Date();
    const values = {
      name: safeCell_(clean.name),
      category: clean.category,
      price: clean.price,
      description: safeCell_(clean.description),
      image: safeCell_(clean.image),
      inStock: clean.inStock,
      visible: clean.visible,
      updatedAt: now
    };

    let savedId;
    if (id === null) {
      savedId = nextProductId_(rows);
      values.id = savedId;
      writeCells_(sheet, sheet.getLastRow() + 1, columns, values);
    } else {
      const found = findProductRow_(rows, id);
      savedId = found.id;
      writeCells_(sheet, found._row, columns, values);
    }
    return productFromRow_(Object.assign({}, clean, { id: savedId, updatedAt: now }));
  });
}

/** { id }. Removes the row. The picture stays in the Drive folder. */
function actionDeleteProduct_(data) {
  const id = cleanProductId_(data.id);
  return withLock_(function () {
    const sheet = getSheet_(SHEETS.products);
    const found = findProductRow_(readSheetObjects_(SHEETS.products), id);
    deleteSheetRow_(sheet, found._row);
    return { id: productFromRow_(found).id };
  });
}

/** { id, inStock: true|false } */
function actionSetStock_(data) {
  const id = cleanProductId_(data.id);
  if (typeof data.inStock !== 'boolean') {
    throw new ApiError('In stock must be yes or no.', 'BAD_REQUEST');
  }
  return withLock_(function () {
    const sheet = getSheet_(SHEETS.products);
    const columns = getColumnMap_(sheet, HEADERS.Products);
    const found = findProductRow_(readSheetObjects_(SHEETS.products), id);
    const now = new Date();
    writeCells_(sheet, found._row, columns, { inStock: data.inStock, updatedAt: now });
    return productFromRow_(Object.assign({}, found, { inStock: data.inStock, updatedAt: now }));
  });
}

/** Sheet row -> product for the dashboard (never includes _row). */
function productFromRow_(row) {
  const key = idKey_(row.id);
  const price = Number(row.price);
  const updated = row.updatedAt;
  return {
    id: /^\d+$/.test(key) ? Number(key) : key,
    name: cellText_(row.name),
    category: cellText_(row.category).toLowerCase(),
    price: row.price !== '' && row.price !== null && isFinite(price) ? price : null,
    description: cellText_(row.description),
    image: cellText_(row.image),
    inStock: toBool_(row.inStock, true),
    visible: toBool_(row.visible, true),
    updatedAt: dateText_(updated)
  };
}

function cellText_(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

/** Date cell -> ISO text ('' if not a valid date; typed text is passed through). */
function dateText_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? '' : value.toISOString();
  }
  return cellText_(value);
}

/** Date cell or date text -> milliseconds (NaN if unknown). */
function timeOf_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]') return value.getTime();
  const s = cellText_(value);
  return s === '' ? NaN : new Date(s).getTime();
}

/** Comparable id: 5, "5" and "5.0" all become "5". */
function idKey_(value) {
  const s = cellText_(value);
  return /^\d+(\.0+)?$/.test(s) ? String(Number(s)) : s;
}

/** The one product row with this id (looked up fresh inside the lock). */
function findProductRow_(rows, id) {
  return findRowById_(rows, id, 'products', SHEETS.products);
}

/** The one row with this id. noun: 'products' | 'orders' | 'messages' (for the error text). */
function findRowById_(rows, id, noun, tabName) {
  const key = idKey_(id);
  const matches = rows.filter(function (row) { return idKey_(row.id) === key; });
  if (matches.length === 0) {
    const thing = { orders: 'order', messages: 'message' }[noun] || 'product';
    throw new ApiError('This ' + thing + ' no longer exists. Reload the list and try again.', 'NOT_FOUND');
  }
  if (matches.length > 1) {
    throw new ApiError('Two ' + noun + ' share the id ' + key + '. Give each row its own id in the ' + tabName + ' tab first.', 'BAD_REQUEST');
  }
  return matches[0];
}

function nextProductId_(rows) {
  let max = 0;
  rows.forEach(function (row) {
    const n = Number(idKey_(row.id));
    if (Number.isInteger(n) && n > max) max = n;
  });
  return max + 1;
}

/** Header name -> column number (1-based), checking the needed headers exist. */
function getColumnMap_(sheet, required) {
  const width = sheet.getLastColumn();
  const headers = width > 0 ? sheet.getRange(1, 1, 1, width).getValues()[0] : [];
  const map = {};
  headers.forEach(function (h, i) {
    const name = String(h).trim();
    if (name && !map[name]) map[name] = i + 1;
  });
  required.forEach(function (name) {
    if (!map[name]) {
      throw new ApiError('The ' + sheet.getName() + ' tab is missing its "' + name + '" column.', 'NOT_CONFIGURED');
    }
  });
  return map;
}

/**
 * Writes only the given fields into one row, by header name, so other cells
 * (extra columns, formulas) are left alone. Neighbouring columns go in one call.
 */
function writeCells_(sheet, rowNumber, columns, values) {
  const cols = Object.keys(values)
    .map(function (name) { return { col: columns[name], value: values[name] }; })
    .sort(function (a, b) { return a.col - b.col; });
  let i = 0;
  while (i < cols.length) {
    const run = [cols[i]];
    while (i + run.length < cols.length && cols[i + run.length].col === cols[i].col + run.length) {
      run.push(cols[i + run.length]);
    }
    sheet.getRange(rowNumber, cols[i].col, 1, run.length)
      .setValues([run.map(function (c) { return c.value; })]);
    i += run.length;
  }
}

// ----- Image upload (Step 8.4) -----

/**
 * { fileName, mimeType, base64 } -> { url, fileId }
 * Saves the picture in the Drive image folder and shares it
 * "anyone with the link: view" so the public site can show it.
 */
function actionUploadImage_(data) {
  const mimeType = typeof data.mimeType === 'string' ? data.mimeType.trim().toLowerCase() : '';
  if (!Object.prototype.hasOwnProperty.call(IMAGE_MIME_EXTENSIONS, mimeType)) {
    throw new ApiError('Pictures must be WebP, JPEG or PNG.', 'BAD_REQUEST');
  }
  const base64 = typeof data.base64 === 'string' ? data.base64 : '';
  if (base64 === '') {
    throw new ApiError('The picture is empty.', 'BAD_REQUEST');
  }
  if (base64.length > MAX_IMAGE_BASE64_LENGTH) {
    throw new ApiError('The picture is too large (2 MB at most).', 'BAD_REQUEST');
  }
  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new ApiError('The picture could not be read.', 'BAD_REQUEST');
  }

  let bytes;
  try {
    bytes = Utilities.base64Decode(base64);
  } catch (err) {
    throw new ApiError('The picture could not be read.', 'BAD_REQUEST');
  }
  if (!bytes || bytes.length === 0) {
    throw new ApiError('The picture is empty.', 'BAD_REQUEST');
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ApiError('The picture is too large (2 MB at most).', 'BAD_REQUEST');
  }
  if (!imageBytesMatchType_(bytes, mimeType)) {
    throw new ApiError('The file is not a real WebP, JPEG or PNG picture.', 'BAD_REQUEST');
  }

  const folder = getImageFolder_();
  const blob = Utilities.newBlob(bytes, mimeType, cleanImageFileName_(data.fileName, mimeType));
  const file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    console.error('setSharing failed: ' + err);
    try { file.setTrashed(true); } catch (ignore) { /* best effort */ }
    throw new ApiError('Google Drive would not share the picture publicly, so it was not saved. Check your Drive sharing settings.', 'SERVER_ERROR');
  }
  const fileId = file.getId();
  return { url: driveImageUrl_(fileId), fileId: fileId };
}

/** The only place that builds a public picture URL from a Drive file id. */
function driveImageUrl_(fileId) {
  return DRIVE_IMAGE_URL_PREFIX + encodeURIComponent(fileId);
}

function getImageFolder_() {
  const folderId = getScriptProperty_('IMAGE_FOLDER_ID');
  const notReady = new ApiError('Picture uploads are not set up yet. Run setup() again in Apps Script.', 'NOT_CONFIGURED');
  if (!folderId) throw notReady;
  try {
    return DriveApp.getFolderById(folderId);
  } catch (err) {
    console.error('Image folder not found: ' + err);
    throw notReady;
  }
}

/** Checks the first bytes really are the declared picture type. */
function imageBytesMatchType_(bytes, mimeType) {
  const b = function (i) { return bytes[i] & 0xff; };
  const text = function (start, value) {
    for (let i = 0; i < value.length; i++) {
      if (b(start + i) !== value.charCodeAt(i)) return false;
    }
    return true;
  };
  if (mimeType === 'image/jpeg') return bytes.length > 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff;
  if (mimeType === 'image/png') return bytes.length > 8 && b(0) === 0x89 && text(1, 'PNG');
  if (mimeType === 'image/webp') return bytes.length > 12 && text(0, 'RIFF') && text(8, 'WEBP');
  return false;
}

/** "My Cap (1).JPG" -> "my-cap-1-20261207093000.webp" (letters, digits and dashes only). */
function cleanImageFileName_(value, mimeType) {
  const raw = typeof value === 'string' ? value.slice(0, 200) : '';
  const base = raw
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'product';
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  return base + '-' + stamp + '.' + IMAGE_MIME_EXTENSIONS[mimeType];
}

// ----- Orders and overview (Step 8.5) -----

/**
 * { status?: 'all' | 'Requested' | 'Completed' | 'Cancelled', limit? }
 * -> { orders (newest first, at most `limit`), total (all matching), limit, status }
 */
function actionListOrders_(data) {
  const status = data.status === undefined || data.status === null || data.status === 'all' || data.status === ''
    ? 'all' : cleanOrderStatus_(data.status);
  const limit = data.limit === undefined || data.limit === null || data.limit === ''
    ? ORDER_LIST_DEFAULT_LIMIT : cleanInt_(data.limit, 'Limit', 1, ORDER_LIST_MAX_LIMIT);

  const rows = readSheetObjects_(SHEETS.orders);
  const matching = rows
    .map(function (row) { return { row: row, order: orderFromRow_(row), time: timeOf_(row.createdAt) }; })
    .filter(function (item) { return status === 'all' || item.order.status === status; });
  matching.sort(newestFirst_);
  return {
    orders: matching.slice(0, limit).map(function (item) { return item.order; }),
    total: matching.length,
    limit: limit,
    status: status
  };
}

/**
 * { id, status, quantity?, total? } -> the updated order.
 * quantity / total may only be sent when marking Completed (the final deal on
 * WhatsApp can differ). A new quantity without a total recalculates the total
 * from the unit price.
 */
function actionSetOrderStatus_(data) {
  const id = cleanOrderId_(data.id);
  const status = cleanOrderStatus_(data.status);
  const given = function (v) { return v !== undefined && v !== null && v !== ''; };
  if ((given(data.quantity) || given(data.total)) && status !== 'Completed') {
    throw new ApiError('Quantity and total can only be changed when marking an order Completed.', 'BAD_REQUEST');
  }
  const quantity = given(data.quantity)
    ? cleanInt_(data.quantity, 'Quantity', 1, ORDER_LIMITS.maxAdjustedQuantity) : null;
  const total = given(data.total) ? cleanTotal_(data.total) : null;

  return withLock_(function () {
    const sheet = getSheet_(SHEETS.orders);
    const columns = getColumnMap_(sheet, HEADERS.Orders);
    const found = findRowById_(readSheetObjects_(SHEETS.orders), id, 'orders', SHEETS.orders);
    const values = { status: status, updatedAt: new Date() };
    if (quantity !== null) {
      values.quantity = quantity;
      const unit = Number(found.unitPrice);
      if (total === null && found.unitPrice !== '' && found.unitPrice !== null && isFinite(unit)) {
        values.total = roundMoney_(unit * quantity);
      }
    }
    if (total !== null) values.total = total;
    writeCells_(sheet, found._row, columns, values);
    return orderFromRow_(Object.assign({}, found, values));
  });
}

/**
 * { period: '7d' | '30d' | 'all' } (default 30d) -> dashboard numbers.
 * counts are for right now; sales and bestSellers cover orders created in the period.
 */
function actionGetStats_(data) {
  const period = data.period === undefined || data.period === null || data.period === '' ? '30d' : data.period;
  if (typeof period !== 'string' || !Object.prototype.hasOwnProperty.call(STATS_PERIODS, period)) {
    throw new ApiError('Period must be 7d, 30d or all.', 'BAD_REQUEST');
  }
  const now = Date.now();
  const days = STATS_PERIODS[period];
  const since = days === null ? null : now - days * 24 * 60 * 60 * 1000;

  const products = readSheetObjects_(SHEETS.products);
  const orderRows = readSheetObjects_(SHEETS.orders);
  const messages = readSheetObjects_(SHEETS.messages);
  const orders = orderRows.map(orderFromRow_);

  const names = {};
  products.forEach(function (row) {
    const key = idKey_(row.id);
    if (key) names[key] = cellText_(row.name);
  });

  const byProduct = {};
  const sales = { revenue: 0, completedOrders: 0, requests: 0 };
  orders.forEach(function (order, i) {
    const time = timeOf_(orderRows[i].createdAt);
    if (since !== null && !(time >= since)) return;
    const key = idKey_(order.productId);
    let item = byProduct[key];
    if (!item) {
      const exists = Object.prototype.hasOwnProperty.call(names, key);
      item = byProduct[key] = {
        productId: order.productId,
        name: (exists && names[key]) || order.productName || 'Unknown product',
        exists: exists,
        completedQuantity: 0,
        completedRevenue: 0,
        requests: 0
      };
    }
    item.requests++;
    sales.requests++;
    if (order.status === 'Completed') {
      const qty = typeof order.quantity === 'number' && order.quantity > 0 ? order.quantity : 0;
      const total = typeof order.total === 'number' && order.total > 0 ? order.total : 0;
      item.completedQuantity += qty;
      item.completedRevenue += total;
      sales.completedOrders++;
      sales.revenue += total;
    }
  });

  const bestSellers = Object.keys(byProduct)
    .map(function (key) { return byProduct[key]; })
    .sort(function (a, b) {
      return (b.completedQuantity - a.completedQuantity) || (b.requests - a.requests) ||
        (b.completedRevenue - a.completedRevenue);
    })
    .slice(0, BEST_SELLERS_LIMIT)
    .map(function (item) {
      item.completedRevenue = roundMoney_(item.completedRevenue);
      return item;
    });

  return {
    period: period,
    since: since === null ? null : new Date(since).toISOString(),
    generatedAt: new Date(now).toISOString(),
    counts: {
      products: products.length,
      outOfStock: products.filter(function (row) { return !toBool_(row.inStock, true); }).length,
      openOrders: orders.filter(function (order) { return order.status === 'Requested'; }).length,
      // The Messages "read" column: blank (or no/false) = unread.
      unreadMessages: messages.filter(function (row) { return !toBool_(row.read, false); }).length
    },
    sales: { revenue: roundMoney_(sales.revenue), completedOrders: sales.completedOrders, requests: sales.requests },
    bestSellers: bestSellers
  };
}

/** Sheet row -> order for the dashboard (never includes _row). */
function orderFromRow_(row) {
  const productKey = idKey_(row.productId);
  return {
    id: idKey_(row.id),
    createdAt: dateText_(row.createdAt),
    productId: /^\d+$/.test(productKey) ? Number(productKey) : productKey,
    productName: cellText_(row.productName),
    quantity: numberOrNull_(row.quantity),
    unitPrice: numberOrNull_(row.unitPrice),
    total: numberOrNull_(row.total),
    status: normalizeOrderStatus_(row.status),
    updatedAt: dateText_(row.updatedAt)
  };
}

function numberOrNull_(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return isFinite(n) ? n : null;
}

/** "completed" -> "Completed"; blank -> "Requested"; anything else is shown as typed. */
function normalizeOrderStatus_(value) {
  const s = cellText_(value);
  if (s === '') return 'Requested';
  const match = ORDER_STATUSES.filter(function (st) { return st.toLowerCase() === s.toLowerCase(); });
  return match.length ? match[0] : s;
}

function cleanOrderStatus_(value) {
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const match = ORDER_STATUSES.filter(function (st) { return st.toLowerCase() === s; });
  if (!match.length) {
    throw new ApiError('Status must be one of: ' + ORDER_STATUSES.join(', ') + '.', 'BAD_REQUEST');
  }
  return match[0];
}

/**
 * Sort helper for { row, time } items: newest first; rows without a date go
 * last, in Sheet order (lowest row = oldest, so the newest row comes first).
 */
function newestFirst_(a, b) {
  const ta = isNaN(a.time) ? -Infinity : a.time;
  const tb = isNaN(b.time) ? -Infinity : b.time;
  return tb !== ta ? tb - ta : b.row._row - a.row._row;
}

// ----- Contact messages (Step 8.6) -----

/**
 * { unreadOnly?: true|false, limit? }
 * -> { messages (newest first, at most `limit`), total (all matching), unread (all unread), limit, unreadOnly }
 */
function actionListMessages_(data) {
  const unreadOnly = cleanBool_(data.unreadOnly, 'Unread only', false);
  const limit = data.limit === undefined || data.limit === null || data.limit === ''
    ? MESSAGE_LIST_DEFAULT_LIMIT : cleanInt_(data.limit, 'Limit', 1, MESSAGE_LIST_MAX_LIMIT);

  const items = readSheetObjects_(SHEETS.messages)
    .map(function (row) { return { row: row, message: messageFromRow_(row), time: timeOf_(row.createdAt) }; });
  const unread = items.filter(function (item) { return !item.message.read; });
  const matching = unreadOnly ? unread : items;
  matching.sort(newestFirst_);
  return {
    messages: matching.slice(0, limit).map(function (item) { return item.message; }),
    total: matching.length,
    unread: unread.length,
    limit: limit,
    unreadOnly: unreadOnly
  };
}

/** { id, read: true|false } -> the updated message. */
function actionSetMessageRead_(data) {
  const id = cleanMessageId_(data.id);
  if (typeof data.read !== 'boolean') {
    throw new ApiError('Read must be yes or no.', 'BAD_REQUEST');
  }
  return withLock_(function () {
    const sheet = getSheet_(SHEETS.messages);
    const columns = getColumnMap_(sheet, ['id', 'read']);
    const found = findRowById_(readSheetObjects_(SHEETS.messages), id, 'messages', SHEETS.messages);
    writeCells_(sheet, found._row, columns, { read: data.read });
    return messageFromRow_(Object.assign({}, found, { read: data.read }));
  });
}

/** { id }. Removes the message row for good. */
function actionDeleteMessage_(data) {
  const id = cleanMessageId_(data.id);
  return withLock_(function () {
    const sheet = getSheet_(SHEETS.messages);
    const found = findRowById_(readSheetObjects_(SHEETS.messages), id, 'messages', SHEETS.messages);
    deleteSheetRow_(sheet, found._row);
    return { id: idKey_(found.id) };
  });
}

/** Sheet row -> message for the dashboard (never includes _row). Shown with textContent only. */
function messageFromRow_(row) {
  let email = cellText_(row.email);
  let phone = cellText_(row.phone);
  // Older sheets had one "contact" column instead of email + phone.
  const legacy = cellText_(row.contact);
  if (!email && !phone && legacy) {
    if (legacy.indexOf('@') !== -1) email = legacy;
    else phone = legacy;
  }
  return {
    id: idKey_(row.id),
    createdAt: dateText_(row.createdAt),
    name: cellText_(row.name),
    email: email,
    phone: phone,
    message: cellText_(row.message),
    read: toBool_(row.read, false)
  };
}

// ----- Business settings (Step 8.7) -----

/** -> { settings: { businessName, tagline, ... } } with every key, empty ones included. */
function actionGetSettings_() {
  return { settings: readAllSettings_() };
}

/**
 * { settings: { key: value, ... } } -> { settings } (every key, as now saved).
 * Only keys in SETTING_RULES; anything else rejects the whole request and
 * nothing is saved. Keys that are not sent are left unchanged.
 * Rows are updated by key (all rows with that key); missing keys are appended.
 */
function actionSaveSettings_(data) {
  const input = data.settings;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ApiError('Settings are missing.', 'BAD_REQUEST');
  }
  const keys = Object.keys(input);
  if (keys.length === 0) {
    throw new ApiError('There are no settings to save.', 'BAD_REQUEST');
  }
  keys.forEach(function (key) {
    if (!Object.prototype.hasOwnProperty.call(SETTING_RULES, key)) {
      throw new ApiError('Unknown setting "' + oneLine_(key).slice(0, 40) + '". Nothing was saved.', 'BAD_REQUEST');
    }
  });
  const clean = {};
  keys.forEach(function (key) { clean[key] = validateSetting_(key, input[key]); });

  return withLock_(function () {
    const sheet = getSheet_(SHEETS.settings);
    const columns = getColumnMap_(sheet, HEADERS.Settings);
    const rows = readSheetObjects_(SHEETS.settings);
    keys.forEach(function (key) {
      const value = safeCell_(clean[key]);
      const matching = rows.filter(function (row) { return cellText_(row.key) === key; });
      if (matching.length === 0) {
        const rowNumber = sheet.getLastRow() + 1;
        sheet.getRange(rowNumber, columns.value).setNumberFormat('@');
        writeCells_(sheet, rowNumber, columns, { key: key, value: value });
        return;
      }
      matching.forEach(function (row) {
        // Plain text, so Sheets never turns "8-6" into a date or a number into 2.3E+12.
        sheet.getRange(row._row, columns.value).setNumberFormat('@');
        writeCells_(sheet, row._row, columns, { value: value });
      });
    });
    return { settings: readAllSettings_() };
  });
}

// ===== 10. Catalog cache ====================================================

/** Call after any admin write that affects products or settings. */
function clearCatalogCache_() {
  CacheService.getScriptCache().remove(CATALOG_CACHE_KEY);
}

// ===== 11. One-time setup (run from the editor) =============================

/**
 * Run once from the Apps Script editor (select "setup", click Run).
 * Safe to run again: it only adds what is missing.
 */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Open this script from the Google Sheet (Extensions > Apps Script) and run it again.');
  }

  const log = [];
  withLock_(function () {
    Object.keys(HEADERS).forEach(function (name) {
      log.push(ensureSheet_(ss, name, HEADERS[name]));
    });
    log.push(seedSettings_(ss.getSheetByName(SHEETS.settings)));
    log.push(importProducts_(ss.getSheetByName(SHEETS.products)));
  });
  log.push(ensureImageFolder_());

  clearCatalogCache_();
  log.push('Setup complete.');
  console.log(log.join('\n'));
}

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  const created = !sheet;
  if (created) sheet = ss.insertSheet(name);

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    if (name === SHEETS.settings) {
      sheet.getRange('A:B').setNumberFormat('@'); // keep phone numbers as text
    }
    return name + ': ' + (created ? 'created' : 'header row added') + '.';
  }
  // Existing tab: add header columns that newer versions need (e.g. Messages
  // email + phone). Existing columns and rows are never moved or changed.
  const added = ensureColumns_(sheet, headers);
  return added.length
    ? name + ': added the column(s) ' + added.join(', ') + '.'
    : name + ': already exists, left unchanged.';
}

function seedSettings_(sheet) {
  if (sheet.getLastRow() > 1) return 'Settings: already has values, left unchanged.';
  const rows = PUBLIC_SETTING_KEYS.map(function (key) { return [key, '']; });
  sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  return 'Settings: added ' + rows.length + ' empty keys (empty = use the website defaults).';
}

function importProducts_(sheet) {
  const source = IMPORT_PRODUCTS.flat();
  if (source.length === 0) return 'Products: nothing to import.';
  if (sheet.getLastRow() > 1) return 'Products: tab already has rows, import skipped.';

  const now = new Date();
  const seenIds = {};
  let nextId = 1;
  source.forEach(function (p) {
    const id = Number(p && p.id);
    if (Number.isInteger(id) && id >= nextId) nextId = id + 1;
  });

  const rows = [];
  const skipped = [];
  source.forEach(function (p, index) {
    try {
      const clean = validateProduct_(p);
      let id = Number(p.id);
      if (!Number.isInteger(id) || id < 1 || seenIds[id]) id = nextId++;
      seenIds[id] = true;
      rows.push([
        id,
        safeCell_(clean.name),
        clean.category,
        clean.price,
        safeCell_(clean.description),
        safeCell_(clean.image),
        clean.inStock,
        clean.visible,
        now
      ]);
    } catch (err) {
      skipped.push('#' + (index + 1) + ' (' + err.message + ')');
    }
  });

  if (rows.length) {
    sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  }
  return 'Products: imported ' + rows.length + ' product(s).' +
    (skipped.length ? ' Skipped: ' + skipped.join('; ') : '');
}

function ensureImageFolder_() {
  const props = PropertiesService.getScriptProperties();
  const existingId = props.getProperty('IMAGE_FOLDER_ID');
  if (existingId) {
    try {
      DriveApp.getFolderById(existingId);
      return 'Image folder: already set up.';
    } catch (err) {
      // folder deleted or not accessible: create a new one
    }
  }
  const folder = DriveApp.createFolder(IMAGE_FOLDER_NAME);
  props.setProperty('IMAGE_FOLDER_ID', folder.getId());
  return 'Image folder: created "' + IMAGE_FOLDER_NAME + '" in your Google Drive.';
}
