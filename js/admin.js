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
    businessName: typeof c.businessName === 'string' ? c.businessName : ''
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
    'delete-modal', 'delete-product-name', 'delete-error', 'delete-confirm-btn'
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
  if (name === 'products' && currentScreen === 'dashboard') ensureProductsLoaded();
}

function handleTabClick(event) {
  const tab = event.target.closest('[role="tab"]');
  if (tab) activateTab(tab.dataset.tab, false);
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
  activateTab(tabs[next].dataset.tab, true);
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
let feedbackTimer = null;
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
    const status = document.createElement('div');
    status.className = 'admin-status';
    status.setAttribute('role', 'status');
    const spinner = document.createElement('span');
    spinner.className = 'spinner-border spinner-border-sm';
    spinner.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = 'Loading products...';
    status.append(spinner, text);
    box.append(status);
    return;
  }

  if (type === 'error') {
    const alert = document.createElement('div');
    alert.className = 'admin-alert admin-alert--error';
    alert.setAttribute('role', 'alert');
    const title = document.createElement('p');
    title.className = 'admin-alert-title';
    title.textContent = 'Could not load your products';
    const text = document.createElement('p');
    text.textContent = message || FALLBACK_MESSAGES.SERVER_ERROR;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn-brand btn-brand-outline admin-small-btn mt-2';
    const retryIcon = document.createElement('i');
    retryIcon.className = 'bi bi-arrow-clockwise';
    retryIcon.setAttribute('aria-hidden', 'true');
    retry.append(retryIcon, document.createTextNode(' Try again'));
    retry.addEventListener('click', loadProducts);
    alert.append(title, text, retry);
    box.append(alert);
    return;
  }

  const placeholder = document.createElement('div');
  placeholder.className = 'admin-placeholder';
  const icon = document.createElement('i');
  icon.className = type === 'empty' ? 'bi bi-box-seam' : 'bi bi-search';
  icon.setAttribute('aria-hidden', 'true');
  const title = document.createElement('p');
  title.className = 'admin-placeholder-title';
  const text = document.createElement('p');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-brand btn-brand-outline admin-small-btn';
  if (type === 'empty') {
    title.textContent = 'No products yet';
    text.textContent = 'Add your first product and it will appear on the website.';
    button.textContent = 'Add a product';
    button.addEventListener('click', (event) => openProductForm(null, event.currentTarget));
  } else {
    title.textContent = 'No products match';
    text.textContent = 'Try another word or category.';
    button.textContent = 'Clear search';
    button.addEventListener('click', clearProductFilters);
  }
  placeholder.append(icon, title, text, button);
  box.append(placeholder);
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

// type: 'success' | 'error'. Text only.
function showProductFeedback(type, text) {
  clearTimeout(feedbackTimer);
  const box = els.productFeedback;
  box.replaceChildren();
  box.className = `admin-alert admin-alert--${type} admin-feedback`;
  const p = document.createElement('p');
  p.className = 'mb-0';
  p.textContent = text;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn-close';
  close.setAttribute('aria-label', 'Dismiss');
  close.addEventListener('click', hideProductFeedback);
  box.append(p, close);
  box.hidden = false;
  if (type === 'success') feedbackTimer = setTimeout(hideProductFeedback, FEEDBACK_HIDE_MS);
}

function hideProductFeedback() {
  clearTimeout(feedbackTimer);
  els.productFeedback.hidden = true;
  els.productFeedback.replaceChildren();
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

// Shrinks to IMAGE_MAX_SIDE on the long side and returns a WebP blob
// (JPEG on browsers that cannot make WebP).
async function resizeImage(file) {
  const img = await loadImageElement(file);
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  if (!width || !height) throw new Error('This photo could not be opened. Please try another one.');
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(width, height));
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

function buildUploadName(originalName, type) {
  const base = String(originalName || 'product').replace(/\.[^.]*$/, '') || 'product';
  return `${base}.${type === 'image/webp' ? 'webp' : 'jpg'}`;
}

async function handleImageFile() {
  const file = els.imageFile.files && els.imageFile.files[0];
  els.imageFile.value = ''; // lets the same file be picked again
  if (!file || productState.uploading) return;
  if (file.type && !file.type.startsWith('image/')) {
    setUploadStatus('error', 'Please pick a photo (JPG, PNG or WebP).');
    return;
  }
  if (file.size > IMAGE_MAX_SOURCE_BYTES) {
    setUploadStatus('error', 'This photo is too big (over 30 MB). Please pick a smaller one.');
    return;
  }

  const attempt = ++productState.uploadCounter;
  setUploading(true);
  setUploadStatus('info', 'Preparing photo...');
  try {
    const blob = await resizeImage(file);
    if (attempt !== productState.uploadCounter) return;
    setUploadStatus('info', `Uploading photo (${Math.max(1, Math.round(blob.size / 1024))} KB)...`);
    const base64 = await blobToBase64(blob);
    const data = await api('uploadImage', {
      fileName: buildUploadName(file.name, blob.type),
      mimeType: blob.type,
      base64
    }, { timeoutMs: UPLOAD_TIMEOUT_MS });
    if (attempt !== productState.uploadCounter) return;
    const url = data && typeof data.url === 'string' ? safeImageSrc(data.url) : '';
    if (!url) throw new AdminApiError('The upload did not return a usable photo link.', 'SERVER_ERROR');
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

// --- Start ----------------------------------------------------------------------

function initAdmin() {
  cacheElements();
  const config = getAdminConfig();
  els.adminBusinessName.textContent = config.businessName;

  if (!config.apiUrl || !config.clientId) {
    showSetupNeeded();
    return;
  }

  els.signoutBtn.addEventListener('click', signOut);
  els.retryBtn.addEventListener('click', verifySession);
  els.adminTabs.addEventListener('click', handleTabClick);
  els.adminTabs.addEventListener('keydown', handleTabKeydown);
  initProducts();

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
