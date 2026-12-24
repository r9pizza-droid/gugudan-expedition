// Keep the native select as the source of truth for existing change handlers.
export function enhanceSelect(select) {
  const wrapper = document.createElement('div');
  wrapper.className = 'select-popover';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'select-popover-trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-labelledby', `${select.getAttribute('aria-labelledby')} ${select.id}-choice-value`);
  if (select.hasAttribute('aria-describedby')) trigger.setAttribute('aria-describedby', select.getAttribute('aria-describedby'));
  const value = document.createElement('span');
  value.id = `${select.id}-choice-value`;
  const arrow = document.createElement('span');
  arrow.className = 'menu-chevron';
  arrow.setAttribute('aria-hidden', 'true');
  trigger.append(value, arrow);
  const list = document.createElement('div');
  list.id = `${select.id}-choice-list`;
  list.className = 'select-popover-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-labelledby', select.getAttribute('aria-labelledby'));
  list.hidden = true;
  trigger.setAttribute('aria-controls', list.id);
  wrapper.append(trigger, list);
  select.after(wrapper);
  select.hidden = true;
  let active = -1;

  function close() {
    list.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
  }
  function position() {
    if (list.hidden) return;
    const rect = trigger.getBoundingClientRect();
    if (!trigger.getClientRects().length) { close(); return; }
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
    const width = viewport?.width || window.innerWidth, height = viewport?.height || window.innerHeight;
    const isStudent = select?.id === 'student' || Boolean(select?.closest?.('[class*="student" i], [id*="student" i]'));
    const maxOptionLen = Math.max(0, ...Array.from(select?.options || [], o => (o.textContent || '').trim().length));
    const desiredWidth = isStudent
      ? Math.max(rect.width, Math.min(180, maxOptionLen * 18 + 36))
      : Math.max(rect.width, Math.min(220, maxOptionLen * 14 + 40));
    const panelWidth = Math.min(width - 32, Math.max(rect.width, Math.min(desiredWidth, Math.max(rect.width, 120))));
    const x = Math.max(left + 16, Math.min(rect.left, left + width - panelWidth - 16));
    const below = top + height - rect.bottom - 24, above = rect.top - top - 24;
    const openAbove = below < Math.min(list.scrollHeight, 240) && above > below;
    const available = Math.max(48, openAbove ? above : below);
    list.style.width = `${panelWidth}px`;
    list.style.left = `${x}px`;
    list.style.maxHeight = `${Math.min(320, available)}px`;
    list.style.top = `${openAbove ? Math.max(top + 16, rect.top - 8 - list.offsetHeight) : rect.bottom + 8}px`;
  }
  function highlight(index, scroll = true) {
    const options = [...list.children];
    if (!options.length) return;
    active = Math.max(0, Math.min(index, options.length - 1));
    for (const [i, option] of options.entries()) option.classList.toggle('is-active', i === active);
    trigger.setAttribute('aria-activedescendant', options[active].id);
    if (scroll) options[active].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function choose(index) {
    const option = select.options[index];
    if (!option || option.disabled || select.disabled) return;
    const changed = select.selectedIndex !== index;
    select.selectedIndex = index;
    close();
    sync();
    if (changed) {
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    trigger.focus({ preventScroll: true });
  }
  function sync() {
    const selected = select.selectedOptions[0];
    value.textContent = selected?.label || '';
    trigger.disabled = select.disabled || !select.options.length;
    if (trigger.disabled) close();
    if (list.hidden) return;
    list.replaceChildren(...Array.from(select.options, (option, index) => {
      const item = document.createElement('div');
      item.id = `${list.id}-${index}`;
      item.className = 'select-popover-option';
      item.setAttribute('role', 'option');
      // Keep option focus inside the wrapper, including a modal dialog's focus trap.
      item.tabIndex = -1;
      item.addEventListener('mousedown', event => event.preventDefault());
      item.setAttribute('aria-selected', String(option.selected));
      if (option.disabled) item.setAttribute('aria-disabled', 'true');
      item.textContent = option.textContent;
      item.addEventListener('click', () => choose(index));
      return item;
    }));
    highlight(select.selectedIndex, false);
    position();
  }
  function open() {
    if (trigger.disabled) return;
    list.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    sync();
    highlight(select.selectedIndex);
  }
  trigger.addEventListener('click', () => list.hidden ? open() : close());
  trigger.addEventListener('keydown', event => {
    if (event.key === 'Tab') { close(); return; }
    if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    if (list.hidden) { open(); return; }
    if (event.key === 'Enter' || event.key === ' ') { choose(active); return; }
    highlight(event.key === 'Home' ? 0 : event.key === 'End' ? select.options.length - 1 : active + (event.key === 'ArrowDown' ? 1 : -1));
  });
  document.addEventListener('pointerdown', event => { if (!wrapper.contains(event.target)) close(); });
  document.addEventListener('focusin', event => { if (!wrapper.contains(event.target)) close(); });
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, true);
  window.visualViewport?.addEventListener('resize', position);
  window.visualViewport?.addEventListener('scroll', position);
  const dialog = select.closest('dialog');
  dialog?.addEventListener('close', close);
  dialog?.addEventListener('cancel', close);
  dialog?.addEventListener('toggle', () => { if (!dialog.open) close(); });
  select.addEventListener('change', sync);
  select.addEventListener('input', sync);
  new MutationObserver(sync).observe(select, { attributes: true, childList: true, subtree: true, characterData: true });
  sync();
}
