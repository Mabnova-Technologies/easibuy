// Single source of truth for seller details. Replace placeholders in Step 6.1.
// Other files must read from SITE_CONFIG, never repeat these values.
// When the admin dashboard is connected (apiUrl), non-empty values from the
// Sheet's Settings tab override these at runtime (see loadCatalog in js/main.js).
const SITE_CONFIG = {
  businessName: "CapstorebySK",
  tagline: "Caps, Fabrics, Readymade & Luggage",
  logoUrl: '',                     // optional logo: https:// link or images/... path; empty = diamond icon
  whatsappNumber: "2348063172758", // international format, no + or spaces
  phoneDisplay: "+234 806 317 2758",
  phoneLink: "+2348063172758",     // used in tel: links
  email: "capstorebysk@gmail.com",
  city: "Kano",
  country: "Nigeria",
  address: "Shop 12, Balogun Market, Kano", // placeholder street address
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
  apiUrl: 'https://script.google.com/macros/s/AKfycbwZFV64TJzSYN7hZSMX2MzgagZjIrWwHx1oWWQORqTIJgB71D33e8U2zxHvwPe6puaoZA/exec',         // Apps Script web app URL, ends with /exec
  googleClientId: '742076037357-qbkheunf873o88tq5q468fq40ebaualb.apps.googleusercontent.com'  // OAuth Web Client ID, ends with .apps.googleusercontent.com
};
