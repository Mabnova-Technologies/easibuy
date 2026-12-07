// Admin dashboard (admin.html): Sign in with Google + calls to the Apps Script API.
// The server decides who is an admin (requireAdmin on every call). This file
// only shows or hides the screens; it never makes an access decision itself.
// Everything from the server or the token is shown with textContent, never as HTML.

const TOKEN_STORAGE_KEY = 'adminIdToken';
const API_TIMEOUT_MS = 30000;          // Apps Script can be slow on a cold start
const GSI_LOAD_TIMEOUT_MS = 10000;
const EXPIRY_MARGIN_MS = 30 * 1000;    // treat a token this close to expiry as expired
const EXPIRY_WARNING_MS = 5 * 60 * 1000;
const TAB_NAMES = ['overview', 'products', 'orders', 'messages', 'settings'];

const SESSION_CODES = ['UNAUTHORISED', 'FORBIDDEN'];
const FALLBACK_MESSAGES = {
  NETWORK: 'Could not reach the server. Check your internet connection and try again.',
  TIMEOUT: 'The server took too long to answer. Please try again.',
  SERVER_ERROR: 'Something went wrong. Please try again.'
};

let memoryToken = '';       // used if sessionStorage is blocked
let gsiReady = false;
let gsiFailed = false;
let currentScreen = 'loading'; // loading | setup | signin | checking | dashboard
let verifyCounter = 0;      // ignores answers to an older sign-in attempt
let expiryTimer = null;
let sheetBusinessName = '';  // from getSettings (Step 8.7); '' = use js/config.js
const els = {};

// Error with a message that is safe to show and a code (server codes + NETWORK, TIMEOUT).
class AdminApiError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AdminApiError';
    this.code = code || 'SERVER_ERROR';
  }
}

// --- Config -----------------------------------------------------------------

function getAdminConfig() {
  const c = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG : {};
  const apiUrl = typeof c.apiUrl === 'string' ? c.apiUrl.trim() : '';
  const clientId = typeof c.googleClientId === 'string' ? c.googleClientId.trim() : '';
  return {
    apiUrl: /^https:\/\/\S+$/i.test(apiUrl) ? apiUrl : '',
    clientId,
    businessName: sheetBusinessName || (typeof c.businessName === 'string' ? c.businessName : '')
  };
}

// --- Token storage (sessionStorage only, cleared on sign-out) -------------------

function getToken() {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || memoryToken;
  } catch (error) {
    return memoryToken;
  }
}

function setToken(token) {
  memoryToken = token;
  try {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch (error) {
    // Storage blocked: the in-memory copy still works for this page.
  }
}

function clearToken() {
  memoryToken = '';
  try {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch (error) {
    // nothing stored
  }
}

// Reads the token's payload for display and expiry warnings ONLY.
// It is not verified here; the server checks every token on every call.
function decodeTokenPayload(token) {
  try {
    const part = String(token).split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return payload && typeof payload === 'object' ? payload : null;
  } catch (error) {
    return null;
  }
}

function getTokenExpiryMs(token) {
  const payload = decodeTokenPayload(token);
  const exp = payload ? Number(payload.exp) : NaN;
  return Number.isFinite(exp) ? exp * 1000 : null;
}

function getTokenEmail(token) {
  const payload = decodeTokenPayload(token);
  return payload && typeof payload.email === 'string' ? payload.email : '';
}

// Unknown expiry = let the server decide.
function isKnownExpired(token) {
  const expiry = getTokenExpiryMs(token);
  return expiry !== null && expiry - EXPIRY_MARGIN_MS <= Date.now();
}

// --- API: every admin call goes through api() ---------------------------------

// POSTs { action, idToken, ...data } as plain text (no Content-Type header, so
// no CORS preflight) and returns `data` from { ok: true, data }.
// Throws AdminApiError. On UNAUTHORISED / FORBIDDEN it also ends the session
// and shows the sign-in screen, so callers only need to show err.message for
// other codes (use isSessionError(err) to skip those).
async function api(action, data = {}, options = {}) {
  const { apiUrl } = getAdminConfig();
  const token = getToken();
  if (!token) {
    const error = new AdminApiError('Please sign in again.', 'UNAUTHORISED');
    endSession(error.code, error.message);
    throw error;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || API_TIMEOUT_MS);
  let body;
  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      body: JSON.stringify({ ...data, action, idToken: token }),
      signal: controller.signal
    });
    if (!response.ok) throw new AdminApiError(FALLBACK_MESSAGES.SERVER_ERROR, 'SERVER_ERROR');
    body = await response.json().catch(() => null);
  } catch (error) {
    if (error instanceof AdminApiError) throw error;
    if (error && error.name === 'AbortError') throw new AdminApiError(FALLBACK_MESSAGES.TIMEOUT, 'TIMEOUT');
    throw new AdminApiError(FALLBACK_MESSAGES.NETWORK, 'NETWORK');
  } finally {
    clearTimeout(timer);
  }

  if (!body || typeof body !== 'object') {
    throw new AdminApiError(FALLBACK_MESSAGES.SERVER_ERROR, 'SERVER_ERROR');
  }
  if (body.ok === true) return body.data === undefined ? null : body.data;

  const code = typeof body.code === 'string' ? body.code : 'SERVER_ERROR';
  const message = typeof body.error === 'string' && body.error.trim()
    ? body.error.trim().slice(0, 300)
    : FALLBACK_MESSAGES.SERVER_ERROR;
  // Only end the session if this token is still the current one (a newer
  // sign-in may have replaced it while the request was running).
  if (SESSION_CODES.includes(code) && getToken() === token) {
    endSession(code, message, getTokenEmail(token));
  }
  throw new AdminApiError(message, code);
}

function isSessionError(error) {
  return error instanceof AdminApiError && SESSION_CODES.includes(error.code);
}

// --- Screens ------------------------------------------------------------------

function cacheElements() {
  [
    'signin-view', 'signin-lead', 'signin-status', 'signin-status-text', 'signin-message',
    'gsi-wrap', 'gsi-button', 'gsi-error', 'retry-btn', 'dashboard', 'admin-account', 'admin-email',
    'signout-btn', 'admin-tabs', 'session-warning', 'session-warning-text', 'renew-button',
    'admin-business-name', 'main-content',
    // Products panel (Step 8.4)
    'product-add-btn', 'product-refresh-btn', 'product-search', 'product-filter', 'product-count',
    'product-feedback', 'product-state', 'product-list', 'product-modal', 'product-modal-title',
    'product-form', 'product-form-error', 'product-name', 'product-category', 'product-price',
    'product-description', 'product-description-count', 'product-image', 'product-instock',
    'product-visible', 'product-save-btn', 'image-preview-img', 'image-preview-empty',
    'image-preview-text', 'image-file', 'image-upload-btn', 'image-upload-status',
    'delete-modal', 'delete-product-name', 'delete-error', 'delete-confirm-btn',
    // Orders and Overview panels (Step 8.5)
    'order-filter', 'order-refresh-btn', 'order-count', 'order-feedback', 'order-state', 'order-list',
    'complete-modal', 'complete-form', 'complete-error', 'complete-product', 'complete-quantity',
    'complete-quantity-error', 'complete-total', 'complete-total-error', 'complete-save-btn',
    'overview-refresh-btn', 'overview-period', 'overview-state', 'overview-body', 'overview-stats',
    'best-sellers', 'best-sellers-hint',
    // Messages panel (Step 8.6)
    'message-refresh-btn', 'message-filter', 'message-count', 'message-feedback', 'message-state',
    'message-list', 'message-modal', 'message-error', 'message-from', 'message-email-row', 'message-email',
    'message-phone-row', 'message-phone', 'message-date', 'message-body', 'message-reply-email',
    'message-reply-whatsapp', 'message-no-reply', 'message-read-btn', 'message-delete-btn',
    'message-delete-modal', 'message-delete-error', 'message-delete-name', 'message-delete-confirm-btn',
    // Settings panel (Step 8.7)
    'settings-refresh-btn', 'settings-state', 'settings-form', 'settings-feedback', 'settings-dirty',
    'settings-save-btn', 'logo-preview-img', 'logo-preview-empty', 'logo-file', 'logo-upload-btn',
    'logo-remove-btn', 'logo-upload-status', 'setting-logo-url'
  ].forEach((id) => {
    els[id.replace(/-([a-z])/g, (m, ch) => ch.toUpperCase())] = document.getElementById(id);
  });
}

function setStatus(text) {
  els.signinStatus.hidden = !text;
  els.signinStatusText.textContent = text || '';
}

// type: 'info' | 'error' | 'denied'. Built with textContent only.
function showMessage(type, title, text, email) {
  const box = els.signinMessage;
  box.replaceChildren();
  box.className = `admin-alert admin-alert--${type}`;
  const strong = document.createElement('p');
  strong.className = 'admin-alert-title';
  strong.textContent = title;
  box.append(strong);
  if (email) {
    const who = document.createElement('p');
    who.className = 'admin-alert-email';
    who.textContent = email;
    box.append(who);
  }
  if (text) {
    const p = document.createElement('p');
    p.className = 'mb-0';
    p.textContent = text;
    box.append(p);
  }
  box.hidden = false;
}

function clearMessage() {
  els.signinMessage.hidden = true;
  els.signinMessage.replaceChildren();
}

function showSetupNeeded() {
  currentScreen = 'setup';
  els.signinLead.textContent = 'The admin dashboard is not connected to the shop data yet.';
  setStatus('');
  showMessage('info', "Admin isn't set up yet",
    'Fill in apiUrl and googleClientId in js/config.js. See README.md, "Admin dashboard setup".');
  els.gsiWrap.hidden = true;
  els.retryBtn.hidden = true;
}

function showSignInScreen() {
  currentScreen = 'signin';
  hideDashboard();
  els.signinView.hidden = false;
  els.retryBtn.hidden = true;
  showSignInScreenControls();
}

// Google button, "loading" line or "could not load" line, depending on the GSI script.
function showSignInScreenControls() {
  els.gsiError.hidden = !gsiFailed;
  if (gsiReady) {
    setStatus('');
    renderSignInButton();
  } else {
    els.gsiWrap.hidden = true;
    setStatus(gsiFailed ? '' : 'Loading Google sign-in...');
  }
}

function showChecking() {
  currentScreen = 'checking';
  hideDashboard();
  els.signinView.hidden = false;
  els.gsiWrap.hidden = true;
  els.retryBtn.hidden = true;
  clearMessage();
  setStatus('Checking your sign-in...');
}

function hideDashboard() {
  clearExpiryWarning();
  els.dashboard.hidden = true;
  els.adminAccount.hidden = true;
  els.adminEmail.textContent = '';
  els.adminEmail.removeAttribute('title');
}

function showDashboard(email) {
  currentScreen = 'dashboard';
  els.adminEmail.textContent = email;
  els.adminEmail.title = email;
  els.signinView.hidden = true;
  els.adminAccount.hidden = false;
  els.dashboard.hidden = false;
  activateTab(getTabFromHash(), false);
  ensureSettingsLoaded(); // business name for the header (and the Settings tab)
  scheduleExpiryWarning();
  els.mainContent.focus();
}

// --- Sign in / out ------------------------------------------------------------

// Sends the current token to whoami. Only a successful answer shows the dashboard.
async function verifySession() {
  const attempt = ++verifyCounter;
  showChecking();
  try {
    const data = await api('whoami');
    if (attempt !== verifyCounter) return;
    const email = data && typeof data.email === 'string' ? data.email : '';
    showDashboard(email);
  } catch (error) {
    if (attempt !== verifyCounter || isSessionError(error)) return; // already on the sign-in screen
    // Server busy / offline etc.: keep the token so "Try again" can reuse it.
    showSignInScreen();
    showMessage('error', 'Could not sign you in', error.message);
    els.retryBtn.hidden = false;
  }
}

// Token renewed from the warning banner: check it without leaving the dashboard.
async function renewSession() {
  const attempt = ++verifyCounter;
  try {
    const data = await api('whoami');
    if (attempt !== verifyCounter) return;
    const email = data && typeof data.email === 'string' ? data.email : '';
    els.adminEmail.textContent = email;
    els.adminEmail.title = email;
    scheduleExpiryWarning();
  } catch (error) {
    if (attempt !== verifyCounter || isSessionError(error)) return;
    els.sessionWarningText.textContent = `Could not renew your sign-in: ${error.message}`;
  }
}

// Google calls this with response.credential (the ID token) after sign-in.
function handleCredential(response) {
  const token = response && typeof response.credential === 'string' ? response.credential : '';
  if (!token) {
    showSignInScreen();
    showMessage('error', 'Sign-in did not finish', 'Please try again.');
    return;
  }
  setToken(token);
  if (currentScreen === 'dashboard') {
    renewSession();
  } else {
    verifySession();
  }
}

// Clears the token and returns to the sign-in screen with a message.
// Idempotent: several failed calls at once end up on the same screen.
function endSession(code, serverMessage, email) {
  verifyCounter++;
  clearToken();
  resetProductsPanel();
  resetOrdersPanel();
  resetOverviewPanel();
  resetMessagesPanel();
  resetSettingsPanel();
  showSignInScreen();
  if (code === 'FORBIDDEN') {
    showMessage('denied', 'Access denied',
      'This Google account is not an admin for this shop. Sign in with a different account, or ask the owner to add this email.',
      email);
  } else if (code === 'SIGNED_OUT') {
    showMessage('info', 'You have signed out.', '');
  } else {
    showMessage('error', 'Please sign in again', serverMessage || 'Your sign-in has expired.');
  }
}

function signOut() {
  if (!confirmDiscardSettings()) return;
  if (gsiReady) window.google.accounts.id.disableAutoSelect();
  endSession('SIGNED_OUT');
}

// --- Google Identity Services ---------------------------------------------------

function isGsiLoaded() {
  return Boolean(window.google && window.google.accounts && window.google.accounts.id);
}

