/* Supabase-backed cup registrations, fixtures, results, standings and playoffs. */
(() => {
  const state = { cups: [], cupId: '', registrations: [], matches: [], standings: [], reports: [], advancement: [], teams: new Map(), userId: '', role: 'member', busy: false };
  const groupOptions = ['A','B','C','D','E','F','G','H'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const isAdmin = () => ['cup_admin','super_admin'].includes(state.role);
  const activeCup = () => state.cups.find(c => c.id === state.cupId) || null;
  const msg = (text, kind='info') => {
    let node = document.getElementById('cupDataNotice');
    if (!node) { node = document.createElement('div'); node.id = 'cupDataNotice'; node.className = 'cup-data-notice'; document.querySelector('.main')?.prepend(node); }
    node.textContent = text; node.dataset.kind = kind; node.hidden = !text;
  };
  let lastUpdated = 0;
  let latestLoad = null;
  let loadedCupId = '';
  let cupLoadVersion = 0;
  const refreshControls = () => `<div class="cup-data-inline"><button type="button" class="btn light" data-action="refresh-cup">Uppdatera</button><small class="cup-data-muted">Senast uppdaterad ${lastUpdated ? dateLabel(lastUpdated) : '—'}</small></div>`;
  const cupSelect = (className='cup-data-select') => `<label class="cup-data-cup-select">Cup <select class="${className}" data-action="select-cup">${state.cups.map(c => `<option value="${esc(c.id)}" ${c.id===state.cupId?'selected':''}>${esc(c.name)} · ${c.year}</option>`).join('')}</select></label>`;
  const statusText = status => ({draft:'Förberedelse',registration_open:'Anmälan öppen',in_progress:'Pågår',complete:'Avslutad',cancelled:'Inställd',pending:'Väntar',reported:'Rapporterad',confirmed:'Bekräftad',disputed:'Omstridd',approved:'Godkänt',rejected:'Avslagen',withdrawn:'Avhoppat'}[status] || status || '—');
  const cupHeader = (title, intro='', showSelector=true) => `<div class="cup-data-head"><div><div class="eyebrow">Sommarsäsong ${activeCup()?.year || new Date().getFullYear()}</div><h1 class="heading">${title}</h1>${intro?`<p class="sub">${intro}</p>`:''}</div>${showSelector && state.cups.length?cupSelect():''}${['Spelschema & resultat','Tabell & slutspel'].includes(title) ? refreshControls() : ''}</div>`;
  function cupLoadError(text) {
    msg(text, 'error');
    const notice = document.getElementById('cupDataNotice');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn light';
    retry.dataset.action = 'refresh-cup';
    retry.textContent = 'Försök igen';
    notice.append(' ', retry);
  }
  const empty = text => `<div class="card empty">${esc(text)}</div>`;
  const statusPill = status => `<span class="cup-data-pill" data-state="${esc(status)}">${esc(statusText(status))}</span>`;
  const groupSelect = (value='', action='set-group', registrationId='') => `<select class="select" data-action="${action}" ${registrationId?`data-registration="${esc(registrationId)}"`:''}>${groupOptions.map(g=>`<option value="Grupp ${g}" ${value===`Grupp ${g}`?'selected':''}>Grupp ${g}</option>`).join('')}</select>`;
  const teamSelect = (teamId, matchId, side, groupName) => {const options=state.registrations.filter(r=>r.status==='approved'&&r.team_id&&(!groupName||r.group_name===groupName));return `<select aria-label="${side==='home'?'Hemmalag':'Bortalag'}" data-match-${side}="${esc(matchId)}"><option value="">Välj lag</option>${options.map(r=>`<option value="${esc(r.team_id)}" ${r.team_id===teamId?'selected':''}>${esc(r.requested_team_name)}</option>`).join('')}</select>`};
  const dateLabel = value => value ? new Date(value).toLocaleString('sv-SE',{
    timeZone:'Europe/Stockholm',dateStyle:'short',timeStyle:'short'
  }) : 'Tid meddelas';
  const toLocalInput = value => value ? cupClock.local(Date.parse(value)) : '';
  function manualMatchTime(value) {
    if (!value) return null;
    const time = cupClock.timestamp(value);
    if (!Number.isFinite(time)) throw Error('Välj en giltig svensk matchtid.');
    return new Date(time).toISOString();
  }
  function installStyles() {
    const style = document.createElement('style'); style.textContent = `
      .cup-data-notice{margin:0 0 16px;padding:11px 14px;border:1px solid #f1d2bc;border-radius:10px;background:var(--orange-tint);color:var(--site-orange);font-size:13px}.cup-data-notice[hidden]{display:none}.cup-data-notice[data-kind=error]{background:#fff3f1;border-color:#efc4bb;color:#9b3525}.cup-data-notice[data-kind=success]{background:#f0f8f2;border-color:#cfe4d2;color:#356a42}
      .cup-data-head{display:flex;justify-content:space-between;align-items:end;gap:14px;flex-wrap:wrap;margin-bottom:18px}.cup-data-cup-select{display:flex;align-items:center;gap:8px;font-size:12px;color:#77736e}.cup-data-cup-select select{max-width:250px}.cup-data-nav{display:flex;gap:8px;flex-wrap:wrap;margin:15px 0 20px}.cup-data-nav button{border:1px solid #e7e5e2;background:white;color:#6b6259;padding:9px 13px;border-radius:9px;font:600 12px 'DM Sans';cursor:pointer}.cup-data-nav button.active,.cup-data-nav button:hover{background:var(--site-orange);border-color:var(--site-orange);color:white}.cup-data-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:13px}.cup-data-card{background:#fff;border:1px solid #e7e5e2;border-radius:14px;padding:18px}.cup-data-card h3{margin:0 0 7px;font:600 18px 'Space Grotesk'}.cup-data-card p{color:#77736e;font-size:12px;line-height:1.55}.cup-data-card .cup-data-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.cup-data-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px;margin:12px 0 20px}.cup-data-kpi{padding:14px 16px;background:#fff;border:1px solid #e7e5e2;border-radius:12px}.cup-data-kpi b{display:block;font:600 22px 'Space Grotesk';color:var(--action)}.cup-data-kpi span{font-size:11px;color:#77736e}.cup-data-panel{margin:14px 0;background:#fff;border:1px solid #e7e5e2;border-radius:14px;padding:18px}.cup-data-panel h2{font:600 20px 'Space Grotesk';margin:0 0 13px}.cup-data-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-top:1px solid #eff0ec}.cup-data-row:first-of-type{border-top:0}.cup-data-row strong{font-size:13px}.cup-data-row small{display:block;color:#77736e;margin-top:3px;font-size:11px}.cup-data-inline{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.cup-data-inline input,.cup-data-inline select,.cup-data-form input{border:1px solid #e7e5e2;border-radius:8px;padding:9px 10px;font:13px 'DM Sans';background:#fff;color:#292724}.cup-data-inline input[type=datetime-local]{max-width:205px}.cup-data-inline input[type=text]{max-width:120px}.cup-data-form{display:flex;gap:9px;flex-wrap:wrap;align-items:end}.cup-data-form label{display:flex;flex-direction:column;gap:5px;font-size:11px;color:#77736e}.cup-data-form input{min-width:220px}.cup-data-team{font-weight:600}.cup-data-score{font:600 16px 'Space Grotesk';white-space:nowrap}.cup-data-table-wrap{overflow:auto}.cup-data-table{width:100%;border-collapse:collapse;font-size:12px}.cup-data-table th,.cup-data-table td{text-align:left;padding:10px 8px;border-bottom:1px solid #eff0ec;white-space:nowrap}.cup-data-table th{color:#77736e;font-weight:600}.cup-data-table td:first-child{font-weight:700;color:var(--action)}.cup-data-bracket{display:flex;gap:12px;overflow:auto;padding:8px 0}.cup-data-round{min-width:205px;flex:1}.cup-data-round h3{font-size:12px;color:var(--action)}.cup-data-game{background:#fffaf6;border:1px solid #f0d7c3;border-left:3px solid var(--site-orange);border-radius:9px;padding:10px;margin:9px 0;font-size:12px;min-height:60px}.cup-data-game small{display:block;color:#77736e;margin-top:4px}.cup-data-pill{display:inline-block;background:#f3f3f2;color:#665d53;padding:5px 8px;border-radius:14px;font-size:10px;font-weight:700}.cup-data-pill[data-state=approved],.cup-data-pill[data-state=confirmed],.cup-data-pill[data-state=complete]{background:#edf5ee;color:#356a42}.cup-data-pill[data-state=pending],.cup-data-pill[data-state=reported],.cup-data-pill[data-state=draft]{background:var(--orange-tint);color:var(--action)}.cup-data-muted{font-size:11px;color:#77736e}.cup-data-busy{opacity:.6;pointer-events:none}.cup-data-group-board{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.cup-data-group-drop{min-height:110px;padding:10px;border:1px dashed var(--site-orange);border-radius:10px;background:#fffaf6}.cup-data-group-drop.dragover{outline:2px solid var(--site-orange);background:var(--orange-tint)}.cup-data-group-drop h3{display:flex;justify-content:space-between;margin:0 0 7px;font:600 14px 'Space Grotesk';color:var(--action)}.cup-data-group-drop h3 small{font:11px 'DM Sans';color:#77736e}.cup-data-group-team{display:flex;gap:8px;align-items:center;margin:5px 0;padding:8px 9px;border:1px solid #e7e5e2;border-radius:8px;background:#fff;cursor:grab;font-size:12px}.cup-data-group-team span{color:var(--action)}.cup-data-group-team.dragging,.cup-data-playoff-slot.dragging{opacity:.45}.cup-data-match-editor{display:flex;flex-wrap:wrap;align-items:center;gap:7px;width:100%;margin-top:7px}.cup-data-match-editor select,.cup-data-match-editor input{max-width:210px;border:1px solid #e7e5e2;border-radius:8px;padding:8px 9px;font:12px 'DM Sans';background:#fff;color:#292724}.cup-data-match-editor input[type=datetime-local]{max-width:205px}.cup-data-playoff-slot{display:block;margin:4px 0;padding:8px;border:1px solid #e7e5e2;border-radius:7px;background:#fff;font-size:11px}.cup-data-playoff-slot.editable{cursor:grab;border-style:dashed;border-color:var(--site-orange)}.cup-data-playoff-slot.dragover{outline:2px solid var(--site-orange);background:var(--orange-tint)}@media(max-width:600px){.cup-data-row{align-items:flex-start;flex-direction:column}.cup-data-form input{min-width:100%}.cup-data-cup-select{width:100%}.cup-data-cup-select select{flex:1;max-width:none}}`;
    document.head.append(style);
  }
  function route(id) { go(id); }

  function addDrawControls(root) {
    const cup = activeCup();
    const demo = document.createElement('button');
    demo.className = 'btn light';
    demo.textContent = 'Prova demolottning';
    demo.onclick = window.openDemoDraw;
    const tools = document.createElement('div');
    tools.className = 'lot-tools';
    tools.append(demo);
    root.querySelector('.cup-data-head').after(tools);
    if (!cup) return;
    if (loadedCupId !== cup.id) return;
    const teams = state.registrations.filter(r => r.status === 'approved');
    const box = document.createDocumentFragment();
    const schedule = state.matches.some(m => m.phase === 'group');
    const locked = ['complete','cancelled'].includes(cup.status) ||
      state.matches.some(m => m.phase !== 'group' || m.result_status !== 'pending' || m.home_score != null || m.away_score != null) ||
      state.reports.some(r => r.decision_status !== 'rejected');
    const publish = async assignments => {
      const {error} = await supabaseClient.rpc('admin_publish_draw',{
        target_cup:cup.id,assignments,rebuild_schedule:schedule
      });
      if (error) throw error;
      let scheduleError;
      if (!schedule) {
        const {error} = await supabaseClient.rpc('admin_generate_group_schedule',{target_cup_id:cup.id});
        scheduleError = error;
      }
      if (state.cupId === cup.id) await refresh();
      if (scheduleError) {
        const detail = 'Grupperna sparades för ' + cup.name + '. Spelschemat kunde inte skapas. Försök igen via Arrangörsadmin.';
        msg(detail, 'error');
        return detail;
      }
      const detail = 'Grupper och spelschema sparades för ' + cup.name + '. Slutspelsträdet skapas när alla gruppresultat har bekräftats.';
      msg(detail,'success');
      return detail;
    };
    function button(label,replay) {
      const btn = document.createElement('button');
      btn.className = replay ? 'btn light' : 'btn';
      btn.textContent = label;
      btn.onclick = () => {
        if (state.cupId === cup.id && loadedCupId === cup.id)
          window.openCupDraw({cup,teams,schedule,publish,replay});
      };
      box.append(btn);
    }
    if (isAdmin()) {
      if (locked) box.textContent = 'Lottningen är låst eftersom cupen är avslutad, inställd eller har resultat eller slutspel.';
      else if (teams.length < 2) box.textContent = 'Godkänn minst två lag för att starta lottningen.';
      else button('Lotta grupper', false);
    }
    if (teams.length >= 2 && teams.every(t => t.group_name)) button('Spela upp gruppindelningen',true);
    tools.prepend(box);
  }

  function cupOverview(stats, cup = activeCup()) {
    if (!cup) return '';
    return `<div class="standings-banner"><div><p>${cup.id ? 'Vald cup' : 'Cupöversikt'}</p><h2>${esc(cup.name)}</h2></div>
      <dl>${stats.map(([label,value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></div>`;
  }
  function pdfButtons(kind) {
    return `<div class="lot-tools">
      <button class="btn light" data-action="download-cup-pdf" data-kind="${kind}">Ladda ner PDF</button>
      <button class="btn" data-action="publish-cup-pdf" data-kind="${kind}">Publicera PDF</button>
    </div>`;
  }
  function drawGroups() {
    const groups = new Map();
    for (const entry of state.registrations.filter(entry => entry.status === 'approved' && entry.group_name?.trim())) {
      const group = entry.group_name.trim();
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(entry.requested_team_name);
    }
    return [...groups].sort(([a],[b]) => a.localeCompare(b,'sv',{numeric:true}));
  }
  function playoffMatches() {
    return state.matches.filter(m => m.phase === 'playoff')
      .sort((a,b) => (a.playoff_round||0)-(b.playoff_round||0) || (a.bracket_position||0)-(b.bracket_position||0));
  }
  function playoffRound(match) {
    return match.round_name || `Runda ${match.playoff_round}`;
  }
  async function exportCupPdf(kind, publish) {
    const cup = activeCup();
    if (!isAdmin() || !cup || loadedCupId !== cup.id) return;
    const label = kind === 'groups' ? 'Gruppindelning' : 'Slutspelsträd';
    const sections = kind === 'groups' ? drawGroups().map(([name,teams]) => ({
      name, rows:[...teams,...state.matches.filter(match => match.phase === 'group' && match.group_name === name).map(match =>
        `${state.teams.get(match.home_team_id)?.name || 'Lag ej tilldelat'} – ${state.teams.get(match.away_team_id)?.name || 'Lag ej tilldelat'} · ${cupSchedule.matchLocation(match,activeCup()?.field_map)}`)]
    })) : [];
    if (kind === 'playoff') {
      const matches = playoffMatches();
      for (const [index, round] of [...new Set(matches.map(playoffRound))].entries()) {
        const name = round || `Omgång ${index+1}`;
        const rows = matches.filter(match => playoffRound(match) === round).map(match => {
          const home = state.teams.get(match.home_team_id)?.name || 'Lag ej tilldelat';
          const away = state.teams.get(match.away_team_id)?.name || 'Lag ej tilldelat';
          const result = match.result_status === 'confirmed' ? `${match.home_score} – ${match.away_score}` : statusText(match.result_status);
          return `${home} – ${away}  ·  ${result}` +
            '  ·  ' + cupSchedule.matchLocation(match,activeCup()?.field_map);
        });
        sections.push({name,rows});
      }
    }
    if (!sections.length) return;
    const user = state.userId;
    const pdf = await window.createCupPdf({cup,label,sections});
    if (!isAdmin() || state.userId !== user || loadedCupId !== cup.id) return;
    if (publish) {
      window.openConnectedNewsEditor({
        title: `${label} – ${cup.name}`,
        message: `Här är ${label.toLocaleLowerCase('sv-SE')} för ${cup.name}.`,
        pdf
      });
    } else {
      const url = URL.createObjectURL(pdf);
      const link = document.createElement('a');
      link.href = url;
      link.download = pdf.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  }
  function renderDraw() {
    const root = document.getElementById('draw');
    const registrations = state.registrations.filter(r => r.status === 'approved');
    const groups = new Map();
    for (const entry of registrations) {
      const group = entry.group_name || 'Väntar på gruppindelning';
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(entry);
    }
    const cards = [...groups].sort(([a],[b]) => a.localeCompare(b,'sv',{numeric:true}))
      .map(([group,names]) => `<article class="cup-data-card draw-group"><div class="standings-group-head"><h3>${esc(group)}</h3><span>${names.length} lag</span></div>
        <ul>${names.map(team => `<li>${teamLogos.html(team.team_id)}${esc(team.requested_team_name)}</li>`).join('')}</ul>${groupSchedule(group)}</article>`).join('');
    root.innerHTML = cupHeader('Lottning & grupper','Välj cup i listan. Här visas cupens godkända lag och grupper.') +
      cupOverview([['Godkända lag',registrations.length],['Grupper',[...groups.keys()].filter(name => name !== 'Väntar på gruppindelning').length]]) +
      (isAdmin() && loadedCupId === state.cupId && drawGroups().length ? pdfButtons('groups') : '') +
      (cards ? `<div class="cup-data-grid">${cards}</div>` : empty('Inga lag är godkända för den här cupen ännu.')) +
      '<button class="btn light" data-route="matches">Visa spelschema →</button>';
    addDrawControls(root);
  }
  const cupFieldOverview = id => `<section class="cup-data-panel" id="${id}" hidden>
    <h2>Spelplaner på Mariehemsängarna</h2><p>Illustrerad översiktskarta · ej skalenlig</p>
    <div class="field-map-gallery"></div></section>`;
  function showCupFieldOverview(id,cup) {
    const overview = document.getElementById(id);
    const gallery = overview.querySelector('.field-map-gallery');
    cupFieldMap.show(gallery,cup.field_map,cup.planned_fields ?? 1,cup.name);
    overview.hidden = gallery.hidden;
  }
  function renderCupInformation() {
    const cup = activeCup();
    const date = cup?.event_start_local?.replace('T',' ').slice(0,16);
    document.getElementById('about').innerHTML = cupHeader('Cupinformation') + (cup ?
      `<article class="card info-connected"><h2>${esc(cup.name)}</h2><p>${statusPill(cup.status)}</p>
      <dl><dt>Datum och första matchstart</dt><dd>${date ? esc(date) + ' (svensk tid)' : 'Meddelas senare'}</dd>
      ${cup.venue_name ? '<dt>Spelplats</dt><dd>' + esc(cup.venue_name) + '</dd>' : ''}
      <dt>Max antal lag</dt><dd>${cup.max_teams || 25}</dd></dl></article>${cupFieldOverview('cupFieldsOverview')}` : empty('Välj en cup för att se information.'));
    if (cup) showCupFieldOverview('cupFieldsOverview',cup);
    document.getElementById('contact').innerHTML = cupHeader('Kontakt') + (cup ?
      `<article class="card info-connected"><h2>Arrangör för ${esc(cup.name)}</h2>
      <p>${cup.contact_email ? `<a href="mailto:${encodeURIComponent(cup.contact_email)}">${esc(cup.contact_email)}</a>` : 'Arrangören har ännu inte lagt in en kontaktadress.'}</p>
      ${cup.venue_name ? '<p>Spelplats: ' + esc(cup.venue_name) + '</p>' : ''}
      <button class="btn light" data-route="about">Visa cupinformation →</button></article>` : empty('Välj en cup för att se kontaktuppgifter.'));
  }

  function renderCupHistory() {
    const target = document.getElementById('history');
    const year = target.querySelector('[data-history-year]')?.value || '';
    const completed = state.cups.filter(c => c.status === 'complete');
    const years = [...new Set(completed.map(c=>c.year))];
    target.innerHTML = '<div class="cup-data-head"><h1 class="heading">Cuphistorik</h1></div>' +
      (completed.length ? `<label class="cup-data-cup-select">Säsong <select data-history-year>
        <option value="">Alla säsonger</option>${years.map(y=>`<option value="${y}" ${String(y)===year?'selected':''}>${y}</option>`).join('')}</select></label>
        <div class="cup-data-grid">${completed.filter(c => !year || String(c.year)===year).map(c=>`
          <article class="cup-data-card"><h2>${esc(c.name)}</h2><p>${c.year}</p>
          <button class="btn" data-action="choose-cup" data-cup="${esc(c.id)}" data-destination="table">Visa tabell &amp; slutspel</button>
          <button class="btn light" data-action="choose-cup" data-cup="${esc(c.id)}" data-destination="matches">Visa matcher</button></article>`).join('')}</div>` :
        empty('Inga avslutade cuper finns i historiken ännu.'));
    target.querySelector('[data-history-year]')?.addEventListener('change',renderCupHistory);
  }

  function renderHome() {
    const root=document.getElementById('home'); if(!root) return;
    const cup=activeCup();
    const activeTeams=state.registrations.filter(r=>['pending','approved'].includes(r.status)).length;
    const results = state.matches.filter(match => match.result_status === 'confirmed');
    const upcoming = state.matches
      .filter(match => match.result_status === 'pending' && match.home_team_id && match.away_team_id &&
        Date.parse(match.scheduled_at) >= Date.now())
      .sort((a,b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at))
      .slice(0,3);
    const latest = results.sort((a,b) =>
      (Date.parse(b.updated_at || b.scheduled_at) || 0) - (Date.parse(a.updated_at || a.scheduled_at) || 0))
      .slice(0,3);
    const capacity = cup?.max_teams || 25;
    const approved = state.registrations.filter(entry => entry.status === 'approved');
    const grouped = approved.filter(entry => entry.group_name?.trim()).length;
    const ring = (count, total, label) => {
      const percent = total ? Math.min(100, count / total * 100) : 0;
      return `<div class="home-metric" role="img" aria-label="${label}: ${count} av ${total}">
        <div class="home-ring" style="--completion:${percent}%"><div><b>${count}/${total}</b></div></div>
        <span>${label}</span>
      </div>`;
    };
    root.innerHTML = `<div class="eyebrow">IKSU Brännboll · ${cup?.year || new Date().getFullYear()}</div>
      <h1 class="heading">Översikt</h1>
      ${cup ? `<div class="home-dashboard">
        <nav class="home-shortcuts" aria-label="Cupgenvägar">
          ${cup.status === 'registration_open' ? '<button data-route="cups"><span aria-hidden="true">↗</span>Cup­anmälan</button>' : ''}
          <button data-route="draw"><span aria-hidden="true">↗</span>Grupper</button>
          <button data-route="matches"><span aria-hidden="true">↗</span>Spelschema</button>
        </nav>
        <div class="hero"><div class="home-hero-copy">
          <small>${esc(statusText(cup.status))}</small><h2>${esc(cup.name)}</h2>
          ${cup.event_start_local || cup.venue_name ? `<p>${[cup.event_start_local?.replace('T',' ').slice(0,16), cup.venue_name].filter(Boolean).map(esc).join(' · ')}</p>` : ''}
          </div>
          <div class="home-metrics">
            ${ring(results.length, state.matches.length, 'Matcher med resultat')}
            ${ring(activeTeams, capacity, 'Fyllda lagplatser')}
            ${ring(grouped, approved.length, 'Godkända lag i grupp')}
          </div>
        </div>
        <section class="cup-data-panel home-fixtures"><h2>Kommande matcher</h2>
          ${upcoming.length ? upcoming.map(match => matchHtml(match)).join('') : '<p class="cup-data-muted">Inga kommande matcher har en starttid ännu.</p>'}
          <div class="cup-data-actions"><button class="btn light" data-route="matches">Hela spelschemat</button></div>
        </section>
        <section class="cup-data-panel home-results"><h2>Senaste resultat</h2>
          ${latest.length ? latest.map(match => matchHtml(match)).join('') : '<p class="cup-data-muted">Inga resultat har sparats ännu.</p>'}
          <div class="cup-data-actions"><button class="btn light" data-route="table">Tabell &amp; slutspel</button></div>
        </section>
      </div>` : empty('Inga cuper finns ännu.')}`;
  }
  function renderCups() {
    const root=document.getElementById('cups'); if(!root) return;
    const current = state.cups.filter(cup => ['registration_open','in_progress'].includes(cup.status));
    const header = cupHeader('Cuper &amp; anmälan', '', false);
    if (!current.length) { root.innerHTML = header + empty('Det finns inga aktuella cuper just nu.'); return; }
    const cup = current.find(c => c.id === state.cupId);
    function locationInfo(c) {
      const date = c.event_start_local ? esc(c.event_start_local.replace('T',' ').slice(0,16)) : '';
      const venue = esc(c.venue_name || '');
      return date || venue ? `<div class="cup-location">${date ? '<span>'+date+'</span>' : ''}${venue ? '<span>'+venue+'</span>' : ''}</div>` : '';
    }
    const active=state.registrations.filter(r=>['pending','approved'].includes(r.status));
    const pending=state.registrations.filter(r=>r.status==='pending');
    const overview = cupOverview(cup ? [
      ['Anmälda lag',active.length + ' / ' + cup.max_teams],
      ['Godkända lag',active.length - pending.length],
      ['Väntar på beslut',pending.length]
    ] : [
      ['Aktuella cuper',current.length],
      ['Öppna för anmälan',current.filter(c => c.status === 'registration_open').length]
    ], cup || {name:'Aktuella cuper'});
    const nextByTeam = new Map();
    const scheduled = state.matches.filter(match => match.result_status === 'pending' && Date.parse(match.scheduled_at) >= Date.now())
      .sort((a,b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
    for (const match of scheduled) {
      for (const id of [match.home_team_id,match.away_team_id]) {
        if (id && !nextByTeam.has(id)) nextByTeam.set(id,match);
      }
    }
    root.innerHTML=`${header}${overview}<div class="cup-data-grid cup-choice-grid">${current.map(c=>`<article class="cup-data-card cup-choice ${c.id === cup?.id ? 'is-selected' : ''}"><div class="standings-group-head"><h3>${esc(c.name)}</h3>${statusPill(c.status)}</div><div class="cup-choice-body"><div class="eyebrow">${c.year}</div>${locationInfo(c)}<p>${esc(c.name === 'Testcup' ? 'Övningscup för att prova anmälan, lottning, spelschema och resultat.' : c.description || 'Egen anmälan, gruppindelning, matcher och slutspel.')}</p><p><strong>${c.id===state.cupId?active.length:'—'} / ${c.max_teams||25}</strong> platser i vald cup</p><div class="cup-data-actions"><button class="btn ${c.id===state.cupId?'':'light'}" data-action="choose-cup" aria-pressed="${c.id===state.cupId}" data-cup="${esc(c.id)}">${c.id===state.cupId?'Vald cup':'Öppna cupen'}</button></div></div></article>`).join('')}</div>${cup?`<article class="cup-data-card draw-group"><div class="standings-group-head"><h3>Anmälan till ${esc(cup.name)}</h3>${statusPill(cup.status)}</div><div class="cup-choice-body">${cup.status==='registration_open'?`<button class="btn" data-action="register-managed-team" data-cup="${esc(cup.id)}">Välj lag att anmäla</button><p class="cup-data-muted">Anmälan blir synlig efter administratörens godkännande. Gräns: ${cup.max_teams||25} lag.</p>`:`<p>Anmälan är ${cup.status==='draft'?'inte öppen ännu':'stängd'}.</p>`}</div></article>${cupFieldOverview('registrationFieldsOverview')}<article class="cup-data-card draw-group"><div class="standings-group-head"><h3>Lag i ${esc(cup.name)}</h3><span>${state.registrations.length} lag</span></div><ul class="cup-registration-list">${state.registrations.length?state.registrations.map(r=>`<li class="cup-data-row"><div><strong>${teamLogos.html(r.team_id)}${esc(r.requested_team_name)}</strong><small>${esc(r.group_name||'Grupp ej tilldelad')}</small>${nextByTeam.has(r.team_id) ? matchPlacement(nextByTeam.get(r.team_id),'Nästa match: ') : ''}</div>${statusPill(r.status)}</li>`).join(''):'<li>Inga lag har anmält sig ännu.</li>'}</ul></article>`:''}`;
    if (cup) showCupFieldOverview('registrationFieldsOverview',cup);
  }
  const matchPlacement = (match, prefix = '') => `<small class="match-placement">${esc(prefix + cupSchedule.matchLocation(match,activeCup()?.field_map))}</small>`;
  function groupSchedule(group) {
    const matches = state.matches.filter(match => match.phase === 'group' && match.group_name === group)
      .sort((a,b) => (Date.parse(a.scheduled_at) || Infinity) - (Date.parse(b.scheduled_at) || Infinity));
    return matches.length ? `<details class="group-schedule"><summary>Matchtider och planer (${matches.length})</summary>
      ${matches.map(match => matchHtml(match)).join('')}</details>` : '';
  }
  function validateMatchPlacement(id, time, field, teamIds) {
    if (!time && !field) return;
    if (!time || !field) throw Error('Välj både en matchtid och en spelplan.');
    const start = Date.parse(time);
    const cup = activeCup();
    const duration = (cup?.planned_duration ?? 24) * 60000;
    const interval = (cup?.planned_interval ?? 30) * 60000;
    for (const other of state.matches) {
      if (other.id === id || !other.scheduled_at) continue;
      const distance = Math.abs(start - Date.parse(other.scheduled_at));
      if (distance < interval && other.field_name?.trim().toLowerCase() === field.trim().toLowerCase())
        throw Error('Planen är upptagen eller har för kort tid mellan matchstarterna.');
      if (distance < duration && teamIds.some(team => team && [other.home_team_id,other.away_team_id].includes(team)))
        throw Error('Ett av lagen har en annan match samtidigt.');
    }
  }
  function fieldSelect(match) {
    const names = cupSchedule.planNames(activeCup()?.planned_fields);
    if (match.field_name && !names.includes(match.field_name)) names.push(match.field_name);
    return `<select aria-label="Spelplan" data-schedule-field="${esc(match.id)}"><option value="">Välj plan</option>
      ${names.map(name => `<option value="${esc(name)}" ${name === match.field_name ? 'selected' : ''}>${esc(cupFieldMap.planLabel(name,activeCup()?.field_map))}</option>`).join('')}</select>`;
  }

  function matchHtml(m, admin=false) {
    const home=state.teams.get(m.home_team_id)?.name||'Lag ej tilldelat';
    const away=state.teams.get(m.away_team_id)?.name||'Lag ej tilldelat';
    const withdrawnIds=new Set(state.registrations.filter(r=>r.status==='withdrawn').map(r=>r.team_id));
    const inactiveNote=(id)=>withdrawnIds.has(id)?' · AVHOPPAT, ersätt lag':'';
    const score=m.result_status==='confirmed'?`<b>${m.home_score} – ${m.away_score}</b>`:'–';
    const edit = admin && m.result_status === 'pending' ? `<div class="cup-data-match-editor">
      ${m.phase === 'group' ? teamSelect(m.home_team_id,m.id,'home',m.group_name) + '<span>mot</span>' + teamSelect(m.away_team_id,m.id,'away',m.group_name) : ''}
      <input type="datetime-local" aria-label="Matchtid (svensk tid)" data-schedule-time="${esc(m.id)}" value="${toLocalInput(m.scheduled_at)}">
      ${fieldSelect(m)}<button class="btn light" data-action="${m.phase === 'group' ? 'save-match' : 'save-schedule'}" data-match="${esc(m.id)}">Spara matchtid och plan</button></div>` : '';
    const slots=m.phase==='playoff'&&admin&&m.result_status==='pending'?`<div class="cup-data-match-editor"><span class="cup-data-muted">Dra platser för att ändra seedning:</span>${playoffSlot(m,'home')}${playoffSlot(m,'away')}</div>`:'';
    return `<div class="cup-data-row" data-match-row="${esc(m.id)}"><div><strong>${teamLogos.html(m.home_team_id)}${esc(home)}${inactiveNote(m.home_team_id)} <span class="cup-data-muted">mot</span> ${teamLogos.html(m.away_team_id)}${esc(away)}${inactiveNote(m.away_team_id)}</strong><small>${esc(m.round_name||m.group_name||'Match')}</small>${matchPlacement(m)}</div><div class="cup-data-inline"><span class="cup-data-score">${score}</span>${statusPill(m.result_status)}${m.result_status==='pending'&&m.home_team_id&&m.away_team_id&&window.canReportForMatch?.(m)?`<button class="btn light" data-action="report" data-match="${esc(m.id)}">Rapportera</button>`:''}</div>${edit}${slots}</div>`;
  }
  function playoffSlot(match,side,showScore=false){
    const teamId=side==='home'?match.home_team_id:match.away_team_id;
    const name=teamId?state.teams.get(teamId)?.name||'Lag':'Friplats';
    const editable=isAdmin()&&match.result_status==='pending';
    const score = side === 'home' ? match.home_score : match.away_score;
    const opponent = side === 'home' ? match.away_score : match.home_score;
    const confirmed = showScore && match.result_status === 'confirmed' && score != null;
    const winner = confirmed && opponent != null && Number(score) > Number(opponent);
    return `<span class="cup-data-playoff-slot ${editable?'editable':''}"${winner ? ' data-winner' : ''} draggable="${editable?'true':'false'}" data-playoff-match="${esc(match.id)}" data-playoff-side="${side}" data-team-id="${esc(teamId||'')}"><span class="playoff-team">${teamLogos.html(teamId)}<span title="${esc(name)}">${esc(name)}</span></span>${confirmed? `<strong class="playoff-score${winner ? ' playoff-winner' : ''}">${esc(score)}</strong>` : ''}</span>`;
  }
  function renderMatches(filter = 'all') {
    const root=document.getElementById('matches'); if(!root)return;
    const team = window.getPlayerTeamId?.();
    if (filter === 'team' && !team) filter = 'all';
    const matches = filter === 'team'
      ? state.matches.filter(match => [match.home_team_id,match.away_team_id].includes(team))
      : state.matches;
    const groups=[...new Set(matches.filter(m=>m.phase==='group').map(m=>m.group_name || 'Grupp ej angiven'))].sort();
    const groupPanels=groups.map(g=>`<div class="cup-data-panel"><h2>${esc(g)}</h2>${matches.filter(m=>m.phase==='group'&&(m.group_name || 'Grupp ej angiven')===g).sort((a,b)=>String(a.scheduled_at||'').localeCompare(String(b.scheduled_at||''))).map(m=>matchHtml(m)).join('')}</div>`).join('');
    const playoffMatches=matches.filter(m=>m.phase==='playoff').sort((a,b)=>(a.playoff_round||0)-(b.playoff_round||0));
    const playoffPanel=playoffMatches.length?`<div class="cup-data-panel"><h2>Slutspel</h2>${playoffMatches.map(m=>matchHtml(m,isAdmin())).join('')}</div>`:'';
    const content = ((filter !== 'playoff' ? groupPanels : '') + (filter !== 'group' ? playoffPanel : '')) ||
      empty(filter === 'team' ? 'Ditt lag har inga matcher i den valda cupen ännu.' : 'Inga matcher i den här vyn.');
    const filters = [['all','Alla matcher'],...(team ? [['team','Mitt lag']] : []),['group','Gruppspel'],['playoff','Slutspel']];
    root.innerHTML = cupHeader('Spelschema & resultat') +
      cupOverview([['Matcher',state.matches.length],['Bekräftade resultat',state.matches.filter(m => m.result_status === 'confirmed').length]]) +
      `<div class="cup-data-nav" aria-label="Filtrera matcher">${filters.map(([id,label]) =>
        `<button class="${filter === id ? 'active' : ''}" aria-pressed="${filter === id}" data-action="filter-matches" data-filter="${id}">${label}</button>`).join('')}</div>
        <div id="cupMatchList">${content}</div>`;
  }
  function playoffCard(match, position = '') {
    return `<div class="cup-data-game playoff-card" ${position}>
      ${playoffSlot(match,'home',true)}${playoffSlot(match,'away',true)}
      ${match.scheduled_at || match.field_name ? matchPlacement(match) : ''}
      ${match.result_status === 'confirmed' ? '' : `<small class="bracket-status">${esc(statusText(match.result_status))}</small>`}
    </div>`;
  }

  let playoffView = {};
  function renderPlayoffBracket(matches) {
    if (!matches.length) return empty('Slutspelsträdet skapas när alla gruppmatcher har bekräftade resultat.');
    const rounds = Math.max(...matches.map(match => Number(match.playoff_round)));
    const valid = Number.isInteger(rounds) && rounds >= 1 && rounds <= 6 &&
      matches.every(({playoff_round:round,bracket_position:position}) =>
        Number.isInteger(round) && round >= 1 && Number.isInteger(position) && position >= 1 && position <= 2 ** (rounds - round));
    if (!valid) {
      return [...new Set(matches.map(playoffRound))].map(round => `<section class="cup-data-round">
        <h3>${esc(round)}</h3>${matches.filter(match => playoffRound(match) === round).map(match => playoffCard(match)).join('')}
      </section>`).join('');
    }

    const availableRounds = [...new Set(matches.map(match => String(match.playoff_round)))];
    const savedView = playoffView.cupId === state.cupId ? playoffView.round : '';
    const selected = availableRounds.includes(savedView) || savedView === 'all' ? savedView : availableRounds[0];
    const slotRows = 2 ** rounds;
    const locations = new Map();
    const headings = new Map();
    const cards = matches.map(match => {
      const round = match.playoff_round;
      const column = 2 * round - 1;
      const row = (2 * match.bracket_position - 1) * 2 ** (round - 1);
      locations.set(`${round}:${match.bracket_position}`,{column,row});
      headings.set(column,playoffRound(match));
      return playoffCard(match,`style="grid-column:${column};grid-row:${row + 2}" data-bracket-round="${round}"${String(round) === selected ? " data-round-visible" : ""}${round === rounds ? " data-final" : ""}`);
    });
    const lines = matches.map(match => {
      const from = locations.get(`${match.playoff_round}:${match.bracket_position}`);
      const to = locations.get(`${match.playoff_round + 1}:${Math.ceil(match.bracket_position / 2)}`);
      if (!to) return '';
      return `<span aria-hidden="true" class="playoff-connector"
        style="grid-column:${(from.column + to.column) / 2};grid-row:${from.row + 2};--offset:${to.row - from.row}"><i></i></span>`;
    });
    const controls = availableRounds.length > 1 ? `<label class="playoff-view-picker">Visa
      <select class="select" data-playoff-view aria-controls="playoff-view">
        ${[...headings].map(([col,label]) => {
          const value = String((col + 1) / 2);
          return `<option value="${value}"${selected === value ? ' selected' : ''}>${esc(label)}</option>`;
        }).join('')}
        <option value="all"${selected === 'all' ? ' selected' : ''}>Hela trädet</option>
      </select></label>` : '';
    return `${controls}<div id="playoff-view" class="playoff-scroll" tabindex="0" role="region" aria-label="Slutspelsträd, bläddra i sidled vid behov">
      <div class="playoff-tree"${selected !== 'all' ? ' data-round-view' : ''} style="--round-gaps:${rounds - 1};--slot-rows:${slotRows}"${rounds === 1 ? ' data-final-only' : ''}>
        ${[...headings].map(([col,label]) => `<h3 style="grid-column:${col}"${col === 2 * rounds - 1 ? ' data-final-heading' : ''}>${esc(label)}</h3>`).join('')}
        ${lines.join('')}${cards.join('')}
      </div></div>`;
  }

  function renderTables() {
    const root=document.getElementById('table'); if(!root)return;
    const groups=[...new Set(state.standings.map(s=>s.group_name).filter(Boolean))].sort();
    const qualifying = group => state.advancement.find(entry => entry.group_name === group)?.teams_qualifying ?? 2;
    const tables=groups.map(g=>`<div class="cup-data-panel standings-group"><div class="standings-group-head"><h3>${esc(g)}</h3><span>${qualifying(g)} går vidare</span></div><div class="cup-data-table-wrap" role="region" aria-label="Tabell för ${esc(g)}" tabindex="0"><table class="cup-data-table"><thead><tr><th>#</th><th>Lag</th><th>SM</th><th>V</th><th>F</th><th>Gjorda</th><th>Insläppta</th><th>Poäng</th></tr></thead><tbody>${state.standings.filter(s=>s.group_name===g).map(s=>`<tr class="${s.group_position <= qualifying(g) ? 'qualifying' : ''}"><td><span class="rank">${s.group_position}</span></td><td>${teamLogos.html(s.team_id)}${esc(s.team_name)}</td><td>${s.played}</td><td>${s.wins}</td><td>${s.losses}</td><td>${s.points_for}</td><td>${s.points_against}</td><td><strong class="points">${s.points}</strong></td></tr>`).join('')}</tbody></table></div>${groupSchedule(g)}</div>`).join('');
    const playoff=playoffMatches();
    const bracket=renderPlayoffBracket(playoff);
    const adminSettings=isAdmin()&&groups.length?`<div class="cup-data-panel"><h2>Slutspelsplatser</h2><p>Välj hur många lag som går vidare från varje grupp.</p>${groups.map(g=>{const a=state.advancement.find(x=>x.group_name===g);return `<div class="cup-data-row"><strong>${esc(g)}</strong><div class="cup-data-inline"><input type="number" min="1" max="25" value="${a?.teams_qualifying||2}" data-qualifiers="${esc(g)}"><span class="cup-data-muted">lag vidare</span></div></div>`}).join('')}<button class="btn" data-action="save-qualifiers">Spara platser per grupp</button> <button class="btn light" data-action="generate-playoffs">Skapa/uppdatera slutspel</button></div>`:'';
    const completed = state.matches.filter(m => m.phase === 'group' && m.result_status === 'confirmed').length;
    const matches = state.matches.filter(m => m.phase === 'group').length;
    root.innerHTML = cupHeader('Tabell & slutspel', 'Varje vinst i gruppspelet ger 1 poäng.') +
      cupOverview([['Grupper',groups.length],['Bekräftade gruppmatcher',completed + ' / ' + matches]]) +
      `<section class="standings-section"><h2>Gruppspel</h2>
      ${tables ? '<p class="standings-key">Orange placeringar visar vilka lag som ligger på slutspelsplats.</p>' : ''}
      <div class="standings-grid">${tables || empty('Gruppindelning och godkända lag visas när arrangören har placerat lagen i grupper.')}</div></section>
      <section class="cup-data-panel standings-section"><h2>Slutspelsträd</h2>${isAdmin() && loadedCupId === state.cupId && playoff.length ? pdfButtons('playoff') : ''}${bracket}</section>${adminSettings}`;
  }
  const testTeamNames = Array.from({length:20}, (_,i) =>
    'Testcup · Testlag ' + String(i+1).padStart(2,'0'));

  let fillOperation = null;
  const testCupFeedback = new Map();

  function showTestCupFeedback(cupId, message) {
    testCupFeedback.set(cupId,message);
    if (state.cupId === cupId) {
      const status = document.querySelector('#testCupStatus');
      if (status) status.textContent = message;
    }
  }

  async function testCupRequest(query) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(),15000);
    try {
      const result = await query.abortSignal(controller.signal);
      if (controller.signal.aborted) throw Error('Supabase svarade inte i tid. Uppdatera listan och försök sedan igen.');
      return result;
    } finally {
      clearTimeout(timeout);
    }
  }

  function testTeamTools(cup) {
    if (cup.name !== 'Testcup') return '';
    const count = state.registrations.filter(r =>
      r.status === 'approved' && testTeamNames.some(name => name.toLowerCase() === r.requested_team_name.trim().toLowerCase())).length;
    const available = cup.status === 'registration_open' && !state.matches.length && loadedCupId === cup.id;
    return `<div class="cup-data-panel" id="testCupTools"><h2>Testlag</h2><p>${count} av 20 testlag är godkända.</p>
      ${count < 20 && available ? `<button class="btn" data-action="fill-testcup" type="button" data-cup="${esc(cup.id)}" ${fillOperation ? 'disabled' : ''}>${fillOperation === cup.id ? 'Lägger till testlag…' : 'Fyll på till 20 testlag'}</button>` : ''}
      <p id="testCupStatus" role="status">${esc(testCupFeedback.get(cup.id) || '')}</p>
      ${count < 20 && !available ? '<p>Testlag kan läggas till när anmälan är öppen och inget schema har skapats.</p>' : ''}
      </div>`;
  }

  async function fillTestCup(cupId) {
    const [cupResult,entryResult,matchResult] = await Promise.all([
      testCupRequest(supabaseClient.from('cups').select('name,status,max_teams').eq('id',cupId).single()),
      testCupRequest(supabaseClient.from('cup_registrations').select('id,requested_team_name,status').eq('cup_id',cupId).in('status',['pending','approved'])),
      testCupRequest(supabaseClient.from('cup_matches').select('id').eq('cup_id',cupId).limit(1))
    ]);
    const failure = [cupResult,entryResult,matchResult].find(result => result.error);
    if (failure) throw failure.error;
    const cup = cupResult.data;
    const entries = entryResult.data;
    if (cup.name !== 'Testcup' || cup.status !== 'registration_open' || matchResult.data.length)
      throw Error('Öppna anmälan till Testcup innan du skapar ett spelschema.');
    const existing = new Map(entries.map(r => [r.requested_team_name.trim().toLowerCase(),r]));
    const needed = testTeamNames.filter(name => !existing.has(name.toLowerCase())).length;
    if (entries.length + needed > cup.max_teams)
      throw Error('Testcup har för få lediga platser för 20 testlag. Befintliga anmälningar finns kvar.');

    let approved = testTeamNames.filter(name => existing.get(name.toLowerCase())?.status === 'approved').length;
    try {
      for (const name of testTeamNames) {
        const registration = existing.get(name.toLowerCase());
        if (registration?.status === 'approved') continue;
        showTestCupFeedback(cupId, 'Lägger till testlag. ' + approved + ' av 20 godkända.');
        let id = registration?.id;
        if (!id) {
          const {data,error} = await testCupRequest(supabaseClient.rpc('submit_cup_registration',{target_cup_id:cupId,requested_name:name}));
          if (error) throw error;
          id = data;
        }
        const {error} = await testCupRequest(supabaseClient.rpc('admin_review_cup_registration',{
          target_registration_id:id, decision:'approved', assigned_group:'Grupp A'
        }));
        if (error) throw error;
        approved++;
      }
    } catch (error) {
      throw Error(approved + ' av 20 testlag är godkända. Du kan fortsätta genom att fylla på igen. ' + error.message);
    }
    showTestCupFeedback(cupId,'20 testlag är godkända för Testcup. Välj Lotta grupper för att fördela dem.');
  }

  function renderAdmin() {
    const root=document.getElementById('admin');if(!root)return;
    const cup=activeCup();if(!cup){root.innerHTML=cupHeader('Arrangörsadmin')+empty('Skapa eller välj en cup först.');return;}
    const active=state.registrations.filter(r=>['pending','approved'].includes(r.status)).length;
    const waiting=state.registrations.filter(r=>r.status==='pending');
    const approved=state.registrations.filter(r=>r.status==='approved');
    const withdrawn=state.registrations.filter(r=>r.status==='withdrawn');
    const reports=state.reports.filter(r=>r.match_id);
    const replacements=(registration)=>waiting.length?`<select class="select" aria-label="Välj ersättningslag" data-action="replacement-choice" data-registration="${esc(registration.id)}"><option value="">Välj väntande lag</option>${waiting.map(x=>`<option value="${esc(x.id)}">${esc(x.requested_team_name)}</option>`).join('')}</select><button class="btn light" data-action="replace-registration" data-registration="${esc(registration.id)}">Byt lag</button>`:'<span class="cup-data-muted">Inga väntande lag kan bytas in.</span>';
    const registrationRow=r=>`<div class="cup-data-row" data-registration-row="${esc(r.id)}"><div><strong>${teamLogos.html(r.team_id)}${esc(r.requested_team_name)}</strong><small>${esc(r.group_name||'Grupp ej tilldelad')}${r.withdrawal_reason?' · Orsak: '+esc(r.withdrawal_reason):''}</small></div><div class="cup-data-inline">${r.status==='pending'?`${groupSelect('','review-group',r.id)}<button class="btn" data-action="review-registration" data-registration="${esc(r.id)}" data-decision="approved">Godkänn</button><button class="btn light" data-action="review-registration" data-registration="${esc(r.id)}" data-decision="rejected">Avslå</button>`:statusPill(r.status)}${r.status==='approved'?`${groupSelect(r.group_name||'','group-choice',r.id)}<button class="btn light" data-action="save-registration-group" data-registration="${esc(r.id)}">Spara grupp</button>${replacements(r)}<button class="btn light" data-action="withdraw-registration" data-registration="${esc(r.id)}">Markera avhopp</button>`:''}${r.status==='withdrawn'?replacements(r):''}</div></div>`;
    const groupBoard=groupOptions.map(letter=>{const group='Grupp '+letter;const members=approved.filter(r=>r.group_name===group);return `<section class="cup-data-group-drop" data-group-drop="${group}"><h3>${group}<small>${members.length} lag</small></h3>${members.length?members.map(r=>`<div class="cup-data-group-team" draggable="true" data-draggable-registration="${esc(r.id)}"><span aria-hidden="true">⠿</span><strong>${teamLogos.html(r.team_id)}${esc(r.requested_team_name)}</strong></div>`).join(''):'<p class="cup-data-muted">Släpp lag här</p>'}</section>`}).join('');
    root.innerHTML=`${cupHeader('Arrangörsadmin','Administrera vald cup. Ändringar sparas direkt i Supabase och loggas.')}
      ${testTeamTools(cup)}
      <div class="cup-data-panel"><h2>Cupuppgifter</h2>
      <button class="btn" type="button" data-action="edit-cup">Redigera cup</button></div>
      <div class="cup-data-panel"><h2>Planera matchtider</h2>
      <p>Förhandsgranska tider och planer för gruppspelet. Förvalet är 2 × 12 minuter och 30 minuter mellan matchstarter.</p>
      ${state.matches.some(m => m.phase === 'group' && m.result_status === 'pending' && m.home_team_id && m.away_team_id)
        ? '<button class="btn" data-action="plan-schedule">Planera matchtider</button>'
        : '<p>Skapa gruppschemat för cupen för att planera tider.</p>'}
      ${state.matches.some(m => m.phase === 'playoff' && m.result_status === 'pending' && m.home_team_id && m.away_team_id)
        ? '<button class="btn light" data-action="plan-schedule" data-phase="playoff">Planera slutspelstider</button>' : ''}
      </div>
      <div class="cup-data-kpis"><div class="cup-data-kpi"><b>${active} / ${cup.max_teams||25}</b><span>Anmälningar</span></div><div class="cup-data-kpi"><b>${waiting.length}</b><span>Väntar på granskning</span></div><div class="cup-data-kpi"><b>${state.matches.length}</b><span>Matcher</span></div><div class="cup-data-kpi"><b>${reports.filter(r=>r.decision_status==='pending').length}</b><span>Resultat att granska</span></div></div>
      <div class="cup-data-panel"><h2>Cupstatus · ${esc(cup.name)}</h2><div class="cup-data-row"><div><strong>${esc(statusText(cup.status))}</strong><small>Max ${cup.max_teams||25} lag per cup</small></div><div class="cup-data-inline">${statusPill(cup.status)}${cup.status==='registration_open'?`<button class="btn light" data-action="set-cup-status" data-status="in_progress">Stäng anmälan / starta cup</button>`:`<button class="btn" data-action="set-cup-status" data-status="registration_open">Öppna anmälan</button>`}<button class="btn light" data-action="set-cup-status" data-status="complete">Avsluta cup</button></div></div></div>
      <div class="cup-data-panel"><h2>Gruppindelning · dra lag mellan grupper</h2><p>Gruppbyten sparas direkt. Om gruppschema redan finns byggs alla ospelade matcher om, och matchtider/planer behöver ställas in igen. Gruppbyten låses när resultat rapporterats.</p><div class="cup-data-group-board">${groupBoard}</div></div>
      <div class="cup-data-panel"><h2>Laganmälningar · ${waiting.length} väntar</h2>${state.registrations.length?state.registrations.map(registrationRow).join(''):empty('Inga laganmälningar ännu.')}</div>
      <div class="cup-data-panel"><h2>Gruppschema och matchredigering</h2><p>Generera omgångsschema efter gruppindelningen. Matchlag, tid och plan kan redigeras och sparas så länge matchen inte har startat.</p><div class="cup-data-actions"><button class="btn" data-action="generate-groups">Generera gruppmatcher</button></div>${state.matches.filter(m=>m.phase==='group').length?state.matches.filter(m=>m.phase==='group').map(m=>matchHtml(m,true)).join(''):empty('Inga gruppmatcher ännu.')}</div>
      <div class="cup-data-panel"><h2>Inrapporterade resultat</h2>${reports.length?reports.map(r=>`<div class="cup-data-row"><div><strong>${esc(r.match_label)}</strong><small>${esc(r.home_team)} ${r.home_score} – ${r.away_score} ${esc(r.away_team)} · ${dateLabel(r.created_at)} · ${statusText(r.decision_status)}</small></div><div class="cup-data-inline">${r.decision_status==='pending'?`<button class="btn" data-action="resolve-result" data-report="${esc(r.id)}" data-decision="accepted">Godkänn</button><button class="btn light" data-action="adjust-result" data-report="${esc(r.id)}">Justera</button><button class="btn light" data-action="resolve-result" data-report="${esc(r.id)}" data-decision="rejected">Avslå</button>`:statusPill(r.decision_status)}</div></div>`).join(''):empty('Inga resultat har rapporterats ännu.')}</div>
      <div class="cup-data-panel"><h2>Slutspel och seedning</h2>${playoffMatches().map(m=>matchHtml(m,true)).join('')}<p>Välj antal lag per grupp på Tabell & slutspel. Dra lag i slutspelsträdet för att byta platser. Sparas när du släpper laget.</p><button class="btn light" data-route="table">Öppna tabell och slutspel</button></div>`;
  }
  async function loadCupData() {
    const user = state.userId;
    if (!user) return;
    msg('Hämtar cupdata…');
    try {
      const {data:cups,error}=await supabaseClient.from('cups').select('*')
        .order('year',{ascending:false}).order('name').abortSignal(AbortSignal.timeout(10000));
      if (state.userId !== user) return;
      if (error) throw error;
      state.cups=cups || [];
      if (!state.cups.some(c=>c.id===state.cupId)) state.cupId=state.cups[0]?.id || '';
      if (state.cupId) sessionStorage.setItem('iksub-cup-id',state.cupId);
      await loadSelectedCup();
    } catch {
      if (state.userId === user) cupLoadError('Kunde inte hämta cuplistan.');
    }
  }

  function loadSelectedCup() {
    const id = state.cupId, user = state.userId;
    if (!user) return;
    if (latestLoad?.id === id && latestLoad.user === user) return latestLoad.promise;
    const version = ++cupLoadVersion;
    if (loadedCupId !== id || !id) {
      Object.assign(state, {registrations:[], matches:[], standings:[], reports:[], advancement:[], teams:new Map()});
      loadedCupId = '';
      lastUpdated = 0;
      renderAll();
    }
    if (!id) { msg(''); return; }
    const notice = document.getElementById('cupDataNotice');
    const confirmation = notice?.dataset.kind === 'success' ? notice.textContent : '';
    if (!confirmation) msg('Hämtar cupdata…');
    const promise = readSelectedCup(id, user, version, confirmation).finally(() => {
      if (latestLoad?.promise === promise) latestLoad = null;
    });
    latestLoad = {id, user, promise};
    return promise;
  }

  async function readSelectedCup(id, user, version, confirmation) {
    const current = () => version === cupLoadVersion && id === state.cupId && user === state.userId;
    try {
      const signal = AbortSignal.timeout(10000);
      const results = await Promise.all([
        supabaseClient.from('cup_registrations').select('*').eq('cup_id',id).order('created_at').abortSignal(signal),
        supabaseClient.from('cup_matches').select('*').eq('cup_id',id).order('scheduled_at',{nullsFirst:true}).order('phase').order('playoff_round').order('bracket_position').abortSignal(signal),
        supabaseClient.rpc('get_cup_standings',{target_cup_id:id}).abortSignal(signal),
        supabaseClient.from('cup_group_advancement').select('*').eq('cup_id',id).abortSignal(signal),
        supabaseClient.from('teams').select('id,name').abortSignal(signal),
        isAdmin() ? supabaseClient.from('match_result_reports').select('*').eq('cup_id',id).order('created_at',{ascending:false}).abortSignal(signal) : {data:[]}
      ]);
      if (!current()) return false;
      const failure = results.find(result => result.error);
      if (failure) throw failure.error;
      const [registrations,matches,standings,advancement,teams,reports] = results.map(result => result.data || []);
      Object.assign(state, {registrations, matches, standings, advancement, reports, teams:new Map(teams.map(team => [team.id,team]))});
      loadedCupId = id;
      lastUpdated = Date.now();
      msg(confirmation, confirmation ? 'success' : 'info');
      renderAll();
      return true;
    } catch {
      if (current()) cupLoadError(loadedCupId === id
        ? 'Kunde inte uppdatera cupdata. Senast hämtade uppgifter visas.'
        : 'Kunde inte hämta uppgifter för den valda cupen.');
      return false;
    }
  }
  function renderAll(){renderHome();renderCups();renderDraw();renderMatches(document.querySelector('#matches [aria-pressed=true]')?.dataset.filter);renderTables();renderCupInformation();renderCupHistory();if(isAdmin() && (!state.cupId || loadedCupId === state.cupId)){renderAdmin();addDrawControls(document.getElementById("admin"));window.mountRosterAdmin(document.getElementById("admin"),supabaseClient,refresh);}else if(isAdmin()){document.getElementById('admin').innerHTML=cupHeader('Arrangörsadmin')+empty('Cupdata saknas.');}}
  async function refresh(){return loadSelectedCup();}
  document.addEventListener('visibilitychange', () => {
    const page = document.querySelector('.page.show')?.id;
    if (!document.hidden && !state.busy && ['home','draw','matches','table'].includes(page) && Date.now() - lastUpdated > 30000) {
      if (state.cups.length) refresh(); else loadCupData();
    }
  });
  async function withBusy(button, fn){if(state.busy)return;state.busy=true;button?.classList.add('cup-data-busy');try{await fn();}catch(e){msg(e?.message||'Åtgärden misslyckades.','error');}finally{state.busy=false;button?.classList.remove('cup-data-busy');}}
  async function afterResultSaved(cupId, confirmed) {
    const {data:matches,error:readError} = await supabaseClient.from('cup_matches')
      .select('phase,result_status').eq('cup_id',cupId);
    let playoffError = readError;
    let generated = false;
    if (confirmed && !readError && matches.some(match => match.phase === 'group') &&
        matches.every(match => match.phase === 'group' && match.result_status === 'confirmed')) {
      const {error} = await supabaseClient.rpc('admin_generate_playoff_bracket',{target_cup_id:cupId});
      playoffError = error;
      generated = !error;
    }
    if (state.cupId === cupId) await refresh();
    if (playoffError) msg('Resultatet sparades. Kontrollera slutspelsträdet i Arrangörsadmin. ' + playoffError.message,'error');
    else msg(generated ? 'Resultatet sparades och cupens slutspelsträd skapades.' : 'Resultatet sparades.','success');
  }

  function scoreDialog(matchId){
    const match=state.matches.find(x=>x.id===matchId);if(!match)return;
    const home=state.teams.get(match.home_team_id)?.name||'Hemmalag',away=state.teams.get(match.away_team_id)?.name||'Bortalag';
    const back=document.createElement('div');back.className='modalback open';back.innerHTML=`<div class="modal" role="dialog" aria-modal="true" aria-labelledby="reportScoreTitle"><h2 id="reportScoreTitle">Rapportera resultat</h2><p>${esc(home)} mot ${esc(away)} · ${esc(activeCup()?.name)}. Resultatet måste ha en vinnare.</p><form data-form="score" data-match="${esc(matchId)}"><label class="field" for="reportHomeScore">${esc(home)}</label><input id="reportHomeScore" name="home" type="number" inputmode="numeric" min="0" step="1" required><label class="field" for="reportAwayScore">${esc(away)}</label><input id="reportAwayScore" name="away" type="number" inputmode="numeric" min="0" step="1" required><div class="auth-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="btn light" data-action="close-score">Avbryt</button><button class="btn">Skicka resultat</button></div></form></div>`;
    document.body.append(back);
  }
  function adjustDialog(reportId){
    const r=state.reports.find(x=>x.id===reportId);if(!r)return;
    const back=document.createElement('div');back.dataset.cup=state.cupId;back.className='modalback open';back.innerHTML=`<div class="modal" role="dialog" aria-modal="true"><h2>Justera resultat</h2><p>${esc(r.match_label)} · ${esc(r.home_team)} mot ${esc(r.away_team)}. Resultatet måste ha en vinnare.</p><form data-form="adjust" data-report="${esc(reportId)}"><label class="field">${esc(r.home_team)}</label><input name="home" type="number" min="0" value="${r.home_score}" required><label class="field">${esc(r.away_team)}</label><input name="away" type="number" min="0" value="${r.away_score}" required><label class="field">Orsak till justering</label><textarea name="reason" rows="3" maxlength="500" required></textarea><div class="auth-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="btn light" data-action="close-score">Avbryt</button><button class="btn">Spara justering</button></div></form></div>`;
    document.body.append(back);
  }
  document.addEventListener('change', async event=>{
    if (event.target.matches('[data-playoff-view]')) {
      const round = event.target.value;
      const view = document.getElementById('playoff-view');
      const tree = view.querySelector('.playoff-tree');
      playoffView = {cupId:state.cupId,round};
      tree.toggleAttribute('data-round-view',round !== 'all');
      for (const card of tree.querySelectorAll('[data-bracket-round]')) {
        card.toggleAttribute('data-round-visible',card.dataset.bracketRound === round);
      }
      view.scrollLeft = 0;
      return;
    }
    const select=event.target.closest('[data-action="select-cup"]');
    if(select){state.cupId=select.value;sessionStorage.setItem('iksub-cup-id',state.cupId);await loadSelectedCup();}
  });
  document.addEventListener('click', async event=>{
    const routeButton=event.target.closest('[data-route]');if(routeButton){route(routeButton.dataset.route);return;}
    const button=event.target.closest('[data-action]');if(!button)return;
    const action=button.dataset.action;
    if (action === 'edit-cup') {
      const cup = activeCup();
      if (isAdmin() && cup && loadedCupId === cup.id) {
        const activeTeams = state.registrations.filter(row => ['pending','approved'].includes(row.status)).length;
        window.openCupEditor(cup,activeTeams,saved => {
          state.cups = state.cups.map(row => row.id === saved.id ? saved : row);
          renderAll();
          msg('Cupens uppgifter sparades.','success');
        });
      }
      return;
    }
    if (action === 'refresh-cup') { if (state.cups.length) await refresh(); else await loadCupData(); return; }
    if (action === 'download-cup-pdf' || action === 'publish-cup-pdf') {
      button.disabled = true;
      try { await exportCupPdf(button.dataset.kind, action === 'publish-cup-pdf'); }
      catch (error) { msg(error.message, 'error'); }
      finally { button.disabled = false; }
      return;
    }
    if(action==='choose-cup'){state.cupId=button.dataset.cup;sessionStorage.setItem('iksub-cup-id',state.cupId);await loadSelectedCup();if(button.dataset.destination)route(button.dataset.destination);return;}
    if(action==='register-managed-team'){window.registerManagedTeam(button.dataset.cup);return;}
    if(action==='report'){
      const match = state.matches.find(m => m.id === button.dataset.match);
      if (match && window.canReportForMatch?.(match)) scoreDialog(match.id);
      return;
    }
    if(action==='close-score'){button.closest('.modalback')?.remove();return;}
    if(action==='fill-testcup'){
      const cupId = button.dataset.cup;
      if (!isAdmin() || cupId !== state.cupId) return;
      if (fillOperation || state.busy) {
        showTestCupFeedback(cupId,'En åtgärd pågår. Vänta tills den är klar.');
        return;
      }
      fillOperation = cupId;
      button.disabled = true;
      button.textContent = 'Lägger till testlag…';
      showTestCupFeedback(cupId,'Kontrollerar lediga platser och befintliga testlag…');
      try {
        await fillTestCup(cupId);
      } catch (error) {
        showTestCupFeedback(cupId,'Kunde inte fylla på Testcup. ' + (error.message || 'Försök igen.'));
      } finally {
        fillOperation = null;
        if (state.cupId === cupId) await refresh();
      }
      return;
    }
    if(action==='set-cup-status'){await withBusy(button,async()=>{const {error}=await supabaseClient.from('cups').update({status:button.dataset.status,updated_at:new Date().toISOString()}).eq('id',state.cupId);if(error)throw error;msg('Cupstatus sparad.','success');await loadCupData();});return;}
    if(action==='review-registration'){
      const row=button.closest('.cup-data-row'),sel=row?.querySelector('[data-action="review-group"]');
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_review_cup_registration',{target_registration_id:button.dataset.registration,decision:button.dataset.decision,assigned_group:sel?.value||'Grupp A'});if(error)throw error;msg(button.dataset.decision==='approved'?'Laget är godkänt och kopplat till cupen.':'Anmälan har avslagits.','success');await refresh();});return;
    }
    if(action==='move-group'){
      const group=prompt('Ny grupp (till exempel Grupp B):','Grupp A');if(!group)return;
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_set_registration_group',{target_registration_id:button.dataset.registration,assigned_group:group.trim()});if(error)throw error;msg('Gruppindelningen sparad. Generera gruppschemat igen om matcherna inte har startat.','success');await refresh();});return;
    }
    if(action==='save-registration-group'){
      const row=button.closest('[data-registration-row]'),select=row?.querySelector('[data-action=\"group-choice\"]');if(!select?.value)return;
      const rebuild=state.matches.some(m=>m.phase==='group');
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_set_registration_group',{target_registration_id:button.dataset.registration,assigned_group:select.value});if(error)throw error;await refresh();msg(rebuild?'Gruppen sparad. Ospelade gruppmatcher byggdes om; tider och planer behöver ställas in igen.':'Gruppen sparad.','success');});return;
    }
    if(action==='withdraw-registration'){
      const reason=prompt('Ange orsak till avhoppet (sparas i cuphistoriken):');if(!reason?.trim())return;
      if(!confirm('Markera laget som avhoppat? Du kan byta in ett väntande lag efteråt.'))return;
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_withdraw_cup_registration',{target_registration_id:button.dataset.registration,reason:reason.trim()});if(error)throw error;msg('Avhoppet sparades. Byt in ett väntande lag om laget redan ligger i spelschemat.','success');await refresh();});return;
    }
    if(action==='replace-registration'){
      const row=button.closest('[data-registration-row]'),choice=row?.querySelector('[data-action=\"replacement-choice\"]')?.value;if(!choice){msg('Välj först ett väntande ersättningslag.','error');return;}
      const reason=prompt('Ange orsak till lagbytet (sparas i cuphistoriken):');if(!reason?.trim())return;
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_replace_cup_team',{outgoing_registration_id:button.dataset.registration,incoming_registration_id:choice,reason:reason.trim()});if(error)throw error;msg('Lagbytet sparades. Det ospelade spelschemat behöll tider och planer.','success');await refresh();});return;
    }
    if(action==='save-match'){
      if (!isAdmin() || loadedCupId !== state.cupId) return;
      const id = button.dataset.match, row = button.closest('[data-match-row]');
      const home = row.querySelector('[data-match-home]').value || null;
      const away = row.querySelector('[data-match-away]').value || null;
      const field = row.querySelector('[data-schedule-field]').value;
      await withBusy(button,async () => {
        const time = manualMatchTime(row.querySelector('[data-schedule-time]').value);
        validateMatchPlacement(id,time,field,[home,away]);
        const {error} = await supabaseClient.rpc('admin_update_cup_match',{
          target_match_id:id,new_home_team_id:home,new_away_team_id:away,new_scheduled_at:time,new_field_name:field
        });
        if (error) throw error;
        await refresh();
        msg('Matchändringen sparades.','success');
      });
      return;
    }
    if(action==='plan-schedule'){
      const cup = activeCup();
      if (!isAdmin() || !cup || loadedCupId !== cup.id) return;
      window.openSchedulePlanner({cup,matches:state.matches,teams:state.teams,phase:button.dataset.phase,
        saveFieldCount:async count => {
          const {error} = await supabaseClient.from('cups').update({planned_fields:count}).eq('id',cup.id);
          if (error) throw error;
          cup.planned_fields = count;
        },
        saveMatch:async (id,time,field) => {
          const {error} = await supabaseClient.rpc('admin_set_match_schedule',{
            target_match_id:id,new_scheduled_at:time,new_field_name:field
          });
          if (error) throw error;
        },
        onSaved:async () => { if (state.cupId === cup.id) await refresh(); }
      });
      return;
    }
    if(action==='generate-groups'){
      if(!confirm('Skapa om alla väntande gruppmatcher för den här cupen? Matcher med rapporterade resultat skyddas.'))return;
      await withBusy(button,async()=>{const {data,error}=await supabaseClient.rpc('admin_generate_group_schedule',{target_cup_id:state.cupId});if(error)throw error;msg(`${data} gruppmatcher skapades. Lägg till matchtider och planer i listan nedan.`,'success');await refresh();});return;
    }
    if(action==='save-schedule'){
      if (!isAdmin() || loadedCupId !== state.cupId) return;
      const match = state.matches.find(entry => entry.id === button.dataset.match);
      if (!match) return;
      const row = button.closest('[data-match-row]');
      const field = row.querySelector('[data-schedule-field]').value;
      await withBusy(button,async () => {
        const time = manualMatchTime(row.querySelector('[data-schedule-time]').value);
        validateMatchPlacement(match.id,time,field,[match.home_team_id,match.away_team_id]);
        const {error} = await supabaseClient.rpc('admin_set_match_schedule',{
          target_match_id:match.id,new_scheduled_at:time,new_field_name:field
        });
        if (error) throw error;
        await refresh();
        msg('Matchtid och plan har sparats.','success');
      });
      return;
    }
    if(action==='save-qualifiers'){
      const values=[...document.querySelectorAll('[data-qualifiers]')].map(x=>({group:x.dataset.qualifiers,count:Number(x.value)}));
      await withBusy(button,async()=>{for(const item of values){const {error}=await supabaseClient.rpc('admin_set_group_qualifiers',{target_cup_id:state.cupId,target_group_name:item.group,qualifying_count:item.count});if(error)throw error;}msg('Slutspelsplatserna har sparats.','success');await refresh();});return;
    }
    if(action==='generate-playoffs'){
      if(!confirm('Skapa om slutspelsträdet? Detta är möjligt innan något slutspelsresultat rapporterats.'))return;
      await withBusy(button,async()=>{const {data,error}=await supabaseClient.rpc('admin_generate_playoff_bracket',{target_cup_id:state.cupId});if(error)throw error;msg(`${data} slutspelsmatcher eller matcherutor har skapats.`,'success');await refresh();});return;
    }
    if(action==='resolve-result'){
      const cupId = state.cupId;
      const decision=button.dataset.decision;let reason=null;
      if(decision==='rejected'){reason=prompt('Ange varför resultatet avslås:');if(!reason?.trim())return;}
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_resolve_match_report',{target_report_id:button.dataset.report,decision,corrected_home_score:null,corrected_away_score:null,reason});if(error)throw error;await afterResultSaved(cupId,decision !== 'rejected');});return;
    }
    if(action==='adjust-result'){adjustDialog(button.dataset.report);return;}
    if(action==='filter-matches'){
      const filter = button.dataset.filter;
      renderMatches(filter);
      document.querySelector('#matches [aria-pressed="true"]')?.focus();
    }
  });
  document.addEventListener('dragstart',event=>{
    const registration=event.target.closest('[data-draggable-registration]');
    const slot=event.target.closest('[data-playoff-match][data-playoff-side]');
    if(registration){event.dataTransfer.setData('cup-registration',registration.dataset.draggableRegistration);event.dataTransfer.effectAllowed='move';registration.classList.add('dragging');}
    else if(slot&&isAdmin()){event.dataTransfer.setData('playoff-match',slot.dataset.playoffMatch);event.dataTransfer.setData('playoff-side',slot.dataset.playoffSide);event.dataTransfer.effectAllowed='move';slot.classList.add('dragging');}
  });
  document.addEventListener('dragend',event=>event.target.closest('.dragging')?.classList.remove('dragging'));
  document.addEventListener('dragover',event=>{const target=event.target.closest('[data-group-drop],[data-playoff-match][data-playoff-side]');if(target){event.preventDefault();target.classList.add('dragover');}});
  document.addEventListener('dragleave',event=>event.target.closest('.dragover')?.classList.remove('dragover'));
  document.addEventListener('drop',async event=>{
    const groupTarget=event.target.closest('[data-group-drop]');
    const playoffTarget=event.target.closest('[data-playoff-match][data-playoff-side]');
    if(groupTarget){event.preventDefault();groupTarget.classList.remove('dragover');const registrationId=event.dataTransfer.getData('cup-registration');if(!registrationId)return;const reg=state.registrations.find(r=>r.id===registrationId);if(!reg||reg.group_name===groupTarget.dataset.groupDrop)return;const rebuild=state.matches.some(m=>m.phase==='group');await withBusy(groupTarget,async()=>{const {error}=await supabaseClient.rpc('admin_set_registration_group',{target_registration_id:registrationId,assigned_group:groupTarget.dataset.groupDrop});if(error)throw error;await refresh();msg(rebuild?'Laget flyttades. Ospelade gruppmatcher byggdes om; tider och planer behöver ställas in igen.':'Laget flyttades och ändringen sparades.','success');});return;}
    if(playoffTarget){event.preventDefault();playoffTarget.classList.remove('dragover');const matchA=event.dataTransfer.getData('playoff-match'),sideA=event.dataTransfer.getData('playoff-side'),matchB=playoffTarget.dataset.playoffMatch,sideB=playoffTarget.dataset.playoffSide;if(!matchA||matchA===matchB)return;await withBusy(playoffTarget,async()=>{const {error}=await supabaseClient.rpc('admin_swap_playoff_slots',{match_a_id:matchA,side_a:sideA,match_b_id:matchB,side_b:sideB});if(error)throw error;msg('Slutspelsplatserna byttes och sparades.','success');await refresh();});}
  });
  document.addEventListener('submit',async event=>{
    const form=event.target.closest('[data-form]');if(!form)return;event.preventDefault();
    const data=new FormData(form);const type=form.dataset.form;
    if(type==='score'){
      const err=form.querySelector('.auth-error');const home=Number(data.get('home')),away=Number(data.get('away'));
      if(!Number.isInteger(home)||!Number.isInteger(away)||home<0||away<0){err.textContent='Ange två giltiga poängtal.';return;}if(home===away){err.textContent='Matchresultatet måste ha en vinnare. Ange olika poängtal.';return;}
      await withBusy(form.querySelector('button[type=submit],button:not([type])'),async()=>{
        const {error}=await supabaseClient.rpc('submit_match_result',{target_match_id:form.dataset.match,reported_home_score:home,reported_away_score:away});
        if(error) { err.textContent = error.message; return; }
        form.closest('.modalback')?.remove();
        if (!await refresh()) return;
        const match = state.matches.find(m => m.id === form.dataset.match);
        msg(match?.result_status === 'reported'
          ? 'Resultatet skickades till granskning. Aktivera direkt sparande med direct-match-results.sql i Supabase.'
          : 'Resultatet har sparats.','success');
      });
    }else if(type==='adjust'){
      const cupId = form.closest('.modalback').dataset.cup;
      const err=form.querySelector('.auth-error');const home=Number(data.get('home')),away=Number(data.get('away')),reason=String(data.get('reason')||'').trim();
      if(!Number.isInteger(home)||!Number.isInteger(away)||home<0||away<0||!reason){err.textContent='Fyll i poängen och ange en orsak.';return;}if(home===away){err.textContent='Matchresultatet måste ha en vinnare. Ange olika poängtal.';return;}
      await withBusy(form.querySelector('button[type=submit],button:not([type])'),async()=>{const {error}=await supabaseClient.rpc('admin_resolve_match_report',{target_report_id:form.dataset.report,decision:'adjusted',corrected_home_score:home,corrected_away_score:away,reason});if(error)throw error;form.closest('.modalback')?.remove();await afterResultSaved(cupId,true);});
    }
  });
  async function initialize(){
    if(typeof supabaseClient==='undefined')return;
    installStyles();
    state.cupId=sessionStorage.getItem('iksub-cup-id')||'';
    document.addEventListener('app-account-approved', () => {
      const {userId,role} = window.teamAppContext();
      if (state.userId === userId && state.role === role) return;
      Object.assign(state, {userId,role});
      loadCupData();
    });
    supabaseClient.auth.onAuthStateChange((event,session) => {
      if (!session) {
        ++cupLoadVersion;
        latestLoad = null;
        loadedCupId = '';
        lastUpdated = 0;
        Object.assign(state, {userId:'',role:'member',cups:[],cupId:'',registrations:[],matches:[],standings:[],reports:[],advancement:[],teams:new Map()});
      }
    });
  }
  document.addEventListener('season-cups-updated', () => loadCupData());
  document.addEventListener('player-team-loaded', () => {
    if (loadedCupId && loadedCupId === state.cupId) renderMatches(document.querySelector('#matches [aria-pressed=true]')?.dataset.filter);
  });
  document.addEventListener('cup-registration-sent', event => {
    if (event.detail === state.cupId) refresh().catch(error => msg(error.message, 'error'));
  });
  initialize();
})();
