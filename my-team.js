(() => {
  const palette = [
    ['Orange','var(--site-orange)'], ['Röd','#ce3045'], ['Rosa','#c33780'], ['Lila','#8441bf'],
    ['Indigo','#514ac4'], ['Blå','#2463c4'], ['Havsblå','#007ca0'], ['Turkos','#007e78'],
    ['Grön','#267449'], ['Oliv','#71791d'], ['Guld','#b57504'], ['Grafit','#394455']
  ];

  function banner(team, playerCount, escape, {primary = false, cupCount = null} = {}) {
    const title = primary ? 'h1' : 'h2';
    const initials = team.name.trim().split(/\s+/).slice(0,2).map(word => word[0]).join('').toUpperCase();
    const meta = [team.home_town,team.founded_year && 'Grundat '+team.founded_year].filter(Boolean).join(' · ');
    return `<div class="mt-banner">
      <div class="mt-copy"><small>IKSU · BRÄNNBOLL</small>
        <${title}>${escape(team.name)}</${title}>
        ${meta ? '<div>' + escape(meta) + '</div>' : ''}
        <div class="mt-numbers"><span><b>${playerCount}</b> spelare</span>
        ${cupCount === null ? '' : `<span><b>${cupCount}</b> ${cupCount === 1 ? 'cup' : 'cuper'}</span>`}</div>
      </div>
      <div class="mt-media">${teamLogos.html(team.id)}<strong class="mt-emblem" aria-hidden="true">${escape(initials)}</strong>
        <img hidden class="mt-photo" alt="Lagbild för ${escape(team.name)}"></div>
    </div>`;
  }

  function apply(root, appearance) {
    root.style.setProperty('--accent', (palette[appearance?.theme] || palette[0])[1]);
    const photo = appearance?.photo;
    const picture = root.querySelector('.mt-photo');
    picture.hidden = !photo;
    if (photo) picture.src = photo;
    else picture.removeAttribute('src');
    root.querySelector('.mt-emblem').hidden = !!photo;
  }

  window.teamAppearanceView = {banner,apply};

  async function compress(file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12*1024*1024)
      throw Error('Välj en JPG-, PNG- eller WebP-bild på högst 12 MB.');
    const image = await createImageBitmap(file).catch(() => null);
    if (!image) throw Error('Bilden kunde inte läsas. Prova en annan fil.');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    try {
      for (const limit of [1400, 1000, 720, 480]) {
        const scale = Math.min(1, limit / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const photo = canvas.toDataURL('image/jpeg', 0.83);
        if (photo.length <= 400000) return photo;
      }
      throw Error('Välj en mindre bild.');
    } finally { image.close(); }
  }

  window.compressProfilePhoto = compress;

  function personalize(root, team, saved, client) {
    const editor = root.querySelector('.mt-editor');
    let theme = saved.theme, photo = saved.photo;
    const preview = () => {
      apply(root,{theme,photo});
      if (editor) editor.querySelector('[data-remove]').hidden = !photo;
    };
    preview();
    if (!editor) return;
    const toggle = root.querySelector('[data-style]');
    const note = editor.querySelector('[role=status]');
    const fields = editor.querySelector('fieldset');
    const input = editor.querySelector('input[type=file]');
    function show(open) {
      editor.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      note.textContent = '';
      if (open) editor.scrollIntoView({block:'nearest'});
    }
    function reset() {
      theme = saved.theme;
      photo = saved.photo;
      editor.elements.theme.value = String(theme);
      input.value = '';
      preview();
      show(false);
    }
    toggle.onclick = () => editor.hidden ? show(true) : reset();
    editor.querySelector('[data-cancel]').onclick = reset;
    editor.elements.theme.value = String(theme);
    fields.onchange = event => {
      if (event.target.name === 'theme') {
        theme = Number(event.target.value);
        preview();
      }
    };
    editor.querySelector('[data-remove]').onclick = () => { photo = null; input.value = ''; preview(); };
    input.onchange = async () => {
      if (!input.files.length) return;
      fields.disabled = toggle.disabled = true;
      note.textContent = 'Bearbetar bilden…';
      try {
        photo = await compress(input.files[0]);
        preview();
        note.textContent = 'Förhandsvisning. Spara för att visa bilden för laget.';
      } catch (e) { note.textContent = e.message; }
      finally { fields.disabled = toggle.disabled = false; input.value = ''; }
    };
    editor.onsubmit = async event => {
      event.preventDefault();
      if (fields.disabled) return;
      fields.disabled = toggle.disabled = true;
      note.textContent = 'Sparar…';
      try {
        const {error} = await client.from('team_appearance').upsert({team_id:team.id, theme, photo});
        if (error) throw error;
        saved = {theme, photo};
        show(false);
        root.querySelector('.mt-feedback').textContent = 'Lagets utseende är sparat.';
      } catch {
        note.textContent = 'Kunde inte spara. Kontrollera din behörighet och försök igen.';
      } finally { fields.disabled = toggle.disabled = false; }
    };
  }

  window.renderMyTeam = async ({client,currentUserId,canCupAdmin,escape:esc,openTeam,showMembershipRequest,register}) => {
    const user = currentUserId();
    const root = document.createElement('div');
    root.className = 'mt';
    document.getElementById('myTeam').replaceChildren(root);
    root.textContent = 'Hämtar ditt lag…';
    const read = async query => {
      const {data,error} = await query;
      if (error) throw error;
      return data;
    };
    try {
      const memberships = await read(client.from('team_memberships').select('team_id,status')
        .eq('user_id',user).in('status',['approved','pending']));
      const id = memberships.find(m => m.status === 'approved')?.team_id;
      const pending = memberships.some(m => m.status === 'pending');
      if (!id) {
        root.innerHTML = `<h1 class="heading">Mitt lag</h1><div class="mt-card"><h2>${pending?'Din ansökan väntar på svar':'Du har inget lag ännu'}</h2>
          <p>Här visas dina lagkamrater och cuper när du har fått en plats i ett lag.</p>
          <button class="btn">${pending?'Visa alla lag':'Ansök om att gå med i ett lag'}</button></div>`;
        root.querySelector('button').onclick = () => pending ? go('teams') : showMembershipRequest();
        return;
      }
      const [team,members,entries,style,requests] = await Promise.all([
        read(client.from('teams').select('id,name,short_description,home_town,founded_year,team_admin_user_id').eq('id',id).single()),
        read(client.from('team_memberships').select('user_id').eq('team_id',id).eq('status','approved')),
        read(client.from('cup_registrations').select('team_id,requested_team_name,status,group_name,cups(name,year,status)')
          .in('status',['pending','approved']).order('created_at',{ascending:false})),
        client.from('team_appearance').select('theme,photo').eq('team_id',id).maybeSingle(),
        client.from('team_memberships').select('id',{count:'exact',head:true}).eq('team_id',id).eq('status','pending')
      ]);
      const ids = members.map(m => m.user_id);
      const admin = team.team_admin_user_id;
      const profiles = await read(client.from('user_profiles').select('id,full_name,batting_style,started_year')
        .in('id',[...new Set([...ids,admin].filter(Boolean))]).order('full_name'));
      if (!root.isConnected || currentUserId() !== user) return;
      const players = profiles.filter(p => ids.includes(p.id));
      const cups = entries.filter(r => r.team_id ? r.team_id === id :
        r.requested_team_name.trim().toLowerCase() === team.name.trim().toLowerCase());
      const manage = admin === user || canCupAdmin();
      const ownsAppearance = admin === user;
      const edit = ownsAppearance && !style.error;
      const initials = name => esc(name.trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase());
      root.innerHTML = `
        <div class="mt-head"><h1 class="heading">Mitt lag</h1>
          ${edit?'<button class="btn light" data-style aria-expanded="false">Anpassa sidan</button>':''}</div>
        ${banner(team,ids.length,esc,{cupCount:cups.length})}
        <div class="mt-feedback" role="status">${style.error && ownsAppearance?'Utseendet kunde inte hämtas. Kontrollera att my-team.sql har körts i Supabase.':''}</div>
        ${edit?`<form hidden class="mt-card mt-editor"><fieldset><legend>Lagets utseende</legend>
          <p>Välj ett färgtema för hela laget.</p>
          <div class="mt-colors">${palette.map(([name,color],i)=>`<input type="radio" name="theme" value="${i}" title="${name}" aria-label="${name}" style="--swatch:${color}">`).join('')}</div>
          <label>Lagbild · JPG, PNG eller WebP, max 12 MB<input type="file" accept="image/jpeg,image/png,image/webp"></label>
          <button type="button" class="btn light" data-remove>Ta bort bild</button>
          <p role="status"></p><div class="mt-actions"><button type="submit" class="btn">Spara utseende</button>
          <button type="button" class="btn light" data-cancel>Avbryt</button></div></fieldset></form>`:''}
        <nav class="mt-shortcuts" aria-label="Genvägar på lagsidan">
          <button type="button" data-jump="mt-cups"><span aria-hidden="true">★</span><strong>Våra cuper</strong></button>
          <button type="button" data-jump="mt-players"><span aria-hidden="true">☷</span><strong>Spelartrupp</strong></button>
          <button type="button" data-jump="mt-about"><span aria-hidden="true">ℹ</span><strong>Om laget</strong></button>
        </nav>
        <div class="mt-layout"><div>
          <article class="mt-card" id="mt-about" tabindex="-1"><h2>Om laget</h2><p>${esc(team.short_description || 'Ingen beskrivning ännu.')}</p>
          <small>Lagadministratör</small><p>${esc(profiles.find(p=>p.id===admin)?.full_name || (admin?'Namn saknas':'Ej utsedd'))}</p>
          ${manage && requests.count ? `<p><b>${requests.count === 1 ? '1 ny medlemsansökan' : requests.count + ' nya medlemsansökningar'}</b></p>` : ''}
          ${ownsAppearance ? '<button class="btn light" data-logo>Ändra laglogotyp</button>' : ''}
          <button class="btn light" data-team>${manage?(requests.count?'Granska ansökningar':'Hantera laget'):'Visa lagprofil'} →</button></article>
          <article class="mt-card" id="mt-cups" tabindex="-1"><h2>Våra cuper</h2>
          ${cups.map(r=>`<div class="mt-row"><span class="mt-avatar" aria-hidden="true">★</span><div><b>${esc(r.cups?.name || 'Cup')}</b><small>${esc([r.cups?.year,r.group_name].filter(Boolean).join(' · '))}</small></div>
          <span class="mt-tag">${r.status==='pending'?'Väntar på svar':r.cups?.status==='complete'?'Avslutad':r.cups?.status==='cancelled'?'Inställd':'Godkänd'}</span></div>`).join('') || '<p>Inga cupanmälningar ännu.</p>'}
          <button class="btn" data-cup>${manage?'Anmäl till cup':'Visa alla cuper'} →</button></article>
          <article class="mt-card"><h2>Lagets spelschema</h2><div data-team-fixtures>Hämtar matcher…</div></article>
        </div><article class="mt-card" id="mt-players" tabindex="-1"><div class="mt-head"><h2>Spelartrupp</h2><span class="mt-tag">${ids.length} / 13</span></div>
        ${players.map(p=>`<div class="mt-row"><span class="mt-avatar" data-profile-photo="${esc(p.id)}">${initials(p.full_name||'?')}</span><div><b>${teamLogos.html(id)}${esc(p.full_name||'Spelare')}${p.id===user?' (du)':''}</b>
          <small>${esc([p.id===admin?'Lagadmin':'',p.batting_style,p.started_year && 'Sedan '+p.started_year].filter(Boolean).join(' · '))}</small></div></div>`).join('')}
        ${ids.length>players.length?'<p>Alla spelarprofiler är inte tillgängliga.</p>':''}</article></div>`;
      root.querySelectorAll('[data-jump]').forEach(button => {
        button.onclick = () => {
          const section = root.querySelector('#' + button.dataset.jump);
          section.focus({preventScroll:true});
          section.scrollIntoView({block:'start'});
        };
      });
      if (ownsAppearance) root.querySelector('[data-logo]').onclick = () => teamLogos.edit(team);
      root.querySelector('[data-team]').onclick = () => openTeam(id);
      root.querySelector('[data-cup]').onclick = () => manage ? register(team) : go('cups');
      personalize(root,team,style.data || {theme:0,photo:null},client);
      window.loadProfilePhotos?.(root);
      window.renderTeamFixtures(root.querySelector('[data-team-fixtures]'),client,id);
    } catch (error) {
      console.error('Mitt lag',error);
      root.innerHTML = '<p>Kunde inte hämta laget.</p><button class="btn">Försök igen</button>';
      root.querySelector('button').onclick = window.showMyTeam;
    }
  };
})();