// Resolves once Google's async script is ready; rejects if it never loads.
function waitForGsi() {
  return new Promise((resolve, reject) => {
    if (isGsiLoaded()) {
      resolve();
      return;
    }
    const script = document.getElementById('gsi-client');
    const timer = setTimeout(() => finish(), GSI_LOAD_TIMEOUT_MS);
    function finish() {
      clearTimeout(timer);
      if (script) {
        script.removeEventListener('load', finish);
        script.removeEventListener('error', finish);
      }
      if (isGsiLoaded()) resolve();
      else reject(new Error('Google sign-in did not load'));
    }
    if (script) {
      script.addEventListener('load', finish);
      script.addEventListener('error', finish);
    }
  });
}

function renderGoogleButton(container) {
  container.replaceChildren();
  window.google.accounts.id.renderButton(container, { theme: 'outline', size: 'large' });
}

function renderSignInButton() {
  els.gsiWrap.hidden = false;
  renderGoogleButton(els.gsiButton);
}

async function initGoogleSignIn(clientId) {
  try {
    await waitForGsi();
    window.google.accounts.id.initialize({ client_id: clientId, callback: handleCredential });
    gsiReady = true;
  } catch (error) {
    gsiFailed = true;
  }
  // Update the sign-in screen only if it is showing (not while a stored
  // token is being checked or the dashboard is open).
  if (currentScreen === 'signin') showSignInScreenControls();
}

// --- Expiry warning (display only; the server still decides) -------------------

function clearExpiryWarning() {
  clearTimeout(expiryTimer);
  expiryTimer = null;
  if (els.sessionWarning) {
    els.sessionWarning.hidden = true;
    els.renewButton.replaceChildren();
  }
}

function scheduleExpiryWarning() {
  clearExpiryWarning();
  const expiry = getTokenExpiryMs(getToken());
  if (expiry === null) return;
  const delay = Math.max(0, expiry - EXPIRY_WARNING_MS - Date.now());
  expiryTimer = setTimeout(() => showExpiryWarning(expiry), delay);
}

function showExpiryWarning(expiry) {
  const time = new Date(expiry).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' });
  els.sessionWarningText.textContent = `Your sign-in ends at ${time}. Sign in again to keep working without losing your place.`;
  els.sessionWarning.hidden = false;
  if (gsiReady) renderGoogleButton(els.renewButton);
}

// --- Tabs -----------------------------------------------------------------------

function getTabFromHash() {
  const name = window.location.hash.slice(1);
  return TAB_NAMES.includes(name) ? name : 'overview';
}

function activateTab(name, focusTab) {
  els.adminTabs.querySelectorAll('[role="tab"]').forEach((tab) => {
    const selected = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    tab.classList.toggle('is-active', selected);
    if (selected && focusTab) tab.focus();
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    if (panel) panel.hidden = !selected;
  });
  if (window.location.hash.slice(1) !== name) {
    history.replaceState(null, '', `#${name}`);
  }
  if (currentScreen !== 'dashboard') return;
  if (name === 'products') ensureProductsLoaded();
  else if (name === 'orders') ensureOrdersLoaded();
  else if (name === 'overview') ensureOverviewLoaded();
  else if (name === 'messages') ensureMessagesLoaded();
  else if (name === 'settings') ensureSettingsLoaded();
}

function getActiveTabName() {
  const tab = els.adminTabs.querySelector('[role="tab"][aria-selected="true"]');
  return tab ? tab.dataset.tab : '';
}

// Tab clicks and arrow keys: leaving Settings with unsaved changes asks first.
function requestTab(name, focusTab) {
  if (getActiveTabName() === 'settings' && name !== 'settings' && !confirmDiscardSettings()) return;
  activateTab(name, focusTab);
}

function handleTabClick(event) {
  const tab = event.target.closest('[role="tab"]');
  if (tab) requestTab(tab.dataset.tab, false);
}

// Arrow keys move between tabs (works for the mobile row and the desktop sidebar).
function handleTabKeydown(event) {
  const tabs = Array.from(els.adminTabs.querySelectorAll('[role="tab"]'));
  const index = tabs.indexOf(document.activeElement);
  if (index === -1) return;
  const moves = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  let next = null;
  if (event.key in moves) next = (index + moves[event.key] + tabs.length) % tabs.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = tabs.length - 1;
  if (next === null) return;
  event.preventDefault();
  requestTab(tabs[next].dataset.tab, true);
}

// --- Products panel (Step 8.4) ----------------------------------------------------
// Validation mirrors validateProduct_ / cleanImage_ in apps-script/Code.gs; the
// server checks everything again. Product data is shown with textContent only.

const PRODUCT_CATEGORIES = { caps: 'Caps', fabrics: 'Fabrics', readymade: 'Readymade', luggage: 'Luggage' };
const PRODUCT_LIMITS = { name: 120, description: 1000, image: 500, maxPrice: 100000000 };
const IMAGE_URL_PATTERN = /^https:\/\/[^\s"'<>]+$/i;
const IMAGE_PATH_PATTERN = /^images\/[a-z0-9_\-./]+$/i;
const IMAGE_MAX_SIDE = 1200;                         // px, long side
const IMAGE_QUALITY = 0.8;
const IMAGE_MAX_UPLOAD_BYTES = 2 * 1024 * 1024;      // server limit
const IMAGE_MAX_SOURCE_BYTES = 30 * 1024 * 1024;     // refuse huge originals before decoding
const UPLOAD_TIMEOUT_MS = 90000;
const PREVIEW_DELAY_MS = 400;
const FEEDBACK_HIDE_MS = 6000;

const priceFormatter = new Intl.NumberFormat('en-NG');
const productState = {
  list: [],
  loaded: false,
  loading: false,
  loadCounter: 0,         // ignores answers to an older list request
  query: '',
  category: 'all',
  pendingStock: new Set(),
  editingId: null,        // null = adding a new product
  deletingId: null,
  saving: false,
  deleting: false,
  uploading: false,
  uploadCounter: 0,       // ignores an upload that finishes after the form closed
  lastTrigger: null
};
const feedbackTimers = new Map();   // feedback box -> auto-hide timer
let previewTimer = null;
let switchCounter = 0;

function formatNaira(amount) {
  return typeof amount === 'number' && Number.isFinite(amount) ? `₦${priceFormatter.format(amount)}` : 'No price';
}

// A picture src the dashboard may load: https:// or a site path under images/.
function safeImageSrc(value) {
  if (typeof value !== 'string') return '';
  const src = value.trim();
  if (!src || src.length > PRODUCT_LIMITS.image) return '';
  if (IMAGE_URL_PATTERN.test(src)) return src;
  if (IMAGE_PATH_PATTERN.test(src) && !src.includes('..') && !src.includes('//')) return src;
  return '';
}

function productKey(id) {
  return id === null || id === undefined ? '' : String(id);
}

function findProduct(key) {
  return productState.list.find((p) => productKey(p.id) === key) || null;
}

function normalizeAdminProduct(value) {
  const p = value && typeof value === 'object' ? value : {};
  const text = (v) => (typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : ''));
  return {
    id: typeof p.id === 'number' || typeof p.id === 'string' ? p.id : '',
    name: text(p.name),
    category: text(p.category),
    price: typeof p.price === 'number' && Number.isFinite(p.price) ? p.price : null,
    description: text(p.description),
    image: text(p.image),
    inStock: p.inStock !== false,
    visible: p.visible !== false,
    updatedAt: text(p.updatedAt)
  };
}

function getModal(element) {
  return window.bootstrap && window.bootstrap.Modal ? window.bootstrap.Modal.getOrCreateInstance(element) : null;
}

function isModalOpen(element) {
  return element.classList.contains('show');
}

function setButtonBusy(button, busy, label) {
  button.disabled = busy;
  const spinner = button.querySelector('.spinner-border');
  if (spinner) spinner.hidden = !busy;
  if (label) button.querySelector('.btn-label').textContent = label;
}

// --- Loading the list ---

async function loadProducts() {
  const attempt = ++productState.loadCounter;
  productState.loading = true;
  productState.pendingStock.clear(); // answers to older stock taps are ignored
  els.productList.replaceChildren();
  els.productCount.textContent = '';
  renderProductState('loading');
  try {
    const data = await api('listProducts');
    if (attempt !== productState.loadCounter) return;
    const list = data && Array.isArray(data.products) ? data.products : [];
    productState.list = list.filter((p) => p && typeof p === 'object').map(normalizeAdminProduct);
    productState.loaded = true;
    renderProducts();
  } catch (error) {
    if (attempt !== productState.loadCounter || isSessionError(error)) return;
    renderProductState('error', error.message);
  } finally {
    if (attempt === productState.loadCounter) productState.loading = false;
  }
}

function ensureProductsLoaded() {
  if (!productState.loaded && !productState.loading) loadProducts();
}

// Called when the session ends: forget everything and close any open form.
function resetProductsPanel() {
  productState.loadCounter++;
  productState.uploadCounter++;
  productState.list = [];
  productState.loaded = false;
  productState.loading = false;
  productState.pendingStock.clear();
  productState.lastTrigger = null;
  setUploading(false);
  [els.productModal, els.deleteModal].forEach((element) => {
    const modal = window.bootstrap && window.bootstrap.Modal ? window.bootstrap.Modal.getInstance(element) : null;
    if (modal) modal.hide();
  });
  els.productList.replaceChildren();
  els.productState.replaceChildren();
  els.productCount.textContent = '';
  hideProductFeedback();
}

// --- Rendering the list ---

function getFilteredProducts() {
  const query = productState.query.trim().toLowerCase();
  return productState.list.filter((p) => {
    if (productState.category !== 'all' && p.category !== productState.category) return false;
    if (!query) return true;
    const label = PRODUCT_CATEGORIES[p.category] || p.category;
    return `${p.name} ${p.description} ${label}`.toLowerCase().includes(query);
  });
}

function renderProducts() {
  const total = productState.list.length;
  const filtered = getFilteredProducts();
  const filtering = productState.query.trim() !== '' || productState.category !== 'all';

  if (total === 0) {
    els.productCount.textContent = '';
    els.productList.replaceChildren();
    renderProductState('empty');
    return;
  }
  els.productCount.textContent = filtering
    ? `Showing ${filtered.length} of ${total} products`
    : `${total} ${total === 1 ? 'product' : 'products'}`;
  if (filtered.length === 0) {
    els.productList.replaceChildren();
    renderProductState('nomatch');
    return;
  }
  renderProductState('');
  els.productList.replaceChildren(buildProductTable(filtered));
}

// type: loading | error | empty | nomatch | '' (nothing)
function renderProductState(type, message) {
  const box = els.productState;
  box.replaceChildren();
  if (!type) return;
  if (type === 'loading') {
    box.append(buildLoadingStatus('Loading products...'));
  } else if (type === 'error') {
    box.append(buildLoadError('Could not load your products', message, loadProducts));
  } else if (type === 'empty') {
    box.append(buildPlaceholder('bi bi-box-seam', 'No products yet',
      'Add your first product and it will appear on the website.', 'Add a product',
      (event) => openProductForm(null, event.currentTarget)));
  } else {
    box.append(buildPlaceholder('bi bi-search', 'No products match',
      'Try another word or category.', 'Clear search', clearProductFilters));
  }
}

// --- Shared state boxes (loading / error / empty), used by every panel ---

function buildLoadingStatus(label) {
  const status = document.createElement('div');
  status.className = 'admin-status';
  status.setAttribute('role', 'status');
  const spinner = document.createElement('span');
  spinner.className = 'spinner-border spinner-border-sm';
  spinner.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.textContent = label;
  status.append(spinner, text);
  return status;
}

function buildLoadError(titleText, message, onRetry) {
  const alert = document.createElement('div');
  alert.className = 'admin-alert admin-alert--error';
  alert.setAttribute('role', 'alert');
  const title = document.createElement('p');
  title.className = 'admin-alert-title';
  title.textContent = titleText;
  const text = document.createElement('p');
  text.textContent = message || FALLBACK_MESSAGES.SERVER_ERROR;
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'btn-brand btn-brand-outline admin-small-btn mt-2';
  const retryIcon = document.createElement('i');
  retryIcon.className = 'bi bi-arrow-clockwise';
  retryIcon.setAttribute('aria-hidden', 'true');
  retry.append(retryIcon, document.createTextNode(' Try again'));
  retry.addEventListener('click', () => onRetry());
  alert.append(title, text, retry);
  return alert;
}

// Button is optional (no buttonText = no button).
function buildPlaceholder(iconClass, titleText, bodyText, buttonText, onClick) {
  const placeholder = document.createElement('div');
  placeholder.className = 'admin-placeholder';
  const icon = document.createElement('i');
  icon.className = iconClass;
  icon.setAttribute('aria-hidden', 'true');
  const title = document.createElement('p');
  title.className = 'admin-placeholder-title';
  title.textContent = titleText;
  const text = document.createElement('p');
  text.textContent = bodyText;
  placeholder.append(icon, title, text);
  if (buttonText) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-brand btn-brand-outline admin-small-btn';
    button.textContent = buttonText;
    button.addEventListener('click', onClick);
    placeholder.append(button);
  }
  return placeholder;
}

function buildProductTable(list) {
  const table = document.createElement('table');
  table.className = 'table product-table';
  const caption = document.createElement('caption');
  caption.className = 'visually-hidden';
  caption.textContent = 'Products';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  [['Photo', true], ['Name'], ['Category'], ['Price'], ['Stock'], ['Website'], ['Actions', true]].forEach(([label, hiddenLabel]) => {
    const th = document.createElement('th');
    th.scope = 'col';
    if (hiddenLabel) {
      const span = document.createElement('span');
      span.className = 'visually-hidden';
      span.textContent = label;
      th.append(span);
    } else {
      th.textContent = label;
    }
    headRow.append(th);
  });
  thead.append(headRow);
  const tbody = document.createElement('tbody');
  list.forEach((product) => tbody.append(buildProductRow(product)));
  table.append(caption, thead, tbody);
  return table;
}

