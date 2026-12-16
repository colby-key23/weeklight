// Weeklight Present settings.
//
// serviceOrigin is your Weeklight connection service (the `service` folder), which
// loads plans from Planning Center. The Mac app needs it; in a browser opened from
// https://YOUR-SERVICE/present/ it may be left empty.
window.WEEKLIGHT_PRESENT_CONFIG = Object.freeze({
  version: '1.0.0',
  serviceOrigin: 'https://weeklight-service.onrender.com',
});
