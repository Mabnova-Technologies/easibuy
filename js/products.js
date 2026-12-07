// Products: load data/products.json and render cards into #product-grid.
// Later steps hook in via data-id on each card and the module-level allProducts.
// cart.html also loads this file and reuses fetchProducts, formatPrice, createImage
// and buildWhatsAppLink (the grid code below only runs when #product-grid exists).

const PRODUCTS_URL = 'data/products.json';
const PATTERN_BY_CATEGORY = { caps: 'pattern-kente', fabrics: 'pattern-adire', readymade: 'pattern-ankara pattern-ankara--indigo', luggage: 'pattern-ankara' };
// Key order here is the filter-pill order on index.html.
const CATEGORY_LABELS = { caps: 'Caps', fabrics: 'Fabrics', readymade: 'Readymade', luggage: 'Luggage' };
const SKELETON_COUNT = 8;

let allProducts = [];
const VALID_CATEGORIES = ['all', ...Object.keys(CATEGORY_LABELS)];
// Single shared filter state. Step 3.5 search sets state.query then calls applyFilters().
const state = { category: 'all', query: '' };
const priceFormatter = new Intl.NumberFormat('en-NG');

function formatPrice(amount) {
  return `₦${priceFormatter.format(amount)}`;
}

// Builds the WhatsApp order link for a product and quantity (number from SITE_CONFIG).
// Used by the order confirmation page (cart.html).
function buildWhatsAppLink(product, quantity = 1) {
  const unit = formatPrice(product.price);
  const message = quantity > 1
    ? `Hello, I'd like to order ${quantity} x "${product.name}" (${unit} each, ${formatPrice(product.price * quantity)} total). Is it available?`
    : `Hello, I'd like to order "${product.name}" (${unit}). Is it available?`;
  return `https://wa.me/${SITE_CONFIG.whatsappNumber}?text=${encodeURIComponent(message)}`;
}

// Order buttons on cards and in the modal go to the confirmation page first.
function buildCartLink(product) {
  return `cart.html?id=${encodeURIComponent(product.id)}`;
}

function getGrid() {
  return document.getElementById('product-grid');
}

// Builds a pattern block shown when a product image is missing or fails to load.
function createImageFallback(product) {
  const block = document.createElement('div');
  block.className = `product-fallback ${PATTERN_BY_CATEGORY[product.category] || 'pattern-kente'}`;
  block.setAttribute('role', 'img');
  block.setAttribute('aria-label', product.name);
  return block;
}

function createImage(product) {
  const img = document.createElement('img');
  img.className = 'product-img';
  img.alt = `${product.name}: ${product.description}`.slice(0, 120);
  img.width = 640;
  img.height = 480;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.addEventListener('error', () => img.replaceWith(createImageFallback(product)), { once: true });
  img.src = product.image;
  return img;
}

function createCard(product) {
  const col = document.createElement('div');
  col.className = 'col-6 col-md-4 col-lg-3';

  const card = document.createElement('article');
  card.className = 'product-card reveal';
  if (!product.inStock) card.classList.add('is-sold-out');
  card.dataset.id = product.id;
  card.dataset.category = product.category;

  const media = document.createElement('div');
  media.className = 'product-media';
  media.setAttribute('role', 'button');
  media.tabIndex = 0;
  media.setAttribute('aria-label', `View details for ${product.name}`);
  media.append(createImage(product));

  const tag = document.createElement('span');
  tag.className = 'product-tag';
  tag.textContent = CATEGORY_LABELS[product.category] || product.category;
  media.append(tag);

  if (!product.inStock) {
    const badge = document.createElement('span');
    badge.className = 'product-badge-out';
    badge.textContent = 'Out of stock';
    media.append(badge);
  }

  const body = document.createElement('div');
  body.className = 'product-body';

  const name = document.createElement('h3');
  name.className = 'product-name';
  name.textContent = product.name;

  const desc = document.createElement('p');
  desc.className = 'product-desc';
  desc.textContent = product.description;

  const price = document.createElement('p');
  price.className = 'product-price';
  price.textContent = formatPrice(product.price);

  // Goes to cart.html to confirm quantity; WhatsApp opens from there.
  const order = document.createElement('a');
  order.className = 'btn-brand product-order';
  order.href = buildCartLink(product);
  // " now" is hidden on small phones so the label fits a half-width card.
  order.innerHTML = '<i class="bi bi-bag-check" aria-hidden="true"></i> <span>Order<span class="product-order-extra"> now</span></span>';
  order.setAttribute('aria-label', `Order ${product.name}`);

  body.append(name, desc, price, order);
  card.append(media, body);
  col.append(card);
  return col;
}