function buildThumb(product) {
  const src = safeImageSrc(product.image);
  const fallback = () => {
    const block = document.createElement('div');
    block.className = 'pt-thumb pt-thumb--empty pattern-adire';
    block.setAttribute('role', 'img');
    block.setAttribute('aria-label', 'No photo');
    return block;
  };
  if (!src) return fallback();
  const img = document.createElement('img');
  img.className = 'pt-thumb';
  img.alt = `Photo of ${product.name}`;
  img.width = 56;
  img.height = 56;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.addEventListener('error', () => img.replaceWith(fallback()), { once: true });
  img.src = src;
  return img;
}

function buildProductRow(product) {
  const key = productKey(product.id);
  const usable = key !== '';
  const row = document.createElement('tr');
  row.className = 'pt-row';
  row.classList.toggle('is-out', !product.inStock);
  row.classList.toggle('is-hidden', !product.visible);

  const photo = document.createElement('td');
  photo.className = 'pt-photo';
  photo.append(buildThumb(product));

  const name = document.createElement('th');
  name.scope = 'row';
  name.className = 'pt-name';
  name.textContent = product.name || '(no name)';
  if (!usable) {
    const warn = document.createElement('span');
    warn.className = 'pt-warning';
    warn.textContent = 'Needs an id in the Products tab before it can be changed here.';
    name.append(warn);
  }

  const category = document.createElement('td');
  category.className = 'pt-category';
  category.textContent = PRODUCT_CATEGORIES[product.category] || product.category || 'No category';

  const price = document.createElement('td');
  price.className = 'pt-price';
  price.textContent = formatNaira(product.price);

  const stock = document.createElement('td');
  stock.className = 'pt-stock';
  stock.append(buildStockSwitch(product, key, usable));

  const visibility = document.createElement('td');
  visibility.className = 'pt-visible';
  const badge = document.createElement('span');
  badge.className = `pt-badge ${product.visible ? 'is-visible' : 'is-hidden'}`;
  const badgeIcon = document.createElement('i');
  badgeIcon.className = product.visible ? 'bi bi-eye' : 'bi bi-eye-slash';
  badgeIcon.setAttribute('aria-hidden', 'true');
  badge.append(badgeIcon, document.createTextNode(product.visible ? ' Visible' : ' Hidden'));
  visibility.append(badge);

  const actions = document.createElement('td');
  actions.className = 'pt-actions';
  actions.append(
    buildRowButton('edit', key, 'bi bi-pencil', 'Edit', `Edit ${product.name}`, usable),
    buildRowButton('delete', key, 'bi bi-trash3', 'Delete', `Delete ${product.name}`, usable)
  );

  row.append(photo, name, category, price, stock, visibility, actions);
  return row;
}

function buildStockSwitch(product, key, usable) {
  const id = `stock-switch-${++switchCounter}`;
  const wrap = document.createElement('div');
  wrap.className = 'form-check form-switch admin-switch pt-switch';
  const input = document.createElement('input');
  input.className = 'form-check-input';
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.id = id;
  input.dataset.action = 'stock';
  input.dataset.key = key;
  input.checked = product.inStock;
  input.disabled = !usable || productState.pendingStock.has(key);
  const label = document.createElement('label');
  label.className = 'form-check-label';
  label.htmlFor = id;
  const text = document.createElement('span');
  text.className = 'pt-stock-text';
  text.textContent = product.inStock ? 'In stock' : 'Out of stock';
  const who = document.createElement('span');
  who.className = 'visually-hidden';
  who.textContent = `: ${product.name}`;
  label.append(text, who);
  wrap.append(input, label);
  return wrap;
}

function buildRowButton(action, key, iconClass, text, ariaLabel, enabled) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `admin-row-btn admin-row-btn--${action}`;
  button.dataset.action = action;
  button.dataset.key = key;
  button.disabled = !enabled;
  button.setAttribute('aria-label', ariaLabel);
  const icon = document.createElement('i');
  icon.className = iconClass;
  icon.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'admin-row-btn-label';
  label.textContent = text;
  button.append(icon, label);
  return button;
}

function clearProductFilters() {
  productState.query = '';
  productState.category = 'all';
  els.productSearch.value = '';
  els.productFilter.value = 'all';
  renderProducts();
  els.productSearch.focus();
}

// --- Feedback line above the list ---

// Shared by every panel. type: 'success' | 'error' | 'warning'. Text only.
// Success messages hide after a few seconds unless keep is true.
function showFeedback(box, type, text, keep = false) {
  clearTimeout(feedbackTimers.get(box));
  box.replaceChildren();
  box.className = `admin-alert admin-alert--${type} admin-feedback`;
  const p = document.createElement('p');
  p.className = 'mb-0';
  p.textContent = text;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn-close';
  close.setAttribute('aria-label', 'Dismiss');
  close.addEventListener('click', () => hideFeedback(box));
  box.append(p, close);
  box.hidden = false;
  if (type === 'success' && !keep) feedbackTimers.set(box, setTimeout(() => hideFeedback(box), FEEDBACK_HIDE_MS));
}

function hideFeedback(box) {
  clearTimeout(feedbackTimers.get(box));
  feedbackTimers.delete(box);
  box.hidden = true;
  box.replaceChildren();
}

function showProductFeedback(type, text) {
  showFeedback(els.productFeedback, type, text);
}

function hideProductFeedback() {
  hideFeedback(els.productFeedback);
}

// --- One-tap stock toggle (optimistic, rolled back on error) ---

function findStockSwitch(key) {
  return Array.from(els.productList.querySelectorAll('input[data-action="stock"]'))
    .find((input) => input.dataset.key === key) || null;
}

function syncStockSwitch(key) {
  const product = findProduct(key);
  const input = findStockSwitch(key);
  if (!product || !input) return;
  input.checked = product.inStock;
  input.disabled = productState.pendingStock.has(key);
  const text = input.parentElement.querySelector('.pt-stock-text');
  if (text) text.textContent = product.inStock ? 'In stock' : 'Out of stock';
  const row = input.closest('tr');
  if (row) row.classList.toggle('is-out', !product.inStock);
}

async function toggleStock(input) {
  const key = input.dataset.key;
  const product = findProduct(key);
  if (!product || productState.pendingStock.has(key)) {
    if (product) input.checked = product.inStock;
    return;
  }
  const previous = product.inStock;
  const next = input.checked;
  product.inStock = next;
  productState.pendingStock.add(key);
  syncStockSwitch(key);
  const counter = productState.loadCounter;
  try {
    const saved = await api('setStock', { id: product.id, inStock: next });
    if (counter !== productState.loadCounter) return; // list reloaded or signed out
    if (saved && typeof saved === 'object') Object.assign(product, normalizeAdminProduct(saved));
    markOverviewStale();
  } catch (error) {
    if (counter !== productState.loadCounter || isSessionError(error)) return;
    product.inStock = previous;
    showProductFeedback('error', `Could not change the stock of "${product.name}". ${error.message}`);
  } finally {
    if (counter === productState.loadCounter) {
      productState.pendingStock.delete(key);
      syncStockSwitch(key);
    }
  }
}

function handleListClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || !els.productList.contains(button)) return;
  const product = findProduct(button.dataset.key);
  if (!product) return;
  if (button.dataset.action === 'edit') openProductForm(product, button);
  else if (button.dataset.action === 'delete') openDeleteConfirm(product, button);
}

function handleListChange(event) {
  const input = event.target;
  if (input.matches && input.matches('input[data-action="stock"]')) toggleStock(input);
}

// --- Add / edit form ---

function fillCategorySelects() {
  Object.entries(PRODUCT_CATEGORIES).forEach(([value, label]) => {
    els.productFilter.append(new Option(label, value));
  });
  els.productCategory.append(new Option('Choose a category', ''));
  Object.entries(PRODUCT_CATEGORIES).forEach(([value, label]) => {
    els.productCategory.append(new Option(label, value));
  });
}

function readProductForm() {
  return {
    name: els.productName.value.trim(),
    category: els.productCategory.value,
    price: els.productPrice.value.trim(),
    priceInvalid: els.productPrice.validity ? els.productPrice.validity.badInput : false,
    description: els.productDescription.value.trim(),
    image: els.productImage.value.trim(),
    inStock: els.productInstock.checked,
    visible: els.productVisible.checked
  };
}

// Returns { field: message } with the same rules (and wording) as the server.
function validateProductValues(values) {
  const errors = {};
  if (!values.name) errors.name = 'Name is required.';
  else if (values.name.length > PRODUCT_LIMITS.name) errors.name = `Name must be ${PRODUCT_LIMITS.name} characters or fewer.`;

  if (!Object.prototype.hasOwnProperty.call(PRODUCT_CATEGORIES, values.category)) errors.category = 'Choose a category.';

  const price = Number(values.price);
  if (values.priceInvalid || values.price === '' || !Number.isFinite(price) || price < 0 || price > PRODUCT_LIMITS.maxPrice) {
    errors.price = 'Price must be a number in Naira, from 0 to 100,000,000.';
  }

  if (values.description.length > PRODUCT_LIMITS.description) {
    errors.description = `Description must be ${PRODUCT_LIMITS.description} characters or fewer.`;
  }

  if (values.image && !safeImageSrc(values.image)) {
    errors.image = 'Image must be a picture path starting with images/ or an https:// link.';
  }
  return errors;
}

const FORM_FIELDS = {
  name: 'productName',
  category: 'productCategory',
  price: 'productPrice',
  description: 'productDescription',
  image: 'productImage'
};

function showFieldError(field, message) {
  const input = els[FORM_FIELDS[field]];
  const feedback = document.getElementById(`product-${field}-error`);
  input.classList.toggle('is-invalid', Boolean(message));
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  feedback.textContent = message || '';
  feedback.hidden = !message;
}

function showFieldErrors(errors) {
  Object.keys(FORM_FIELDS).forEach((field) => showFieldError(field, errors[field] || ''));
}

function showFormError(message) {
  els.productFormError.textContent = message || '';
  els.productFormError.hidden = !message;
}

function updateDescriptionCount() {
  const length = els.productDescription.value.length;
  els.productDescriptionCount.textContent = `${length} / ${PRODUCT_LIMITS.description}`;
}

function openProductForm(product, trigger) {
  const modal = getModal(els.productModal);
  if (!modal) {
    showProductFeedback('error', 'Part of this page did not load. Please reload the page.');
    return;
  }
  productState.editingId = product ? product.id : null;
  productState.lastTrigger = trigger || null;
  productState.uploadCounter++; // forget any upload from an earlier form
  setUploading(false);
  setUploadStatus('', '');
  setButtonBusy(els.productSaveBtn, false, product ? 'Save changes' : 'Add product');

  els.productModalTitle.textContent = product ? 'Edit product' : 'Add product';
  els.productName.value = product ? product.name : '';
  els.productCategory.value = product && PRODUCT_CATEGORIES[product.category] ? product.category : '';
  els.productPrice.value = product && product.price !== null ? String(product.price) : '';
  els.productDescription.value = product ? product.description : '';
  els.productImage.value = product ? product.image : '';
  els.productInstock.checked = product ? product.inStock : true;
  els.productVisible.checked = product ? product.visible : true;
  showFieldErrors({});
  showFormError('');
  updateDescriptionCount();
  updateImagePreview();
  modal.show();
}

async function submitProductForm(event) {
  event.preventDefault();
  if (productState.saving || productState.uploading) return;
  showFormError('');
  const values = readProductForm();
  const errors = validateProductValues(values);
  showFieldErrors(errors);
  const firstInvalid = Object.keys(FORM_FIELDS).find((field) => errors[field]);
  if (firstInvalid) {
    els[FORM_FIELDS[firstInvalid]].focus();
    return;
  }

  const editing = productState.editingId !== null;
  const product = {
    name: values.name,
    category: values.category,
    price: Number(values.price),
    description: values.description,
    image: values.image,
    inStock: values.inStock,
    visible: values.visible
  };
  if (editing) product.id = productState.editingId;

  const counter = productState.loadCounter;
  productState.saving = true;
  setButtonBusy(els.productSaveBtn, true, 'Saving...');
  try {
    const saved = normalizeAdminProduct(await api('saveProduct', { product }));
    if (counter !== productState.loadCounter) return;
    if (productKey(saved.id) === '') throw new AdminApiError(FALLBACK_MESSAGES.SERVER_ERROR, 'SERVER_ERROR');
    const index = productState.list.findIndex((p) => productKey(p.id) === productKey(saved.id));
    if (index === -1) productState.list.push(saved);
    else productState.list[index] = saved;
    markOverviewStale();
    getModal(els.productModal).hide();
    renderProducts();
    showProductFeedback('success', editing ? `Saved changes to "${saved.name}".` : `Added "${saved.name}".`);
  } catch (error) {
    if (counter !== productState.loadCounter || isSessionError(error)) return;
    if (isModalOpen(els.productModal)) showFormError(error.message);
    else showProductFeedback('error', `Could not save "${product.name}". ${error.message}`);
  } finally {
    productState.saving = false;
    setButtonBusy(els.productSaveBtn, false, editing ? 'Save changes' : 'Add product');
  }
}

// --- Picture preview ---

function updateImagePreview() {
  clearTimeout(previewTimer);
  const value = els.productImage.value.trim();
  const src = safeImageSrc(value);
  const img = els.imagePreviewImg;
  if (!src) {
    img.hidden = true;
    img.removeAttribute('src');
    els.imagePreviewEmpty.hidden = false;
    els.imagePreviewText.textContent = value ? 'This link cannot be shown' : 'No photo yet';
    return;
  }
  if (img.getAttribute('src') === src) return;
  img.alt = 'Photo preview';
  img.src = src;
  img.hidden = false;
  els.imagePreviewEmpty.hidden = true;
}

