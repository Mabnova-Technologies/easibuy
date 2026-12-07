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

// Catalog from the admin dashboard (Step 8.2) ---------------------------------
// getCatalog (products + settings) is requested at most once per visit: the
// result is kept in sessionStorage and shared by main.js (settings) and
// products.js (products). With apiUrl empty or the API down, loadCatalog()
// resolves to null and the site uses js/config.js + data/products.json.
const CATALOG_STORAGE_KEY = 'siteCatalog_v1';
const CATALOG_TIMEOUT_MS = 6000;
const TEXT_SETTING_KEYS = ['businessName', 'tagline', 'phoneDisplay', 'address', 'city', 'hours'];
const SOCIAL_SETTING_KEYS = ['facebookUrl', 'instagramUrl', 'tiktokUrl', 'xUrl'];
const MAX_SETTING_LENGTH = 300;
let catalogPromise = null;

function getApiUrl() {
  const url = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG.apiUrl : '';
  return typeof url === 'string' ? url.trim() : '';
}

function isHttpsUrl(value) {
  return typeof value === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(value);
}

// Logo: an https:// link or a picture on this site under images/ (same rule
// as the admin Settings tab and isImageRef_ in apps-script/Code.gs).
function isLogoSrc(value) {
  if (isHttpsUrl(value)) return true;
  return typeof value === 'string' && /^images\/[a-z0-9_\-./]+$/i.test(value) &&
    !value.includes('..') && !value.includes('//');
}

function cleanSetting(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const text = String(value).trim();
  return text.length <= MAX_SETTING_LENGTH ? text : '';
}

// tel: value from a display number: digits only, keeping a leading +.
function toPhoneLink(display) {
  const digits = display.replace(/\D/g, '');
  if (digits.length < 7) return '';
  return (display.trim().startsWith('+') ? '+' : '') + digits;
}

// Copies valid Sheet settings onto SITE_CONFIG; missing or invalid values keep
// the config.js defaults. Values are only ever applied with textContent / href.
function mergeCatalogSettings(settings) {
  if (!settings || typeof settings !== 'object') return;
  const c = SITE_CONFIG;
  TEXT_SETTING_KEYS.forEach((key) => {
    const value = cleanSetting(settings[key]);
    if (value) c[key] = value;
  });
  const whatsapp = cleanSetting(settings.whatsappNumber).replace(/[\s+]/g, '');
  if (/^\d{8,15}$/.test(whatsapp)) c.whatsappNumber = whatsapp;
  const email = cleanSetting(settings.email);
  if (/^[^\s@<>"'?&]+@[^\s@<>"'?&]+\.[^\s@<>"'?&]+$/.test(email)) c.email = email;
  if (cleanSetting(settings.phoneDisplay)) {
    c.phoneLink = toPhoneLink(c.phoneDisplay) || `+${c.whatsappNumber}`;
  }
  const logo = cleanSetting(settings.logoUrl);
  if (isLogoSrc(logo)) c.logoUrl = logo;
  // Once the Sheet answers it decides the social links: empty or invalid = hidden.
  SOCIAL_SETTING_KEYS.forEach((key) => {
    const value = cleanSetting(settings[key]);
    c[key] = isHttpsUrl(value) ? value : '';
  });
}

function readCachedCatalog(apiUrl) {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CATALOG_STORAGE_KEY));
    if (cached && cached.apiUrl === apiUrl && Array.isArray(cached.products)) return cached;
  } catch (error) {
    // Storage blocked or bad JSON: fetch instead.
  }
  return null;
}

function saveCachedCatalog(catalog) {
  try {
    sessionStorage.setItem(CATALOG_STORAGE_KEY, JSON.stringify(catalog));
  } catch (error) {
    // Storage full or blocked: the site still works, it just fetches again next page.
  }
}

// GET <apiUrl>?action=getCatalog (public action, no preflight). Throws on any problem.
async function fetchCatalog(apiUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CATALOG_TIMEOUT_MS);
  try {
    const url = new URL(apiUrl, window.location.href);
    url.searchParams.set('action', 'getCatalog');
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    if (!body || body.ok !== true || !body.data) throw new Error((body && body.error) || 'Bad response');
    if (!Array.isArray(body.data.products)) throw new Error('No product list');
    const settings = body.data.settings && typeof body.data.settings === 'object' ? body.data.settings : {};
    return { apiUrl, products: body.data.products, settings };
  } finally {
    clearTimeout(timer);
  }
}

