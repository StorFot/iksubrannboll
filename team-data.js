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

  async function loadTeamData() {
    if (!currentUserId()) return;
    const { data, error } = await client.from('teams')
      .select('id,name,team_admin_user_id,short_description,founded_year,home_town')
      .order('name');
    if (error) { console.error('Kunde inte läsa lag:', error.message); return; }
    teams = data || [];
    renderDirectory();
    const [{ data: pendingMembership }, { data: activeMembership }] = await Promise.all([
      client.from('team_memberships').select('team_id,status').eq('user_id', currentUserId()).eq('status','pending').maybeSingle(),
      client.from('team_memberships').select('team_id,status').eq('user_id', currentUserId()).eq('status','approved').maybeSingle()
    ]);
    const membership = pendingMembership || activeMembership;
    const profileTeam = document.getElementById('profileTeamName');
    if (profileTeam) profileTeam.textContent = membership?.status === 'pending'
      ? 'Inväntar godkännande'
      : (teams.find(team => team.id === membership?.team_id)?.name || 'Ej tilldelat');
    const routeTeam = new URLSearchParams(location.hash.slice(1)).get('team');
    if (routeTeam && teams.some(team => team.id === routeTeam)) await openTeam(routeTeam);
  }

  function renderDirectory() {
    const section = document.getElementById('teams');
    if (!section) return;
    section.innerHTML = '<div class="eyebrow">Lagsida</div><h1 class="heading">Lag &amp; spelare</h1><p class="sub">Lag och spelarrelationer från föreningens databas.</p><div class="toolbar"><button class="btn light" id="applyTeam">Anmäl nytt lag</button><button class="btn light" id="requestTeamChange">Ansök om lagbyte</button></div><div id="teamDirectory" class="team-directory"></div>';
    const directory = section.querySelector('#teamDirectory');
    if (!teams.length) directory.innerHTML = '<div class="card"><p>Inga lag finns registrerade ännu. Anmäl ett lag så kan huvudadministratören granska det.</p></div>';
    teams.forEach(team => {
      const card = document.createElement('button'); card.type = 'button'; card.className = 'card team-directory-card';
      card.innerHTML = `<span class="team-directory-mark">${escape(team.name.slice(0,1).toUpperCase())}</span><span><b>${escape(team.name)}</b><small>${escape(team.home_town || 'Hemort saknas')} · ${escape(team.founded_year || 'Startår saknas')}</small><small>${escape(team.short_description || 'Ingen beskrivning ännu.')}</small></span><span class="team-card-arrow">→</span>`;
      card.onclick = () => openTeam(team.id); directory.append(card);
    });
    section.querySelector('#applyTeam').onclick = showNewTeamForm;
    section.querySelector('#requestTeamChange').onclick = showMembershipRequest;
  }

  async function openTeam(teamId) {
    const team = teams.find(item => item.id === teamId); if (!team) return;
    currentTeamId = teamId;
    const [membersResult, adminResult, requestsResult] = await Promise.all([
      client.from('team_memberships').select('user_id,status,requested_at').eq('team_id', teamId).eq('status','approved'),
      client.from('user_profiles').select('id,full_name,started_year,batting_style').eq('id', team.team_admin_user_id).maybeSingle(),
      client.from('team_memberships').select('id,user_id,requested_at').eq('team_id', teamId).eq('status','pending')
    ]);
    const ids = (membersResult.data || []).map(row => row.user_id);
    const { data: players } = ids.length ? await client.from('user_profiles').select('id,full_name,started_year,batting_style').in('id', ids).order('full_name') : {data:[]};
    const isTeamAdmin = team.team_admin_user_id === currentUserId() || canCupAdmin();
    const section = document.getElementById('teamProfile');
    section.innerHTML = `<div class="eyebrow">Lagprofil</div><h1 class="heading">${escape(team.name)}</h1><p class="sub">${escape(team.home_town || 'Hemort saknas')} · Grundat ${escape(team.founded_year || '—')}</p><div class="toolbar"><button class="btn light" id="backToTeams">← Alla lag</button>${isTeamAdmin?'<button class="btn" id="editTeamData">Redigera laguppgifter</button>':''}<span class="pill">${(players||[]).length}/13 spelare</span></div><div class="card team-profile-card"><p>${escape(team.short_description || 'Laget har inte lagt till någon beskrivning ännu.')}</p><p class="notice">Lagadministratör: ${escape(adminResult.data?.full_name || 'Ej utsedd')}</p></div>${isTeamAdmin?'<div class="card" id="teamRequests"><h3>Väntande medlemsansökningar</h3><div id="teamRequestsList"></div></div>':''}<h2 class="section-title">Spelare</h2><div class="player-grid" id="teamPlayers"></div>`;
    section.querySelector('#backToTeams').onclick = () => go('teams');
    if (isTeamAdmin) {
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
      card.innerHTML=`<div class="player-avatar">${escape(initials)}</div><div><b>${escape(player.full_name)}</b><small>${escape(player.batting_style||'Slagstil saknas')} · Började ${escape(player.started_year||'—')}</small></div>`;
      list.append(card);
    });
    go('teamProfile');
  }

  function showMembershipRequest() {
    if (!teams.length) return notify('Det finns inga lag att ansöka till än.');
    openModal(`<h2>Ansök om lagmedlemskap</h2><p>Lagets administratör behöver godkänna din ansökan.</p><label class="field">Välj lag</label><select id="membershipTeam">${teams.map(t=>`<option value="${t.id}">${escape(t.name)}</option>`).join('')}</select><div id="teamFormError" class="auth-error"></div><div class="modal-actions"><button class="btn light" id="cancelTeamForm">Avbryt</button><button class="btn" id="sendMembershipRequest">Skicka ansökan</button></div>`);
    modalBody.querySelector('#cancelTeamForm').onclick=closeModal;
    modalBody.querySelector('#sendMembershipRequest').onclick=async()=>{
      const {error}=await client.rpc('request_team_membership',{target_team_id:modalBody.querySelector('#membershipTeam').value});
      if(error){modalBody.querySelector('#teamFormError').textContent=error.message;return;}
      closeModal(); await loadTeamData(); notify('Ansökan skickad till lagets administratör.');
    };
  }

  function showNewTeamForm() {
    openModal('<h2>Anmäl nytt lag</h2><p>Huvudadministratören granskar ansökan. Vid godkännande blir du lagets administratör.</p><label class="field">Lagnamn</label><input id="newTeamName" maxlength="80"><label class="field">Kort beskrivning</label><textarea id="newTeamDescription" maxlength="500" rows="3"></textarea><label class="field">Hemort</label><input id="newTeamTown" maxlength="100"><label class="field">Vilket år bildades laget?</label><input id="newTeamYear" type="number" min="1900" max="${new Date().getFullYear()}"><div id="teamFormError" class="auth-error"></div><div class="modal-actions"><button class="btn light" id="cancelTeamForm">Avbryt</button><button class="btn" id="sendTeamApplication">Skicka ansökan</button></div>');
    modalBody.querySelector('#cancelTeamForm').onclick=closeModal;
    modalBody.querySelector('#sendTeamApplication').onclick=async()=>{
      const year=modalBody.querySelector('#newTeamYear').value;
      const {error}=await client.rpc('submit_team_application',{proposed_name:modalBody.querySelector('#newTeamName').value.trim(),short_description:modalBody.querySelector('#newTeamDescription').value.trim(),founded_year:year?Number(year):null,home_town:modalBody.querySelector('#newTeamTown').value.trim()});
      if(error){modalBody.querySelector('#teamFormError').textContent=error.message;return;}
      closeModal(); notify('Lagansökan skickad för granskning.');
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

  window.loadTeamData = loadTeamData;
  window.openTeam = openTeam;
  document.getElementById('requestTeamChange')?.addEventListener('click',showMembershipRequest);
  if (currentUserId()) loadTeamData();
  client.auth.onAuthStateChange((_event, session)=>{ if(session?.user) setTimeout(loadTeamData,0); });
})();
