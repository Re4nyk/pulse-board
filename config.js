// Site settings. Kept separate from app.js so access control can be added later
// without touching the dashboard code.
window.PULSE_CONFIG = {
  // Where the data files live (relative to the page).
  dataBase: 'data/',
  // Access gate. null = open. Later options without rewriting the app:
  //  - put the site behind Cloudflare Access (nothing changes here), or
  //  - set { type: 'password', hash: '<sha-256 hex>' } for a simple client-side gate
  //    (keeps casual visitors out; the data files themselves stay public).
  auth: null,
};
