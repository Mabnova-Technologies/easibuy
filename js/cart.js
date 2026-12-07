// Order confirmation page (cart.html): shows one product from ?id=, lets the
// customer pick a quantity, then sends the order on WhatsApp.
// Reuses fetchProducts, formatPrice, createImage, buildWhatsAppLink and
// CATEGORY_LABELS from js/products.js (loaded before this file).

const MIN_QUANTITY = 1;
const MAX_QUANTITY = 99; // the server's logOrder uses the same limit (ORDER_LIMITS in apps-script/Code.gs)
const CLIENT_REF_KEY = 'orderClientRef';
const cart = { product: null, quantity: MIN_QUANTITY };
let memoryClientRef = '';

function getCartRoot() {
  return document.getElementById('cart-root');
}

function clampQuantity(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return MIN_QUANTITY;
  return Math.min(MAX_QUANTITY, Math.max(MIN_QUANTITY, n));
}

function createIcon(iconClass) {
  const icon = document.createElement('i');
  icon.className = `bi ${iconClass}`;
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

function createButtonLink(href, iconClass, label, extraClass) {
  const a = document.createElement('a');
  a.className = `btn-brand ${extraClass}`.trim();
  a.href = href;
  a.append(createIcon(iconClass), document.createTextNode(` ${label}`));
  return a;
}

// Message box for not-found / error states (same look as the shop's messages).
function renderCartMessage(iconClass, heading, text, action) {
  const box = document.createElement('div');
  box.className = 'product-message';
  const title = document.createElement('h2');
  title.textContent = heading;
  const p = document.createElement('p');
  p.textContent = text;
  box.append(createIcon(iconClass), title, p, action);
  getCartRoot().replaceChildren(box);
}

function renderNotFound() {
  renderCartMessage(
    'bi-bag-x',
    'We could not find that item',
    'It may have been removed or the link is incomplete. Have a look at our collection instead.',
    createButtonLink('index.html#shop', 'bi-grid', 'Browse the collection', 'btn-brand-gold')
  );
}

function renderLoadError() {
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'btn-brand btn-brand-gold';
  retry.textContent = 'Try again';
  retry.addEventListener('click', loadCart);
  renderCartMessage('bi-exclamation-triangle', 'We could not load your order',
    'Please check your connection and try again.', retry);
}

function createLine(label, valueEl, modifier) {
  const line = document.createElement('div');
  line.className = `order-line${modifier ? ` order-line--${modifier}` : ''}`;
  const name = document.createElement('span');
  name.className = 'order-line-label';
  name.textContent = label;
  valueEl.classList.add('order-line-value');
  line.append(name, valueEl);
  return line;
}

function createQuantityStepper() {
  const stepper = document.createElement('div');
  stepper.className = 'qty-stepper';
  stepper.setAttribute('role', 'group');
  stepper.setAttribute('aria-label', 'Quantity');

  const minus = document.createElement('button');
  minus.type = 'button';
  minus.className = 'qty-btn';
  minus.id = 'qty-minus';
  minus.setAttribute('aria-label', 'Decrease quantity');
  minus.append(createIcon('bi-dash-lg'));

  const input = document.createElement('input');
  input.type = 'number';
  input.id = 'order-qty';
  input.className = 'qty-input';
  input.min = String(MIN_QUANTITY);
  input.max = String(MAX_QUANTITY);
  input.step = '1';
  input.inputMode = 'numeric';
  input.value = String(cart.quantity);
  input.setAttribute('aria-label', 'Quantity');

  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'qty-btn';
  plus.id = 'qty-plus';
  plus.setAttribute('aria-label', 'Increase quantity');
  plus.append(createIcon('bi-plus-lg'));

  minus.addEventListener('click', () => setQuantity(cart.quantity - 1));
  plus.addEventListener('click', () => setQuantity(cart.quantity + 1));
  // While typing, update the total if the value is usable; tidy it up on blur/change.
  input.addEventListener('input', () => {
    if (input.value !== '') setQuantity(input.value, { keepInput: true });
  });
  input.addEventListener('change', () => setQuantity(input.value));

  stepper.append(minus, input, plus);
  return stepper;
}

// Single place that changes the quantity: updates total, buttons and WhatsApp link.
function setQuantity(value, { keepInput = false } = {}) {
  cart.quantity = clampQuantity(value);
  const input = document.getElementById('order-qty');
  if (input && !keepInput) input.value = String(cart.quantity);
  const total = document.getElementById('order-total');
  if (total) total.textContent = formatPrice(cart.product.price * cart.quantity);
  const minus = document.getElementById('qty-minus');
  const plus = document.getElementById('qty-plus');
  if (minus) minus.disabled = cart.quantity <= MIN_QUANTITY;
  if (plus) plus.disabled = cart.quantity >= MAX_QUANTITY;
  const whatsapp = document.getElementById('order-whatsapp');
  if (whatsapp) whatsapp.href = buildWhatsAppLink(cart.product, cart.quantity);
}

function renderOrder(product) {
  cart.product = product;
  cart.quantity = MIN_QUANTITY;
  document.title = `Order: ${product.name} | ${SITE_CONFIG.businessName}`;

  const card = document.createElement('article');
  card.className = 'order-card';
  if (!product.inStock) card.classList.add('is-sold-out');

  const media = document.createElement('div');
  media.className = 'order-media';
  const img = createImage(product);
  img.loading = 'eager'; // main content of this page, not below the fold
  media.append(img);

  const info = document.createElement('div');
  info.className = 'order-info';

  const meta = document.createElement('div');
  meta.className = 'product-modal-meta';
  const tag = document.createElement('span');
  tag.className = 'product-modal-tag';
  tag.textContent = CATEGORY_LABELS[product.category] || product.category;
  const stock = document.createElement('span');
  stock.className = `product-modal-stock ${product.inStock ? 'is-in' : 'is-out'}`;
  stock.textContent = product.inStock ? 'In stock' : 'Out of stock';
  meta.append(tag, stock);

  const name = document.createElement('h2');
  name.className = 'order-name';
  name.textContent = product.name;

  const desc = document.createElement('p');
  desc.className = 'order-desc';
  desc.textContent = product.description;

  const unit = document.createElement('span');
  unit.textContent = formatPrice(product.price);
  const total = document.createElement('span');
  total.id = 'order-total';
  total.textContent = formatPrice(product.price);

  const lines = document.createElement('div');
  lines.className = 'order-lines';
  lines.append(
    createLine('Price', unit),
    createLine('Quantity', createQuantityStepper(), 'qty'),
    createLine('Total', total, 'total')
  );

  const actions = document.createElement('div');
  actions.className = 'order-actions';
  const whatsapp = createButtonLink('#', 'bi-whatsapp', 'Order on WhatsApp', 'btn-whatsapp');
  whatsapp.id = 'order-whatsapp';
  whatsapp.target = '_blank';
  whatsapp.rel = 'noopener';
  // Never preventDefault here: WhatsApp opens straight away, the log goes in the background.
  whatsapp.addEventListener('click', logOrderRequest);
  const backHref = CATEGORY_LABELS[product.category]
    ? `index.html?category=${encodeURIComponent(product.category)}#shop` : 'index.html#shop';
  actions.append(whatsapp, createButtonLink(backHref, 'bi-arrow-left', 'Keep shopping', 'btn-brand-outline'));

  const note = document.createElement('p');
  note.className = 'order-note';
  note.append(createIcon('bi-shield-check'), document.createTextNode(
    ' No payment is taken on this site. We confirm availability, delivery and payment with you on WhatsApp.'));

  info.append(meta, name, desc);
  if (!product.inStock) {
    const alert = document.createElement('p');
    alert.className = 'order-alert';
    alert.append(createIcon('bi-info-circle'), document.createTextNode(
      ' This item is out of stock right now. Send us a message and we will tell you when it is back.'));
    info.append(alert);
  }
  info.append(lines, actions, note);

  card.append(media, info);
  getCartRoot().replaceChildren(card);
  setQuantity(MIN_QUANTITY);
}

// Order request log (Step 8.5) -------------------------------------------------
// Tells the admin dashboard that someone tapped "Order on WhatsApp" (public
// logOrder action). Fire-and-forget: it never waits, never blocks the link and
// never throws. The server looks up the name and price itself; only the product
// id, quantity and a random per-visit reference (to ignore repeated taps) are sent.

function getOrderApiUrl() {
  const url = typeof getApiUrl === 'function' ? getApiUrl() : '';
  return /^https:\/\/\S+$/i.test(url) ? url : '';
}

function createClientRef() {
  const bytes = new Uint8Array(16);
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    window.crypto.getRandomValues(bytes);
  } else {
    bytes.forEach((b, i) => { bytes[i] = Math.floor(Math.random() * 256); });
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Random id kept for this browser tab (sessionStorage), or in memory if storage is blocked.
function getClientRef() {
  try {
    let ref = sessionStorage.getItem(CLIENT_REF_KEY);
    if (!ref || !/^[a-f0-9]{32}$/.test(ref)) {
      ref = createClientRef();
      sessionStorage.setItem(CLIENT_REF_KEY, ref);
    }
    return ref;
  } catch (error) {
    if (!memoryClientRef) memoryClientRef = createClientRef();
    return memoryClientRef;
  }
}

function logOrderRequest() {
  try {
    const apiUrl = getOrderApiUrl();
    if (!apiUrl || !cart.product) return;
    const body = JSON.stringify({
      action: 'logOrder',
      productId: cart.product.id,
      quantity: cart.quantity,
      clientRef: getClientRef()
    });
    // A string body is sent as text/plain: no CORS preflight.
    const queued = typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(apiUrl, body);
    if (!queued && typeof fetch === 'function') {
      fetch(apiUrl, { method: 'POST', body, keepalive: true, mode: 'no-cors' }).catch(() => {});
    }
  } catch (error) {
    // Logging is a nice-to-have: WhatsApp ordering must work regardless.
  }
}

async function loadCart() {
  const root = getCartRoot();
  if (!root) return;
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id) { renderNotFound(); return; }
  if (!root.querySelector('.order-loading')) { // "Try again" after an error
    const loading = document.createElement('p');
    loading.className = 'order-loading';
    loading.setAttribute('role', 'status');
    loading.textContent = 'Loading your order...';
    root.replaceChildren(loading);
  }
  try {
    const products = await fetchProducts();
    const product = products.find((p) => String(p.id) === id);
    if (product) renderOrder(product);
    else renderNotFound();
  } catch (error) {
    console.error('Could not load the order:', error);
    renderLoadError();
  }
}

loadCart();