// Shared by every page. Cached settings are merged synchronously (no flash of
// the default business name on later pages); fresh ones when the API answers.
function loadCatalog() {
  if (catalogPromise) return catalogPromise;
  const apiUrl = getApiUrl();
  const cached = apiUrl ? readCachedCatalog(apiUrl) : null;
  if (!apiUrl) {
    catalogPromise = Promise.resolve(null);
  } else if (cached) {
    mergeCatalogSettings(cached.settings);
    catalogPromise = Promise.resolve(cached);
  } else {
    catalogPromise = fetchCatalog(apiUrl)
      .then((catalog) => {
        mergeCatalogSettings(catalog.settings);
        saveCachedCatalog(catalog);
        return catalog;
      })
      .catch((error) => {
        console.warn('Catalog API unavailable, using built-in data:', error.message);
        return null;
      });
  }
  return catalogPromise;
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
        <li><a href="#" data-social="facebookUrl" aria-label="Facebook"><i class="bi bi-facebook" aria-hidden="true"></i></a></li>
        <li><a href="#" data-social="instagramUrl" aria-label="Instagram"><i class="bi bi-instagram" aria-hidden="true"></i></a></li>
        <li><a href="#" data-social="tiktokUrl" aria-label="TikTok"><i class="bi bi-tiktok" aria-hidden="true"></i></a></li>
        <li><a href="#" data-social="xUrl" aria-label="X (Twitter)"><i class="bi bi-twitter-x" aria-hidden="true"></i></a></li>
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

// Floating WhatsApp button (Step 5.1): one per page; href set by renderWhatsappLinks.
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

// General "I'd like to place an order" WhatsApp link (number from SITE_CONFIG).
function buildGeneralWhatsAppLink() {
  const msg = `Hello ${SITE_CONFIG.businessName}, I'd like to place an order.`;
  return `https://wa.me/${SITE_CONFIG.whatsappNumber}?text=${encodeURIComponent(msg)}`;
}

// Fills every [data-site] element inside root with its SITE_CONFIG value.
function fillSiteText(root) {
  root.querySelectorAll('[data-site]').forEach((el) => {
    const value = SITE_CONFIG[el.dataset.site];
    if (value) el.textContent = value;
  });
}

// Optional logo (https:// or images/...) replaces the diamond icon in the navbar and footer brand.
function renderLogos() {
  const url = typeof SITE_CONFIG !== 'undefined' ? SITE_CONFIG.logoUrl : '';
  if (!isLogoSrc(url)) return;
  document.querySelectorAll('.site-brand .brand-mark, .footer-brand .brand-mark').forEach((mark) => {
    const current = mark.querySelector('.brand-logo');
    if (current && current.getAttribute('src') === url) return;
    const img = document.createElement('img');
    img.className = 'brand-logo';
    img.alt = ''; // decorative: the business name is right next to it
    img.width = 42;
    img.height = 42;
    img.decoding = 'async';
    img.addEventListener('error', () => { // broken logo: back to the diamond icon
      const icon = document.createElement('i');
      icon.className = 'bi bi-diamond-fill';
      mark.classList.remove('has-logo');
      mark.replaceChildren(icon);
    }, { once: true });
    img.src = url;
    mark.classList.add('has-logo');
    mark.replaceChildren(img);
  });
}

// Navbar values from SITE_CONFIG (safe to call again when settings change).
function renderNavbar() {
  const nav = document.querySelector('.site-nav');
  if (!nav || typeof SITE_CONFIG === 'undefined') return;
  const cta = document.getElementById('navWhatsapp');
  if (cta) cta.href = buildGeneralWhatsAppLink();
  fillSiteText(nav);
}

// Navbar behaviour: active link, scroll state, mobile menu.
function initNavbar() {
  const nav = document.querySelector('.site-nav');
  if (!nav) return;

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

// Footer social icons: https:// URL = shown (new tab), '#' = placeholder, else hidden.
function renderSocialLinks(footer) {
  footer.querySelectorAll('[data-social]').forEach((link) => {
    const url = SITE_CONFIG[link.dataset.social] || '';
    const show = url === '#' || isHttpsUrl(url);
    link.closest('li').hidden = !show;
    if (!show) return;
    link.href = url;
    if (url === '#') {
      link.removeAttribute('target');
      link.removeAttribute('rel');
    } else {
      link.target = '_blank';
      link.rel = 'noopener';
    }
  });
}

// Footer: all contact values come from SITE_CONFIG (safe to call again).
function renderFooter() {
  const footer = document.querySelector('.site-footer');
  if (!footer || typeof SITE_CONFIG === 'undefined') return;
  const c = SITE_CONFIG;

  fillSiteText(footer);
  footer.querySelector('#footerPhone').href = `tel:${c.phoneLink}`;
  footer.querySelector('#footerEmail').href = `mailto:${c.email}`;
  footer.querySelector('#footerWhatsapp').href = buildGeneralWhatsAppLink();
  footer.querySelector('#footerLocation').textContent = `${c.city}, ${c.country}`;
  footer.querySelector('#footerYear').textContent = new Date().getFullYear();
  renderSocialLinks(footer);
}

// Hero WhatsApp CTA from SITE_CONFIG (safe to call again).
function renderHeroCta() {
  const cta = document.getElementById('heroWhatsapp');
  if (cta && typeof SITE_CONFIG !== 'undefined') cta.href = buildGeneralWhatsAppLink();
}

// Hero: gentle rAF-throttled parallax.
function initHero() {
  const hero = document.getElementById('hero');
  if (!hero) return;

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

// Any link with [data-whatsapp] (e.g. the About CTA band, floating button) gets the order link.
function renderWhatsappLinks() {
  if (typeof SITE_CONFIG === 'undefined') return;
  const href = buildGeneralWhatsAppLink();
  document.querySelectorAll('[data-whatsapp]').forEach((el) => {
    el.href = href;
  });
}

// Contact page (Step 4.2): cards filled from SITE_CONFIG (safe to call again).
function renderContactCards() {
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
  // "Form not available" box (apiUrl empty); its WhatsApp button uses [data-whatsapp].
  const offlineCall = document.getElementById('offlineCall');
  const offlineEmail = document.getElementById('offlineEmail');
  if (offlineCall) offlineCall.href = `tel:${c.phoneLink}`;
  if (offlineEmail) offlineEmail.href = `mailto:${c.email}`;
}

// Contact form (Step 8.6): sent to the Apps Script API (public submitMessage)
// as a plain-text POST like the rest of the site (no Content-Type header, so no
// CORS preflight). Limits match MESSAGE_LIMITS in apps-script/Code.gs, which
// checks everything again.
const CONTACT_TIMEOUT_MS = 20000;
const CONTACT_EMAIL_PATTERN = /^[A-Za-z0-9._+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,63}$/;
const CONTACT_PHONE_PATTERN = /^\+?[0-9][0-9 ().-]*$/;
const CONTACT_MESSAGES = {
  needReply: 'Please give an email address or a phone number so we can reply.',
  badEmail: 'Please enter a valid email address.'
};

function isContactApiReady() {
  return isHttpsUrl(getApiUrl());
}

function isValidContactPhone(value) {
  const digits = value.replace(/\D/g, '').length;
  return CONTACT_PHONE_PATTERN.test(value) && digits >= 7 && digits <= 15;
}

// Rules the browser cannot express on its own: a name that is not just spaces,
// and an email and/or phone (each optional, at least one needed).
function updateContactValidity() {
  const name = document.getElementById('cfName');
  const email = document.getElementById('cfEmail');
  const phone = document.getElementById('cfPhone');
  const emailText = email.value.trim();
  const phoneText = phone.value.trim();

  name.setCustomValidity(name.value.trim() === '' && name.value !== '' ? 'Please tell us your name.' : '');
  let emailProblem = '';
  if (emailText && !CONTACT_EMAIL_PATTERN.test(emailText)) emailProblem = CONTACT_MESSAGES.badEmail;
  else if (!emailText && !phoneText) emailProblem = CONTACT_MESSAGES.needReply;
  email.setCustomValidity(emailProblem);
  if (emailProblem) document.getElementById('cfEmailError').textContent = emailProblem;
  phone.setCustomValidity(phoneText && !isValidContactPhone(phoneText) ? 'Please enter a valid phone number.' : '');
}

function clearContactValidity() {
  ['cfName', 'cfEmail', 'cfPhone'].forEach((id) => document.getElementById(id).setCustomValidity(''));
}

// apiUrl empty: show WhatsApp / call / email buttons instead of a form that cannot send.
function showContactOffline(form) {
  const offline = document.getElementById('contactFormOffline');
  if (!offline) return;
  form.hidden = true;
  offline.hidden = false;
}

// parts: strings and/or DOM nodes (no innerHTML, the number may come from the Sheet).
function showFormStatus(type, ...parts) {
  const box = document.getElementById('formStatus');
  box.className = `form-status alert alert-${type}`;
  box.replaceChildren(...parts);
}

function createWhatsappTextLink() {
  const a = document.createElement('a');
  a.href = `https://wa.me/${SITE_CONFIG.whatsappNumber}`;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'message us on WhatsApp';
  return a;
}

function setFormSending(sending) {
  const btn = document.getElementById('cfSubmit');
  btn.disabled = sending;
  btn.querySelector('.cf-label').textContent = sending ? 'Sending...' : 'Send message';
}

// Resolves on { ok: true }. Otherwise throws an Error with .code (server code,
// or NETWORK / TIMEOUT) and .serverMessage (the server's text, shown as text only).
async function sendContactForm() {
  const value = (id) => document.getElementById(id).value;
  const payload = {
    action: 'submitMessage',
    name: value('cfName').trim(),
    email: value('cfEmail').trim(),
    phone: value('cfPhone').trim(),
    message: value('cfMessage').trim(),
    website: value('cfWebsite'),                  // spam trap, normally empty
    elapsedMs: Math.round(performance.now())      // time since the page opened
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONTACT_TIMEOUT_MS);
  let body = null;
  try {
    const res = await fetch(getApiUrl(), { method: 'POST', body: JSON.stringify(payload), signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = await res.json();
  } catch (error) {
    const failure = new Error('Message not sent');
    failure.code = error && error.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK';
    throw failure;
  } finally {
    clearTimeout(timer);
  }
  if (!body || body.ok !== true) {
    const failure = new Error('Message not sent');
    failure.code = body && typeof body.code === 'string' ? body.code : 'SERVER_ERROR';
    failure.serverMessage = body && typeof body.error === 'string' ? body.error.trim().slice(0, 200) : '';
    throw failure;
  }
}

function showContactError(error) {
  if (error.code === 'BAD_REQUEST' && error.serverMessage) {
    showFormStatus('danger', `Your message was not sent. ${error.serverMessage}`);
  } else if (error.code === 'BUSY') {
    showFormStatus('warning', `${error.serverMessage || 'We are very busy right now. Please try again in a minute.'} Or `,
      createWhatsappTextLink(), '.');
  } else {
    showFormStatus('danger', 'Sorry, something went wrong. Please try again or ', createWhatsappTextLink(), '.');
  }
}

async function handleContactSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (document.getElementById('cfSubmit').disabled) return; // already sending
  updateContactValidity();
  form.classList.add('was-validated');
  if (!form.checkValidity()) {
    form.querySelector(':invalid').focus();
    return;
  }
  setFormSending(true);
  showFormStatus('info', 'Sending your message...');
  try {
    await sendContactForm();
    form.reset();
    clearContactValidity();
    form.classList.remove('was-validated');
    showFormStatus('success', 'Thank you! Your message has been sent. We will reply soon.');
  } catch (error) {
    showContactError(error);
  } finally {
    setFormSending(false);
  }
}

function initContactForm() {
  const form = document.getElementById('contactForm');
  if (!form) return;
  if (!isContactApiReady()) {
    showContactOffline(form);
    return;
  }
  form.addEventListener('submit', handleContactSubmit);
  // Re-check the "email or phone" rule as the visitor types.
  ['cfName', 'cfEmail', 'cfPhone'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateContactValidity);
  });
}

// Everything that shows a SITE_CONFIG value. Runs on load and again when
// fresh settings arrive from the admin dashboard.
function renderSiteConfig() {
  renderNavbar();
  renderFooter();
  renderLogos();
  renderHeroCta();
  renderWhatsappLinks();
  renderContactCards();
}

function initPage() {
  renderSiteConfig();
  initNavbar();
  initHero();
  initContactForm();
  initReveal();
  // First visit: the API answers later, then re-render with the Sheet's settings.
  catalogReady.then((catalog) => {
    if (catalog) renderSiteConfig();
  });
}

// Start the catalog request now (cached settings are merged synchronously, so
// the first render below already uses them). Markup is injected right away;
// init runs once the DOM is ready.
const catalogReady = loadCatalog();
injectLayout();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPage);
} else {
  initPage();
}
