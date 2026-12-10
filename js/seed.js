// Lucky Wheel Predictor — seeded history.
// 96 past results dictated by the owner on 10 Dec 2026 (latest first
// when dictated; stored here OLDEST first, the order the app uses).
// These are marked source:"seed" everywhere so they can always be
// distinguished from live-logged spins. Seeded once on first run;
// re-import is available on the Log Spin tab.
(function (root) {
  "use strict";
  var SEED_SPINS = [
    15, 15, 10, 14, 5, 14, 17, 15, 8, 17, 19, 11, 17, 18, 12, 17,
    13, 21, 8, 15, 21, 9, 7, 6, 21, 17, 15, 9, 15, 12, 14, 14,
    7, 6, 16, 17, 8, 18, 12, 10, 17, 9, 14, 10, 12, 14, 19, 10,
    13, 4, 19, 18, 13, 19, 8, 12, 16, 14, 12, 12, 16, 12, 14, 17,
    2, 13, 9, 18, 11, 7, 22, 22, 20, 18, 10, 8, 13, 11, 6, 15,
    13, 15, 14, 14, 7, 2, 9, 20, 8, 23, 16, 8, 4, 17, 9, 16
  ];
  var api = { SEED_SPINS: SEED_SPINS, SEED_LABEL: "Dictated history, 10 Dec 2026 (96 spins)" };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.WheelSeed = api;
})(typeof window !== "undefined" ? window : globalThis);
