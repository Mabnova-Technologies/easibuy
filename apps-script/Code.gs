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
 *
 * Requests: POST body is plain-text JSON { action, idToken?, ...data }
 * (no JSON Content-Type, so the browser sends no CORS preflight).
 * GET ?action=<name> is allowed for public actions only.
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
  Messages: ['id', 'createdAt', 'name', 'contact', 'message', 'read'],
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

const IMAGE_FOLDER_NAME = 'Shop product images';

const CATALOG_CACHE_KEY = 'catalog_v1';
const CATALOG_CACHE_SECONDS = 300;          // ~5 minutes
const CACHE_MAX_VALUE_LENGTH = 90000;       // CacheService values must stay under 100 KB
const TOKEN_CACHE_MAX_SECONDS = 21600;      // CacheService maximum (6 hours)

const MAX_BODY_LENGTH = 8 * 1024 * 1024;    // leaves room for image uploads later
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

const ACTIONS = {
  getCatalog: { access: 'public', handler: actionGetCatalog_ },
  whoami: { access: 'admin', handler: actionWhoami_ }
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
    if (method === 'GET' && def.access !== 'public') {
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
 *       AUTH_UNAVAILABLE | BUSY | SERVER_ERROR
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

  let response;
  try {
    response = UrlFetchApp.fetch(TOKENINFO_URL + encodeURIComponent(idToken), { muteHttpExceptions: true });
  } catch (err) {
    console.error('tokeninfo request failed: ' + err);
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

/** Image: empty, a site-relative path (images/...) or an https:// URL. */
function cleanImage_(value) {
  const s = cleanString_(value, 'Image', 500, false);
  if (s === '') return '';
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (/^[a-z0-9][a-z0-9_\-./]*$/i.test(s) && s.indexOf('..') === -1 && s.indexOf('//') === -1) return s;
  throw new ApiError('Image must be a picture path or an https:// link.', 'BAD_REQUEST');
}

/** Validates product input and returns a clean object (no id handling). */
function validateProduct_(input) {
  if (!input || typeof input !== 'object') {
    throw new ApiError('Product data is missing.', 'BAD_REQUEST');
  }
  const name = cleanString_(input.name, 'Name', 120, true);
  const category = cleanString_(input.category, 'Category', 20, true).toLowerCase();
  if (CATEGORIES.indexOf(category) === -1) {
    throw new ApiError('Category must be one of: ' + CATEGORIES.join(', ') + '.', 'BAD_REQUEST');
  }
  const price = Number(input.price);
  if (input.price === '' || input.price === null || !isFinite(price) || price < 0 || price > 100000000) {
    throw new ApiError('Price must be a number in Naira (0 or more).', 'BAD_REQUEST');
  }
  return {
    name: name,
    category: category,
    price: Math.round(price),
    description: cleanString_(input.description, 'Description', 1000, false),
    image: cleanImage_(input.image),
    inStock: toBool_(input.inStock, true),
    visible: toBool_(input.visible, true)
  };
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
  const settings = {};
  readSheetObjects_(SHEETS.settings).forEach(function (row) {
    const key = String(row.key || '').trim();
    const value = String(row.value === null || row.value === undefined ? '' : row.value).trim();
    if (PUBLIC_SETTING_KEYS.indexOf(key) !== -1 && value !== '') {
      settings[key] = value;
    }
  });
  return settings;
}

// ===== 9. Admin actions =====================================================

function actionWhoami_(data, ctx) {
  return { email: ctx.admin.email };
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
  return name + ': already exists, left unchanged.';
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