function handlePreviewError() {
  if (!els.imagePreviewImg.getAttribute('src')) return;
  els.imagePreviewImg.hidden = true;
  els.imagePreviewEmpty.hidden = false;
  els.imagePreviewText.textContent = 'Could not load this photo. Check the link.';
}

function handleImageInput() {
  showFieldError('image', '');
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updateImagePreview, PREVIEW_DELAY_MS);
}

// --- Picture upload: resize on a canvas, then uploadImage ---

// type: '' | 'info' | 'success' | 'error'
function setUploadStatus(type, text) {
  els.imageUploadStatus.className = `image-upload-status${type ? ` is-${type}` : ''}`;
  els.imageUploadStatus.textContent = text || '';
}

function setUploading(busy) {
  productState.uploading = busy;
  setButtonBusy(els.imageUploadBtn, busy, busy ? 'Uploading...' : 'Upload photo');
  els.imageUploadBtn.querySelector('.bi').hidden = busy;
  els.productImage.readOnly = busy;
  if (!productState.saving) els.productSaveBtn.disabled = busy;
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.addEventListener('load', () => {
      URL.revokeObjectURL(url);
      resolve(img);
    }, { once: true });
    img.addEventListener('error', () => {
      URL.revokeObjectURL(url);
      reject(new Error('This photo could not be opened. Please use a JPG, PNG or WebP photo.'));
    }, { once: true });
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });
}

// Shrinks to maxSide on the long side and returns a WebP blob
// (JPEG on browsers that cannot make WebP).
async function resizeImage(file, maxSide = IMAGE_MAX_SIDE) {
  const img = await loadImageElement(file);
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  if (!width || !height) throw new Error('This photo could not be opened. Please try another one.');
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let type = 'image/webp';
  let blob = await canvasToBlob(canvas, type, IMAGE_QUALITY);
  if (!blob || blob.type !== 'image/webp') {
    // No WebP encoder: JPEG has no transparency, so put white behind the picture.
    type = 'image/jpeg';
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    blob = await canvasToBlob(canvas, type, IMAGE_QUALITY);
  }
  if (blob && blob.size > IMAGE_MAX_UPLOAD_BYTES) {
    blob = await canvasToBlob(canvas, type, 0.6);
  }
  canvas.width = 0; // free the memory on phones
  canvas.height = 0;
  if (!blob || blob.type !== type) throw new Error('This browser could not prepare the photo. Please try another browser.');
  if (blob.size > IMAGE_MAX_UPLOAD_BYTES) throw new Error('This photo is still too large after resizing. Please try another one.');
  return blob;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(',') + 1));
    });
    reader.addEventListener('error', () => reject(new Error('The photo could not be read. Please try again.')));
    reader.readAsDataURL(blob);
  });
}

function buildUploadName(originalName, type, fallback = 'product') {
  const base = String(originalName || fallback).replace(/\.[^.]*$/, '') || fallback;
  return `${base}.${type === 'image/webp' ? 'webp' : 'jpg'}`;
}

// Shared by product photos and the logo (Settings): '' if the file can be used.
function pictureFileProblem(file) {
  if (file.type && !file.type.startsWith('image/')) return 'Please pick a photo (JPG, PNG or WebP).';
  if (file.size > IMAGE_MAX_SOURCE_BYTES) return 'This photo is too big (over 30 MB). Please pick a smaller one.';
  return '';
}

// Shared by product photos and the logo: resizes on a canvas, sends it to
// uploadImage and returns the public picture link. Returns '' if isCurrent()
// turns false on the way (form closed, newer upload). Throws on errors.
async function uploadPicture(file, { maxSide = IMAGE_MAX_SIDE, fallbackName = 'product', onProgress, isCurrent }) {
  const blob = await resizeImage(file, maxSide);
  if (!isCurrent()) return '';
  onProgress(`Uploading photo (${Math.max(1, Math.round(blob.size / 1024))} KB)...`);
  const base64 = await blobToBase64(blob);
  const data = await api('uploadImage', {
    fileName: buildUploadName(file.name, blob.type, fallbackName),
    mimeType: blob.type,
    base64
  }, { timeoutMs: UPLOAD_TIMEOUT_MS });
  if (!isCurrent()) return '';
  const url = data && typeof data.url === 'string' ? safeImageSrc(data.url) : '';
  if (!url) throw new AdminApiError('The upload did not return a usable photo link.', 'SERVER_ERROR');
  return url;
}

async function handleImageFile() {
  const file = els.imageFile.files && els.imageFile.files[0];
  els.imageFile.value = ''; // lets the same file be picked again
  if (!file || productState.uploading) return;
  const problem = pictureFileProblem(file);
  if (problem) {
    setUploadStatus('error', problem);
    return;
  }

  const attempt = ++productState.uploadCounter;
  const isCurrent = () => attempt === productState.uploadCounter;
  setUploading(true);
  setUploadStatus('info', 'Preparing photo...');
  try {
    const url = await uploadPicture(file, { onProgress: (text) => setUploadStatus('info', text), isCurrent });
    if (!url || !isCurrent()) return;
    els.productImage.value = url;
    showFieldError('image', '');
    updateImagePreview();
    setUploadStatus('success', 'Photo uploaded. Save the product to use it.');
  } catch (error) {
    if (attempt !== productState.uploadCounter || isSessionError(error)) return;
    setUploadStatus('error', error.message || FALLBACK_MESSAGES.SERVER_ERROR);
  } finally {
    if (attempt === productState.uploadCounter) setUploading(false);
  }
}

// --- Delete with confirmation ---

function openDeleteConfirm(product, trigger) {
  const modal = getModal(els.deleteModal);
  if (!modal) {
    showProductFeedback('error', 'Part of this page did not load. Please reload the page.');
    return;
  }
  productState.deletingId = product.id;
  productState.lastTrigger = trigger || null;
  els.deleteProductName.textContent = product.name || 'this product';
  els.deleteError.hidden = true;
  els.deleteError.textContent = '';
  setButtonBusy(els.deleteConfirmBtn, false, 'Delete');
  modal.show();
}

async function confirmDelete() {
  if (productState.deleting) return;
  const key = productKey(productState.deletingId);
  const product = findProduct(key);
  if (!product) {
    getModal(els.deleteModal).hide();
    return;
  }
  const counter = productState.loadCounter;
  productState.deleting = true;
  setButtonBusy(els.deleteConfirmBtn, true, 'Deleting...');
  els.deleteError.hidden = true;
  try {
    await api('deleteProduct', { id: product.id });
    if (counter !== productState.loadCounter) return;
    productState.list = productState.list.filter((p) => productKey(p.id) !== key);
    markOverviewStale();
    productState.lastTrigger = null; // its row is gone
    getModal(els.deleteModal).hide();
    renderProducts();
    showProductFeedback('success', `Deleted "${product.name}".`);
  } catch (error) {
    if (counter !== productState.loadCounter || isSessionError(error)) return;
    els.deleteError.textContent = error.message;
    els.deleteError.hidden = false;
  } finally {
    productState.deleting = false;
    setButtonBusy(els.deleteConfirmBtn, false, 'Delete');
  }
}

// Back to the button that opened the dialog, or the panel if it is gone.
function restoreFocusAfterModal() {
  if (currentScreen !== 'dashboard') return;
  const trigger = productState.lastTrigger;
  productState.lastTrigger = null;
  if (trigger && trigger.isConnected && !trigger.disabled) trigger.focus();
  else document.getElementById('panel-products').focus();
}

function initProducts() {
  fillCategorySelects();
  els.productAddBtn.addEventListener('click', (event) => openProductForm(null, event.currentTarget));
  els.productRefreshBtn.addEventListener('click', () => {
    hideProductFeedback();
    loadProducts();
  });
  els.productSearch.addEventListener('input', () => {
    productState.query = els.productSearch.value;
    if (productState.loaded) renderProducts();
  });
  els.productFilter.addEventListener('change', () => {
    productState.category = els.productFilter.value;
    if (productState.loaded) renderProducts();
  });
  els.productList.addEventListener('click', handleListClick);
  els.productList.addEventListener('change', handleListChange);

  els.productForm.addEventListener('submit', submitProductForm);
  els.productDescription.addEventListener('input', updateDescriptionCount);
  els.productImage.addEventListener('input', handleImageInput);
  els.productImage.addEventListener('change', updateImagePreview);
  els.imagePreviewImg.addEventListener('error', handlePreviewError);
  els.imageUploadBtn.addEventListener('click', () => els.imageFile.click());
  els.imageFile.addEventListener('change', handleImageFile);
  ['productName', 'productCategory', 'productPrice', 'productDescription'].forEach((name) => {
    els[name].addEventListener('input', () => {
      const field = Object.keys(FORM_FIELDS).find((key) => FORM_FIELDS[key] === name);
      showFieldError(field, '');
    });
  });
  els.productModal.addEventListener('shown.bs.modal', () => els.productName.focus());
  els.productModal.addEventListener('hidden.bs.modal', () => {
    productState.uploadCounter++; // an upload still running is ignored
    setUploading(false);
    restoreFocusAfterModal();
  });

  els.deleteConfirmBtn.addEventListener('click', confirmDelete);
  els.deleteModal.addEventListener('shown.bs.modal', () => {
    const cancel = els.deleteModal.querySelector('[data-bs-dismiss="modal"].btn-brand');
    if (cancel) cancel.focus();
  });
  els.deleteModal.addEventListener('hidden.bs.modal', restoreFocusAfterModal);
}

// --- Orders panel (Step 8.5) ------------------------------------------------------
// Requests logged by cart.html (logOrder). Limits mirror actionSetOrderStatus_
// in apps-script/Code.gs; the server checks everything again.

const ORDER_STATUSES = ['Requested', 'Completed', 'Cancelled'];
const ORDER_BADGES = {
  Requested: { className: 'is-requested', icon: 'bi bi-hourglass-split' },
  Completed: { className: 'is-completed', icon: 'bi bi-check-circle' },
  Cancelled: { className: 'is-cancelled', icon: 'bi bi-x-circle' }
};
const ORDER_LIMITS = { maxQuantity: 999, maxTotal: 10000000000 };
const dateTimeFormatter = new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' });

const orderState = {
  list: [],
  total: 0,
  loaded: false,
  loading: false,
  loadCounter: 0,         // ignores answers to an older list request
  status: 'all',
  pending: new Set(),     // order ids with a status change on the way
  completingId: null,
  totalEdited: false,     // the admin typed a total: stop recalculating it
  saving: false,
  lastTrigger: null
};

function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeAdminOrder(value) {
  const o = value && typeof value === 'object' ? value : {};
  const text = (v) => (typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : ''));
  return {
    id: text(o.id),
    createdAt: text(o.createdAt),
    productId: typeof o.productId === 'number' || typeof o.productId === 'string' ? o.productId : '',
    productName: text(o.productName),
    quantity: numberOrNull(o.quantity),
    unitPrice: numberOrNull(o.unitPrice),
    total: numberOrNull(o.total),
    status: text(o.status) || 'Requested',
    updatedAt: text(o.updatedAt)
  };
}

function formatDateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return value || 'No date';
  return dateTimeFormatter.format(date);
}

function findOrder(id) {
  return orderState.list.find((o) => o.id === id) || null;
}

// --- Loading the list ---

async function loadOrders() {
  const attempt = ++orderState.loadCounter;
  orderState.loading = true;
  orderState.pending.clear();
  els.orderList.replaceChildren();
  els.orderCount.textContent = '';
  renderOrderState('loading');
  try {
    const data = await api('listOrders', { status: orderState.status });
    if (attempt !== orderState.loadCounter) return;
    const list = data && Array.isArray(data.orders) ? data.orders : [];
    orderState.list = list.filter((o) => o && typeof o === 'object').map(normalizeAdminOrder);
    const total = data ? Number(data.total) : NaN;
    orderState.total = Number.isInteger(total) && total >= orderState.list.length ? total : orderState.list.length;
    orderState.loaded = true;
    renderOrders();
  } catch (error) {
    if (attempt !== orderState.loadCounter || isSessionError(error)) return;
    renderOrderState('error', error.message);
  } finally {
    if (attempt === orderState.loadCounter) orderState.loading = false;
  }
}

function ensureOrdersLoaded() {
  if (!orderState.loaded && !orderState.loading) loadOrders();
}

function resetOrdersPanel() {
  orderState.loadCounter++;
  orderState.list = [];
  orderState.total = 0;
  orderState.loaded = false;
  orderState.loading = false;
  orderState.pending.clear();
  orderState.lastTrigger = null;
  const modal = window.bootstrap && window.bootstrap.Modal ? window.bootstrap.Modal.getInstance(els.completeModal) : null;
  if (modal) modal.hide();
  els.orderList.replaceChildren();
  els.orderState.replaceChildren();
  els.orderCount.textContent = '';
  hideFeedback(els.orderFeedback);
}

// --- Rendering the list ---

// type: loading | error | empty | '' (nothing)
function renderOrderState(type, message) {
  const box = els.orderState;
  box.replaceChildren();
  if (!type) return;
  if (type === 'loading') {
    box.append(buildLoadingStatus('Loading orders...'));
  } else if (type === 'error') {
    box.append(buildLoadError('Could not load your orders', message, loadOrders));
  } else if (orderState.status === 'all') {
    box.append(buildPlaceholder('bi bi-receipt', 'No order requests yet',
      'They appear here when a customer taps Order on WhatsApp.'));
  } else {
    box.append(buildPlaceholder('bi bi-funnel', `No ${orderState.status.toLowerCase()} orders`,
      'Nothing with this status right now.', 'Show all orders', () => setOrderFilter('all')));
  }
}

