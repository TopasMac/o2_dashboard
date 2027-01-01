export function propertyURL(path:string) {
  return new URL(path, location.origin).href;
}

// Only share applied search criteria. Favorites belong to the sender's browser.
export function selectionURL(page: string, visible: string[]) {
  const source = new URL(page);
  const url = new URL(source.pathname, source.origin);
  for (const key of ['city','arrival','departure','flexibility','count','beds']) {
    const value = source.searchParams.get(key);
    if (value) url.searchParams.set(key,value);
  }
  if (source.searchParams.get('favorites') === '1' || source.searchParams.has('homes')) {
    url.searchParams.set('homes',visible.join(','));
  }
  return url.href;
}

export function setupShare(results:HTMLElement, en:boolean) {
  const button = results.querySelector<HTMLButtonElement>('.share-stays')!;
  const message = results.querySelector<HTMLElement>('.share-message')!;
  const manual = results.querySelector<HTMLInputElement>('.share-url')!;
  const clear = bindShare(button,message,manual,en,()=>{
    const visible = Array.from(results.querySelectorAll<HTMLElement>('article[data-slug]:not([hidden])'), card=>card.dataset.slug!);
    if (!visible.length) return;
    return selectionURL(location.href,visible);
  });
  return (count:number) => {
    clear();
    button.disabled = !count;
  };
}

export function bindShare(button:HTMLButtonElement, message:HTMLElement, manual:HTMLInputElement,
  en:boolean, getURL:()=>string|undefined, title='HausIn Stays') {
  let timer = 0;
  function clear() {
    window.clearTimeout(timer);
    message.textContent = '';
    manual.hidden = true;
    manual.value = '';
  }
  button.onclick = async () => {
    clear();
    const url = getURL();
    if (!url) return;
    if (navigator.share && matchMedia('(pointer:coarse), (max-width: 1000px)').matches) {
      try {
        await navigator.share({title,url});
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      message.textContent = en ? 'Link copied' : 'Enlace copiado';
      timer = window.setTimeout(clear,3000);
    } catch {
      message.textContent = en ? 'Copy this link' : 'Copia este enlace';
      manual.value = url;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  };
  return clear;
}
