(function () {
  'use strict';
  var menu = document.querySelector('.mobile-menu');
  if (!menu) return;
  var summary = menu.querySelector('summary');
  var otherMenus = document.querySelectorAll('.language-picker, .download-picker');
  menu.addEventListener('toggle', function () {
    if (menu.open) otherMenus.forEach(function (picker) { picker.open = false; });
  });
  otherMenus.forEach(function (picker) {
    picker.addEventListener('toggle', function () { if (picker.open) menu.open = false; });
  });
  menu.querySelectorAll('a').forEach(function (a) {
    a.addEventListener('click', function () { menu.open = false; });
  });
  document.addEventListener('click', function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menu.open) { e.preventDefault(); menu.open = false; summary.focus(); }
  });
  var media = matchMedia('(max-width: 900px)');
  media.addEventListener('change', function () { if (!media.matches) menu.open = false; });
})();
