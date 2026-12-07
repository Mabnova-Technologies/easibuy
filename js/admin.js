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
    'admin-business-name', 'main-content'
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
