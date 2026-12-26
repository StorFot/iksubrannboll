(() => {
  if (!window.teamSupabaseClient) return;
  const client = window.teamSupabaseClient;
  const byId = id => document.getElementById(id);
  const roles = [
    ['member','Medlem'],['team_admin','Lagadministratör'],
    ['cup_admin','Cupadministratör'],['super_admin','Huvudadministratör']
  ];
  const context = () => window.teamAppContext();
  const superAdmin = () => context().role === 'super_admin';
  const organizer = () => superAdmin() || context().role === 'cup_admin';
  const missing = error => ['PGRST202','PGRST205','42P01','42703'].includes(error?.code);
  const failure = error => missing(error) ? 'Kör audit-connections.sql i Supabase för att aktivera funktionen.' : (error?.message || 'Försök igen.');
  const node = (tag,text) => { const el = document.createElement(tag); if (text) el.textContent = text; return el; };

  function rolesSelect(value, label) {
    const select = node('select');
    select.className = 'select';
    select.setAttribute('aria-label',label);
    for (const [id,labelText] of roles) select.add(new Option(labelText,id));
    select.value = value;
    return select;
  }

  window.loadOrganizerAccounts = async () => {
    if (!superAdmin()) return;
    const target = byId('organizerAccounts');
    const status = byId('organizerAccountStatus');
    status.textContent = 'Hämtar användare…';
    const [{data,error},{data:memberships}] = await Promise.all([
      client.rpc('organizer_accounts'),
      client.from('team_memberships').select('user_id,team_id,teams(name,team_admin_user_id,archived_at)').eq('status','approved')
    ]);
    if (!superAdmin()) return;
    if (error) {target.replaceChildren();status.textContent = failure(error);return;}
    target.replaceChildren();
    for (const account of data || []) {
      const row = node('div'); row.className = 'perm-row';
      const identity = node('div');
      identity.append(node('b',account.full_name || 'Namn saknas'),node('br'),node('small',account.email || 'E-postadress saknas'));
      const select = rolesSelect(account.role,'Roll för ' + (account.full_name || account.email));
      if (account.role !== 'team_admin') select.querySelector('[value=team_admin]').remove();
      const save = node('button','Spara roll'); save.className = 'btn light'; save.type = 'button';
      select.disabled = save.disabled = account.id === context().userId;
      save.onclick = async () => {
        save.disabled = select.disabled = true;
        const {error} = await client.rpc('set_user_role',{target_user_id:account.id,new_role:select.value});
        status.textContent = error ? failure(error) : 'Rollen sparades för ' + (account.full_name || account.email) + '.';
        save.disabled = select.disabled = false;
      };
      const controls = node('div'); controls.className='connected-controls'; controls.append(select,save);
      const eligible = (memberships || []).filter(entry => entry.user_id === account.id &&
        entry.teams && !entry.teams.archived_at && entry.teams.team_admin_user_id !== account.id);
      if (eligible.length && account.approval_status === 'approved') {
        const assign = node('button','Utse till lagadministratör');assign.type='button';assign.className='btn light';
        assign.onclick = async () => {
          const selected = eligible[0];
          if (!confirm('Utse ' + (account.full_name || account.email) + ' till lagadministratör för ' + selected.teams.name + '?')) return;
          assign.disabled = true;
          const {error} = await client.rpc('admin_assign_team_admin',{
            target_team_id:selected.team_id,target_user_id:account.id
          });
          status.textContent = error ? failure(error) : 'Lagadministratören sparades för ' + selected.teams.name + '.';
          assign.disabled = !error;
        };
        controls.append(assign);
      }
      row.append(identity,controls);target.append(row);
    }
    status.textContent = data?.length ? '' : 'Inga användare hittades.';
  };

  function editor(title, markup) {
    const dialog = node('dialog');
    dialog.className = 'connected-editor';
    dialog.setAttribute('aria-label',title);
    dialog.innerHTML = '<header><h2></h2><button class="btn light" type="button" data-close>Stäng</button></header>' + markup;
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  byId('inviteUser').onclick = () => {
    if (!superAdmin()) return;
    const dialog = editor('Bjud in användare',`<form>
      <label>E-postadress<input name="email" type="email" required maxlength="254"></label>
      <div data-roles></div><p>Inbjudan gäller i sju dagar. Du skickar mejlet från ditt e-postprogram.</p>
      <button class="btn">Förbered inbjudan</button></form><p role="status"></p><div data-delivery></div>`);
    const role = rolesSelect('member','Välj behörighet');
    role.querySelector('[value=team_admin]').remove();
    dialog.querySelector('[data-roles]').append(role);
    const form = dialog.querySelector('form'), status = dialog.querySelector('[role=status]');
    form.elements.title.value = title.slice(0,120);
    form.elements.message.value = message;
    if (pdf) {
      const prepared = node('p', 'Bifogad PDF: ' + pdf.name);
      form.elements.files.closest('label').before(prepared);
    }
    form.onsubmit = async event => {
      event.preventDefault();
      const email = form.elements.email.value.trim();
      const submit = form.querySelector('button');
      submit.disabled = true;
      status.textContent = 'Förbereder inbjudan…';
      const {error} = await client.rpc('prepare_organizer_invitation',{invitee_email:email,invitee_role:role.value});
      submit.disabled = false;
      const delivery = dialog.querySelector('[data-delivery]');
      delivery.replaceChildren();
      if (error) {status.textContent = failure(error);return;}
      const link = new URL(location.pathname,location.origin);
      link.searchParams.set('invite','1');
      const mail = node('a','Öppna mejlutkast');mail.className='btn';
      mail.href = 'mailto:' + encodeURIComponent(email).replace('%40','@') + '?subject=' + encodeURIComponent('Inbjudan till IKSU Brännboll') +
        '&body=' + encodeURIComponent('Hej! Skapa ditt konto hos IKSU Brännboll med den här e-postadressen och bekräfta adressen via verifieringsmejlet.\n\n' + link.href);
      const copy = node('input');copy.readOnly=true;copy.value=link.href;copy.setAttribute('aria-label','Inbjudningslänk');
      delivery.append(mail,copy);
      status.textContent = 'Inbjudan är förberedd. Öppna mejlutkastet eller kopiera länken.';
    };
  };

  const allowedAttachment = /^data:(image\/(png|jpeg|webp|gif)|application\/pdf);base64,[A-Za-z0-9+/]+=*$/;
  function attachment(file) {
    return new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => allowedAttachment.test(reader.result)
        ? resolve({name:file.name,data:reader.result}) : reject(Error('Välj en JPG-, PNG-, WebP-, GIF- eller PDF-fil.'));
      reader.onerror = () => reject(Error('Bilagan kunde inte läsas.'));
      reader.readAsDataURL(file);
    });
  }

  let posts = [];
  function renderNews() {
    const year = byId('newsYear').value, category = byId('newsCategory').value;
    const target = byId('articles');
    target.replaceChildren();
    for (const post of posts) {
      if (year && post.created_at.slice(0,4) !== year || category && post.category !== category) continue;
      const item = node('article');item.className = 'card connected-post';
      const date = new Date(post.created_at).toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
      const meta = node('small',post.category + ' · ' + date);
      item.append(meta,node('h2',post.title),node('p',post.body));
      for (const file of post.attachments || []) {
        if (!allowedAttachment.test(file?.data || '')) continue;
        if (file.data.startsWith('data:image/')) {
          const image = node('img');image.src=file.data;image.alt=file.name;image.loading='lazy';
          item.append(image);
        } else {
          const link = node('a',file.name || 'Ladda ner PDF');
          link.href=file.data;link.download=file.name || 'bilaga.pdf';item.append(link);
        }
      }
      target.append(item);
    }
    if (!target.childElementCount) target.append(node('p','Inga publicerade inlägg i den här vyn.'));
  }

  window.loadConnectedNews = async () => {
    const user = context().userId;
    if (!user) return;
    const status = byId('archiveCaption');
    status.textContent = 'Hämtar inlägg…';
    const {data,error} = await client.from('news_posts').select('*').order('created_at',{ascending:false});
    if (context().userId !== user) return;
    posts = error ? [] : data || [];
    const select = byId('newsYear'), year = select.value;
    select.replaceChildren(new Option('Alla år',''));
    for (const year of new Set(posts.map(p=>p.created_at.slice(0,4)))) select.add(new Option(year,year));
    if ([...select.options].some(option=>option.value===year)) select.value=year;
    status.textContent = error ? failure(error) : '';
    renderNews();
  };
  byId('newsYear').onchange = byId('newsCategory').onchange = renderNews;
  window.openConnectedNewsEditor = ({title = '', message = '', pdf = null} = {}) => {
    if (!organizer()) return;
    const dialog = editor('Nytt inlägg',`<form>
      <label>Rubrik<input name="title" maxlength="120" required></label>
      <label>Typ<select name="category"><option>Nyhet</option><option>Praktisk information</option></select></label>
      <label>Meddelande<textarea name="message" rows="5" maxlength="5000" required></textarea></label>
      <label>Bifoga bilder eller PDF (högst 3 MB totalt)<input name="files" type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" multiple></label>
      <button class="btn">Publicera</button><p role="status"></p></form>`);
    const form = dialog.querySelector('form'), status = dialog.querySelector('[role=status]');
    form.elements.title.value = title.slice(0,120);
    form.elements.message.value = message;
    if (pdf) {
      const prepared = node('p', 'Bifogad PDF: ' + pdf.name);
      form.elements.files.closest('label').before(prepared);
    }
    form.onsubmit = async event => {
      event.preventDefault();
      const fields = form.elements, button = form.querySelector('button');
      const files = [...(pdf ? [pdf] : []), ...fields.files.files];
      if (files.reduce((sum,file)=>sum+file.size,0)>3000000) {status.textContent='Bilagorna får vara högst 3 MB totalt.';return;}
      button.disabled=true;
      status.textContent='Publicerar…';
      try {
        const {error} = await client.from('news_posts').insert({
          title:fields.title.value.trim(),category:fields.category.value,body:fields.message.value.trim(),
          attachments:await Promise.all(files.map(attachment))
        });
        if (error) throw error;
        byId('newsYear').value='';byId('newsCategory').value='';
        dialog.close();
        if (pdf) go('news');
        else await window.loadConnectedNews();
      } catch(error) {status.textContent=failure(error);}
      finally {button.disabled=false;}
    };
  };

  byId('newpost').onclick = () => window.openConnectedNewsEditor();

  window.loadProfilePhotos = async (root) => {
    const user = context().userId;
    const slots = [...root.querySelectorAll('[data-profile-photo]')];
    if (!user || !slots.length) return;
    const ids = [...new Set(slots.map(el=>el.dataset.profilePhoto).filter(Boolean))];
    if (!ids.length) return;
    const {data,error} = await client.from('profile_photos').select('user_id,photo').in('user_id',ids);
    if (error || context().userId !== user) return;
    const photos = new Map((data || []).map(row=>[row.user_id,row.photo]));
    for (const slot of slots) if (slot.isConnected && photos.has(slot.dataset.profilePhoto)) {
      const image = node('img');image.src=photos.get(slot.dataset.profilePhoto);image.alt='';
      slot.replaceChildren(image);
    }
  };

  const upload = byId('profilePhotoUpload'), photoStatus = byId('profilePhotoStatus');
  upload.onchange = async () => {
    const user = context().userId, file = upload.files[0];
    if (!user || !file) return;
    upload.disabled = true;
    photoStatus.textContent = 'Sparar profilbild…';
    try {
      const photo = await window.compressProfilePhoto(file);
      if (context().userId !== user) return;
      const {error} = await client.from('profile_photos').upsert({user_id:user,photo});
      if (error) throw error;
      await window.loadProfilePhotos(byId('myProfile'));
      photoStatus.textContent = 'Profilbilden är sparad.';
    } catch (error) {photoStatus.textContent = failure(error);}
    finally {upload.disabled=false;upload.value='';}
  };
})();