function renderProducts(list) {
  const grid = getGrid();
  if (!grid) return;
  const row = document.createElement('div');
  row.className = 'row g-3 g-md-4';
  row.setAttribute('aria-busy', 'false');
  list.forEach((product, index) => {
    const col = createCard(product);
    col.firstElementChild.style.setProperty('--i', index % 4); // stagger per row
    row.append(col);
  });
  grid.replaceChildren(row);
  if (typeof initReveal === 'function') initReveal(grid);
}

function renderEmpty() {
  const grid = getGrid();
  if (!grid) return;
  const query = state.query.trim();
  const box = document.createElement('div');
  box.className = 'product-message';
  const icon = document.createElement('i');
  icon.className = 'bi bi-search';
  icon.setAttribute('aria-hidden', 'true');
  const title = document.createElement('h3');
  title.textContent = 'No results';
  const text = document.createElement('p');
  text.textContent = query
    ? `We could not find anything for "${query}". Try another word or ask us directly.`
    : 'Nothing in this category yet. Ask us directly.';
  const ask = document.createElement('a');
  ask.className = 'btn-brand btn-whatsapp';
  const message = query
    ? `Hello, I'm looking for "${query}". Do you have it?`
    : 'Hello, I\'m looking for a product. Can you help?';
  ask.href = `https://wa.me/${SITE_CONFIG.whatsappNumber}?text=${encodeURIComponent(message)}`;
  ask.target = '_blank';
  ask.rel = 'noopener';
  ask.innerHTML = '<i class="bi bi-whatsapp" aria-hidden="true"></i> Ask us on WhatsApp';
  box.append(icon, title, text, ask);
  grid.replaceChildren(box);
}

// Filters allProducts by state.category and state.query, then re-renders the grid.
function applyFilters() {
  const query = state.query.trim().toLowerCase();
  const list = allProducts.filter((product) => {
    if (state.category !== 'all' && product.category !== state.category) return false;
    if (!query) return true;
    return `${product.name} ${product.description}`.toLowerCase().includes(query);
  });
  if (list.length) renderProducts(list);
  else renderEmpty();
  const status = document.getElementById('product-search-status');
  if (status) status.textContent = list.length ? `${list.length} product${list.length === 1 ? '' : 's'} shown` : 'No results';
}

function getFilterPills() {
  return document.querySelectorAll('#product-filters .filter-pill');
}

function syncPills() {
  getFilterPills().forEach((pill) => {
    const active = pill.dataset.category === state.category;
    pill.classList.toggle('is-active', active);
    pill.setAttribute('aria-pressed', String(active));
  });
}

function setCategory(category) {
  state.category = category;
  syncPills();
  const url = new URL(window.location.href);
  if (category === 'all') url.searchParams.delete('category');
  else url.searchParams.set('category', category);
  history.replaceState(null, '', url);
  applyFilters();
}

function initFilters() {
  const param = new URLSearchParams(window.location.search).get('category');
  if (param && VALID_CATEGORIES.includes(param.toLowerCase())) state.category = param.toLowerCase();
  syncPills();
  getFilterPills().forEach((pill) => {
    pill.addEventListener('click', () => setCategory(pill.dataset.category));
  });
}

const SEARCH_DEBOUNCE_MS = 200;