function renderOrders() {
  const shown = orderState.list.length;
  if (shown === 0) {
    els.orderCount.textContent = '';
    els.orderList.replaceChildren();
    renderOrderState('empty');
    return;
  }
  const noun = orderState.status === 'all' ? 'order' : `${orderState.status.toLowerCase()} order`;
  els.orderCount.textContent = orderState.total > shown
    ? `Showing the newest ${shown} of ${orderState.total} ${noun}s`
    : `${shown} ${noun}${shown === 1 ? '' : 's'}, newest first`;
  renderOrderState('');
  els.orderList.replaceChildren(buildOrderTable(orderState.list));
}

function buildOrderTable(list) {
  const table = document.createElement('table');
  table.className = 'table order-table';
  const caption = document.createElement('caption');
  caption.className = 'visually-hidden';
  caption.textContent = 'Order requests, newest first';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  [['Date'], ['Product'], ['Qty'], ['Total'], ['Status'], ['Actions', true]].forEach(([label, hiddenLabel]) => {
    const th = document.createElement('th');
    th.scope = 'col';
    if (hiddenLabel) {
      const span = document.createElement('span');
      span.className = 'visually-hidden';
      span.textContent = label;
      th.append(span);
    } else {
      th.textContent = label;
    }
    headRow.append(th);
  });
  thead.append(headRow);
  const tbody = document.createElement('tbody');
  list.forEach((order) => tbody.append(buildOrderRow(order)));
  table.append(caption, thead, tbody);
  return table;
}

function buildOrderBadge(status) {
  const info = ORDER_BADGES[status] || { className: 'is-other', icon: 'bi bi-question-circle' };
  const badge = document.createElement('span');
  badge.className = `order-badge ${info.className}`;
  const icon = document.createElement('i');
  icon.className = info.icon;
  icon.setAttribute('aria-hidden', 'true');
  badge.append(icon, document.createTextNode(` ${status}`));
  return badge;
}

function buildOrderRow(order) {
  const usable = order.id !== '';
  const name = order.productName || '(no name)';
  const row = document.createElement('tr');
  row.className = `ot-row ${(ORDER_BADGES[order.status] || { className: 'is-other' }).className}`;

  const date = document.createElement('td');
  date.className = 'ot-date';
  date.textContent = formatDateTime(order.createdAt);

  const product = document.createElement('th');
  product.scope = 'row';
  product.className = 'ot-product';
  product.textContent = name;
  if (order.id) {
    const ref = document.createElement('span');
    ref.className = 'ot-ref';
    ref.textContent = `Ref ${order.id}`;
    product.append(ref);
  }

  const qty = document.createElement('td');
  qty.className = 'ot-qty';
  const qtyLabel = document.createElement('span');
  qtyLabel.className = 'ot-label';
  qtyLabel.textContent = 'Qty ';
  qty.append(qtyLabel, document.createTextNode(order.quantity === null ? '?' : String(order.quantity)));

  const total = document.createElement('td');
  total.className = 'ot-total';
  total.textContent = formatNaira(order.total);

  const status = document.createElement('td');
  status.className = 'ot-status';
  status.append(buildOrderBadge(order.status));

  const actions = document.createElement('td');
  actions.className = 'ot-actions';
  const busy = !usable || orderState.pending.has(order.id);
  if (order.status === 'Requested') {
    actions.append(
      buildRowButton('complete', order.id, 'bi bi-check-lg', 'Complete', `Mark ${name} completed`, !busy),
      buildRowButton('cancel', order.id, 'bi bi-x-lg', 'Cancel', `Cancel the request for ${name}`, !busy)
    );
  } else {
    actions.append(buildRowButton('reopen', order.id, 'bi bi-arrow-counterclockwise', 'Reopen',
      `Reopen the request for ${name}`, !busy));
  }

  row.append(date, product, qty, total, status, actions);
  return row;
}

function setOrderFilter(status) {
  orderState.status = status === 'all' || ORDER_STATUSES.includes(status) ? status : 'all';
  els.orderFilter.value = orderState.status;
  hideFeedback(els.orderFeedback);
  loadOrders();
}

// Puts the server's copy of an order into the list (or drops it if it no longer matches the filter).
function applyOrderUpdate(saved) {
  const index = orderState.list.findIndex((o) => o.id === saved.id);
  if (index === -1) return;
  if (orderState.status !== 'all' && saved.status !== orderState.status) {
    orderState.list.splice(index, 1);
    orderState.total = Math.max(orderState.list.length, orderState.total - 1);
  } else {
    orderState.list[index] = saved;
  }
  markOverviewStale();
  renderOrders();
}

// --- Cancel / reopen (one tap; both can be undone) ---

function getOrderButtons(id) {
  return Array.from(els.orderList.querySelectorAll('button[data-action]'))
    .filter((button) => button.dataset.key === id);
}

function setOrderButtonsBusy(id, busy) {
  getOrderButtons(id).forEach((button) => { button.disabled = busy; });
}

// After the list is redrawn: back to that order's first button, or the panel.
function focusOrder(id) {
  const button = getOrderButtons(id).find((b) => !b.disabled);
  if (button) button.focus();
  else document.getElementById('panel-orders').focus();
}

async function changeOrderStatus(order, status) {
  if (orderState.pending.has(order.id)) return;
  const counter = orderState.loadCounter;
  orderState.pending.add(order.id);
  setOrderButtonsBusy(order.id, true);
  try {
    const saved = normalizeAdminOrder(await api('setOrderStatus', { id: order.id, status }));
    if (counter !== orderState.loadCounter) return;
    orderState.pending.delete(order.id);
    applyOrderUpdate(saved.id ? saved : { ...order, status });
    showFeedback(els.orderFeedback, 'success', status === 'Cancelled'
      ? `Cancelled the request for "${order.productName}".`
      : `Reopened the request for "${order.productName}".`);
    focusOrder(order.id);
  } catch (error) {
    if (counter !== orderState.loadCounter || isSessionError(error)) return;
    orderState.pending.delete(order.id);
    setOrderButtonsBusy(order.id, false);
    showFeedback(els.orderFeedback, 'error', `Could not update "${order.productName}". ${error.message}`);
  }
}

function handleOrderListClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || !els.orderList.contains(button)) return;
  const order = findOrder(button.dataset.key);
  if (!order) return;
  if (button.dataset.action === 'complete') openCompleteForm(order, button);
  else if (button.dataset.action === 'cancel') changeOrderStatus(order, 'Cancelled');
  else if (button.dataset.action === 'reopen') changeOrderStatus(order, 'Requested');
}

// --- Complete dialog (quantity and total can be adjusted) ---

function showCompleteFieldError(field, message) {
  const input = field === 'quantity' ? els.completeQuantity : els.completeTotal;
  const feedback = field === 'quantity' ? els.completeQuantityError : els.completeTotalError;
  input.classList.toggle('is-invalid', Boolean(message));
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  feedback.textContent = message || '';
  feedback.hidden = !message;
}

function showCompleteError(message) {
  els.completeError.textContent = message || '';
  els.completeError.hidden = !message;
}

function openCompleteForm(order, trigger) {
  const modal = getModal(els.completeModal);
  if (!modal) {
    showFeedback(els.orderFeedback, 'error', 'Part of this page did not load. Please reload the page.');
    return;
  }
  orderState.completingId = order.id;
  orderState.lastTrigger = trigger || null;
  orderState.totalEdited = false;
  const unit = order.unitPrice !== null ? ` (${formatNaira(order.unitPrice)} each)` : '';
  els.completeProduct.textContent = `${order.productName || '(no name)'}${unit}, requested ${formatDateTime(order.createdAt)}`;
  els.completeQuantity.value = order.quantity !== null ? String(order.quantity) : '1';
  els.completeTotal.value = order.total !== null ? String(order.total) : '';
  showCompleteFieldError('quantity', '');
  showCompleteFieldError('total', '');
  showCompleteError('');
  setButtonBusy(els.completeSaveBtn, false, 'Mark completed');
  modal.show();
}

// Keeps the total in step with the quantity until the admin types a total.
function handleCompleteQuantityInput() {
  showCompleteFieldError('quantity', '');
  const order = findOrder(orderState.completingId);
  const qty = Number(els.completeQuantity.value);
  if (!order || orderState.totalEdited || order.unitPrice === null) return;
  if (Number.isInteger(qty) && qty >= 1 && qty <= ORDER_LIMITS.maxQuantity) {
    els.completeTotal.value = String(Math.round(order.unitPrice * qty * 100) / 100);
    showCompleteFieldError('total', '');
  }
}

async function submitCompleteForm(event) {
  event.preventDefault();
  if (orderState.saving) return;
  const order = findOrder(orderState.completingId);
  if (!order) {
    getModal(els.completeModal).hide();
    return;
  }
  showCompleteError('');
  const qtyText = els.completeQuantity.value.trim();
  const totalText = els.completeTotal.value.trim();
  const quantity = Number(qtyText);
  const total = Number(totalText);
  const qtyBad = els.completeQuantity.validity.badInput || qtyText === '' || !Number.isInteger(quantity) ||
    quantity < 1 || quantity > ORDER_LIMITS.maxQuantity;
  const totalBad = els.completeTotal.validity.badInput || totalText === '' || !Number.isFinite(total) ||
    total < 0 || total > ORDER_LIMITS.maxTotal;
  showCompleteFieldError('quantity', qtyBad ? `Quantity must be a whole number from 1 to ${ORDER_LIMITS.maxQuantity}.` : '');
  showCompleteFieldError('total', totalBad ? 'Total must be a number in Naira, 0 or more.' : '');
  if (qtyBad) { els.completeQuantity.focus(); return; }
  if (totalBad) { els.completeTotal.focus(); return; }

  const counter = orderState.loadCounter;
  orderState.saving = true;
  orderState.pending.add(order.id);
  setButtonBusy(els.completeSaveBtn, true, 'Saving...');
  try {
    const saved = normalizeAdminOrder(await api('setOrderStatus', {
      id: order.id, status: 'Completed', quantity, total
    }));
    if (counter !== orderState.loadCounter) return;
    orderState.pending.delete(order.id);
    orderState.lastTrigger = null; // its buttons are replaced
    getModal(els.completeModal).hide();
    applyOrderUpdate(saved.id ? saved : { ...order, status: 'Completed', quantity, total });
    showFeedback(els.orderFeedback, 'success', `Marked "${order.productName}" completed (${formatNaira(saved.id ? saved.total : total)}).`);
  } catch (error) {
    if (counter !== orderState.loadCounter || isSessionError(error)) return;
    orderState.pending.delete(order.id);
    if (isModalOpen(els.completeModal)) showCompleteError(error.message);
    else showFeedback(els.orderFeedback, 'error', `Could not complete "${order.productName}". ${error.message}`);
  } finally {
    orderState.saving = false;
    setButtonBusy(els.completeSaveBtn, false, 'Mark completed');
  }
}

function restoreFocusAfterComplete() {
  if (currentScreen !== 'dashboard') return;
  const trigger = orderState.lastTrigger;
  orderState.lastTrigger = null;
  if (trigger && trigger.isConnected && !trigger.disabled) trigger.focus();
  else focusOrder(orderState.completingId || '');
}

function initOrders() {
  els.orderFilter.addEventListener('change', () => setOrderFilter(els.orderFilter.value));
  els.orderRefreshBtn.addEventListener('click', () => {
    hideFeedback(els.orderFeedback);
    loadOrders();
  });
  els.orderList.addEventListener('click', handleOrderListClick);
  els.completeForm.addEventListener('submit', submitCompleteForm);
  els.completeQuantity.addEventListener('input', handleCompleteQuantityInput);
  els.completeTotal.addEventListener('input', () => {
    orderState.totalEdited = true;
    showCompleteFieldError('total', '');
  });
  els.completeModal.addEventListener('shown.bs.modal', () => els.completeQuantity.focus());
  els.completeModal.addEventListener('hidden.bs.modal', restoreFocusAfterComplete);
}

// --- Overview panel (Step 8.5) ------------------------------------------------------
// All numbers are worked out by getStats on the server.

const STATS_PERIODS = { '7d': 'the last 7 days', '30d': 'the last 30 days', all: 'all time' };
const overviewState = {
  period: '30d',
  data: null,
  loaded: false,
  loading: false,
  stale: false,           // an order or product changed since the last load
  loadCounter: 0
};

function toCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function normalizeStats(value) {
  const d = value && typeof value === 'object' ? value : {};
  const counts = d.counts && typeof d.counts === 'object' ? d.counts : {};
  const sales = d.sales && typeof d.sales === 'object' ? d.sales : {};
  const best = Array.isArray(d.bestSellers) ? d.bestSellers : [];
  return {
    counts: {
      products: toCount(counts.products),
      outOfStock: toCount(counts.outOfStock),
      openOrders: toCount(counts.openOrders),
      unreadMessages: toCount(counts.unreadMessages)
    },
    sales: {
      revenue: toCount(sales.revenue),
      completedOrders: toCount(sales.completedOrders),
      requests: toCount(sales.requests)
    },
    bestSellers: best.filter((b) => b && typeof b === 'object').map((b) => ({
      name: typeof b.name === 'string' && b.name ? b.name : 'Unknown product',
      exists: b.exists !== false,
      completedQuantity: toCount(b.completedQuantity),
      completedRevenue: toCount(b.completedRevenue),
      requests: toCount(b.requests)
    }))
  };
}

