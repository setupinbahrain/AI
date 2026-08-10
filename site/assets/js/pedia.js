
(function(){
  const input = document.querySelector('[data-pedia-search]');
  const items = [...document.querySelectorAll('[data-search-item]')];
  if (!input || !items.length) return;
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    items.forEach(el => {
      const hay = (el.getAttribute('data-search-item') || '').toLowerCase();
      el.style.display = !q || hay.includes(q) ? '' : 'none';
    });
  });
})();
