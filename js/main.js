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

// Shared navbar + footer markup (edit here to change every page).
const NAVBAR_HTML = `
<nav class="navbar navbar-expand-lg site-nav" aria-label="Main navigation">
  <div class="container">
    <a class="navbar-brand site-brand" href="index.html">
      <span class="brand-mark" aria-hidden="true"><i class="bi bi-diamond-fill"></i></span>
      <span class="brand-text">
        <span class="brand-name" data-site="businessName">Adaeze &amp; Sons Trading</span>
        <span class="brand-tagline" data-site="tagline">Caps, Fabrics, Readymade &amp; Luggage</span>
      </span>
    </a>
    <button class="navbar-toggler site-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#mainNav" aria-controls="mainNav" aria-expanded="false" aria-label="Toggle navigation">
      <span class="toggler-bars" aria-hidden="true"></span>
    </button>
    <div class="collapse navbar-collapse" id="mainNav">
      <ul class="navbar-nav ms-lg-auto align-items-lg-center gap-lg-1">
        <li class="nav-item"><a class="nav-link" href="index.html" data-nav="home">Home</a></li>
        <li class="nav-item"><a class="nav-link" href="index.html#shop" data-nav="shop">Shop</a></li>
        <li class="nav-item"><a class="nav-link" href="about.html" data-nav="about">About</a></li>
        <li class="nav-item"><a class="nav-link" href="contact.html" data-nav="contact">Contact</a></li>
        <li class="nav-item ms-lg-3 mt-3 mt-lg-0">
          <a class="btn-brand btn-whatsapp nav-cta" id="navWhatsapp" href="#" target="_blank" rel="noopener">
            <i class="bi bi-whatsapp" aria-hidden="true"></i> Order on WhatsApp
          </a>
        </li>
      </ul>
    </div>
  </div>
  <div class="divider-kente nav-kente" role="presentation"></div>
</nav>
`;

const FOOTER_HTML = `
<div class="divider-kente divider-kente--thick" role="presentation"></div>
<div class="container footer-body">
  <div class="row g-4 g-lg-5">
    <div class="col-12 col-lg-4">
      <a class="footer-brand" href="index.html">
        <span class="brand-mark" aria-hidden="true"><i class="bi bi-diamond-fill"></i></span>
        <span class="footer-brand-name" data-site="businessName">Adaeze &amp; Sons Trading</span>
      </a>
      <p class="footer-blurb">Quality caps, fabrics and luggage, proudly Nigerian. Browse our collection and order directly on WhatsApp.</p>
      <ul class="footer-social list-unstyled d-flex gap-2 mb-0">
        <li><a href="#" aria-label="Facebook"><i class="bi bi-facebook" aria-hidden="true"></i></a></li>
        <li><a href="#" aria-label="Instagram"><i class="bi bi-instagram" aria-hidden="true"></i></a></li>
        <li><a href="#" aria-label="TikTok"><i class="bi bi-tiktok" aria-hidden="true"></i></a></li>
      </ul>
    </div>
    <div class="col-12 col-sm-6 col-lg-3 offset-lg-1">
      <h2 class="footer-heading">Quick links</h2>
      <ul class="footer-links list-unstyled mb-0">
        <li><a href="index.html">Home</a></li>
        <li><a href="index.html#shop">Shop</a></li>
        <li><a href="about.html">About</a></li>
        <li><a href="contact.html">Contact</a></li>
      </ul>
    </div>
    <div class="col-12 col-sm-6 col-lg-4">
      <h2 class="footer-heading">Contact us</h2>
      <ul class="footer-contact list-unstyled mb-0">
        <li><i class="bi bi-telephone-fill" aria-hidden="true"></i> <a id="footerPhone" href="#" data-site="phoneDisplay"></a></li>
        <li><i class="bi bi-whatsapp" aria-hidden="true"></i> <a id="footerWhatsapp" href="#" target="_blank" rel="noopener">Chat on WhatsApp</a></li>
        <li><i class="bi bi-envelope-fill" aria-hidden="true"></i> <a id="footerEmail" href="#" data-site="email"></a></li>
        <li><i class="bi bi-geo-alt-fill" aria-hidden="true"></i> <span id="footerLocation"></span></li>
      </ul>
    </div>
  </div>
  <p class="footer-copy">&copy; <span id="footerYear"></span> <span data-site="businessName">Adaeze &amp; Sons Trading</span>. All rights reserved.</p>
</div>
`;

// Inject synchronously (script runs after parsing, before first paint of the
// deferred content), so there is no flash of a missing nav/footer.
function injectLayout() {
  const header = document.getElementById('site-header');
  const footer = document.getElementById('site-footer');
  injectSkipLink();
  if (header) header.innerHTML = NAVBAR_HTML;
  if (footer) footer.innerHTML = FOOTER_HTML;
  injectWhatsappFloat();
}

// Skip link (Step 5.4): first focusable element on every page.
function injectSkipLink() {
  if (document.querySelector('.skip-link')) return;
  const a = document.createElement('a');
  a.className = 'skip-link';
  a.href = '#main-content';
  a.textContent = 'Skip to main content';
  document.body.insertBefore(a, document.body.firstChild);
}

