const teamLogos = (() => {
  const logos = new Map();
  const client = window.teamSupabaseClient;
  let generation = 0;

  let approved = false;
  const pending = new Set();
  const active = new Set();
  let scheduled = false;
  const observed = new WeakMap();
  const observer = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      if (!isIntersecting || !approved) continue;
      observer.unobserve(target);
      for (const logo of observed.get(target) || []) {
        const id = logo.dataset.team;
        if (id && !logos.has(id) && !active.has(id)) pending.add(id);
      }
      observed.delete(target);
    }
    if (pending.size && !scheduled) {
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        const ids = [...pending];
        pending.clear();
        if (approved && ids.length) load(ids);
      });
    }
  },{rootMargin:'150px'});

  class TeamLogo extends HTMLElement {
    connectedCallback() {
      const id = this.dataset.team;
      this.replaceChildren();
      if (!id || !approved) return;
      if (!logos.has(id)) {
        const parent = this.parentElement;
        if (!parent || active.has(id)) return;
        const siblings = observed.get(parent) || new Set();
        siblings.add(this);
        observed.set(parent,siblings);
        this.observedParent = parent;
        observer.observe(parent);
        return;
      }
      const src = logos.get(id);
      if (!src) return;
      const img = new Image();
      img.src = src;
      img.alt = '';
      img.draggable = false;
      this.append(img);
    }
    disconnectedCallback() {
      const parent = this.observedParent;
      const siblings = parent && observed.get(parent);
      siblings?.delete(this);
      if (siblings && !siblings.size) {
        observer.unobserve(parent);
        observed.delete(parent);
      }
    }
  }
  customElements.define('team-logo', TeamLogo);

  function refresh(ids) {
    document.querySelectorAll('team-logo').forEach(el => {
      if (!ids || ids.has(el.dataset.team)) el.connectedCallback();
    });
  }
  async function load(ids) {
    const version = generation;
    const requested = new Set(ids);
    for (const id of requested) active.add(id);
    const {data,error} = await client.from('team_logos').select('team_id,logo').in('team_id',ids)
      .abortSignal(AbortSignal.timeout(10000));
    if (version !== generation) return false;
    for (const id of requested) active.delete(id);
    if (error) return false;
    const results = new Map((data || []).map(row => [row.team_id,row.logo]));
    for (const id of requested) logos.set(id,results.get(id));
    refresh(requested);
    return true;
  }
  document.addEventListener('app-account-approved', () => {
    approved = true;
    refresh();
  });
  client?.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') {
      generation++;
      approved = false;
      pending.clear();
      active.clear();
      logos.clear();
      refresh();
    }
  });

  function badge(id) {
    const el = document.createElement('team-logo');
    el.dataset.team = id;
    return el;
  }

  async function resize(file) {
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 12*1024*1024)
      throw Error('Välj en PNG-, JPG- eller WebP-bild på högst 12 MB.');
    const image = await createImageBitmap(file).catch(() => null);
    if (!image) throw Error('Kunde inte läsa bilden.');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    try {
      for (const size of [256,192,128]) {
        const scale = Math.min(1,size/Math.max(image.width,image.height));
        canvas.width = Math.max(1,Math.round(image.width*scale));
        canvas.height = Math.max(1,Math.round(image.height*scale));
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const png = canvas.toDataURL('image/png');
        if (png.length <= 100000) return png;
      }
      throw Error('Välj en mindre bild.');
    } finally { image.close(); }
  }

  async function edit(team) {
    const dialog = document.createElement('dialog');
    dialog.className = 'logo-editor';
    dialog.setAttribute('aria-label','Ändra laglogotyp');
    dialog.innerHTML = `<h2>Laglogotyp</h2><p></p><img alt="Förhandsvisning" hidden>
      <label>Välj PNG, JPG eller WebP (max 12 MB)<input type="file" accept="image/png,image/jpeg,image/webp"></label>
      <p role="status"></p><footer><button class="btn light" data-remove>Ta bort</button>
      <button class="btn light" data-cancel>Avbryt</button><button class="btn" data-save disabled>Spara</button></footer>`;
    dialog.querySelector('p').textContent = team.name + ' · Logotypen syns bredvid lagnamnet i appen.';
    const preview = dialog.querySelector('img'), field = dialog.querySelector('input');
    const note = dialog.querySelector('[role=status]');
    const [remove,cancel,save] = dialog.querySelectorAll('button');
    if (!logos.has(team.id) && !await load([team.id])) {
      alert('Kunde inte hämta laglogotypen. Försök igen.');
      return;
    }
    let logo = logos.get(team.id);
    function show() {
      preview.hidden = !logo;
      if (logo) preview.src = logo;
      remove.hidden = !logo;
      save.disabled = logo === logos.get(team.id);
    }
    show();
    cancel.onclick = () => dialog.close();
    remove.onclick = () => {
      logo = undefined;
      field.value = '';
      note.textContent = 'Spara för att ta bort logotypen.';
      show();
    };
    field.onchange = async () => {
      if (!field.files.length) return;
      field.disabled = remove.disabled = save.disabled = true;
      note.textContent = '';
      try { logo = await resize(field.files[0]); }
      catch (error) { note.textContent = error.message; }
      finally { field.disabled = remove.disabled = false; field.value = ''; show(); }
    };
    save.onclick = async () => {
      save.disabled = field.disabled = cancel.disabled = remove.disabled = true;
      note.textContent = 'Sparar…';
      const table = client.from('team_logos');
      let result;
      try {
        result = logo
          ? await table.upsert({team_id:team.id,logo})
          : await table.delete().eq('team_id',team.id).select('team_id').single();
      } catch (error) {
        result = {error};
      }
      if (result.error) {
        note.textContent = ['PGRST205','42P01'].includes(result.error.code)
          ? 'Kör team-logos.sql i Supabase för att aktivera logotyper.'
          : 'Kunde inte spara logotypen. Kontrollera din behörighet och försök igen.';
        save.disabled = field.disabled = cancel.disabled = remove.disabled = false;
        return;
      }
      logos.set(team.id,logo);
      refresh(new Set([team.id]));
      dialog.close();
    };
    dialog.oncancel = e => { if (cancel.disabled) e.preventDefault(); };
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  return {badge, edit, html: id => id ? badge(id).outerHTML : ''};
})();
