(() => {
  const panel = document.getElementById('sidebar');
  const menu = panel.querySelector('nav');
  const toggle = document.getElementById('openMenu');
  const closeButton = document.getElementById('closeMenu');
  const shade = document.getElementById('menuShade');
  const mobile = matchMedia('(max-width: 900px)');
  const main = document.querySelector('.main');

  function drawer(open) {
    const visible = mobile.matches && open;
    panel.classList.toggle('expanded', visible);
    toggle.setAttribute('aria-expanded', String(visible));
    shade.hidden = !visible;
    main.inert = visible;
    panel.inert = mobile.matches && !visible;
    document.body.classList.toggle('drawer-open', visible);
    if (visible) closeButton.focus();
    else if (mobile.matches && panel.contains(document.activeElement)) toggle.focus();
  }

  window.syncMenu = page => {
    const selected = menu.querySelector('[data-page="' + (page === 'teamProfile' ? 'teams' : page) + '"]');
    menu.querySelectorAll('[data-page]').forEach(button => {
      button.classList.toggle('active', button === selected);
      if (button === selected) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    const category = selected?.closest('details');
    menu.querySelectorAll('details').forEach(group => {
      group.open = mobile.matches && group === category;
    });
    document.getElementById('category').textContent = category?.querySelector('summary').textContent || '';
    if (!shade.hidden) drawer(false);
  };
  toggle.onclick = () => drawer(true);
  shade.onclick = closeButton.onclick = () => drawer(false);
  document.getElementById('changePasswordBtn').addEventListener('click', () => drawer(false));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!shade.hidden) drawer(false);
    else if (!mobile.matches) {
      const open = menu.querySelector('details[open]');
      if (open) {
        open.open = false;
        open.querySelector('summary').focus();
      }
    }
  });
  document.addEventListener('click', event => {
    if (!mobile.matches && !menu.contains(event.target)) {
      const open = menu.querySelector('details[open]');
      if (open) open.open = false;
    }
  });
  mobile.addEventListener('change', () => drawer(false));
  drawer(false);
})();
