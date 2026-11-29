// General page behaviour. Seller details come from SITE_CONFIG (js/config.js).

// Scroll-reveal: add .is-visible once, then stop observing.
// Call initReveal(container) again after injecting/rendering new content.
const REVEAL_SELECTOR = '.reveal, .reveal-left, .reveal-right, .reveal-scale';
let revealObserver = null;

function initReveal(root = document) {
  const items = root.querySelectorAll(REVEAL_SELECTOR);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // No observer support or reduced motion: show everything immediately.
  if (!('IntersectionObserver' in window) || reduceMotion) {
    items.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  if (!revealObserver) {
    revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  }

  items.forEach((el) => {
    if (!el.classList.contains('is-visible')) revealObserver.observe(el);
  });
}

// Navbar: contact values from SITE_CONFIG, active link, scroll state.
function initNavbar() {
  const nav = document.querySelector('.site-nav');
  if (!nav) return;

  // WhatsApp CTA + brand text come from config (js/config.js).
  const cta = document.getElementById('navWhatsapp');
  if (cta && typeof SITE_CONFIG !== 'undefined') {
    const msg = `Hello ${SITE_CONFIG.businessName}, I'd like to place an order.`;
    cta.href = `https://wa.me/${SITE_CONFIG.whatsappNumber}?text=${encodeURIComponent(msg)}`;
    nav.querySelectorAll('[data-site]').forEach((el) => {
      const value = SITE_CONFIG[el.dataset.site];
      if (value) el.textContent = value;
    });
  }

  // Active link: by page file name (Shop is active when the #shop hash is present).
  const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const key = page === 'about.html' ? 'about'
    : page === 'contact.html' ? 'contact'
    : location.hash === '#shop' ? 'shop' : 'home';
  nav.querySelectorAll('.nav-link').forEach((link) => {
    const on = link.dataset.nav === key;
    link.classList.toggle('active', on);
    if (on) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  // Solid + shadow after a little scrolling (single passive listener).
  const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 24);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('hashchange', initNavbarActiveOnly);
  onScroll();

  // Close the mobile menu after choosing a link.
  const menu = document.getElementById('mainNav');
  nav.querySelectorAll('.nav-link').forEach((link) => {
    link.addEventListener('click', () => {
      if (menu.classList.contains('show') && window.bootstrap) {
        bootstrap.Collapse.getOrCreateInstance(menu).hide();
      }
    });
  });
}

function initNavbarActiveOnly() {
  const nav = document.querySelector('.site-nav');
  if (!nav || !/index\.html$|\/$/.test(location.pathname)) return;
  const key = location.hash === '#shop' ? 'shop' : 'home';
  nav.querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === key);
  });
}

// Footer: all contact values come from SITE_CONFIG (js/config.js).
function initFooter() {
  const footer = document.querySelector('.site-footer');
  if (!footer || typeof SITE_CONFIG === 'undefined') return;
  const c = SITE_CONFIG;

  footer.querySelectorAll('[data-site]').forEach((el) => {
    const value = c[el.dataset.site];
    if (value) el.textContent = value;
  });
  footer.querySelector('#footerPhone').href = `tel:${c.phoneLink}`;
  footer.querySelector('#footerEmail').href = `mailto:${c.email}`;
  const msg = `Hello ${c.businessName}, I'd like to place an order.`;
  footer.querySelector('#footerWhatsapp').href =
    `https://wa.me/${c.whatsappNumber}?text=${encodeURIComponent(msg)}`;
  footer.querySelector('#footerLocation').textContent = `${c.city}, ${c.country}`;
  footer.querySelector('#footerYear').textContent = new Date().getFullYear();
}

document.addEventListener('DOMContentLoaded', () => {
  initNavbar();
  initFooter();
  initReveal();
});