async function loadOverview() {
  const attempt = ++overviewState.loadCounter;
  overviewState.loading = true;
  overviewState.stale = false;
  const updating = overviewState.data !== null;
  els.overviewBody.classList.toggle('is-updating', updating);
  els.overviewBody.setAttribute('aria-busy', 'true');
  els.overviewState.replaceChildren(buildLoadingStatus(updating ? 'Updating...' : 'Loading the overview...'));
  try {
    const data = normalizeStats(await api('getStats', { period: overviewState.period }));
    if (attempt !== overviewState.loadCounter) return;
    overviewState.data = data;
    overviewState.loaded = true;
    els.overviewState.replaceChildren();
    renderOverview();
  } catch (error) {
    if (attempt !== overviewState.loadCounter || isSessionError(error)) return;
    overviewState.data = null; // the cards may be for another period now
    els.overviewBody.hidden = true;
    els.overviewState.replaceChildren(buildLoadError('Could not load the overview', error.message, loadOverview));
  } finally {
    if (attempt === overviewState.loadCounter) {
      overviewState.loading = false;
      els.overviewBody.classList.remove('is-updating');
      els.overviewBody.removeAttribute('aria-busy');
    }
  }
}

function ensureOverviewLoaded() {
  if ((!overviewState.loaded || overviewState.stale) && !overviewState.loading) loadOverview();
}

function markOverviewStale() {
  overviewState.stale = true;
}

function resetOverviewPanel() {
  overviewState.loadCounter++;
  overviewState.data = null;
  overviewState.loaded = false;
  overviewState.loading = false;
  overviewState.stale = false;
  els.overviewBody.hidden = true;
  els.overviewBody.classList.remove('is-updating');
  els.overviewBody.removeAttribute('aria-busy');
  els.overviewStats.replaceChildren();
  els.bestSellers.replaceChildren();
  els.overviewState.replaceChildren();
}

function setOverviewPeriod(period) {
  if (!Object.prototype.hasOwnProperty.call(STATS_PERIODS, period)) return;
  overviewState.period = period;
  els.overviewPeriod.querySelectorAll('[data-period]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.period === period));
  });
  loadOverview();
}

function buildStatCard(iconClass, value, label, sub, modifier) {
  const card = document.createElement('div');
  card.className = `stat-card${modifier ? ` stat-card--${modifier}` : ''}`;
  const icon = document.createElement('i');
  icon.className = `stat-icon ${iconClass}`;
  icon.setAttribute('aria-hidden', 'true');
  const valueEl = document.createElement('p');
  valueEl.className = 'stat-value';
  valueEl.textContent = value;
  const labelEl = document.createElement('p');
  labelEl.className = 'stat-label';
  labelEl.textContent = label;
  card.append(icon, valueEl, labelEl);
  if (sub) {
    const subEl = document.createElement('p');
    subEl.className = 'stat-sub';
    subEl.textContent = sub;
    card.append(subEl);
  }
  return card;
}

function plural(n, word) {
  return `${priceFormatter.format(n)} ${word}${n === 1 ? '' : 's'}`;
}

function renderOverview() {
  const { counts, sales, bestSellers } = overviewState.data;
  const periodText = STATS_PERIODS[overviewState.period];

  els.overviewStats.replaceChildren(
    buildStatCard('bi bi-cash-coin', formatNaira(sales.revenue), `Completed sales, ${periodText}`,
      `${plural(sales.completedOrders, 'completed order')} from ${plural(sales.requests, 'request')}`, 'revenue'),
    buildStatCard('bi bi-box-seam', priceFormatter.format(counts.products), 'Products'),
    buildStatCard('bi bi-exclamation-octagon', priceFormatter.format(counts.outOfStock), 'Out of stock',
      '', counts.outOfStock > 0 ? 'warning' : ''),
    buildStatCard('bi bi-hourglass-split', priceFormatter.format(counts.openOrders), 'Open requests',
      '', counts.openOrders > 0 ? 'attention' : ''),
    buildStatCard('bi bi-envelope', priceFormatter.format(counts.unreadMessages), 'Unread messages',
      '', counts.unreadMessages > 0 ? 'attention' : '')
  );

  els.bestSellersHint.textContent = overviewState.period === 'all'
    ? 'All order requests. Ranked by completed quantity, then by requests.'
    : `Order requests from ${periodText}. Ranked by completed quantity, then by requests.`;

  if (bestSellers.length === 0) {
    els.bestSellers.replaceChildren(buildPlaceholder('bi bi-trophy', 'No order requests yet',
      overviewState.period === 'all'
        ? 'Best sellers show here once customers tap Order on WhatsApp.'
        : `No customer tapped Order on WhatsApp in ${periodText}.`));
  } else {
    els.bestSellers.replaceChildren(buildBestSellers(bestSellers));
  }
  els.overviewBody.hidden = false;
}

function buildBestSellers(list) {
  const max = Math.max(...list.map((item) => item.completedQuantity));
  const ol = document.createElement('ol');
  ol.className = 'best-sellers';
  list.forEach((item, index) => {
    const li = document.createElement('li');
    li.className = 'bs-item';

    const rank = document.createElement('span');
    rank.className = 'bs-rank';
    rank.setAttribute('aria-hidden', 'true');
    rank.textContent = String(index + 1);

    const main = document.createElement('div');
    main.className = 'bs-main';
    const name = document.createElement('p');
    name.className = 'bs-name';
    name.textContent = item.name;
    if (!item.exists) {
      const gone = document.createElement('span');
      gone.className = 'bs-gone';
      gone.textContent = ' (deleted)';
      name.append(gone);
    }

    // Simple CSS bar: completed quantity relative to the top seller.
    const bar = document.createElement('div');
    bar.className = 'bs-bar';
    bar.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'bs-bar-fill';
    const percent = max > 0 ? (item.completedQuantity / max) * 100 : 0;
    fill.style.width = `${item.completedQuantity > 0 ? Math.max(2, percent) : 0}%`;
    bar.append(fill);

    const meta = document.createElement('p');
    meta.className = 'bs-meta';
    meta.textContent = `${priceFormatter.format(item.completedQuantity)} sold · ${formatNaira(item.completedRevenue)} · ${plural(item.requests, 'request')}`;

    main.append(name, bar, meta);
    li.append(rank, main);
    ol.append(li);
  });
  return ol;
}

function initOverview() {
  els.overviewRefreshBtn.addEventListener('click', loadOverview);
  els.overviewPeriod.addEventListener('click', (event) => {
    // A newer request replaces one still running (loadCounter ignores the older answer).
    const button = event.target.closest('[data-period]');
    if (button && els.overviewPeriod.contains(button)) setOverviewPeriod(button.dataset.period);
  });
}

// --- Messages panel (Step 8.6) ------------------------------------------------------
// Sent by strangers from the Contact page (submitMessage). Every value is shown
// with textContent only, and only goes into a link through encodeURIComponent
// after a strict check.

const MESSAGE_EMAIL_PATTERN = /^[A-Za-z0-9._+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,63}$/;
const MESSAGE_PREVIEW_LENGTH = 160;

const messageState = {
  list: [],               // newest first; the open dialog shares these objects
  total: 0,               // all messages matching the filter (the list may be shorter)
  unread: 0,              // all unread messages
  loaded: false,
  loading: false,
  loadCounter: 0,         // ignores answers to an older list request
  unreadOnly: false,
  pending: new Set(),     // ids with a read/unread change on the way
  current: null,          // message open in the reading dialog
  deleting: null,         // message in the delete confirmation
  deleteBusy: false,
  deleteAfterClose: false, // Delete tapped in the reading dialog: confirm once it has closed
  lastTrigger: null,
  lastMessage: null
};

function normalizeAdminMessage(value) {
  const m = value && typeof value === 'object' ? value : {};
  const text = (v) => (typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : ''));
  return {
    id: text(m.id),
    createdAt: text(m.createdAt),
    name: text(m.name),
    email: text(m.email),
    phone: text(m.phone),
    message: text(m.message),
    read: m.read === true
  };
}

function messageSender(message) {
  return message.name || '(no name)';
}

function messageTime(message) {
  const time = Date.parse(message.createdAt);
  return Number.isNaN(time) ? -Infinity : time;
}

// --- Loading the list ---

async function loadMessages() {
  const attempt = ++messageState.loadCounter;
  messageState.loading = true;
  messageState.pending.clear();
  els.messageList.replaceChildren();
  els.messageCount.textContent = '';
  renderMessageState('loading');
  try {
    const data = await api('listMessages', { unreadOnly: messageState.unreadOnly });
    if (attempt !== messageState.loadCounter) return;
    const list = data && Array.isArray(data.messages) ? data.messages : [];
    messageState.list = list.filter((m) => m && typeof m === 'object').map(normalizeAdminMessage);
    const total = data ? Number(data.total) : NaN;
    const unread = data ? Number(data.unread) : NaN;
    messageState.total = Number.isInteger(total) && total >= messageState.list.length ? total : messageState.list.length;
    messageState.unread = Number.isInteger(unread) && unread >= 0
      ? unread : messageState.list.filter((m) => !m.read).length;
    messageState.loaded = true;
    renderMessages();
  } catch (error) {
    if (attempt !== messageState.loadCounter || isSessionError(error)) return;
    renderMessageState('error', error.message);
  } finally {
    if (attempt === messageState.loadCounter) messageState.loading = false;
  }
}

function ensureMessagesLoaded() {
  if (!messageState.loaded && !messageState.loading) loadMessages();
}

function resetMessagesPanel() {
  messageState.loadCounter++;
  messageState.list = [];
  messageState.total = 0;
  messageState.unread = 0;
  messageState.loaded = false;
  messageState.loading = false;
  messageState.pending.clear();
  messageState.current = null;
  messageState.deleting = null;
  messageState.deleteAfterClose = false;
  messageState.lastTrigger = null;
  messageState.lastMessage = null;
  [els.messageModal, els.messageDeleteModal].forEach((element) => {
    const modal = window.bootstrap && window.bootstrap.Modal ? window.bootstrap.Modal.getInstance(element) : null;
    if (modal) modal.hide();
  });
  els.messageBody.textContent = '';
  els.messageList.replaceChildren();
  els.messageState.replaceChildren();
  els.messageCount.textContent = '';
  hideFeedback(els.messageFeedback);
}

// --- Rendering the list ---

// type: loading | error | empty | '' (nothing)
function renderMessageState(type, message) {
  const box = els.messageState;
  box.replaceChildren();
  if (!type) return;
  if (type === 'loading') {
    box.append(buildLoadingStatus('Loading messages...'));
  } else if (type === 'error') {
    box.append(buildLoadError('Could not load your messages', message, loadMessages));
  } else if (messageState.unreadOnly) {
    box.append(buildPlaceholder('bi bi-envelope-open', 'No unread messages',
      'You are all caught up.', 'Show all messages', () => setMessageFilter(false)));
  } else {
    box.append(buildPlaceholder('bi bi-envelope', 'No messages yet',
      'Messages sent from the Contact page appear here.'));
  }
}

function renderMessages() {
  const shown = messageState.list.length;
  if (shown === 0) {
    els.messageCount.textContent = '';
    els.messageList.replaceChildren();
    renderMessageState('empty');
    return;
  }
  const { total, unread } = messageState;
  if (messageState.unreadOnly) {
    els.messageCount.textContent = total > shown
      ? `Showing the newest ${shown} of ${plural(total, 'unread message')}`
      : `${plural(total, 'unread message')}, newest first`;
  } else {
    els.messageCount.textContent = total > shown
      ? `Showing the newest ${shown} of ${plural(total, 'message')} (${priceFormatter.format(unread)} unread)`
      : `${plural(total, 'message')}, ${priceFormatter.format(unread)} unread, newest first`;
  }
  renderMessageState('');
  const ul = document.createElement('ul');
  ul.className = 'message-list';
  messageState.list.forEach((message, index) => ul.append(buildMessageItem(message, index)));
  els.messageList.replaceChildren(ul);
}

// Buttons carry the message's position in messageState.list (ids may be blank
// for rows typed into the Sheet by hand). The list is redrawn on every change.
function buildMessageItem(message, index) {
  const key = String(index);
  const sender = messageSender(message);
  const li = document.createElement('li');
  li.className = `msg-item${message.read ? '' : ' is-unread'}`;

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'msg-open';
  open.dataset.action = 'open';
  open.dataset.key = key;

  const dot = document.createElement('span');
  dot.className = 'msg-dot';
  dot.setAttribute('aria-hidden', 'true');

  const head = document.createElement('span');
  head.className = 'msg-head';
  if (!message.read) {
    const status = document.createElement('span');
    status.className = 'visually-hidden';
    status.textContent = 'Unread: ';
    head.append(status);
  }
  const name = document.createElement('span');
  name.className = 'msg-name';
  name.textContent = sender;
  const date = document.createElement('span');
  date.className = 'msg-date';
  date.textContent = formatDateTime(message.createdAt);
  head.append(name, date);

  const contact = document.createElement('span');
  contact.className = 'msg-contact';
  contact.textContent = [message.email, message.phone].filter(Boolean).join(' · ') || 'No email or phone';

  const preview = document.createElement('span');
  preview.className = 'msg-preview';
  const text = message.message.replace(/\s+/g, ' ').trim();
  preview.textContent = text.length > MESSAGE_PREVIEW_LENGTH ? `${text.slice(0, MESSAGE_PREVIEW_LENGTH)}...` : (text || '(empty message)');

  open.append(dot, head, contact, preview);
  li.append(open, buildRowButton('delete', key, 'bi bi-trash3', 'Delete',
    `Delete the message from ${sender}`, message.id !== ''));
  return li;
}

function setMessageFilter(unreadOnly) {
  messageState.unreadOnly = Boolean(unreadOnly);
  els.messageFilter.querySelectorAll('[data-filter]').forEach((button) => {
    button.setAttribute('aria-pressed', String((button.dataset.filter === 'unread') === messageState.unreadOnly));
  });
  hideFeedback(els.messageFeedback);
  loadMessages();
}

