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
  const cupSelect = (className='cup-data-select') => `<label class="cup-data-cup-select">Cup <select class="${className}" data-action="select-cup">${state.cups.map(c => `<option value="${esc(c.id)}" ${c.id===state.cupId?'selected':''}>${esc(c.name)} · ${c.year}</option>`).join('')}</select></label>`;
  const statusText = status => ({draft:'Förberedelse',registration_open:'Anmälan öppen',in_progress:'Pågår',complete:'Avslutad',cancelled:'Inställd'}[status] || status || '—');
  const cupHeader = (title, intro='') => `<div class="cup-data-head"><div><div class="eyebrow">Sommarsäsong ${activeCup()?.year || new Date().getFullYear()}</div><h1 class="heading">${title}</h1>${intro?`<p class="sub">${intro}</p>`:''}</div>${state.cups.length?cupSelect():''}</div>`;
  const empty = text => `<div class="card empty">${esc(text)}</div>`;
  const statusPill = status => `<span class="cup-data-pill" data-state="${esc(status)}">${esc(statusText(status))}</span>`;
  const groupSelect = (value='', action='set-group', registrationId='') => `<select class="select" data-action="${action}" ${registrationId?`data-registration="${esc(registrationId)}"`:''}>${groupOptions.map(g=>`<option value="Grupp ${g}" ${value===`Grupp ${g}`?'selected':''}>Grupp ${g}</option>`).join('')}</select>`;
  const dateLabel = value => value ? new Date(value).toLocaleString('sv-SE',{dateStyle:'short',timeStyle:'short'}) : 'Tid meddelas';
  const toLocalInput = value => {
    if (!value) return '';
    const d = new Date(value); d.setMinutes(d.getMinutes()-d.getTimezoneOffset());
    return d.toISOString().slice(0,16);
  };
  function installStyles() {
    const style = document.createElement('style'); style.textContent = `
      .cup-data-notice{margin:0 0 16px;padding:11px 14px;border:1px solid #f1d2bc;border-radius:10px;background:#fff8f2;color:#8b481d;font-size:13px}.cup-data-notice[hidden]{display:none}.cup-data-notice[data-kind=error]{background:#fff3f1;border-color:#efc4bb;color:#9b3525}.cup-data-notice[data-kind=success]{background:#f0f8f2;border-color:#cfe4d2;color:#356a42}
      .cup-data-head{display:flex;justify-content:space-between;align-items:end;gap:14px;flex-wrap:wrap;margin-bottom:18px}.cup-data-cup-select{display:flex;align-items:center;gap:8px;font-size:12px;color:#77736e}.cup-data-cup-select select{max-width:250px}.cup-data-nav{display:flex;gap:8px;flex-wrap:wrap;margin:15px 0 20px}.cup-data-nav button{border:1px solid #e7e5e2;background:white;color:#6b6259;padding:9px 13px;border-radius:9px;font:600 12px 'DM Sans';cursor:pointer}.cup-data-nav button.active,.cup-data-nav button:hover{background:#d97532;border-color:#d97532;color:white}.cup-data-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:13px}.cup-data-card{background:#fff;border:1px solid #e7e5e2;border-radius:14px;padding:18px}.cup-data-card h3{margin:0 0 7px;font:600 18px 'Space Grotesk'}.cup-data-card p{color:#77736e;font-size:12px;line-height:1.55}.cup-data-card .cup-data-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.cup-data-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px;margin:12px 0 20px}.cup-data-kpi{padding:14px 16px;background:#fff;border:1px solid #e7e5e2;border-radius:12px}.cup-data-kpi b{display:block;font:600 22px 'Space Grotesk';color:#b85f27}.cup-data-kpi span{font-size:11px;color:#77736e}.cup-data-panel{margin:14px 0;background:#fff;border:1px solid #e7e5e2;border-radius:14px;padding:18px}.cup-data-panel h2{font:600 20px 'Space Grotesk';margin:0 0 13px}.cup-data-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-top:1px solid #eff0ec}.cup-data-row:first-of-type{border-top:0}.cup-data-row strong{font-size:13px}.cup-data-row small{display:block;color:#77736e;margin-top:3px;font-size:11px}.cup-data-inline{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.cup-data-inline input,.cup-data-inline select,.cup-data-form input{border:1px solid #e7e5e2;border-radius:8px;padding:9px 10px;font:13px 'DM Sans';background:#fff;color:#292724}.cup-data-inline input[type=datetime-local]{max-width:205px}.cup-data-inline input[type=text]{max-width:120px}.cup-data-form{display:flex;gap:9px;flex-wrap:wrap;align-items:end}.cup-data-form label{display:flex;flex-direction:column;gap:5px;font-size:11px;color:#77736e}.cup-data-form input{min-width:220px}.cup-data-team{font-weight:600}.cup-data-score{font:600 16px 'Space Grotesk';white-space:nowrap}.cup-data-table-wrap{overflow:auto}.cup-data-table{width:100%;border-collapse:collapse;font-size:12px}.cup-data-table th,.cup-data-table td{text-align:left;padding:10px 8px;border-bottom:1px solid #eff0ec;white-space:nowrap}.cup-data-table th{color:#77736e;font-weight:600}.cup-data-table td:first-child{font-weight:700;color:#b85f27}.cup-data-bracket{display:flex;gap:12px;overflow:auto;padding:8px 0}.cup-data-round{min-width:205px;flex:1}.cup-data-round h3{font-size:12px;color:#a8511f}.cup-data-game{background:#fffaf6;border:1px solid #f0d7c3;border-left:3px solid #d97532;border-radius:9px;padding:10px;margin:9px 0;font-size:12px;min-height:60px}.cup-data-game small{display:block;color:#77736e;margin-top:4px}.cup-data-pill{display:inline-block;background:#f3f3f2;color:#665d53;padding:5px 8px;border-radius:14px;font-size:10px;font-weight:700}.cup-data-pill[data-state=approved],.cup-data-pill[data-state=confirmed],.cup-data-pill[data-state=complete]{background:#edf5ee;color:#356a42}.cup-data-pill[data-state=pending],.cup-data-pill[data-state=reported],.cup-data-pill[data-state=draft]{background:#fff0e4;color:#a8511f}.cup-data-muted{font-size:11px;color:#77736e}.cup-data-busy{opacity:.6;pointer-events:none}@media(max-width:600px){.cup-data-row{align-items:flex-start;flex-direction:column}.cup-data-form input{min-width:100%}.cup-data-cup-select{width:100%}.cup-data-cup-select select{flex:1;max-width:none}}`;
    document.head.append(style);
  }
  function route(id) {
    if (typeof go === 'function') go(id);
    document.querySelectorAll('.page').forEach(el => el.classList.toggle('show', el.id===id));
    document.querySelectorAll('.nav button').forEach(el => el.classList.toggle('active', el.dataset.page===id));
  }
  function renderHome() {
    const root=document.getElementById('home'); if(!root) return;
    const cup=activeCup();
    const activeTeams=state.registrations.filter(r=>['pending','approved'].includes(r.status)).length;
    const matchesPlayed=state.matches.filter(m=>m.result_status==='confirmed').length;
    const next=state.matches.find(m=>m.result_status==='pending'&&m.home_team_id&&m.away_team_id);
    root.innerHTML=`<div class="eyebrow">IKSU BRÄNNBOLL · ${cup?cup.year:new Date().getFullYear()}</div><h1 class="heading">${state.userId?'Välkommen till cupen':'Turneringsöversikt'}</h1><p class="sub">Cupdata visas från den gemensamma databasen.</p>${cup?`<div class="hero"><div><small>${esc(cup.name.toUpperCase())} · ${esc(statusText(cup.status))}</small><h2>Samla laget och följ turneringen.</h2><p>Anmälningar, matcher och tabeller för vald cup.</p></div><div class="hero-date"><b>${cup.year}</b><span>Upp till ${cup.max_teams||25} lag</span></div></div><div class="cup-data-kpis"><div class="cup-data-kpi"><b>${activeTeams} / ${cup.max_teams||25}</b><span>Aktiva anmälningar</span></div><div class="cup-data-kpi"><b>${state.matches.length}</b><span>Matcher</span></div><div class="cup-data-kpi"><b>${matchesPlayed}</b><span>Bekräftade resultat</span></div><div class="cup-data-kpi"><b>${next?dateLabel(next.scheduled_at):'—'}</b><span>Nästa match</span></div></div><div class="cup-data-panel"><h2>Nästa match</h2>${next?matchHtml(next):'<p class="cup-data-muted">Inga kommande matcher finns för cupen ännu.</p>'}<div class="cup-data-actions"><button class="btn" data-route="cups">Öppna cupanmälan</button><button class="btn light" data-route="matches">Visa matcher</button><button class="btn light" data-route="table">Tabell & slutspel</button></div></div>`:empty('Inga cuper finns i databasen ännu. En administratör kan skapa cuper i Supabase.')}`;
  }
  function renderCups() {
    const root=document.getElementById('cups'); if(!root) return;
    if(!state.cups.length){root.innerHTML=cupHeader('Sommarens cuper')+empty('Det finns inga cuper i databasen ännu.');return;}
    const cup=activeCup();
    const active=state.registrations.filter(r=>['pending','approved'].includes(r.status));
    const pending=state.registrations.filter(r=>r.status==='pending');
    root.innerHTML=`${cupHeader('Sommarens cuper','Välj cup för att se anmälan, lag och turneringsstatus.')}<div class="cup-data-grid">${state.cups.map(c=>`<article class="cup-data-card"><div class="eyebrow">${c.year} · ${statusText(c.status)}</div><h3>${esc(c.name)}</h3><p>${esc(c.description||'Egen anmälan, gruppindelning, matcher och slutspel.')}</p><p><strong>${c.id===state.cupId?active.length:'—'} / ${c.max_teams||25}</strong> platser i vald cup</p><div class="cup-data-actions"><button class="btn ${c.id===state.cupId?'':'light'}" data-action="choose-cup" data-cup="${esc(c.id)}">${c.id===state.cupId?'Vald cup':'Öppna cupen'}</button></div></article>`).join('')}</div>${cup?`<div class="cup-data-panel"><div class="cup-data-head"><div><div class="eyebrow">${cup.year} · ${esc(statusText(cup.status))}</div><h2>${esc(cup.name)} · anmälan</h2></div>${statusPill(cup.status)}</div><div class="cup-data-kpis"><div class="cup-data-kpi"><b>${active.length} / ${cup.max_teams||25}</b><span>Platser upptagna eller väntande</span></div><div class="cup-data-kpi"><b>${state.registrations.filter(r=>r.status==='approved').length}</b><span>Godkända lag</span></div><div class="cup-data-kpi"><b>${pending.length}</b><span>Väntar på godkännande</span></div></div>${cup.status==='registration_open'?`<form class="cup-data-form" data-form="registration"><label>Lagnamn<input name="team_name" maxlength="80" required placeholder="Skriv lagets namn"></label><button class="btn" ${state.busy?'disabled':''}>Skicka anmälan</button></form><p class="cup-data-muted">Anmälan blir synlig efter administratörens godkännande. Gräns: ${cup.max_teams||25} lag.</p>`:`<p>Anmälan är ${cup.status==='draft'?'inte öppen ännu':'stängd'}.</p>`}</div><div class="cup-data-panel"><h2>Lag i ${esc(cup.name)}</h2>${state.registrations.length?state.registrations.map(r=>`<div class="cup-data-row"><div><strong>${esc(r.requested_team_name)}</strong><small>${esc(r.group_name||'Grupp ej tilldelad')}</small></div>${statusPill(r.status)}</div>`).join(''):empty('Inga lag har anmält sig ännu.')}</div>`:''}`;
  }
  function matchHtml(m, admin=false) {
    const home=state.teams.get(m.home_team_id)?.name||'Lag ej tilldelat';
    const away=state.teams.get(m.away_team_id)?.name||'Lag ej tilldelat';
    const score=m.result_status==='confirmed'?`<b>${m.home_score} – ${m.away_score}</b>`:'–';
    return `<div class="cup-data-row"><div><strong>${esc(home)} <span class="cup-data-muted">mot</span> ${esc(away)}</strong><small>${esc(m.round_name||m.group_name||'Match')} · ${esc(dateLabel(m.scheduled_at))}${m.field_name?' · '+esc(m.field_name):''}</small></div><div class="cup-data-inline"><span class="cup-data-score">${score}</span>${statusPill(m.result_status)}${m.result_status==='pending'&&m.home_team_id&&m.away_team_id?`<button class="btn light" data-action="report" data-match="${esc(m.id)}">Rapportera</button>`:''}</div>${admin&&m.phase==='group'?`<div class="cup-data-inline"><input type="datetime-local" aria-label="Matchtid" data-schedule-time="${esc(m.id)}" value="${toLocalInput(m.scheduled_at)}"><input type="text" maxlength="40" aria-label="Plan" placeholder="Plan" data-schedule-field="${esc(m.id)}" value="${esc(m.field_name||'')}"><button class="btn light" data-action="save-schedule" data-match="${esc(m.id)}">Spara tid/plan</button></div>`:''}</div>`;
  }
  function renderMatches() {
    const root=document.getElementById('matches'); if(!root)return;
    const groups=[...new Set(state.matches.filter(m=>m.phase==='group').map(m=>m.group_name).filter(Boolean))].sort();
    const groupPanels=groups.map(g=>`<div class="cup-data-panel"><h2>${esc(g)}</h2>${state.matches.filter(m=>m.phase==='group'&&m.group_name===g).sort((a,b)=>String(a.scheduled_at||'').localeCompare(String(b.scheduled_at||''))).map(m=>matchHtml(m)).join('')}</div>`).join('');
    const playoffMatches=state.matches.filter(m=>m.phase==='playoff').sort((a,b)=>(a.playoff_round||0)-(b.playoff_round||0));
    const playoffPanel=playoffMatches.length?`<div class="cup-data-panel"><h2>Slutspel</h2>${playoffMatches.map(m=>matchHtml(m)).join('')}</div>`:'';
    const content=groupPanels+playoffPanel||empty('Det finns inga matcher i databasen för den här cupen ännu.');
    root.innerHTML=`${cupHeader('Matcher','Spelschemat och resultat är kopplade till vald cup.')}<div class="cup-data-nav"><button class="active" data-action="filter-matches" data-filter="all">Alla matcher</button><button data-action="filter-matches" data-filter="group">Gruppspel</button><button data-action="filter-matches" data-filter="playoff">Slutspel</button></div><div id="cupMatchList">${content}</div>`;
  }
  function renderTables() {
    const root=document.getElementById('table'); if(!root)return;
    const groups=[...new Set(state.standings.map(s=>s.group_name).filter(Boolean))].sort();
    const tables=groups.map(g=>`<div class="cup-data-panel"><h2>${esc(g)}</h2><div class="cup-data-table-wrap"><table class="cup-data-table"><thead><tr><th>#</th><th>Lag</th><th>SM</th><th>V</th><th>F</th><th>Gjorda</th><th>Insläppta</th><th>Poäng</th></tr></thead><tbody>${state.standings.filter(s=>s.group_name===g).map(s=>`<tr><td>${s.group_position}</td><td>${esc(s.team_name)}</td><td>${s.played}</td><td>${s.wins}</td><td>${s.losses}</td><td>${s.points_for}</td><td>${s.points_against}</td><td><strong>${s.points}</strong></td></tr>`).join('')}</tbody></table></div></div>`).join('');
    const playoff=state.matches.filter(m=>m.phase==='playoff').sort((a,b)=>(a.playoff_round||0)-(b.playoff_round||0)||(a.bracket_position||0)-(b.bracket_position||0));
    const rounds=[...new Set(playoff.map(m=>m.round_name||`Runda ${m.playoff_round}`))];
    const bracket=playoff.length?`<div class="cup-data-bracket">${rounds.map(r=>`<section class="cup-data-round"><h3>${esc(r)}</h3>${playoff.filter(m=>(m.round_name||`Runda ${m.playoff_round}`)===r).map(m=>`<div class="cup-data-game"><div>${esc(state.teams.get(m.home_team_id)?.name||'Vinnare föregående match / bye')}</div><div>${esc(state.teams.get(m.away_team_id)?.name||'Vinnare föregående match / bye')}</div><small>${m.result_status==='confirmed'?`${m.home_score} – ${m.away_score}`:statusText(m.result_status)}</small></div>`).join('')}</section>`).join('')}</div>`:empty('Slutspelsträdet visas här när cupadministratören skapar det.');
    const adminSettings=isAdmin()&&groups.length?`<div class="cup-data-panel"><h2>Slutspelsplatser</h2><p>Välj hur många lag som går vidare från varje grupp.</p>${groups.map(g=>{const a=state.advancement.find(x=>x.group_name===g);return `<div class="cup-data-row"><strong>${esc(g)}</strong><div class="cup-data-inline"><input type="number" min="1" max="25" value="${a?.teams_qualifying||2}" data-qualifiers="${esc(g)}"><span class="cup-data-muted">lag vidare</span></div></div>`}).join('')}<button class="btn" data-action="save-qualifiers">Spara platser per grupp</button> <button class="btn light" data-action="generate-playoffs">Skapa/uppdatera slutspel</button></div>`:'';
    root.innerHTML=`${cupHeader('Tabell & slutspel','Tabellerna räknas från bekräftade gruppspelsresultat. Varje vinst ger 1 poäng.')}<div class="cup-data-panel"><h2>Gruppspel</h2>${tables||empty('Gruppindelning och godkända lag visas när arrangören har placerat lagen i grupper.')}</div>${adminSettings}<div class="cup-data-panel"><h2>Slutspelsträd</h2>${bracket}</div>`;
  }
  function renderAdmin() {
    const root=document.getElementById('admin'); if(!root)return;
    const cup=activeCup(); if(!cup){root.innerHTML=cupHeader('Arrangörsadmin')+empty('Skapa eller välj en cup först.');return;}
    const active=state.registrations.filter(r=>['pending','approved'].includes(r.status)).length;
    const waiting=state.registrations.filter(r=>r.status==='pending');
    const teams=state.registrations.filter(r=>r.status==='approved');
    const reports=state.reports.filter(r=>r.match_id);
    root.innerHTML=`${cupHeader('Arrangörsadmin','Administrera bara den valda cupen. Ändringar sparas i Supabase.')}<div class="cup-data-kpis"><div class="cup-data-kpi"><b>${active} / ${cup.max_teams||25}</b><span>Anmälningar</span></div><div class="cup-data-kpi"><b>${waiting.length}</b><span>Väntar på granskning</span></div><div class="cup-data-kpi"><b>${state.matches.length}</b><span>Matcher</span></div><div class="cup-data-kpi"><b>${reports.filter(r=>r.decision_status==='pending').length}</b><span>Resultat att granska</span></div></div><div class="cup-data-panel"><h2>Cupstatus · ${esc(cup.name)}</h2><div class="cup-data-row"><div><strong>${esc(statusText(cup.status))}</strong><small>Max ${cup.max_teams||25} lag per cup</small></div><div class="cup-data-inline">${statusPill(cup.status)}${cup.status==='registration_open'?`<button class="btn light" data-action="set-cup-status" data-status="in_progress">Stäng anmälan / starta cup</button>`:`<button class="btn" data-action="set-cup-status" data-status="registration_open">Öppna anmälan</button>`}<button class="btn light" data-action="set-cup-status" data-status="complete">Avsluta cup</button></div></div></div><div class="cup-data-panel"><h2>Anmälningar · ${waiting.length} väntar</h2>${state.registrations.length?state.registrations.map(r=>`<div class="cup-data-row"><div><strong>${esc(r.requested_team_name)}</strong><small>${esc(r.status==='approved'?r.group_name||'Grupp ej tilldelad':'Inskickad '+dateLabel(r.created_at))}</small></div><div class="cup-data-inline">${r.status==='pending'?`${groupSelect('','review-group',r.id)}<button class="btn" data-action="review-registration" data-registration="${esc(r.id)}" data-decision="approved">Godkänn</button><button class="btn light" data-action="review-registration" data-registration="${esc(r.id)}" data-decision="rejected">Avslå</button>`:statusPill(r.status)}${r.status==='approved'?`<button class="btn light" data-action="move-group" data-registration="${esc(r.id)}">Byt grupp</button>`:''}</div></div>`).join(''):empty('Inga laganmälningar ännu.')}</div><div class="cup-data-panel"><h2>Gruppschema</h2><p>Skapa alla inbördes gruppmatcher från godkända lag och gruppindelning. En ny generering är bara tillåten innan resultat har rapporterats.</p><div class="cup-data-actions"><button class="btn" data-action="generate-groups">Generera gruppmatcher</button></div>${state.matches.filter(m=>m.phase==='group').length?state.matches.filter(m=>m.phase==='group').map(m=>matchHtml(m,true)).join(''):''}</div><div class="cup-data-panel"><h2>Inrapporterade resultat</h2>${reports.length?reports.map(r=>`<div class="cup-data-row"><div><strong>${esc(r.match_label)}</strong><small>${esc(r.home_team)} ${r.home_score} – ${r.away_score} ${esc(r.away_team)} · ${dateLabel(r.created_at)} · ${statusText(r.decision_status)}</small></div><div class="cup-data-inline">${r.decision_status==='pending'?`<button class="btn" data-action="resolve-result" data-report="${esc(r.id)}" data-decision="accepted">Godkänn</button><button class="btn light" data-action="adjust-result" data-report="${esc(r.id)}">Justera</button><button class="btn light" data-action="resolve-result" data-report="${esc(r.id)}" data-decision="rejected">Avslå</button>`:statusPill(r.decision_status)}</div></div>`).join(''):empty('Inga resultat har rapporterats ännu.')}</div><div class="cup-data-panel"><h2>Slutspel</h2><p>Välj antal lag som går vidare per grupp på sidan Tabell & slutspel. Tabellen använder bara resultat som arrangören bekräftat.</p><button class="btn light" data-route="table">Öppna tabell och slutspel</button></div>`;
  }
  async function loadCupData() {
    if(!state.userId)return;
    msg('Hämtar cupdata…');
    const {data:cups,error}=await supabaseClient.from('cups').select('id,name,year,status,max_teams').order('year',{ascending:false}).order('name');
    if(error){msg('Cupdatabasen är inte klar ännu. Kör cup-flow-migration.sql i Supabase SQL Editor. Detalj: '+error.message,'error');return;}
    state.cups=cups||[];
    if(!state.cups.some(c=>c.id===state.cupId))state.cupId=state.cups[0]?.id||'';
    if(state.cupId)sessionStorage.setItem('iksub-cup-id',state.cupId);
    await loadSelectedCup(); msg(''); renderAll();
  }
  async function loadSelectedCup() {
    if(!state.cupId){state.registrations=[];state.matches=[];state.standings=[];state.reports=[];state.advancement=[];return;}
    const id=state.cupId;
    const results=await Promise.all([
      supabaseClient.from('cup_registrations').select('*').eq('cup_id',id).order('created_at'),
      supabaseClient.from('cup_matches').select('*').eq('cup_id',id).order('scheduled_at',{nullsFirst:true}).order('phase').order('playoff_round').order('bracket_position'),
      supabaseClient.rpc('get_cup_standings',{target_cup_id:id}),
      supabaseClient.from('cup_group_advancement').select('*').eq('cup_id',id),
      supabaseClient.from('teams').select('id,name'),
      isAdmin()?supabaseClient.from('match_result_reports').select('*').eq('cup_id',id).order('created_at',{ascending:false}):Promise.resolve({data:[],error:null})
    ]);
    const [registrations,matches,standings,advancement,teams,reports]=results;
    const failure=[registrations,matches,standings,advancement,teams,reports].find(x=>x.error);
    if(failure){msg('Kunde inte läsa cupdata. Kontrollera att cup-flow-migration.sql är körd och att RLS-policyn tillåter åtkomst. '+failure.error.message,'error');return;}
    state.registrations=registrations.data||[];state.matches=matches.data||[];state.standings=standings.data||[];state.advancement=advancement.data||[];state.teams=new Map((teams.data||[]).map(t=>[t.id,t]));state.reports=reports.data||[];
  }
  function renderAll(){renderHome();renderCups();renderMatches();renderTables();if(isAdmin())renderAdmin();}
  async function refresh(){await loadSelectedCup();renderAll();}
  async function withBusy(button, fn){if(state.busy)return;state.busy=true;button?.classList.add('cup-data-busy');try{await fn();}catch(e){msg(e?.message||'Åtgärden misslyckades.','error');}finally{state.busy=false;button?.classList.remove('cup-data-busy');}}
  function scoreDialog(matchId){
    const match=state.matches.find(x=>x.id===matchId);if(!match)return;
    const home=state.teams.get(match.home_team_id)?.name||'Hemmalag',away=state.teams.get(match.away_team_id)?.name||'Bortalag';
    const back=document.createElement('div');back.className='modalback open';back.innerHTML=`<div class="modal" role="dialog" aria-modal="true"><h2>Rapportera resultat</h2><p>${esc(home)} mot ${esc(away)} · ${esc(activeCup()?.name)}. Resultatet måste ha en vinnare.</p><form data-form="score" data-match="${esc(matchId)}"><label class="field">${esc(home)}</label><input name="home" type="number" min="0" step="1" required><label class="field">${esc(away)}</label><input name="away" type="number" min="0" step="1" required><div class="auth-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="btn light" data-action="close-score">Avbryt</button><button class="btn">Skicka resultat</button></div></form></div>`;
    document.body.append(back);
  }
  function adjustDialog(reportId){
    const r=state.reports.find(x=>x.id===reportId);if(!r)return;
    const back=document.createElement('div');back.className='modalback open';back.innerHTML=`<div class="modal" role="dialog" aria-modal="true"><h2>Justera resultat</h2><p>${esc(r.match_label)} · ${esc(r.home_team)} mot ${esc(r.away_team)}. Resultatet måste ha en vinnare.</p><form data-form="adjust" data-report="${esc(reportId)}"><label class="field">${esc(r.home_team)}</label><input name="home" type="number" min="0" value="${r.home_score}" required><label class="field">${esc(r.away_team)}</label><input name="away" type="number" min="0" value="${r.away_score}" required><label class="field">Orsak till justering</label><textarea name="reason" rows="3" maxlength="500" required></textarea><div class="auth-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="btn light" data-action="close-score">Avbryt</button><button class="btn">Spara justering</button></div></form></div>`;
    document.body.append(back);
  }
  document.addEventListener('change', async event=>{
    const select=event.target.closest('[data-action="select-cup"]');
    if(select){state.cupId=select.value;sessionStorage.setItem('iksub-cup-id',state.cupId);await loadSelectedCup();renderAll();}
  });
  document.addEventListener('click', async event=>{
    const routeButton=event.target.closest('[data-route]');if(routeButton){route(routeButton.dataset.route);return;}
    const button=event.target.closest('[data-action]');if(!button)return;
    const action=button.dataset.action;
    if(action==='choose-cup'){state.cupId=button.dataset.cup;sessionStorage.setItem('iksub-cup-id',state.cupId);await loadSelectedCup();renderAll();return;}
    if(action==='report'){scoreDialog(button.dataset.match);return;}
    if(action==='close-score'){button.closest('.modalback')?.remove();return;}
    if(action==='set-cup-status'){await withBusy(button,async()=>{const {error}=await supabaseClient.from('cups').update({status:button.dataset.status,updated_at:new Date().toISOString()}).eq('id',state.cupId);if(error)throw error;msg('Cupstatus sparad.','success');await loadCupData();});return;}
    if(action==='review-registration'){
      const row=button.closest('.cup-data-row'),sel=row?.querySelector('[data-action="review-group"]');
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_review_cup_registration',{target_registration_id:button.dataset.registration,decision:button.dataset.decision,assigned_group:sel?.value||'Grupp A'});if(error)throw error;msg(button.dataset.decision==='approved'?'Laget är godkänt och kopplat till cupen.':'Anmälan har avslagits.','success');await refresh();});return;
    }
    if(action==='move-group'){
      const group=prompt('Ny grupp (till exempel Grupp B):','Grupp A');if(!group)return;
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_set_registration_group',{target_registration_id:button.dataset.registration,assigned_group:group.trim()});if(error)throw error;msg('Gruppindelningen sparad. Generera gruppschemat igen om matcherna inte har startat.','success');await refresh();});return;
    }
    if(action==='generate-groups'){
      if(!confirm('Skapa om alla väntande gruppmatcher för den här cupen? Matcher med rapporterade resultat skyddas.'))return;
      await withBusy(button,async()=>{const {data,error}=await supabaseClient.rpc('admin_generate_group_schedule',{target_cup_id:state.cupId});if(error)throw error;msg(`${data} gruppmatcher skapades. Lägg till matchtider och planer i listan nedan.`,'success');await refresh();});return;
    }
    if(action==='save-schedule'){
      const time=document.querySelector(`[data-schedule-time="${CSS.escape(button.dataset.match)}"]`)?.value;
      const field=document.querySelector(`[data-schedule-field="${CSS.escape(button.dataset.match)}"]`)?.value||'';
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_set_match_schedule',{target_match_id:button.dataset.match,new_scheduled_at:time?new Date(time).toISOString():null,new_field_name:field});if(error)throw error;msg('Matchtid och plan har sparats.','success');await refresh();});return;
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
      const decision=button.dataset.decision;let reason=null;
      if(decision==='rejected'){reason=prompt('Ange varför resultatet avslås:');if(!reason?.trim())return;}
      await withBusy(button,async()=>{const {error}=await supabaseClient.rpc('admin_resolve_match_report',{target_report_id:button.dataset.report,decision,corrected_home_score:null,corrected_away_score:null,reason});if(error)throw error;msg('Resultatet har hanterats. Bekräftade resultat uppdaterar match och tabell.','success');await refresh();});return;
    }
    if(action==='adjust-result'){adjustDialog(button.dataset.report);return;}
    if(action==='filter-matches'){
      const filter=button.dataset.filter;const list=document.getElementById('cupMatchList');
      if(list){const rows=state.matches.filter(m=>filter==='all'||m.phase===filter);list.innerHTML=rows.length?rows.map(m=>matchHtml(m)).join(''):'<p class="cup-data-muted">Inga matcher i den här vyn.</p>';}
    }
  });
  document.addEventListener('submit',async event=>{
    const form=event.target.closest('[data-form]');if(!form)return;event.preventDefault();
    const data=new FormData(form);const type=form.dataset.form;
    if(type==='registration'){
      await withBusy(form.querySelector('button'),async()=>{const {error}=await supabaseClient.rpc('submit_cup_registration',{target_cup_id:state.cupId,requested_name:String(data.get('team_name')||'').trim()});if(error)throw error;form.reset();msg('Anmälan är inskickad och inväntar godkännande.','success');await refresh();});
    }else if(type==='score'){
      const err=form.querySelector('.auth-error');const home=Number(data.get('home')),away=Number(data.get('away'));
      if(!Number.isInteger(home)||!Number.isInteger(away)||home<0||away<0){err.textContent='Ange två giltiga poängtal.';return;}if(home===away){err.textContent='Matchresultatet måste ha en vinnare. Ange olika poängtal.';return;}
      await withBusy(form.querySelector('button[type=submit],button:not([type])'),async()=>{const {error}=await supabaseClient.rpc('submit_match_result',{target_match_id:form.dataset.match,reported_home_score:home,reported_away_score:away});if(error)throw error;form.closest('.modalback')?.remove();msg('Resultatet har skickats till arrangören för granskning.','success');await refresh();});
    }else if(type==='adjust'){
      const err=form.querySelector('.auth-error');const home=Number(data.get('home')),away=Number(data.get('away')),reason=String(data.get('reason')||'').trim();
      if(!Number.isInteger(home)||!Number.isInteger(away)||home<0||away<0||!reason){err.textContent='Fyll i poängen och ange en orsak.';return;}if(home===away){err.textContent='Matchresultatet måste ha en vinnare. Ange olika poängtal.';return;}
      await withBusy(form.querySelector('button[type=submit],button:not([type])'),async()=>{const {error}=await supabaseClient.rpc('admin_resolve_match_report',{target_report_id:form.dataset.report,decision:'adjusted',corrected_home_score:home,corrected_away_score:away,reason});if(error)throw error;form.closest('.modalback')?.remove();msg('Resultatjusteringen har sparats och loggats.','success');await refresh();});
    }
  });
  async function initialize(){
    if(typeof supabaseClient==='undefined')return;
    installStyles();
    state.cupId=sessionStorage.getItem('iksub-cup-id')||'';
    const {data}=await supabaseClient.auth.getSession();
    if(data.session?.user){state.userId=data.session.user.id;const {data:p}=await supabaseClient.from('user_profiles').select('role,approval_status').eq('id',state.userId).maybeSingle();if(p?.approval_status==='approved')state.role=p.role||'member';await loadCupData();}
    supabaseClient.auth.onAuthStateChange(async(_event,session)=>{
      state.userId=session?.user?.id||'';state.role='member';
      if(!state.userId){state.cups=[];state.cupId='';renderAll();return;}
      const {data:p}=await supabaseClient.from('user_profiles').select('role,approval_status').eq('id',state.userId).maybeSingle();
      if(p?.approval_status==='approved')state.role=p.role||'member';
      await loadCupData();
    });
  }
  initialize();
})();
