// Lucky Wheel Predictor — seeded history.
// 166 past results dictated by the owner on 10 Dec 2026 (latest first
// when dictated, in two batches; stored here OLDEST first, the order
// the app uses). These are marked source:"seed" everywhere so they can
// always be distinguished from live-logged spins. Seeded once, only
// after the owner signs in (the app is owner-locked); re-import is
// available on the Log Spin tab.
(function (root) {
  "use strict";
  var SEED_SPINS = [
    16, 11, 14, 12, 9, 13, 21, 6, 5, 11, 13, 10, 9, 14, 14, 17,
    9, 13, 23, 12, 9, 12, 7, 19, 9, 8, 21, 6, 11, 22, 12, 13,
    9, 18, 5, 5, 5, 13, 4, 10, 15, 14, 12, 21, 19, 16, 15, 11,
    9, 16, 11, 13, 19, 19, 18, 15, 10, 17, 7, 13, 11, 13, 18, 16,
    12, 20, 17, 11, 15, 14, 15, 15, 10, 14, 5, 14, 17, 15, 8, 17,
    19, 11, 17, 18, 12, 17, 13, 21, 8, 15, 21, 9, 7, 6, 21, 17,
    15, 9, 15, 12, 14, 14, 7, 6, 16, 17, 8, 18, 12, 10, 17, 9,
    14, 10, 12, 14, 19, 10, 13, 4, 19, 18, 13, 19, 8, 12, 16, 14,
    12, 12, 16, 12, 14, 17, 2, 13, 9, 18, 11, 7, 22, 22, 20, 18,
    10, 8, 13, 11, 6, 15, 13, 15, 14, 14, 7, 2, 9, 20, 8, 23,
    16, 8, 4, 17, 9, 16
  ];
  var api = { SEED_SPINS: SEED_SPINS, SEED_LABEL: "Dictated history, 10 Dec 2026 (166 spins)" };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.WheelSeed = api;
})(typeof window !== "undefined" ? window : globalThis);