// Records a read/unread change locally: list, counts, the Overview card.
// With the Unread filter on, a read message leaves the list and an unread one comes back.
function recordReadChange(message, read) {
  if (message.read === read) return;
  message.read = read;
  messageState.unread = Math.max(0, messageState.unread + (read ? -1 : 1));
  const index = messageState.list.indexOf(message);
  if (messageState.unreadOnly && read && index !== -1) {
    messageState.list.splice(index, 1);
    messageState.total = Math.max(messageState.list.length, messageState.total - 1);
  } else if (messageState.unreadOnly && !read && index === -1) {
    messageState.list.push(message);
    messageState.list.sort((a, b) => messageTime(b) - messageTime(a)); // stable: equal times keep their order
    messageState.total += 1;
  }
  markOverviewStale();
  renderMessages();
}

// --- Quick replies (all values are untrusted) ---

function buildMailtoHref(message) {
  const email = message.email.trim();
  if (!MESSAGE_EMAIL_PATTERN.test(email)) return '';
  const business = getAdminConfig().businessName || 'our shop';
  const subject = encodeURIComponent(`Re: your message to ${business}`);
  const body = encodeURIComponent(`Hello ${messageSender(message)},\n\n`);
  return `mailto:${email}?subject=${subject}&body=${body}`;
}

// Phone as typed -> wa.me digits: "0803 123 4567" -> 2348031234567,
// "+44 7700 900123" -> 447700900123. '' if it does not look like a phone number.
function toWhatsappNumber(phone) {
  const text = String(phone || '').trim();
  if (!/^\+?[0-9][0-9 ().-]*$/.test(text)) return '';
  let digits = text.replace(/\D/g, '');
  if (!text.startsWith('+')) {
    if (digits.startsWith('00')) digits = digits.slice(2);                          // 00 44 ... international
    else if (digits.startsWith('0')) digits = `234${digits.slice(1)}`;              // Nigerian 0803...
    else if (digits.length === 10 && /^[789]/.test(digits)) digits = `234${digits}`; // 803... without the 0
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
}

function buildWhatsappHref(message) {
  const number = toWhatsappNumber(message.phone);
  if (!number) return '';
  const business = getAdminConfig().businessName || 'our shop';
  const text = `Hello ${messageSender(message)}, thank you for your message to ${business}.`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

// --- Reading dialog ---

function showMessageError(text) {
  els.messageError.textContent = text || '';
  els.messageError.hidden = !text;
}

function fillMessageModal(message) {
  els.messageFrom.textContent = messageSender(message);
  els.messageEmail.textContent = message.email;
  els.messageEmailRow.hidden = !message.email;
  els.messagePhone.textContent = message.phone;
  els.messagePhoneRow.hidden = !message.phone;
  els.messageDate.textContent = formatDateTime(message.createdAt);
  els.messageBody.textContent = message.message || '(empty message)'; // never innerHTML

  const mailto = buildMailtoHref(message);
  const whatsapp = buildWhatsappHref(message);
  els.messageReplyEmail.href = mailto || '#';
  els.messageReplyEmail.hidden = !mailto;
  els.messageReplyWhatsapp.href = whatsapp || '#';
  els.messageReplyWhatsapp.hidden = !whatsapp;
  els.messageNoReply.hidden = Boolean(mailto || whatsapp);
  els.messageDeleteBtn.disabled = !message.id;
  showMessageError('');
  syncMessageModal();
}

// Read / unread button follows the open message.
function syncMessageModal() {
  const message = messageState.current;
  if (!message) return;
  const busy = messageState.pending.has(message.id);
  setButtonBusy(els.messageReadBtn, busy, message.read ? 'Mark unread' : 'Mark read');
  els.messageReadBtn.disabled = busy || !message.id;
}

function openMessage(message, trigger) {
  const modal = getModal(els.messageModal);
  if (!modal) {
    showFeedback(els.messageFeedback, 'error', 'Part of this page did not load. Please reload the page.');
    return;
  }
  messageState.current = message;
  messageState.lastTrigger = trigger || null;
  messageState.lastMessage = message;
  messageState.deleteAfterClose = false;
  fillMessageModal(message);
  modal.show();
  if (!message.read) changeMessageRead(message, true); // opening marks it read
}

// Optimistic: the list changes at once and is put back if the server says no.
// Resolves true once the server has saved it.
async function changeMessageRead(message, read) {
  if (!message.id || messageState.pending.has(message.id) || message.read === read) return false;
  const previous = message.read;
  const counter = messageState.loadCounter;
  messageState.pending.add(message.id);
  recordReadChange(message, read);
  syncMessageModal();
  try {
    await api('setMessageRead', { id: message.id, read });
    return counter === messageState.loadCounter;
  } catch (error) {
    if (counter !== messageState.loadCounter || isSessionError(error)) return false;
    recordReadChange(message, previous);
    const text = `Could not mark the message from "${messageSender(message)}" as ${read ? 'read' : 'unread'}. ${error.message}`;
    if (messageState.current === message && isModalOpen(els.messageModal)) showMessageError(text);
    else showFeedback(els.messageFeedback, 'error', text);
    return false;
  } finally {
    if (counter === messageState.loadCounter) {
      messageState.pending.delete(message.id);
      syncMessageModal();
    }
  }
}

async function toggleReadFromModal() {
  const message = messageState.current;
  if (!message) return;
  const read = !message.read;
  showMessageError('');
  const saved = await changeMessageRead(message, read);
  if (saved && !read && messageState.current === message) {
    getModal(els.messageModal).hide();
    showFeedback(els.messageFeedback, 'success', `Marked the message from "${messageSender(message)}" as unread.`);
  }
}

// Bootstrap cannot stack dialogs: close the reading dialog, then confirm.
function deleteFromModal() {
  if (!messageState.current || !messageState.current.id) return;
  messageState.deleteAfterClose = true;
  getModal(els.messageModal).hide();
}

function handleMessageModalHidden() {
  const message = messageState.current;
  messageState.current = null;
  els.messageBody.textContent = '';
  if (messageState.deleteAfterClose && message && currentScreen === 'dashboard') {
    messageState.deleteAfterClose = false;
    openMessageDelete(message, messageState.lastTrigger);
    return;
  }
  restoreFocusAfterMessage();
}

// --- Delete with confirmation ---

function openMessageDelete(message, trigger) {
  const modal = getModal(els.messageDeleteModal);
  if (!modal) {
    showFeedback(els.messageFeedback, 'error', 'Part of this page did not load. Please reload the page.');
    return;
  }
  messageState.deleting = message;
  messageState.lastTrigger = trigger || null;
  messageState.lastMessage = message;
  els.messageDeleteName.textContent = messageSender(message);
  els.messageDeleteError.hidden = true;
  els.messageDeleteError.textContent = '';
  setButtonBusy(els.messageDeleteConfirmBtn, false, 'Delete');
  modal.show();
}

async function confirmMessageDelete() {
  const message = messageState.deleting;
  if (messageState.deleteBusy || !message) return;
  const counter = messageState.loadCounter;
  messageState.deleteBusy = true;
  setButtonBusy(els.messageDeleteConfirmBtn, true, 'Deleting...');
  els.messageDeleteError.hidden = true;
  try {
    await api('deleteMessage', { id: message.id });
    if (counter !== messageState.loadCounter) return;
    const index = messageState.list.indexOf(message);
    if (index !== -1) messageState.list.splice(index, 1);
    messageState.total = Math.max(messageState.list.length, messageState.total - 1);
    if (!message.read) messageState.unread = Math.max(0, messageState.unread - 1);
    messageState.deleting = null;
    messageState.lastTrigger = null; // its row is gone
    markOverviewStale();
    getModal(els.messageDeleteModal).hide();
    renderMessages();
    showFeedback(els.messageFeedback, 'success', `Deleted the message from "${messageSender(message)}".`);
  } catch (error) {
    if (counter !== messageState.loadCounter || isSessionError(error)) return;
    els.messageDeleteError.textContent = error.message;
    els.messageDeleteError.hidden = false;
  } finally {
    messageState.deleteBusy = false;
    setButtonBusy(els.messageDeleteConfirmBtn, false, 'Delete');
  }
}

// Back to the button that opened the dialog, that message's row, or the panel.
function restoreFocusAfterMessage() {
  if (currentScreen !== 'dashboard') return;
  const trigger = messageState.lastTrigger;
  const index = messageState.list.indexOf(messageState.lastMessage);
  messageState.lastTrigger = null;
  messageState.lastMessage = null;
  if (trigger && trigger.isConnected && !trigger.disabled) {
    trigger.focus();
    return;
  }
  const row = index === -1 ? null
    : els.messageList.querySelector(`button[data-action="open"][data-key="${index}"]`);
  if (row) row.focus();
  else document.getElementById('panel-messages').focus();
}

function handleMessageListClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || !els.messageList.contains(button)) return;
  const message = messageState.list[Number(button.dataset.key)];
  if (!message) return;
  if (button.dataset.action === 'open') openMessage(message, button);
  else if (button.dataset.action === 'delete') openMessageDelete(message, button);
}

function initMessages() {
  els.messageRefreshBtn.addEventListener('click', () => {
    hideFeedback(els.messageFeedback);
    loadMessages();
  });
  els.messageFilter.addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (button && els.messageFilter.contains(button)) setMessageFilter(button.dataset.filter === 'unread');
  });
  els.messageList.addEventListener('click', handleMessageListClick);
  els.messageReadBtn.addEventListener('click', toggleReadFromModal);
  els.messageDeleteBtn.addEventListener('click', deleteFromModal);
  els.messageModal.addEventListener('hidden.bs.modal', handleMessageModalHidden);
  els.messageDeleteConfirmBtn.addEventListener('click', confirmMessageDelete);
  els.messageDeleteModal.addEventListener('shown.bs.modal', () => {
    const cancel = els.messageDeleteModal.querySelector('[data-bs-dismiss="modal"].btn-brand');
    if (cancel) cancel.focus();
  });
  els.messageDeleteModal.addEventListener('hidden.bs.modal', () => {
    messageState.deleting = null;
    restoreFocusAfterMessage();
  });
}

// --- Settings panel (Step 8.7) ------------------------------------------------------
// Business details for the public site (getSettings / saveSettings). Rules and
// wording match SETTING_RULES / validateSetting_ in apps-script/Code.gs; the
// server checks everything again. Empty = the js/config.js default, which the
// placeholders show (social links: empty = icon hidden).

const SETTING_FIELDS = {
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
const SETTING_KEYS = Object.keys(SETTING_FIELDS);
const SETTING_WHATSAPP_PATTERN = /^[1-9][0-9]{9,14}$/;
const SETTING_PHONE_PATTERN = /^\+?[0-9 ()-]+$/;
const SETTING_EMAIL_PATTERN = /^[A-Za-z0-9._+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,63}$/;
const LOGO_MAX_SIDE = 512;   // px: logos show at 42px, so this is plenty (and sharp on retina)
const SETTINGS_SAVED_TEXT = 'Saved. The website shows the changes within about 5 minutes, on a new visit ' +
  '(a browser tab that is already open keeps the old details until it is closed).';

const settingsState = {
  values: null,           // last loaded / saved values from the Sheet
  baseline: null,         // what the form showed after loading / saving (for the dirty flag)
  loaded: false,
  loading: false,
  loadCounter: 0,
  saving: false,
  uploading: false,
  uploadCounter: 0,
  dirty: false
};
let logoPreviewTimer = null;

function settingInput(key) {
  return els.settingsForm.querySelector(`[data-setting="${key}"]`);
}

function settingError(key) {
  return document.getElementById(`${settingInput(key).id}-error`);
}

// Server answer -> every key as text ('' if missing).
function normalizeSettings(value) {
  const raw = value && typeof value === 'object' ? value : {};
  const settings = {};
  SETTING_KEYS.forEach((key) => {
    const v = raw[key];
    settings[key] = typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : '');
  });
  return settings;
}

// js/config.js value for a key (the website default).
function settingDefault(key) {
  const c = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG : {};
  return typeof c[key] === 'string' ? c[key] : '';
}

function fillSettingPlaceholders() {
  SETTING_KEYS.forEach((key) => {
    const type = SETTING_FIELDS[key].type;
    if (type === 'social' || type === 'image') return; // examples are in admin.html
    const fallback = settingDefault(key);
    if (fallback) settingInput(key).placeholder = fallback;
  });
}

// "+234 801 234 5678" / "0801 234 5678" -> "2348012345678" (left as typed if it
// does not look like a phone number, so validation can explain).
function normalizeWhatsappInput(text) {
  if (!text) return '';
  return toWhatsappNumber(text) || text;
}

