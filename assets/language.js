(function () {
  'use strict';
  var language = document.querySelector('.language-picker');
  if (!language) return;
  var summary = language.querySelector('summary');
  // Retain the same section when switching languages. Native links still work without JS.
  language.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function (event) {
      if (link.getAttribute('aria-current') === 'page') {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); language.open = false; summary.focus(); }
        return;
      }
      if (location.hash && document.getElementById(location.hash.slice(1))) {
        link.hash = location.hash;
      }
    });
  });
  var pickers = document.querySelectorAll('.download-picker');
  language.addEventListener('toggle', function () {
    if (language.open) pickers.forEach(function (picker) { picker.open = false; });
  });
  pickers.forEach(function (picker) {
    picker.addEventListener('toggle', function () { if (picker.open) language.open = false; });
  });
  document.addEventListener('click', function (event) {
    if (language.open && !language.contains(event.target)) language.open = false;
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && language.open) { language.open = false; summary.focus(); event.preventDefault(); }
  });
})();
