export function setupPreview(results: HTMLElement, cards: HTMLElement[]) {
  const panel = results.querySelector<HTMLElement>('.preview')!;
  const host = panel.parentElement!;
  const grid = results.querySelector<HTMLElement>('.grid')!;
  const layer = host.querySelector<HTMLElement>('.map-layer')!;
  const sheet = results.querySelector<HTMLDialogElement>('.sheet')!;
  const dismiss = panel.querySelector<HTMLButtonElement>('.dismiss')!;
  const choices = panel.querySelectorAll<HTMLElement>('.choice');
  const mobile = matchMedia('(max-width:1000px)');
  let trigger: HTMLElement | undefined;

  // The listing card owns persistence and emits the event that updates filtered results.
  cards.forEach(card=>{
    const save = card.querySelector<HTMLButtonElement>('.save')!;
    const heart = choices[Number(card.dataset.index)].querySelector<HTMLButtonElement>('.preview-heart')!;
    const sync = () => { heart.ariaPressed = save.ariaPressed; };
    heart.onclick = () => save.click();
    card.addEventListener('favorite-change',sync);
    customElements.whenDefined('guest-gallery').then(sync);
  });

  const locations = new WeakSet<HTMLElement>();
  function showPhotos(choice:HTMLElement) {
    const button = choice.querySelector<HTMLButtonElement>('.location-toggle')!;
    button.ariaPressed = 'false';
    button.ariaLabel = button.dataset.label!;
    choice.querySelector<HTMLElement>('.location-map')!.hidden = true;
  }
  choices.forEach(choice=>{
    const button = choice.querySelector<HTMLButtonElement>('.location-toggle')!;
    const canvas = choice.querySelector<HTMLElement>('.location-map')!;
    button.dataset.label = button.ariaLabel!;
    const toggle = choice.querySelector<HTMLButtonElement>('.view-toggle')!;
    toggle.onclick = button.onclick = async () => {
      if (!canvas.hidden) return showPhotos(choice);
      const {setupLocation} = await import('./stayMap');
      if (panel.hidden || choice.hidden) return;
      canvas.hidden = false;
      button.ariaPressed = 'true';
      button.ariaLabel = button.dataset.back!;
      if (!locations.has(canvas)) {
        setupLocation(canvas, document.documentElement.lang.startsWith('en'));
        locations.add(canvas);
      }
      choice.querySelector('.scroll')!.scrollTop = 0;
    };
  });

  // Advance past the header only when the list is still below the sticky bar.
  function alignResults(behavior:ScrollBehavior) {
    const offset = document.querySelector<HTMLElement>('#search')!.offsetHeight + 16;
    const distance = grid.getBoundingClientRect().top - offset;
    if (distance > 1) window.scrollBy({top:distance,behavior});
  }

  function close(restore = true) {
    if (panel.hidden) return;
    panel.hidden = true;
    layer.inert = false;
    if (sheet.open) {
      sheet.close();
      host.append(panel);
    }
    cards.forEach(card => card.classList.remove('selected-home'));
    if (restore) {
      trigger?.focus({preventScroll:true});
      if (!mobile.matches) requestAnimationFrame(() => alignResults('instant'));
    }
  }

  function open(card:HTMLElement, source?:HTMLElement) {
    trigger = source ?? card.querySelector<HTMLButtonElement>('.expand')!;
    const choice = choices[Number(card.dataset.index)];
    showPhotos(choice);
    choices.forEach(item => item.hidden = item !== choice);
    cards.forEach(item => item.classList.toggle('selected-home', item === card));
    choice.querySelector('.range')!.textContent = card.querySelector('.stay-dates')!.textContent;
    choice.querySelector('a')!.search = location.search;
    panel.hidden = false;
    if (mobile.matches) {
      sheet.append(panel);
      sheet.showModal();
    } else {
      layer.inert = true;
      alignResults(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
    }
    choice.querySelector('.scroll')!.scrollTop = 0;
    dismiss.focus({preventScroll:true});
  }

  cards.forEach(card => card.addEventListener('click', event => {
    const target = event.target as Element;
    if (!target.closest('button:not(.expand),dialog,property-share')) open(card);
  }));
  mobile.addEventListener('change', () => close(false));
  dismiss.onclick = () => close();
  sheet.oncancel = event => { event.preventDefault(); close(); };
  sheet.onclick = event => { if (event.target === sheet) close(); };
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close();
  });
  const grip = panel.querySelector<HTMLElement>('.grip')!;
  let start = 0;
  grip.onpointerdown = event => {
    grip.setPointerCapture(event.pointerId);
    start = event.clientY;
  };
  grip.onpointerup = event => {
    if (event.clientY - start > 40) close();
  };
  return {open,close};
}
