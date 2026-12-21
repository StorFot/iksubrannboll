const teamLogos = (() => {
  const logos = new Map();
  const client = window.teamSupabaseClient;
  let generation = 0;

  class TeamLogo extends HTMLElement {
    connectedCallback() {
      this.replaceChildren();
      const src = logos.get(this.dataset.team);
      if (!src) return;
      const img = new Image();
      img.src = src;
      img.alt = '';
      img.draggable = false;
      this.append(img);
    }
  }
  customElements.define('team-logo', TeamLogo);

  function refresh() {
    document.querySelectorAll('team-logo').forEach(el => el.connectedCallback());
  }
  async function load() {
    const version = ++generation;
    const {data,error} = await client.from('team_logos').select('team_id,logo');
    if (version !== generation || error) return;
    logos.clear();
    for (const row of data || []) logos.set(row.team_id,row.logo);
    refresh();
  }
  client?.auth.onAuthStateChange((event,session) => {
    if (event === 'SIGNED_OUT') {
      generation++;
      logos.clear();
      refresh();
    } else if (session && ['INITIAL_SESSION','SIGNED_IN'].includes(event)) setTimeout(load,0);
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

  function edit(team) {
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
      generation++;
      if (logo) logos.set(team.id,logo);
      else logos.delete(team.id);
      refresh();
      dialog.close();
    };
    dialog.oncancel = e => { if (cancel.disabled) e.preventDefault(); };
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  return {badge, edit, html: id => id ? badge(id).outerHTML : ''};
})();