// Floating WhatsApp button (Step 5.1): one per page; href set by initWhatsappLinks.
function injectWhatsappFloat() {
  if (document.querySelector('.whatsapp-float')) return;
  const a = document.createElement('a');
  a.className = 'whatsapp-float';
  a.setAttribute('data-whatsapp', '');
  a.href = '#';
  a.target = '_blank';
  a.rel = 'noopener';
  a.setAttribute('aria-label', 'Chat with us on WhatsApp');
  a.innerHTML = '<i class="bi bi-whatsapp" aria-hidden="true"></i>';
  document.body.appendChild(a);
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

  // Active link: by page file name (Shop is active on cart.html and when the #shop hash is present).
  const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const key = page === 'about.html' ? 'about'
    : page === 'contact.html' ? 'contact'
    : page === 'cart.html' || location.hash === '#shop' ? 'shop' : 'home';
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

// Hero: WhatsApp CTA from SITE_CONFIG + gentle rAF-throttled parallax.
function initHero() {
  const hero = document.getElementById('hero');
  if (!hero) return;

  const cta = document.getElementById('heroWhatsapp');
  if (cta && typeof SITE_CONFIG !== 'undefined') {
    const msg = `Hello ${SITE_CONFIG.businessName}, I'd like to place an order.`;
    cta.href = `https://wa.me/${SITE_CONFIG.whatsappNumber}?text=${encodeURIComponent(msg)}`;
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layers = hero.querySelectorAll('[data-parallax]');
  let ticking = false;

  function update() {
    ticking = false;
    const y = window.scrollY;
    if (y > hero.offsetHeight) return; // hero off-screen: skip work
    layers.forEach((el) => {
      el.style.transform = `translate3d(0, ${y * Number(el.dataset.parallax)}px, 0)`;
    });
  }
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
}

// Any link with [data-whatsapp] (e.g. the About CTA band) gets the order link.
function initWhatsappLinks() {
  if (typeof SITE_CONFIG === 'undefined') return;
  const msg = `Hello ${SITE_CONFIG.businessName}, I'd like to place an order.`;
  document.querySelectorAll('[data-whatsapp]').forEach((el) => {
    el.href = `https://wa.me/${SITE_CONFIG.whatsappNumber}?text=${encodeURIComponent(msg)}`;
  });
}

// Contact page (Step 4.2): cards filled from SITE_CONFIG + Formspree form.
function initContactCards() {
  const form = document.getElementById('contactForm');
  if (!form || typeof SITE_CONFIG === 'undefined') return;
  const c = SITE_CONFIG;
  const phone = document.getElementById('contactPhone');
  phone.textContent = c.phoneDisplay;
  phone.href = `tel:${c.phoneLink}`;
  document.getElementById('contactCall').href = `tel:${c.phoneLink}`;
  const email = document.getElementById('contactEmail');
  email.textContent = c.email;
  email.href = `mailto:${c.email}`;
  document.getElementById('contactEmailBtn').href = `mailto:${c.email}`;
  document.getElementById('contactAddress').textContent = c.address || `${c.city}, ${c.country}`;
  document.getElementById('contactHours').textContent = c.hours || '';
  document.getElementById('mapLocation').textContent = `${c.city}, ${c.country}`;
}

function isFormspreeConfigured() {
  const id = SITE_CONFIG.formspreeId;
  return Boolean(id) && id !== 'YOUR_FORMSPREE_ID';
}

function showFormStatus(type, html) {
  const box = document.getElementById('formStatus');
  box.className = `form-status alert alert-${type}`;
  box.innerHTML = html;
}

function setFormSending(sending) {
  const btn = document.getElementById('cfSubmit');
  btn.disabled = sending;
  btn.querySelector('.cf-label').textContent = sending ? 'Sending...' : 'Send message';
}

async function sendContactForm(form) {
  const res = await fetch(`https://formspree.io/f/${SITE_CONFIG.formspreeId}`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new FormData(form)
  });
  if (!res.ok) throw new Error(`Formspree responded ${res.status}`);
}

async function handleContactSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  form.classList.add('was-validated');
  if (!form.checkValidity()) {
    form.querySelector(':invalid').focus();
    return;
  }
  const whatsapp = `<a href="https://wa.me/${SITE_CONFIG.whatsappNumber}" target="_blank" rel="noopener">message us on WhatsApp</a>`;
  if (!isFormspreeConfigured()) {
    showFormStatus('warning', `The contact form is not set up yet. Please ${whatsapp} instead.`);
    return;
  }
  setFormSending(true);
  showFormStatus('info', 'Sending your message...');
  try {
    await sendContactForm(form);
    form.reset();
    form.classList.remove('was-validated');
    showFormStatus('success', 'Thank you! Your message has been sent. We will reply soon.');
  } catch (err) {
    showFormStatus('danger', `Sorry, something went wrong. Please try again or ${whatsapp}.`);
  } finally {
    setFormSending(false);
  }
}

function initContactForm() {
  const form = document.getElementById('contactForm');
  if (form) form.addEventListener('submit', handleContactSubmit);
}

function initPage() {
  initNavbar();
  initFooter();
  initHero();
  initWhatsappLinks();
  initContactCards();
  initContactForm();
  initReveal();
}

// Markup is injected right away; init runs once the DOM is ready.
injectLayout();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPage);
} else {
  initPage();
}
