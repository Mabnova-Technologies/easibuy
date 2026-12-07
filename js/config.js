// Single source of truth for seller details. Replace placeholders in Step 6.1.
// Other files must read from SITE_CONFIG, never repeat these values.
// When the admin dashboard is connected (apiUrl), non-empty values from the
// Sheet's Settings tab override these at runtime (see loadCatalog in js/main.js).
const SITE_CONFIG = {
  businessName: "Adaeze & Sons Trading",
  tagline: "Caps, Fabrics, Readymade & Luggage",
  logoUrl: '',                     // optional logo: https:// link or images/... path; empty = diamond icon
  whatsappNumber: "2348012345678", // international format, no + or spaces
  phoneDisplay: "+234 801 234 5678",
  phoneLink: "+2348012345678",     // used in tel: links
  email: "hello@example.com",
  city: "Lagos",
  country: "Nigeria",
  address: "Shop 12, Balogun Market, Lagos Island", // placeholder street address
  hours: "Mon to Sat, 8am to 6pm", // opening hours shown on the Contact page
  // Footer social links: https:// URL, '#' = placeholder icon, '' = icon hidden.
  // With the dashboard connected, the Settings tab decides them (empty = hidden).
  facebookUrl: '#',
  instagramUrl: '#',
  tiktokUrl: '#',
  xUrl: '',
  // Admin dashboard (see README, "Admin dashboard setup"). Public values only:
  // never put admin emails or secrets here (they live in Apps Script Script Properties).
  // apiUrl also powers the Contact page form; while it is empty that page
  // shows WhatsApp / call / email buttons instead of the form.
  apiUrl: '',         // Apps Script web app URL, ends with /exec
  googleClientId: ''  // OAuth Web Client ID, ends with .apps.googleusercontent.com
};
