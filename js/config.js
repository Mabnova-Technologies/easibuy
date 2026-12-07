// Single source of truth for seller details. Replace placeholders in Step 6.1.
// Other files must read from SITE_CONFIG, never repeat these values.
const SITE_CONFIG = {
  businessName: "Adaeze & Sons Trading",
  tagline: "Caps, Fabrics, Readymade & Luggage",
  whatsappNumber: "2348012345678", // international format, no + or spaces
  phoneDisplay: "+234 801 234 5678",
  phoneLink: "+2348012345678",     // used in tel: links
  email: "hello@example.com",
  city: "Lagos",
  country: "Nigeria",
  address: "Shop 12, Balogun Market, Lagos Island", // placeholder street address
  hours: "Mon to Sat, 8am to 6pm", // opening hours shown on the Contact page
  formspreeId: "YOUR_FORMSPREE_ID", // placeholder: form action = https://formspree.io/f/<id>
  // Optional: link to a Google Sheet "published to the web" as CSV (see README).
  // Leave empty ('') to use data/products.json only. If the sheet fails, the JSON is used.
  productsSheetUrl: '',
  // Admin dashboard (see README, "Admin dashboard setup"). Public values only:
  // never put admin emails or secrets here (they live in Apps Script Script Properties).
  apiUrl: '',         // Apps Script web app URL, ends with /exec
  googleClientId: ''  // OAuth Web Client ID, ends with .apps.googleusercontent.com
};