function urlHostMatches(url, hosts) {
  const match = /^https:\/\/([^/?#]+)/i.exec(url);
  if (!match || match[1].includes('@')) return false;
  const host = match[1].replace(/:\d+$/, '').replace(/\.$/, '').toLowerCase();
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

// '' if fine, otherwise the same message the server would give.
function validateSettingValue(key, value) {
  const rule = SETTING_FIELDS[key];
  if (!value) return rule.required ? `${rule.label} is required.` : '';
  if (value.length > rule.max) return `${rule.label} must be ${rule.max} characters or fewer.`;
  if (rule.type === 'whatsapp' && !SETTING_WHATSAPP_PATTERN.test(value)) {
    return 'WhatsApp number must be digits only, in international format: country code first, ' +
      'no + and no leading 0, 10 to 15 digits (for example 2348012345678).';
  }
  if (rule.type === 'phone') {
    const digits = value.replace(/\D/g, '').length;
    if (!SETTING_PHONE_PATTERN.test(value)) return 'Phone number may only use digits, spaces, brackets, dashes and a + at the start.';
    if (digits < 7 || digits > 15) return 'Phone number must have 7 to 15 digits.';
  }
  if (rule.type === 'email' && !SETTING_EMAIL_PATTERN.test(value)) {
    return 'Email must be a valid email address, for example hello@yourshop.com.';
  }
  if (rule.type === 'image' && !safeImageSrc(value)) {
    return 'Logo must be an https:// link or a picture path starting with images/.';
  }
  if (rule.type === 'social') {
    if (!IMAGE_URL_PATTERN.test(value)) return `${rule.label} must start with https://`;
    if (!urlHostMatches(value, rule.hosts)) {
      return `${rule.label} must point to ${rule.hosts.join(' or ')}, for example https://${rule.hosts[0]}/yourshop`;
    }
  }
  return '';
}

function readSettingInputs() {
  const values = {};
  SETTING_KEYS.forEach((key) => { values[key] = settingInput(key).value.trim(); });
  return values;
}

function showSettingError(key, message) {
  const input = settingInput(key);
  const feedback = settingError(key);
  input.classList.toggle('is-invalid', Boolean(message));
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  feedback.textContent = message || '';
  feedback.hidden = !message;
}

function clearSettingErrors() {
  SETTING_KEYS.forEach((key) => showSettingError(key, ''));
}

// --- Dirty flag (warns before leaving with unsaved changes) ---

function updateSettingsDirty() {
  const now = readSettingInputs();
  settingsState.dirty = Boolean(settingsState.baseline) &&
    SETTING_KEYS.some((key) => now[key] !== settingsState.baseline[key]);
  els.settingsDirty.textContent = settingsState.dirty ? 'You have unsaved changes.' : '';
}

function hasUnsavedSettings() {
  return settingsState.dirty || settingsState.uploading || settingsState.saving;
}

// true = fine to leave (nothing unsaved, or the admin chose to discard it).
function confirmDiscardSettings() {
  if (!hasUnsavedSettings()) return true;
  if (!window.confirm('You have unsaved changes in Settings. Leave without saving them?')) return false;
  if (settingsState.values) fillSettingsForm(settingsState.values); // back to the saved details
  return true;
}

function handleBeforeUnload(event) {
  if (currentScreen !== 'dashboard' || !hasUnsavedSettings()) return;
  event.preventDefault();
  event.returnValue = ''; // older browsers need this to show the warning
}

// --- Loading ---

// Header line under "Admin dashboard": the Sheet's business name, else config.js.
function applyHeaderBusinessName(name) {
  sheetBusinessName = name || '';
  els.adminBusinessName.textContent = getAdminConfig().businessName;
}

// Business name is required, so an empty Sheet value starts as the default.
function fillSettingsForm(values) {
  SETTING_KEYS.forEach((key) => {
    const value = key === 'businessName' && !values[key] ? settingDefault(key) : values[key];
    settingInput(key).value = value;
  });
  settingsState.baseline = readSettingInputs();
  clearSettingErrors();
  settingsState.uploadCounter++; // an upload still running is ignored
  setLogoUploading(false);
  setLogoStatus('', '');
  updateLogoPreview();
  updateSettingsDirty();
}

async function loadSettings() {
  const attempt = ++settingsState.loadCounter;
  settingsState.loading = true;
  els.settingsForm.hidden = true;
  hideFeedback(els.settingsFeedback);
  els.settingsState.replaceChildren(buildLoadingStatus('Loading settings...'));
  try {
    const data = await api('getSettings');
    if (attempt !== settingsState.loadCounter) return;
    const values = normalizeSettings(data && data.settings);
    settingsState.values = values;
    settingsState.loaded = true;
    applyHeaderBusinessName(values.businessName);
    fillSettingsForm(values);
    els.settingsState.replaceChildren();
    els.settingsForm.hidden = false;
  } catch (error) {
    if (attempt !== settingsState.loadCounter || isSessionError(error)) return;
    els.settingsState.replaceChildren(buildLoadError('Could not load the settings', error.message, loadSettings));
  } finally {
    if (attempt === settingsState.loadCounter) settingsState.loading = false;
  }
}

function ensureSettingsLoaded() {
  if (!settingsState.loaded && !settingsState.loading) loadSettings();
}

function reloadSettings() {
  if (settingsState.saving || !confirmDiscardSettings()) return;
  loadSettings();
}

// Called when the session ends: forget everything (unsaved changes included).
function resetSettingsPanel() {
  settingsState.loadCounter++;
  settingsState.uploadCounter++;
  settingsState.values = null;
  settingsState.baseline = null;
  settingsState.loaded = false;
  settingsState.loading = false;
  settingsState.saving = false;
  settingsState.dirty = false;
  setLogoUploading(false);
  setSettingsSaving(false);
  els.settingsForm.reset();
  els.settingsForm.hidden = true;
  els.settingsState.replaceChildren();
  els.settingsDirty.textContent = '';
  hideFeedback(els.settingsFeedback);
  applyHeaderBusinessName('');
}

// --- Saving ---

function setSettingsSaving(saving) {
  settingsState.saving = saving;
  els.settingsForm.querySelectorAll('fieldset').forEach((fieldset) => { fieldset.disabled = saving; });
  setButtonBusy(els.settingsSaveBtn, saving, saving ? 'Saving...' : 'Save settings');
  if (!saving) els.settingsSaveBtn.disabled = settingsState.uploading;
}

// Server message "WhatsApp number must ..." -> that field; else null.
function settingKeyForMessage(message) {
  return SETTING_KEYS.find((key) => message.startsWith(SETTING_FIELDS[key].label)) || null;
}

async function submitSettings(event) {
  event.preventDefault();
  if (settingsState.saving || settingsState.uploading || !settingsState.baseline) return;
  hideFeedback(els.settingsFeedback);

  // Tidy the WhatsApp number first, so the admin sees what is saved.
  const whatsapp = settingInput('whatsappNumber');
  whatsapp.value = normalizeWhatsappInput(whatsapp.value.trim());
  updateSettingsDirty();

  const values = readSettingInputs();
  const errors = {};
  SETTING_KEYS.forEach((key) => { errors[key] = validateSettingValue(key, values[key]); });
  SETTING_KEYS.forEach((key) => showSettingError(key, errors[key]));
  const firstInvalid = SETTING_KEYS.find((key) => errors[key]);
  if (firstInvalid) {
    showFeedback(els.settingsFeedback, 'error', 'Not saved yet: please fix the boxes marked in red.');
    settingInput(firstInvalid).focus();
    return;
  }
  if (!settingsState.dirty) {
    showFeedback(els.settingsFeedback, 'warning', 'Nothing to save: you have not changed anything.');
    return;
  }

  const counter = settingsState.loadCounter;
  setSettingsSaving(true);
  try {
    const data = await api('saveSettings', { settings: values });
    if (counter !== settingsState.loadCounter) return;
    const saved = normalizeSettings(data && data.settings);
    settingsState.values = saved;
    applyHeaderBusinessName(saved.businessName);
    setSettingsSaving(false);
    fillSettingsForm(saved);
    showFeedback(els.settingsFeedback, 'success', SETTINGS_SAVED_TEXT, true);
  } catch (error) {
    if (counter !== settingsState.loadCounter || isSessionError(error)) return;
    setSettingsSaving(false);
    const key = settingKeyForMessage(error.message);
    if (key) showSettingError(key, error.message);
    showFeedback(els.settingsFeedback, 'error', `Not saved. ${error.message}`);
    if (key) settingInput(key).focus();
  } finally {
    if (counter === settingsState.loadCounter && settingsState.saving) setSettingsSaving(false);
  }
}

// --- Logo: preview, upload (shared uploadPicture helper) and remove ---

// type: '' | 'info' | 'success' | 'error'
function setLogoStatus(type, text) {
  els.logoUploadStatus.className = `image-upload-status${type ? ` is-${type}` : ''}`;
  els.logoUploadStatus.textContent = text || '';
}

function setLogoUploading(busy) {
  settingsState.uploading = busy;
  setButtonBusy(els.logoUploadBtn, busy, busy ? 'Uploading...' : 'Upload logo');
  els.logoUploadBtn.querySelector('.bi').hidden = busy;
  els.settingLogoUrl.readOnly = busy;
  if (!settingsState.saving) els.settingsSaveBtn.disabled = busy;
  updateLogoRemove();
}

function updateLogoRemove() {
  els.logoRemoveBtn.disabled = settingsState.uploading || els.settingLogoUrl.value.trim() === '';
}

function updateLogoPreview() {
  clearTimeout(logoPreviewTimer);
  const src = safeImageSrc(els.settingLogoUrl.value.trim());
  const img = els.logoPreviewImg;
  updateLogoRemove();
  if (!src) {
    img.hidden = true;
    img.removeAttribute('src');
    els.logoPreviewEmpty.hidden = false;
    return;
  }
  if (img.getAttribute('src') === src && !img.hidden) return;
  img.src = src;
  img.hidden = false;
  els.logoPreviewEmpty.hidden = true;
}

function handleLogoPreviewError() {
  if (!els.logoPreviewImg.getAttribute('src')) return;
  els.logoPreviewImg.hidden = true;
  els.logoPreviewEmpty.hidden = false;
  setLogoStatus('error', 'Could not load this logo. Check the link.');
}

async function handleLogoFile() {
  const file = els.logoFile.files && els.logoFile.files[0];
  els.logoFile.value = ''; // lets the same file be picked again
  if (!file || settingsState.uploading || settingsState.saving) return;
  const problem = pictureFileProblem(file);
  if (problem) {
    setLogoStatus('error', problem);
    return;
  }

  const attempt = ++settingsState.uploadCounter;
  const isCurrent = () => attempt === settingsState.uploadCounter;
  setLogoUploading(true);
  setLogoStatus('info', 'Preparing logo...');
  try {
    const url = await uploadPicture(file, {
      maxSide: LOGO_MAX_SIDE,
      fallbackName: 'logo',
      onProgress: (text) => setLogoStatus('info', text),
      isCurrent
    });
    if (!url || !isCurrent()) return;
    els.settingLogoUrl.value = url;
    showSettingError('logoUrl', '');
    updateLogoPreview();
    updateSettingsDirty();
    setLogoStatus('success', 'Logo uploaded. Press Save settings to use it.');
  } catch (error) {
    if (!isCurrent() || isSessionError(error)) return;
    setLogoStatus('error', error.message || FALLBACK_MESSAGES.SERVER_ERROR);
  } finally {
    if (isCurrent()) setLogoUploading(false);
  }
}

function removeLogo() {
  els.settingLogoUrl.value = '';
  showSettingError('logoUrl', '');
  updateLogoPreview();
  updateSettingsDirty();
  setLogoStatus('info', 'Logo removed. Press Save settings to show the diamond icon again.');
  els.logoUploadBtn.focus();
}

function handleSettingsInput(event) {
  const key = event.target.dataset && event.target.dataset.setting;
  if (!key) return;
  showSettingError(key, '');
  if (els.settingsFeedback.classList.contains('admin-alert--success') ||
      els.settingsFeedback.classList.contains('admin-alert--warning')) {
    hideFeedback(els.settingsFeedback);
  }
  if (key === 'logoUrl') {
    setLogoStatus('', '');
    updateLogoRemove();
    clearTimeout(logoPreviewTimer);
    logoPreviewTimer = setTimeout(updateLogoPreview, PREVIEW_DELAY_MS);
  }
  updateSettingsDirty();
}

// Leaving the WhatsApp box: show the number as it will be saved.
function handleWhatsappChange(event) {
  const input = event.target;
  const normalized = normalizeWhatsappInput(input.value.trim());
  if (normalized !== input.value && SETTING_WHATSAPP_PATTERN.test(normalized)) {
    input.value = normalized;
    updateSettingsDirty();
  }
}

function initSettings() {
  fillSettingPlaceholders();
  els.settingsForm.addEventListener('submit', submitSettings);
  els.settingsForm.addEventListener('input', handleSettingsInput);
  settingInput('whatsappNumber').addEventListener('change', handleWhatsappChange);
  els.settingsRefreshBtn.addEventListener('click', reloadSettings);
  els.settingLogoUrl.addEventListener('change', updateLogoPreview);
  els.logoPreviewImg.addEventListener('error', handleLogoPreviewError);
  els.logoPreviewImg.addEventListener('load', () => {
    if (els.logoUploadStatus.classList.contains('is-error')) setLogoStatus('', '');
  });
  els.logoUploadBtn.addEventListener('click', () => els.logoFile.click());
  els.logoFile.addEventListener('change', handleLogoFile);
  els.logoRemoveBtn.addEventListener('click', removeLogo);
  window.addEventListener('beforeunload', handleBeforeUnload);
}

// --- Start ----------------------------------------------------------------------

// Clickjacking guard: the dashboard only works as the top page, never inside
// another site's frame. (A host header, X-Frame-Options: DENY, is stronger:
// see README, "Security notes".)
function isFramed() {
  try {
    return window.top !== window.self;
  } catch (error) {
    return true; // cannot even compare: assume a frame
  }
}

function showFramedBlocked() {
  currentScreen = 'setup';
  els.signinLead.textContent = 'For your safety the dashboard does not work inside another page.';
  setStatus('');
  showMessage('error', 'Open the dashboard in its own tab',
    'Type the address of this page (ending in /admin.html) into your browser and sign in there.');
  els.gsiWrap.hidden = true;
  els.retryBtn.hidden = true;
}

function initAdmin() {
  cacheElements();
  const config = getAdminConfig();
  els.adminBusinessName.textContent = config.businessName;

  if (isFramed()) {
    showFramedBlocked();
    return;
  }

  if (!config.apiUrl || !config.clientId) {
    showSetupNeeded();
    return;
  }

  els.signoutBtn.addEventListener('click', signOut);
  els.retryBtn.addEventListener('click', verifySession);
  els.adminTabs.addEventListener('click', handleTabClick);
  els.adminTabs.addEventListener('keydown', handleTabKeydown);
  initProducts();
  initOrders();
  initOverview();
  initMessages();
  initSettings();

  const stored = getToken();
  if (stored && !isKnownExpired(stored)) {
    verifySession();
  } else {
    showSignInScreen();
    if (stored) {
      clearToken();
      showMessage('info', 'Please sign in again', 'Your last sign-in has expired.');
    }
  }
  initGoogleSignIn(config.clientId);
}

document.addEventListener('DOMContentLoaded', initAdmin);