function initSearch() {
  const input = document.getElementById('product-search');
  const clear = document.getElementById('product-search-clear');
  const form = document.getElementById('product-search-form');
  if (!input || !clear) return;
  let timer;
  const run = () => {
    state.query = input.value;
    clear.hidden = input.value === '';
    applyFilters();
  };
  input.addEventListener('input', () => {
    clear.hidden = input.value === '';
    clearTimeout(timer);
    timer = setTimeout(run, SEARCH_DEBOUNCE_MS);
  });
  clear.addEventListener('click', () => {
    clearTimeout(timer);
    input.value = '';
    run();
    input.focus();
  });
  if (form) form.addEventListener('submit', (event) => { event.preventDefault(); clearTimeout(timer); run(); });
}

// Product details modal (Step 3.6) ------------------------------------------
let productModal = null;

function getProductModal() {
  const el = document.getElementById('product-modal');
  if (!el || typeof bootstrap === 'undefined') return null; // Bootstrap JS not loaded: skip gracefully
  if (!productModal) productModal = new bootstrap.Modal(el);
  return productModal;
}

function buildEmailLink(product) {
  const subject = `Enquiry: ${product.name}`;
  const body = `Hello,\n\nI'm interested in "${product.name}" (${formatPrice(product.price)}). Is it available?\n\nThank you.`;
  return `mailto:${SITE_CONFIG.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function createOrderButton(href, iconClass, label, extraClass, external) {
  const a = document.createElement('a');
  a.className = `btn-brand ${extraClass}`;
  a.href = href;
  if (external) { a.target = '_blank'; a.rel = 'noopener'; }
  const icon = document.createElement('i');
  icon.className = `bi ${iconClass}`;
  icon.setAttribute('aria-hidden', 'true');
  a.append(icon, document.createTextNode(` ${label}`));
  return a;
}

// Fills the modal title and body for one product using textContent / DOM methods only.
function fillProductModal(product) {
  const title = document.getElementById('product-modal-title');
  const body = document.getElementById('product-modal-body');
  if (!title || !body) return;
  title.textContent = product.name;

  const media = document.createElement('div');
  media.className = 'product-modal-media';
  const img = document.createElement('img');
  img.className = 'product-img';
  img.alt = product.name;
  img.width = 640;
  img.height = 480;
  img.decoding = 'async';
  img.addEventListener('error', () => img.replaceWith(createImageFallback(product)), { once: true });
  img.src = product.image;
  media.append(img);

  const info = document.createElement('div');
  info.className = 'product-modal-info';

  const meta = document.createElement('div');
  meta.className = 'product-modal-meta';
  const tag = document.createElement('span');
  tag.className = 'product-modal-tag';
  tag.textContent = CATEGORY_LABELS[product.category] || product.category;
  const stock = document.createElement('span');
  stock.className = `product-modal-stock ${product.inStock ? 'is-in' : 'is-out'}`;
  stock.textContent = product.inStock ? 'In stock' : 'Out of stock';
  meta.append(tag, stock);

  const price = document.createElement('p');
  price.className = 'product-price product-modal-price';
  price.textContent = formatPrice(product.price);

  const desc = document.createElement('p');
  desc.className = 'product-modal-desc';
  desc.textContent = product.description;

  const actions = document.createElement('div');
  actions.className = 'product-modal-actions';
  actions.append(
    createOrderButton(buildCartLink(product), 'bi-bag-check', 'Order now', '', false),
    createOrderButton(`tel:${SITE_CONFIG.phoneLink}`, 'bi-telephone', 'Call us', 'btn-brand-gold', false),
    createOrderButton(buildEmailLink(product), 'bi-envelope', 'Email us', 'btn-brand-outline', false)
  );

  info.append(meta, price, desc, actions);
  body.replaceChildren(media, info);
}

function openProductModal(id) {
  const product = allProducts.find((p) => String(p.id) === String(id));
  if (!product) return;
  fillProductModal(product);
  const modal = getProductModal();
  if (modal) modal.show();
}

function initProductModal() {
  const grid = getGrid();
  if (!grid) return;
  grid.addEventListener('click', (event) => {
    if (event.target.closest('.product-order')) return; // Order link goes to cart.html
    const card = event.target.closest('.product-card[data-id]');
    if (card) openProductModal(card.dataset.id);
  });
  grid.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const trigger = event.target.closest('.product-media[role="button"]');
    if (!trigger) return;
    event.preventDefault();
    const card = trigger.closest('.product-card[data-id]');
    if (card) openProductModal(card.dataset.id);
  });
}

function renderSkeleton() {
  const grid = getGrid();
  if (!grid) return;
  const row = document.createElement('div');
  row.className = 'row g-3 g-md-4';
  row.setAttribute('aria-busy', 'true');
  row.setAttribute('aria-label', 'Loading products');
  for (let i = 0; i < SKELETON_COUNT; i += 1) {
    const col = document.createElement('div');
    col.className = 'col-6 col-md-4 col-lg-3';
    col.innerHTML = '<div class="product-card product-skeleton" aria-hidden="true">' +
      '<div class="product-media skeleton-block"></div>' +
      '<div class="product-body"><span class="skeleton-line"></span>' +
      '<span class="skeleton-line skeleton-line--short"></span></div></div>';
    row.append(col);
  }
  grid.replaceChildren(row);
}

function renderError() {
  const grid = getGrid();
  if (!grid) return;
  const box = document.createElement('div');
  box.className = 'product-message';
  box.setAttribute('role', 'alert');
  box.innerHTML = '<i class="bi bi-exclamation-triangle" aria-hidden="true"></i>' +
    '<h3>We could not load the products</h3>' +
    '<p>Please check your connection and try again.</p>';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'btn-brand btn-brand-gold';
  retry.textContent = 'Try again';
  retry.addEventListener('click', loadProducts);
  box.append(retry);
  grid.replaceChildren(box);
}

// Optional Google Sheets source (Step 7.1) ----------------------------------
const SHEET_TIMEOUT_MS = 5000;
const SHEET_CATEGORIES = Object.keys(CATEGORY_LABELS);

// Small CSV parser: handles quoted fields, commas, "" escapes, CRLF/LF newlines.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function slugify(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Turns CSV text into a product array; rows that are not valid are skipped.
function csvToProducts(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const products = [];
  rows.slice(1).forEach((cells, index) => {
    const get = (key) => {
      const col = headers.indexOf(key);
      return col === -1 ? '' : (cells[col] || '').trim();
    };
    const name = get('name');
    const category = get('category').toLowerCase();
    const price = Number(get('price').replace(/[₦,\s]/g, ''));
    if (!name || !SHEET_CATEGORIES.includes(category) || !Number.isFinite(price) || price < 0) return;
    const slug = slugify(name) || `product-${index + 1}`;
    products.push({
      id: get('id') || slug,
      name,
      category,
      price,
      description: get('description'),
      image: get('image') || `images/products/${slug}.webp`,
      inStock: /^(true|yes|1)$/i.test(get('instock'))
    });
  });
  return products;
}

// Returns products from the published sheet, or null when disabled/unusable.
async function fetchSheetProducts() {
  const url = typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.productsSheetUrl;
  if (!url) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHEET_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const products = csvToProducts(await response.text());
    if (!products.length) throw new Error('No valid products in sheet');
    return products;
  } catch (error) {
    console.warn('Google Sheet unavailable, using products.json:', error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Returns the product list: the Google Sheet when configured, else products.json.
// Shared by the shop grid and cart.html. Throws if neither source works.
async function fetchProducts() {
  const sheetProducts = await fetchSheetProducts();
  if (sheetProducts) return sheetProducts;
  const response = await fetch(PRODUCTS_URL);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('Invalid product data');
  return data;
}

async function loadProducts() {
  renderSkeleton();
  try {
    allProducts = await fetchProducts();
    applyFilters();
  } catch (error) {
    console.error('Could not load products:', error);
    renderError();
  }
}

if (getGrid()) {
  initFilters();
  initSearch();
  initProductModal();
  loadProducts();
}
