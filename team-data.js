/* Persistent team directory, memberships and team administration. */
(() => {
  const client = window.teamSupabaseClient;
  if (!client) return;
  let teams = [];
  let currentTeamId = null;
  const currentUserId = () => window.teamAppContext?.().userId || '';
  const canCupAdmin = () => ['cup_admin', 'super_admin'].includes(window.teamAppContext?.().role || 'member');
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const modalBody = document.getElementById('modalbody');
  const modal = document.getElementById('modal');
  const openModal = html => { modalBody.innerHTML = html; modal.classList.add('open'); };
  const closeModal = () => modal.classList.remove('open');
  const notify = message => window.alert(message);

  let activeTeamId = null;
  let loadVersion = 0;
  let loadedUser = '';
  const playerTeam = () => loadedUser === currentUserId() ? activeTeamId : null;
  const playerReady = () => canCupAdmin() || !!playerTeam();
  window.requirePlayerTeam = () => {
    if (playerReady()) return true;
    go('myProfile');
    return false;
  };

  function showAffiliation(active, pending, applications, failed = false) {
    const heading = document.getElementById('profileTeamName');
    const info = document.getElementById('affiliationInfo');
    const actions = document.getElementById('affiliationActions');
    actions.replaceChildren();
    function button(text, handler, secondary = false) {
      const btn = document.createElement('button');
      btn.className = secondary ? 'btn light' : 'btn';
      btn.textContent = text;
      btn.onclick = handler;
      actions.append(btn);
    }
    if (failed) {
      heading.textContent = 'Kunde inte hämta ditt lag';
      info.textContent = 'Kontrollera anslutningen och försök igen.';
      button('Försök igen', () => loadTeamData());
      return;
    }
    const notes = [];
    if (active) {
      heading.replaceChildren(teamLogos.badge(active.id),active.name);
      notes.push(active.team_admin_user_id === currentUserId() ? 'Spelare och lagadministratör' : 'Spelare');
      button('Visa Mitt lag →', () => go('myTeam'));
    } else {
      heading.textContent = canCupAdmin() ? 'Inget lag valt' : 'Du behöver ett lag';
      notes.push(canCupAdmin() ? 'Som cup- eller superadministratör väljer du själv om du vill spela i ett lag.'
        : 'Du behöver en godkänd lagplats för att anmäla lag till cuper och rapportera resultat.');
    }
    if (pending) {
      notes.push((active ? 'Lagbyte till ' : 'Ansökan till ') + pending.name + ' väntar på godkännande.');
    } else if (teams.some(t => t.id !== active?.id)) {
      button(active ? 'Ansök om lagbyte' : 'Gå med i ett lag', showMembershipRequest, !!active);
    }
    if (applications.length) notes.push('Nya lag som väntar på godkännande: ' + applications.map(a => a.proposed_name).join(', ') + '.');
    if (!active) button('Anmäl nytt lag', showNewTeamForm, !!teams.length);
    if (pending || applications.length || !active) button('Uppdatera status', () => loadTeamData(), true);
    info.textContent = notes.join('\n');
  }

  function showPlayerTeamLogo(teamId) {
    document.querySelectorAll('[data-player-team]').forEach(logo => {
      const updated = teamLogos.badge(teamId || '');
      updated.setAttribute('data-player-team', '');
      logo.replaceWith(updated);
    });
  }

  async function loadTeamData(onLogin = false) {
    const user = currentUserId();
    if (!user) return;
    const version = ++loadVersion;
    const [directory, memberships, applications] = await Promise.all([
      client.from('teams').select('*').order('name'),
      client.from('team_memberships').select('team_id,status').eq('user_id',user).in('status',['approved','pending']),
      client.from('team_applications').select('proposed_name').eq('requested_by',user).eq('status','pending')
    ]);
    if (user !== currentUserId() || version !== loadVersion) return;
    loadedUser = user;
    activeTeamId = null;
    if (directory.error || memberships.error) {
      showPlayerTeamLogo(null);
      showAffiliation(null,null,[],true);
      if (onLogin && !canCupAdmin()) go('myProfile',false);
      return;
    }
    teams = directory.data.filter(t => !t.archived_at);
    const findTeam = status => teams.find(t => t.id === memberships.data.find(m => m.status === status)?.team_id);
    const active = findTeam('approved');
    const pending = findTeam('pending');
    activeTeamId = active?.id || null;
    showPlayerTeamLogo(activeTeamId);
    renderDirectory();
    showAffiliation(active, pending, applications.data || []);
    document.dispatchEvent(new Event('player-team-loaded'));
    const routeTeam = new URLSearchParams(location.hash.slice(1)).get('team');
    if (onLogin && document.querySelector('#home.show')) {
      if (!playerReady()) go('myProfile',false);
      else if (routeTeam && teams.some(team => team.id === routeTeam)) await openTeam(routeTeam);
      else if (active) go('myTeam');
    }
  }

  function renderDirectory() {
    const section = document.getElementById('teams');
    if (!section) return;
    const previousSearch = section.querySelector('#directorySearch')?.value || '';
    section.innerHTML = `
      <section class="directory-panel" aria-labelledby="teamDirectoryTitle">
        <header class="directory-banner">
          <h1 class="heading" id="teamDirectoryTitle">Alla lag &amp; spelare</h1>
          <div class="directory-toolbar">
            <button type="button" class="btn" id="applyTeam">Anmäl nytt lag</button>
            <button type="button" class="btn light" id="requestTeamChange">Ansök om lagbyte</button>
          </div>
        </header>
        <div class="directory-list">
          <div class="directory-header">
            <label for="directorySearch">Sök lag eller ort
              <input id="directorySearch" type="search" placeholder="Sök lagnamn eller hemort" autocomplete="off">
            </label>
            <p id="directoryCount" role="status"></p>
          </div>
          <div id="teamDirectory" class="team-directory"></div>
        </div>
      </section>`;
    const managed = teams.filter(team => team.team_admin_user_id === currentUserId());
    if (managed.length) {
      const register = document.createElement('button');
      register.type = 'button';
      register.className = 'btn light';
      register.textContent = 'Anmäl till cup';
      register.onclick = () => showCupRegistration(managed);
      section.querySelector('.directory-toolbar').prepend(register);
    }
    const directory = section.querySelector('#teamDirectory');
    const search = section.querySelector('#directorySearch');
    const count = section.querySelector('#directoryCount');
    search.value = previousSearch;
    function showTeams() {
      const query = search.value.trim().toLocaleLowerCase('sv');
      const visibleTeams = teams.filter(team => [team.name,team.home_town].some(value =>
        value?.toLocaleLowerCase('sv').includes(query)));
      count.textContent = query ? visibleTeams.length + ' av ' + teams.length + ' lag' : teams.length + ' lag';
      directory.replaceChildren();
      if (!visibleTeams.length) {
        const empty = document.createElement('p');
        empty.className = 'directory-empty';
        empty.textContent = teams.length ? 'Inga lag matchar din sökning.' : 'Inga lag finns registrerade ännu.';
        directory.append(empty);
      }
      for (const team of visibleTeams) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'directory-card';
        const metadata = [team.home_town,team.founded_year && 'Grundat ' + team.founded_year].filter(Boolean).join(' · ');
        card.innerHTML = `<span class="directory-mark" aria-hidden="true">${teamLogos.html(team.id)}
          <span>${escape(team.name.slice(0,1).toUpperCase())}</span></span>
          <span class="directory-copy"><strong>${escape(team.name)}</strong>
          ${metadata ? `<small>${escape(metadata)}</small>` : ''}
          ${team.short_description ? `<span class="directory-description">${escape(team.short_description)}</span>` : ''}</span>
          <span class="directory-arrow" aria-hidden="true"><span>Visa lag</span> ›</span>`;
        card.onclick = () => openTeam(team.id);
        directory.append(card);
      }
    }
    search.oninput = showTeams;
    showTeams();
    section.querySelector('#applyTeam').onclick = showNewTeamForm;
    section.querySelector('#requestTeamChange').onclick = showMembershipRequest;
  }

  let profileLoadVersion = 0;
  async function openTeam(teamId) {
    const team = teams.find(item => item.id === teamId); if (!team) return;
    currentTeamId = teamId;
    const version = ++profileLoadVersion, user = currentUserId();
    const [membersResult, adminResult, requestsResult, styleResult] = await Promise.all([
      client.from('team_memberships').select('user_id,status,requested_at').eq('team_id', teamId).eq('status','approved'),
      client.from('user_profiles').select('id,full_name,started_year,batting_style').eq('id', team.team_admin_user_id).maybeSingle(),
      client.from('team_memberships').select('id,user_id,requested_at').eq('team_id', teamId).eq('status','pending'),
      client.from('team_appearance').select('theme,photo').eq('team_id',teamId).maybeSingle()
    ]);
    const ids = (membersResult.data || []).map(row => row.user_id);
    const { data: players } = ids.length ? await client.from('user_profiles').select('id,full_name,started_year,batting_style').in('id', ids).order('full_name') : {data:[]};
    const isTeamAdmin = team.team_admin_user_id === currentUserId() || canCupAdmin();
    const section = document.getElementById('teamProfile');
    if (version !== profileLoadVersion || user !== currentUserId()) return;
    section.innerHTML = `<div class="mt">${teamAppearanceView.banner(team,ids.length,escape,{primary:true})}<div class="toolbar"><button class="btn light" id="backToTeams">← Alla lag</button>${isTeamAdmin?'<button class="btn" id="editTeamData">Redigera laguppgifter</button>':''}</div><div class="mt-card team-profile-card"><p>${escape(team.short_description || 'Laget har inte lagt till någon beskrivning ännu.')}</p><p class="notice">Lagadministratör: ${escape(adminResult.data?.full_name || 'Ej utsedd')}</p></div>${isTeamAdmin?'<div class="mt-card" id="teamRequests"><h3>Väntande medlemsansökningar</h3><div id="teamRequestsList"></div></div>':''}<div class="mt-card"><h2>Lagets spelschema</h2><div data-team-fixtures>Hämtar matcher…</div></div><h2 class="section-title">Spelare</h2><div class="player-grid" id="teamPlayers"></div></div>`;
    teamAppearanceView.apply(section.querySelector('.mt'),styleResult.data);
    section.querySelector('#backToTeams').onclick = () => go('teams');
    if (isTeamAdmin) {
      const register = document.createElement('button');
      register.className = 'btn';
      register.textContent = 'Anmäl till cup';
      register.onclick = () => showCupRegistration([team]);
      const edit = section.querySelector('#editTeamData');
      edit.before(register);
      if (team.team_admin_user_id === currentUserId()) {
        const logoButton = document.createElement('button');
        logoButton.className = 'btn light';
        logoButton.textContent = 'Ändra laglogotyp';
        logoButton.onclick = () => teamLogos.edit(team);
        edit.before(logoButton);
      }
      section.querySelector('#editTeamData').onclick = () => showEditTeam(team);
      const reqs = requestsResult.data || [], host = section.querySelector('#teamRequestsList');
      if (!reqs.length) host.innerHTML = '<p class="notice">Inga väntande ansökningar.</p>';
      else {
        const { data: applicants } = await client.from('user_profiles').select('id,full_name').in('id', reqs.map(row=>row.user_id));
        reqs.forEach(req => {
          const applicant = (applicants||[]).find(p=>p.id===req.user_id), row = document.createElement('div'); row.className='approval-item';
          row.innerHTML=`<div><b>${escape(applicant?.full_name || 'Medlem')}</b><p class="notice">Vill gå med i ${escape(team.name)}</p></div><div class="approval-actions"><button class="btn">Godkänn</button><button class="btn light">Avslå</button></div>`;
          row.querySelectorAll('button')[0].onclick=()=>reviewMembership(req.id,'approved',teamId);
          row.querySelectorAll('button')[1].onclick=()=>reviewMembership(req.id,'rejected',teamId); host.append(row);
        });
      }
    }
    const list = section.querySelector('#teamPlayers');
    if (!players?.length) list.innerHTML = '<div class="card"><p>Inga godkända spelare ännu.</p></div>';
    (players||[]).forEach(player => {
      const card=document.createElement('article'); card.className='player-card';
      const initials=(player.full_name||'').split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase();
      card.innerHTML=`<div class="player-avatar" data-profile-photo="${escape(player.id)}">${escape(initials)}</div><div><b>${teamLogos.html(team.id)}${escape(player.full_name)}</b><small>${escape(player.batting_style||'Slagstil saknas')} · Började ${escape(player.started_year||'—')}</small></div>`;
      list.append(card);
    });
    if (version === profileLoadVersion && user === currentUserId()) {
      go('teamProfile');
      window.loadProfilePhotos?.(section);
      window.renderTeamFixtures(section.querySelector('[data-team-fixtures]'),client,teamId);
    }
  }

  async function showCupRegistration(options, cupId) {
    if (!window.requirePlayerTeam()) return;
    openModal(`<h2>Anmäl till cup</h2>
      <label class="field" for="registrationTeam">Lag</label>
      <select id="registrationTeam" ${options.length === 1 ? 'disabled' : ''}>
        ${options.map(t => `<option value="${escape(t.id)}">${escape(t.name)}</option>`).join('')}
      </select>
      <label class="field" for="registrationCup">Cup</label>
      <select id="registrationCup" disabled><option>Hämtar cuper…</option></select>
      <p role="status"></p>
      <div class="modal-actions"><button class="btn light">Avbryt</button>
      <button class="btn" disabled>Skicka anmälan</button></div>`);
    const teamSelect = modalBody.querySelector('#registrationTeam');
    const cupSelect = modalBody.querySelector('#registrationCup');
    const status = modalBody.querySelector('[role=status]');
    const [cancel, submit] = modalBody.querySelectorAll('button');
    cancel.onclick = closeModal;
    const selectedTeam = () => options.find(team => team.id === teamSelect.value);
    try {
      const {data, error} = await client.from('cups').select('id,name,year,max_teams')
        .eq('status','registration_open').order('year').order('name');
      if (error) throw error;
      const cups = (data || []).filter(cup => !cupId || cup.id === cupId);
      if (!cups.length) {
        cupSelect.replaceChildren(new Option('Inga öppna cuper'));
        status.textContent = 'Ingen cup tar emot anmälningar just nu.';
        return;
      }
      const {data: registrations, error: registrationError} = await client.from('cup_registrations')
        .select('cup_id,team_id,requested_team_name,status')
        .in('cup_id', cups.map(c => c.id)).in('status', ['pending','approved']);
      if (registrationError) throw registrationError;

      function renderChoices() {
        const team = selectedTeam();
        cupSelect.replaceChildren();
        for (const cup of cups) {
          const active = registrations.filter(r => r.cup_id === cup.id);
          const existing = active.find(r => r.team_id === team.id ||
            r.requested_team_name.trim().toLowerCase() === team.name.trim().toLowerCase());
          const free = cup.max_teams - active.length;
          const note = existing ? (existing.status === 'approved' ? 'Godkänd' : 'Inväntar beslut')
            : free <= 0 ? 'Fulltecknad' : free === 1 ? '1 plats kvar' : free + ' platser kvar';
          const option = new Option(`${cup.name} (${cup.year}) · ${note}`, cup.id);
          option.disabled = !!existing || free <= 0;
          cupSelect.add(option);
        }
        const first = [...cupSelect.options].findIndex(o => !o.disabled);
        cupSelect.selectedIndex = Math.max(0, first);
        cupSelect.disabled = submit.disabled = first < 0;
        status.textContent = first < 0
          ? 'Laget är redan anmält eller så är cupen full. ' + [...cupSelect.options].map(o => o.text).join(' • ')
          : 'Arrangören granskar anmälan innan laget får en plats.';
      }
      teamSelect.onchange = renderChoices;
      renderChoices();
      submit.onclick = async () => {
        if (submit.disabled) return;
        const team = selectedTeam();
        const cup = cups.find(c => c.id === cupSelect.value);
        submit.disabled = teamSelect.disabled = cupSelect.disabled = true;
        status.textContent = 'Skickar anmälan…';
        try {
          const {error} = await client.rpc('submit_team_cup_registration', {
            target_cup_id: cup.id, target_team_id: team.id
          });
          if (error) throw error;
        } catch (error) {
          const messages = {
            'Registration is closed': 'Anmälan har stängt.',
            'This cup has reached its team limit': 'Cupen är fulltecknad.',
            'This team already has an active registration for this cup': 'Laget är redan anmält till cupen.'
          };
          status.textContent = messages[error.message] || 'Kunde inte skicka anmälan. ' + error.message;
          teamSelect.disabled = options.length === 1;
          submit.disabled = cupSelect.disabled = false;
          return;
        }
        status.textContent = `${team.name} är anmält till ${cup.name} (${cup.year}). Inväntar arrangörens godkännande.`;
        submit.remove();
        cancel.textContent = 'Klar';
        document.dispatchEvent(new CustomEvent('cup-registration-sent', {detail: cup.id}));
      };
    } catch (error) {
      cupSelect.replaceChildren(new Option('Cuperna kunde inte hämtas'));
      status.textContent = 'Försök igen om en stund. ' + error.message;
    }
  }

  function showMembershipRequest() {
    const available = teams.filter(t => t.id !== activeTeamId);
    if (!available.length) return notify('Det finns inga andra lag att ansöka till än.');
    openModal(`<h2>Ansök om lagmedlemskap</h2><p>Lagets administratör behöver godkänna din ansökan.</p><label class="field">Välj lag</label><select id="membershipTeam">${available.map(t=>`<option value="${t.id}">${escape(t.name)}</option>`).join('')}</select><div id="teamFormError" class="auth-error"></div><div class="modal-actions"><button class="btn light" id="cancelTeamForm">Avbryt</button><button class="btn" id="sendMembershipRequest">Skicka ansökan</button></div>`);
    modalBody.querySelector('#cancelTeamForm').onclick=closeModal;
    modalBody.querySelector('#sendMembershipRequest').onclick=async()=>{
      const {error}=await client.rpc('request_team_membership',{target_team_id:modalBody.querySelector('#membershipTeam').value});
      if(error){modalBody.querySelector('#teamFormError').textContent=error.message;return;}
      closeModal(); await loadTeamData(); notify('Ansökan skickad till lagets administratör.');
    };
  }

  function showNewTeamForm() {
    openModal('<h2>Anmäl nytt lag</h2><p>Du kan ansöka om flera lag med olika namn. Du blir administratör för varje godkänt lag, men spelar bara i ett. Om du redan spelar i ett lag behåller du din plats där.</p><label class="field">Lagnamn</label><input id="newTeamName" maxlength="80"><label class="field">Kort beskrivning</label><textarea id="newTeamDescription" maxlength="500" rows="3"></textarea><label class="field">Hemort</label><input id="newTeamTown" maxlength="100"><label class="field">Vilket år bildades laget?</label><input id="newTeamYear" type="number" min="1900" max="${new Date().getFullYear()}"><div id="teamFormError" class="auth-error"></div><div class="modal-actions"><button class="btn light" id="cancelTeamForm">Avbryt</button><button class="btn" id="sendTeamApplication">Skicka ansökan</button></div>');
    modalBody.querySelector('#cancelTeamForm').onclick=closeModal;
    modalBody.querySelector('#sendTeamApplication').onclick=async()=>{
      const year=modalBody.querySelector('#newTeamYear').value;
      const {error}=await client.rpc('submit_team_application',{proposed_name:modalBody.querySelector('#newTeamName').value.trim(),short_description:modalBody.querySelector('#newTeamDescription').value.trim(),founded_year:year?Number(year):null,home_town:modalBody.querySelector('#newTeamTown').value.trim()});
      if(error){modalBody.querySelector('#teamFormError').textContent=error.message;return;}
      closeModal(); await loadTeamData(); notify('Lagansökan skickad för granskning.');
    };
  }

  function showEditTeam(team) {
    openModal(`<h2>Redigera laguppgifter</h2><label class="field">Lagnamn</label><input id="editTeamName" maxlength="80" value="${escape(team.name)}"><label class="field">Kort beskrivning</label><textarea id="editTeamDescription" maxlength="500" rows="3">${escape(team.short_description||'')}</textarea><label class="field">Hemort</label><input id="editTeamTown" maxlength="100" value="${escape(team.home_town||'')}"><label class="field">Vilket år bildades laget?</label><input id="editTeamYear" type="number" min="1900" max="${new Date().getFullYear()}" value="${escape(team.founded_year||'')}"><div id="teamFormError" class="auth-error"></div><div class="modal-actions"><button class="btn light" id="cancelTeamForm">Avbryt</button><button class="btn" id="saveTeamProfile">Spara</button></div>`);
    modalBody.querySelector('#cancelTeamForm').onclick=closeModal;
    modalBody.querySelector('#saveTeamProfile').onclick=async()=>{
      const yr=modalBody.querySelector('#editTeamYear').value;
      const {error}=await client.rpc('admin_update_team_profile',{target_team_id:team.id,new_name:modalBody.querySelector('#editTeamName').value.trim(),new_short_description:modalBody.querySelector('#editTeamDescription').value.trim(),new_founded_year:yr?Number(yr):null,new_home_town:modalBody.querySelector('#editTeamTown').value.trim()});
      if(error){modalBody.querySelector('#teamFormError').textContent=error.message;return;}
      closeModal(); await loadTeamData(); await openTeam(team.id);
    };
  }

  async function reviewMembership(id, decision, teamId) {
    const {error}=await client.rpc('admin_review_team_membership',{target_membership_id:id,decision,review_note:null});
    if(error){notify('Kunde inte spara beslutet: '+error.message);return;}
    await loadTeamData(); await openTeam(teamId);
  }

  window.showMyTeam = () => window.renderMyTeam({
    client, currentUserId, canCupAdmin, escape, openTeam, showMembershipRequest,
    register: team => showCupRegistration([team])
  });
  document.addEventListener('cup-registration-sent', () => {
    if (document.querySelector('#myTeam.show')) window.showMyTeam();
  });
  window.registerManagedTeam = cupId => {
    const managed = teams.filter(team => team.team_admin_user_id === currentUserId() || canCupAdmin());
    if (!managed.length) return notify('Bara lagadministratören eller arrangören kan anmäla laget.');
    showCupRegistration(managed,cupId);
  };
  window.getPlayerTeamId = playerTeam;
  window.canReportForMatch = match => canCupAdmin() || (!!playerTeam() && [match.home_team_id,match.away_team_id].includes(playerTeam()));
  window.loadTeamData = loadTeamData;
  window.openTeam = openTeam;
  document.getElementById('requestTeamChange')?.addEventListener('click',showMembershipRequest);
  if (currentUserId()) loadTeamData();
  client.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') {
      ++loadVersion;
      teams = [];
      loadedUser = '';
      activeTeamId = null;
      showPlayerTeamLogo(null);
    }
  });
})();
