// Products: load data/products.json and render cards into #product-grid.
// Later steps hook in via data-id on each card and the module-level allProducts.

const PRODUCTS_URL = 'data/products.json';
const PATTERN_BY_CATEGORY = { caps: 'pattern-kente', fabrics: 'pattern-adire', luggage: 'pattern-ankara' };
const CATEGORY_LABELS = { caps: 'Caps', fabrics: 'Fabrics', luggage: 'Luggage' };
const SKELETON_COUNT = 8;

let allProducts = [];
const priceFormatter = new Intl.NumberFormat('en-NG');

function formatPrice(amount) {
  return `₦${priceFormatter.format(amount)}`;
}

// Builds the WhatsApp order link for a product (number from SITE_CONFIG).
// Global so the product modal (Step 3.6) can reuse it.
function buildWhatsAppLink(product) {
  const message = `Hello, I'm interested in "${product.name}" (${formatPrice(product.price)}). Is it available?`;
  return `https://wa.me/${SITE_CONFIG.whatsappNumber}?text=${encodeURIComponent(message)}`;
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

  const order = document.createElement('a');
  order.className = 'btn-brand btn-whatsapp product-order';
  order.href = buildWhatsAppLink(product);
  order.target = '_blank';
  order.rel = 'noopener';
  order.innerHTML = '<i class="bi bi-whatsapp" aria-hidden="true"></i> Order on WhatsApp';
  order.setAttribute('aria-label', `Order ${product.name} on WhatsApp`);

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

async function loadProducts() {
  renderSkeleton();
  try {
    const response = await fetch(PRODUCTS_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid product data');
    allProducts = data;
    renderProducts(allProducts);
  } catch (error) {
    console.error('Could not load products:', error);
    renderError();
  }
}

if (getGrid()) loadProducts();
