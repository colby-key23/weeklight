// Weeklight settings.
//
// serviceOrigin is the address of your Weeklight connection service (the
// `service` folder), which powers the Planning Center, Gmail and planner sync
// panels. Example: 'https://weeklight.example.com'. While it is empty those
// panels stay hidden and the planner works fully offline.
window.WEEKLIGHT_CONFIG = Object.freeze({
  version: '1.28.3',
  // Oldest Mac app that can run this version of the planner.
  minAppVersion: '1.2.0',
  serviceOrigin: 'https://weeklight-service.onrender.com',
});
