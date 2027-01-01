import './guestPickers.css';

export const flexOptions = [0,1,2,3,7,30];

export function setupPickers(form: HTMLFormElement, arrival: HTMLInputElement, departure: HTMLInputElement, today: number, initialFlex = '0') {
  if (!('showPopover' in HTMLElement.prototype)) return;
  const en = document.documentElement.lang === 'en';
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(en ? 'en-US' : 'es-MX', { ...options, timeZone: 'UTC' }).format;
  const short = format({day:'numeric', month:'short', year:'numeric'});
  const compactDate = format({day:'numeric',month:'short'});
  const monthTitle = format({month:'long', year:'numeric'});
  const weekday = format({weekday:'short'});
  const day = 86400000;
  const flexibility = document.createElement('input');
  flexibility.type = 'hidden';
  flexibility.name = 'flexibility';
  flexibility.value = initialFlex;
  const panel = document.createElement('div');
  panel.popover = 'auto';
  panel.className = 'stay-picker';
  panel.setAttribute('role','dialog');
  panel.id = 'stay-picker';
  document.body.append(panel);

  type Field = HTMLSelectElement | HTMLInputElement;
  const triggers = new Map<Field, HTMLButtonElement>();
  let active: Field;
  let updateCount = () => {};
  const triggerFor = (field:Field) => triggers.get(field === departure ? arrival : field)!;
  function position() {
    if (!panel.matches(':popover-open')) return;
    const rect = triggerFor(active).getBoundingClientRect();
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
    const dateText = (input:HTMLInputElement, placeholder:string) => input.value ? compactDate(input.valueAsNumber) : placeholder;
    for (const [field, button] of triggers) {
      const text = field instanceof HTMLSelectElement ? field.selectedOptions[0].text :
        dateText(arrival,en?'Check-in':'Llegada')+' → '+dateText(departure,en?'Check-out':'Salida');
      button.textContent = field.name==='beds'
        ? [text && field.value ? text : '', button.dataset.title].filter(Boolean).join(' ')
        : text;
      if(field===arrival && Number(flexibility.value)>0) {
        button.dataset.flex = '±'+flexibility.value;
      } else delete button.dataset.flex;
      const description = field===arrival && arrival.value
        ? short(arrival.valueAsNumber) + (departure.value ? ' → '+short(departure.valueAsNumber) : '')
        : text;
      button.setAttribute('aria-label', button.dataset.title + ', ' + description);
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
    if (!value && field instanceof HTMLInputElement) {
      arrival.value = departure.value = '';
      flexibility.value = '0';
    }
    field.dispatchEvent(new Event('input', {bubbles:true}));
    field.dispatchEvent(new Event('change', {bubbles:true}));
    refresh();
    triggerFor(field).focus({preventScroll:true});
  }
  const compact = matchMedia('(max-width:650px)');
  compact.addEventListener('change',()=>{if(panel.matches(':popover-open')) panel.hidePopover()});
  function calendar(field: HTMLInputElement, time: number) {
    panel.replaceChildren();
    const date = new Date(time);
    const month = (i:number)=>Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+i,1);
    const first = month(0);
    const second = month(1);
    const months = compact.matches ? 1 : 2;
    const prompt = document.createElement('div');
    prompt.className = 'date-prompt';
    prompt.textContent = field === departure ? (en?'Select check-out':'Elige la salida') : (en?'Select check-in':'Elige la llegada');
    panel.append(prompt);
    const options = document.createElement('div');
    options.className = 'flex-days';
    options.setAttribute('role','group');
    const caption = en ? 'Date flexibility' : 'Flexibilidad de fechas';
    options.ariaLabel = caption;
    for (const offset of flexOptions) {
      const unit = en ? (offset===1?'day':'days') : (offset===1?'día':'días');
      const label = offset ? '±'+offset+' '+unit : (en?'Exact':'Exactas');
      const choice = action(options,label,()=>{
        flexibility.value = String(offset);
        flexibility.dispatchEvent(new Event('change',{bubbles:true}));
        for(const item of options.querySelectorAll('button')) item.ariaPressed = String(item===choice);
        refresh();
      });
      choice.ariaPressed = String(Number(flexibility.value)===offset);
    }
    panel.append(options);
    for(let index=0;index<months;index++){
      const start = month(index), next = month(index+1);
      const container = document.createElement('div');
      panel.append(container);
      const header = document.createElement('div');
      header.className = 'month';
      container.append(header);
      const prev = action(header,'‹',()=>calendar(field,start-day));
      prev.disabled = start <= today;
      prev.style.visibility = index ? 'hidden' : 'visible';
      prev.ariaLabel = en ? 'Previous month' : 'Mes anterior';
      const title = document.createElement('strong');
      title.textContent = monthTitle(start);
      header.append(title);
      const forward = action(header,'›',()=>calendar(field,second));
      forward.ariaLabel = en ? 'Next month' : 'Mes siguiente';
      if(index !== months-1) forward.style.visibility='hidden';
      const days = document.createElement('div');
      days.className = 'days';
      container.append(days);
      for(let i=0;i<7;i++){
        const label = document.createElement('span');
        label.textContent = weekday(Date.UTC(2024,0,1+i)).replace('.','');
        days.append(label);
      }
      for(let ts=start;ts<next;ts+=day){
        const button = action(days,String(new Date(ts).getUTCDate()),()=>{
          const value = new Date(ts).toISOString().slice(0,10);
          if(active === departure && ts > arrival.valueAsNumber) return choose(value);
          arrival.value = value;
          departure.value = '';
          arrival.dispatchEvent(new Event('input',{bubbles:true}));
          refresh();
          active = departure;
          calendar(departure,first);
        });
        if(ts===start) button.style.gridColumnStart = String((new Date(ts).getUTCDay()+6)%7+1);
        button.disabled = ts < today;
        button.ariaLabel = short(ts);
        if(ts===today) button.setAttribute('aria-current','date');
        if(ts===arrival.valueAsNumber || ts===departure.valueAsNumber) button.className='chosen';
        if(ts>arrival.valueAsNumber && ts<departure.valueAsNumber) button.className='between';
      }
    }
    const clear = action(panel,en?'Clear dates':'Borrar fechas',()=>choose(''));
    clear.className='clear';
    position();
    const focus = panel.querySelector<HTMLButtonElement>('.days .chosen:enabled') ?? panel.querySelector<HTMLButtonElement>('.days button:enabled');
    focus?.focus({preventScroll:true});
  }
  function open(field: Field) {
    active = field;
    const trigger = triggers.get(field)!;
    panel.replaceChildren();
    panel.ariaLabel = trigger.dataset.title!;
    panel.classList.toggle('calendar',field instanceof HTMLInputElement);
    panel.classList.toggle('bed-options',field.name==='beds');
    if(!panel.matches(':popover-open')) panel.showPopover();
    trigger.setAttribute('aria-expanded','true');
    if(field instanceof HTMLSelectElement){
      if(field.name==='beds'){
        const heading = document.createElement('strong');
        heading.textContent = en?'Minimum beds':'Mínimo de camas';
        panel.append(heading);
      }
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
      if(arrival.value && !departure.value) active = departure;
      calendar(active as HTMLInputElement,arrival.valueAsNumber || today);
    }
  }
  panel.addEventListener('beforetoggle',event=>{
    if((event as ToggleEvent).newState==='closed') triggerFor(active)?.setAttribute('aria-expanded','false');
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
      triggerFor(active).focus();
    }
  };
  for(const field of form.querySelectorAll<Field>('select,input')){
    if(field === departure){
      field.parentElement!.hidden = true;
      field.oninvalid = event=>{event.preventDefault();open(arrival)};
      continue;
    }
    if(field instanceof HTMLSelectElement && field.name==='count'){
      const stepper = document.createElement('div');
      stepper.className = 'guest-counter';
      const change = (delta:number)=>{
        field.selectedIndex += delta;
        field.dispatchEvent(new Event('change',{bubbles:true}));
        update();
      };
      const minus = action(stepper,'−',()=>change(-1));
      minus.ariaLabel = en?'Remove guest':'Quitar huésped';
      const number = document.createElement('output');
      stepper.append(number);
      const plus = action(stepper,'+',()=>change(1));
      plus.ariaLabel = en?'Add guest':'Agregar huésped';
      function update(){
        number.textContent = field.value || '—';
        minus.disabled = field.selectedIndex===0;
        plus.disabled = field.selectedIndex===field.options.length-1;
      }
      field.hidden=true;
      field.after(stepper);
      updateCount = update;
      update();
      continue;
    }
    const button = document.createElement('button');
    button.type='button';
    button.className='stay-trigger';
    button.dataset.title=field.getAttribute('aria-label') || field.parentElement!.textContent!.trim();
    if(field===arrival){
      button.dataset.title=en?'Dates':'Fechas';

    }
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-controls',panel.id);
    button.setAttribute('aria-expanded','false');
    button.popoverTargetElement=panel;
    button.onclick=event=>{
      event.preventDefault();
      if(triggerFor(active)===button && panel.matches(':popover-open')) panel.hidePopover();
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
  form.classList.add('enhanced');
  form.append(flexibility);
  refresh();
  return () => {
    if(panel.matches(':popover-open')) panel.hidePopover();
    flexibility.value = '0';
    updateCount();
    refresh();
  };
}
