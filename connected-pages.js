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
      if (account.id !== context().userId && account.role !== 'super_admin') {
        const remove = node('button','Radera konto');
        remove.type = 'button';
        remove.className = 'btn light';
        remove.onclick = async () => {
          const label = account.email || account.full_name;
          if (!confirm('Radera kontot för ' + label + ' permanent?')) return;
          remove.disabled = true;
          const {error} = await client.rpc('admin_delete_user',{target_user_id:account.id});
          if (error) {
            status.textContent = failure(error);
            remove.disabled = false;
            return;
          }
          await window.loadOrganizerAccounts();
          status.textContent = 'Kontot för ' + label + ' raderades.';
        };
        controls.append(remove);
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
    const dialog = editor('Lägg till användare',`<form>
      <label>Fullständigt namn<input name="fullName" autocomplete="name" required minlength="2" maxlength="100"></label>
      <label>E-postadress<input name="email" type="email" autocomplete="email" required maxlength="254"></label>
      <label data-roles>Roll</label>
      <p>Användaren får ett mejl för att bekräfta adressen och välja sitt lösenord.</p>
      <button class="btn">Lägg till och skicka inbjudan</button></form><p role="status"></p>`);
    const role = rolesSelect('member','Välj behörighet');
    role.querySelector('[value=team_admin]').remove();
    dialog.querySelector('[data-roles]').append(role);
    const form = dialog.querySelector('form'), status = dialog.querySelector('[role=status]');
    form.onsubmit = async event => {
      event.preventDefault();
      const email = form.elements.email.value.trim();
      const submit = form.querySelector('button');
      submit.disabled = true;
      status.textContent = 'Lägger till användaren…';
      const {error} = await client.functions.invoke('invite-organizer-user', {
        body: {name:form.elements.fullName.value.trim(), email, role:role.value}
      });
      if (error) {
        const detail = await error.context?.json?.().catch(() => null);
        status.textContent = detail?.message || 'Kunde inte lägga till användaren. Försök igen.';
        submit.disabled = false;
        return;
      }
      form.hidden = true;
      status.textContent = 'Inbjudan skickades till ' + email + '.';
      await window.loadOrganizerAccounts();
    };
  };

  const allowedAttachment = /^data:(image\/(png|jpeg|webp|gif)|application\/pdf);base64,[A-Za-z0-9+/]+=*$/;
  const newsFiles = client.storage.from('news-attachments');
  const attachmentTypes = new Set(['image/png','image/jpeg','image/webp','image/gif','application/pdf']);
  const pageSize = 10;
  let newsVersion = 0;
  let newsOffset = 0;
  let newsHasMore = false;
  const moreNews = node('button','Visa fler inlägg');
  moreNews.type = 'button';
  moreNews.className = 'btn light';
  moreNews.hidden = true;
  byId('articles').after(moreNews);
  moreNews.onclick = () => loadNewsPage(false);

  function renderAttachment(item, name, load) {
    const button = node('button', name || 'Öppna bilaga');
    button.type = 'button';
    button.className = 'btn light';
    const status = node('small','');
    status.setAttribute('role','status');
    item.append(button,status);
    button.onclick = async () => {
      button.disabled = true;
      status.textContent = 'Hämtar bilaga…';
      try { await load(); status.textContent = ''; }
      catch { status.textContent = 'Kunde inte hämta bilagan. Försök igen.'; }
      finally { button.disabled = false; }
    };
  }

  function renderPost(post) {
    const item = node('article');item.className = 'card connected-post';
    const date = new Date(post.created_at).toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
    item.append(node('small',post.category + ' · ' + date),node('h2',post.title),node('p',post.body));
    for (const file of post.storage_attachments || []) {
      if (!file?.path || !attachmentTypes.has(file.type)) continue;
      renderAttachment(item, file.name, async () => {
        const {data,error} = await newsFiles.createSignedUrl(file.path, 60, {download:file.name || true});
        if (error) throw error;
        const link = node('a','Öppna bilaga');
        link.href = data.signedUrl;
        link.click();
      });
    }
    if (post.has_legacy_attachments) renderAttachment(item, 'Visa bilagor', async () => {
      const {data,error} = await client.from('news_posts').select('attachments').eq('id',post.id).single();
      if (error) throw error;
      if (item.querySelector('.legacy-news-files')) return;
      const list = node('div','');
      list.className = 'legacy-news-files';
      for (const file of data.attachments || []) {
        if (!allowedAttachment.test(file?.data || '')) continue;
        if (file.data.startsWith('data:image/')) {
          const image = node('img');image.src=file.data;image.alt=file.name;image.loading='lazy';
          list.append(image);
        } else {
          const link = node('a',file.name || 'Ladda ner PDF');
          link.href=file.data;link.download=file.name || 'bilaga.pdf';list.append(link);
        }
      }
      item.append(list);
    });
    return item;
  }

  async function loadNewsPage(reset) {
    const user = context().userId;
    if (!user || (!reset && !newsHasMore)) return;
    const version = ++newsVersion;
    const status = byId('archiveCaption'), target = byId('articles');
    const year = byId('newsYear').value, category = byId('newsCategory').value;
    if (reset) {
      newsOffset = 0;
      newsHasMore = false;
      moreNews.hidden = true;
      target.replaceChildren();
    }
    moreNews.disabled = true;
    status.textContent = 'Hämtar inlägg…';
    let query = client.from('news_feed').select('id,title,category,body,created_at,storage_attachments,has_legacy_attachments');
    if (category) query = query.eq('category',category);
    if (year) query = query.gte('created_at',year + '-01-01T00:00:00+01:00').lt('created_at',(Number(year) + 1) + '-01-01T00:00:00+01:00');
    const {data,error} = await query.order('created_at',{ascending:false}).order('id',{ascending:false})
      .range(newsOffset,newsOffset + pageSize).abortSignal(AbortSignal.timeout(10000));
    if (version !== newsVersion || context().userId !== user) return;
    moreNews.disabled = false;
    status.textContent = error ? failure(error) : '';
    if (error) {
      const retry = node('button','Försök igen');
      retry.type = 'button';
      retry.className = 'btn light';
      retry.onclick = () => loadNewsPage(reset);
      status.append(' ',retry);
      return;
    }
    newsHasMore = data.length > pageSize;
    const page = data.slice(0,pageSize);
    newsOffset += page.length;
    target.append(...page.map(renderPost));
    if (!target.childElementCount) target.append(node('p','Inga publicerade inlägg i den här vyn.'));
    moreNews.hidden = !newsHasMore;
  }

  window.loadConnectedNews = async () => {
    const user = context().userId;
    if (!user) return;
    const pending = loadNewsPage(true);
    const {data} = await client.from('news_feed').select('created_at').order('created_at').limit(1)
      .abortSignal(AbortSignal.timeout(10000));
    if (context().userId === user && data?.length) {
      const select = byId('newsYear');
      const selected = select.value;
      const firstYear = Number(data[0].created_at.slice(0,4));
      select.replaceChildren(new Option('Alla år',''));
      for (let year = new Date().getFullYear(); year >= firstYear; year--) select.add(new Option(year,year));
      if ([...select.options].some(option => option.value === selected)) select.value = selected;
    }
    return pending;
  };
  byId('newsYear').onchange = byId('newsCategory').onchange = () => loadNewsPage(true);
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
      if (files.some(file => !attachmentTypes.has(file.type))) {status.textContent='Välj en JPG-, PNG-, WebP-, GIF- eller PDF-fil.';return;}
      const user = context().userId;
      if (!user) return;
      button.disabled = true;
      status.textContent = 'Publicerar…';
      const uploaded = [];
      let postAttempted = false;
      try {
        const postId = crypto.randomUUID();
        for (const file of files) {
          const path = [user,postId,crypto.randomUUID()].join('/');
          const {error} = await newsFiles.upload(path,file,{contentType:file.type});
          if (error) throw error;
          uploaded.push({path,name:file.name,type:file.type});
        }
        if (context().userId !== user) throw Error('Logga in igen för att publicera.');
        postAttempted = true;
        const {error} = await client.from('news_posts').insert({
          title:fields.title.value.trim(),category:fields.category.value,body:fields.message.value.trim(),
          id:postId,storage_attachments:uploaded
        });
        if (error) throw error;
        byId('newsYear').value='';byId('newsCategory').value='';
        dialog.close();
        if (pdf) go('news');
        else await window.loadConnectedNews();
      } catch(error) {
        if (!postAttempted && uploaded.length) await newsFiles.remove(uploaded.map(file => file.path));
        status.textContent=failure(error);
      } finally {button.disabled=false;}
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
