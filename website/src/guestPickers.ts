import './guestPickers.css';

export function setupPickers(form: HTMLFormElement, arrival: HTMLInputElement, departure: HTMLInputElement, today: number) {
  if (!('showPopover' in HTMLElement.prototype)) return;
  const en = document.documentElement.lang === 'en';
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(en ? 'en-US' : 'es-MX', { ...options, timeZone: 'UTC' }).format;
  const short = format({day:'numeric', month:'short', year:'numeric'});
  const monthTitle = format({month:'long', year:'numeric'});
  const weekday = format({weekday:'short'});
  const day = 86400000;
  const flexibility = document.createElement('input');
  flexibility.type = 'hidden';
  flexibility.name = 'flexibility';
  flexibility.value = '0';
  const panel = document.createElement('div');
  panel.popover = 'auto';
  panel.className = 'stay-picker';
  panel.setAttribute('role','dialog');
  panel.id = 'stay-picker';
  document.body.append(panel);

  type Field = HTMLSelectElement | HTMLInputElement;
  const triggers = new Map<Field, HTMLButtonElement>();
  let active: Field;
  function position() {
    if (!panel.matches(':popover-open')) return;
    const rect = active.parentElement!.getBoundingClientRect();
    const below = innerHeight - rect.bottom - 16;
    const above = rect.top - 16;
    const upwards = below < panel.scrollHeight && above > below;
    panel.style.maxHeight = Math.max(120, upwards ? above : below) + 'px';
    panel.style.top = (upwards ? rect.top - 8 - panel.offsetHeight : rect.bottom + 8) + 'px';
    panel.style.left = Math.max(8, Math.min(rect.left, document.documentElement.clientWidth - panel.offsetWidth - 8)) + 'px';
  }
  window.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);
  new ResizeObserver(position).observe(form);

  function refresh() {
    for (const [field, button] of triggers) {
      const text = field instanceof HTMLSelectElement ? field.selectedOptions[0].text :
        field.value ? short(field.valueAsNumber) : (en ? 'Add date' : 'Elegir fecha');
      button.textContent = text;
      if(field===arrival && Number(flexibility.value)>0) {
        button.dataset.flex = '±'+flexibility.value;
      } else delete button.dataset.flex;
      button.setAttribute('aria-label', button.dataset.title + ', ' + text);
    }
  }
  function action(parent: HTMLElement, text: string, handler: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = handler;
    parent.append(button);
    return button;
  }
  function choose(value: string) {
    const field = active;
    panel.hidePopover();
    field.value = value;
    if (field === arrival && departure.valueAsNumber <= arrival.valueAsNumber) departure.value = '';
    if (!value && field instanceof HTMLInputElement) {
      arrival.value = departure.value = '';
      flexibility.value = '0';
    }
    field.dispatchEvent(new Event('input', {bubbles:true}));
    field.dispatchEvent(new Event('change', {bubbles:true}));
    refresh();
    triggers.get(field)!.focus({preventScroll:true});
    if (field === arrival && value && !departure.value) open(departure);
  }
  function calendar(field: HTMLInputElement, time: number) {
    panel.replaceChildren();
    const date = new Date(time);
    const start = Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1);
    const next = Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1);
    const minimum = Date.parse(field.min);
    const header = document.createElement('div');
    header.className = 'month';
    panel.append(header);
    const prev = action(header,'‹',()=>calendar(field,start-day));
    prev.disabled = start <= minimum;
    prev.ariaLabel = en ? 'Previous month' : 'Mes anterior';
    const title = document.createElement('strong');
    title.textContent = monthTitle(start);
    header.append(title);
    action(header,'›',()=>calendar(field,next)).ariaLabel = en ? 'Next month' : 'Mes siguiente';
    const days = document.createElement('div');
    days.className = 'days';
    panel.append(days);
    for(let i=0;i<7;i++){
      const label = document.createElement('span');
      label.textContent = weekday(Date.UTC(2024,0,1+i)).replace('.','');
      days.append(label);
    }
    for(let ts=start;ts<next;ts+=day){
      const button = action(days,String(new Date(ts).getUTCDate()),()=>choose(new Date(ts).toISOString().slice(0,10)));
      if(ts===start) button.style.gridColumnStart = String((new Date(ts).getUTCDay()+6)%7+1);
      button.disabled = ts < minimum;
      button.ariaLabel = short(ts);
      if(ts===today) button.setAttribute('aria-current','date');
      if(ts===arrival.valueAsNumber || ts===departure.valueAsNumber) button.className='chosen';
      if(ts>arrival.valueAsNumber && ts<departure.valueAsNumber) button.className='between';
    }
    const options = document.createElement('div');
    options.className = 'flex-days';
    options.setAttribute('role','group');
    const caption = en ? 'Date flexibility' : 'Flexibilidad de fechas';
    options.ariaLabel = caption;
    const heading = document.createElement('span');
    heading.textContent = caption;
    options.append(heading);
    for (let offset=0; offset<=3; offset++) {
      const unit = en ? (offset===1?'day':'days') : (offset===1?'día':'días');
      const label = offset ? '±'+offset+' '+unit : (en?'Exact':'Exactas');
      const choice = action(options,label,()=>{
        flexibility.value = String(offset);
        for(const item of options.querySelectorAll('button')) item.ariaPressed = String(item===choice);
        refresh();
      });
      choice.ariaPressed = String(Number(flexibility.value)===offset);
    }
    panel.append(options);
    const clear = action(panel,en?'Clear dates':'Borrar fechas',()=>choose(''));
    clear.className='clear';
    position();
    const focus = days.querySelector<HTMLButtonElement>('.chosen:enabled') ?? days.querySelector<HTMLButtonElement>('button:enabled');
    focus?.focus({preventScroll:true});
  }
  function open(field: Field) {
    active = field;
    const trigger = triggers.get(field)!;
    panel.replaceChildren();
    panel.ariaLabel = trigger.dataset.title!;
    panel.classList.toggle('calendar',field instanceof HTMLInputElement);
    panel.showPopover();
    trigger.setAttribute('aria-expanded','true');
    if(field instanceof HTMLSelectElement){
      for(const option of field.options){
        const item = action(panel,option.text,()=>choose(option.value));
        if(option.selected) {
          item.className='chosen';
          item.setAttribute('aria-current','true');
        }
      }
      position();
      panel.querySelector<HTMLButtonElement>('.chosen')!.focus({preventScroll:true});
    } else {
      calendar(field,field.valueAsNumber || Date.parse(field.min));
    }
  }
  panel.addEventListener('beforetoggle',event=>{
    if((event as ToggleEvent).newState==='closed') triggers.get(active)?.setAttribute('aria-expanded','false');
  });
  panel.onkeydown = event=>{
    const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:enabled'));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    const step = (event.target as HTMLElement).closest('.days') ? 7 : 1;
    const moves:Record<string,number> = {ArrowUp:-step,ArrowDown:step,ArrowLeft:-1,ArrowRight:1};
    if(event.key in moves){
      event.preventDefault();
      buttons[index+moves[event.key]]?.focus();
    }
    if(event.key==='Escape'){
      panel.hidePopover();
      triggers.get(active)!.focus();
    }
  };
  for(const field of form.querySelectorAll<Field>('select,input')){
    const button = document.createElement('button');
    button.type='button';
    button.className='stay-trigger';
    button.dataset.title=field.getAttribute('aria-label') || field.parentElement!.textContent!.trim();
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-controls',panel.id);
    button.setAttribute('aria-expanded','false');
    button.popoverTargetElement=panel;
    button.onclick=event=>{
      event.preventDefault();
      if(active===field && panel.matches(':popover-open')) panel.hidePopover();
      else {
        if(panel.matches(':popover-open')) panel.hidePopover();
        open(field);
      }
    };
    field.before(button);
    field.hidden=true;
    triggers.set(field,button);
    field.oninvalid=event=>{
      event.preventDefault();
      open(field);
    };
  }
  form.append(flexibility);
  refresh();
}
