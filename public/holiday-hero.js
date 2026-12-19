/*
 * Holiday hero, chosen before first paint. Loaded as a plain blocking script
 * right after img.home-hero-mascot so the Santa-hat sea lion is set before the
 * browser draws the hero (no flash of the neutral one). Same season and plate
 * as src/holiday.mjs (isHolidaySeason, HOLIDAY_MASCOT); test/holiday.test.mjs
 * keeps them in step. If this script fails, src/holiday.mjs swaps after load.
 */
(function () {
  var img = document.querySelector('img.home-hero-mascot');
  if (!img || img.getAttribute('data-holiday')) return;
  var now = new Date();
  var month = now.getMonth();
  if (!(month === 11 || (month === 0 && now.getDate() <= 6))) return;
  img.width = 769;
  img.height = 756;
  img.src = '/images/brand/sea-lion-hero-christmas.webp';
  img.setAttribute('data-holiday', 'on');
})();
