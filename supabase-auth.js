/* Supabase browser client. The publishable key is designed for browser use;
   database safety depends on the RLS policies in supabase-migration.sql. */
const SUPABASE_URL = 'https://xxgklbjadngaezbqsage.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_jxg-IsKjl21M5n4Im5N5Lw_MHryjQgS';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
});
window.teamSupabaseClient = supabaseClient;

let activeProfile = null;
let activeAuthUser = null;
let recoveryInProgress = false;
let loadingAuthUserId = '';
window.teamAppContext = () => ({ userId: sessionUserId || '', role: sessionRole || 'member' });

const summerCupNames = ['Förcupen', 'Junicupen', 'Julicupen', 'Augusticupen', 'Septembercupen'];

async function ensureSummerCups() {
  const year = new Date().getFullYear();
  const { data, error } = await supabaseClient.from('cups').select('name').eq('year', year);
  if (error) {
    console.warn('Kunde inte läsa säsongens cuper:', error.message);
    return;
  }
  const existing = new Set((data || []).map(cup => cup.name));
  const missing = summerCupNames
    .filter(name => !existing.has(name))
    .map(name => ({ name, year, status: 'draft' }));
  if (!missing.length) return;
  const { error: insertError } = await supabaseClient.from('cups').insert(missing);
  if (insertError) console.warn('Kunde inte skapa säsongens cuper:', insertError.message);
}

const authScreenMessage = (message, success = false) => {
  const error = document.getElementById('authError');
  error.textContent = message || '';
  error.style.color = success ? '#34754e' : '';
};

function showSignedOut(message = '') {
  document.body.classList.remove('logged-in', 'role-admin');
  document.querySelectorAll('.admin-only').forEach(el => el.style.setProperty('display', 'none', 'important'));
  document.querySelectorAll('.page').forEach(el => el.classList.remove('show'));
  document.getElementById('home').classList.add('show');
  document.getElementById('authForm').reset();
  sessionEmail = '';
  sessionFullName = '';
  sessionUserId = '';
  sessionRole = 'member';
  activeProfile = null;
  activeAuthUser = null;
  loadingAuthUserId = '';
  authScreenMessage(message);
}

function profileInitials(name) {
  return String(name || '').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase() || 'IK';
}

async function enterAuthenticatedApp(user) {
  if (!user || (activeAuthUser && activeAuthUser.id === user.id && document.body.classList.contains('logged-in'))) return;
  if (loadingAuthUserId === user.id) return;
  loadingAuthUserId = user.id;
  const { data: profile, error } = await supabaseClient
    .from('user_profiles')
    .select('id, full_name, started_year, batting_style, role, approval_status')
    .eq('id', user.id)
    .single();

  if (error || !profile) {
    await supabaseClient.auth.signOut();
    showSignedOut('Kontot kunde inte hämtas. Kontrollera att databasmigreringen är installerad i Supabase.');
    return;
  }
  if (profile.approval_status !== 'approved') {
    await supabaseClient.auth.signOut();
    showSignedOut(profile.approval_status === 'rejected'
      ? 'Kontot har inte godkänts. Kontakta cupadministratören.'
      : 'E-postadressen är verifierad. Kontot väntar på administratörens godkännande.');
    return;
  }

  activeAuthUser = user;
  activeProfile = profile;
  sessionUserId = user.id;
  sessionEmail = user.email || '';
  sessionFullName = profile.full_name || user.user_metadata?.full_name || sessionEmail;
  sessionRole = profile.role || 'member';
  document.body.classList.add('logged-in');
  const isCupAdmin = ['cup_admin', 'super_admin'].includes(sessionRole);
  document.body.classList.toggle('role-admin', isCupAdmin);
  document.querySelectorAll('.admin-only').forEach(el => {
    el.style.removeProperty('display');
    if (el.id === 'accessAdmin') el.style.setProperty('display', sessionRole === 'super_admin' ? '' : 'none', 'important');
  });
  document.getElementById('profileName').textContent = sessionFullName;
  document.getElementById('profileEmail').textContent = sessionEmail;
  document.getElementById('profileStyle').textContent = profile.batting_style || '—';
  document.getElementById('profileStartYear').textContent = profile.started_year || '—';
  document.getElementById('profileBio').textContent = 'Medlem i IKSU Brännboll.';
  document.getElementById('profileTeamName').textContent = 'Ej tilldelat';
  document.querySelector('.person .details').textContent = sessionFullName;
  document.querySelector('.person .avatar').textContent = profileInitials(sessionFullName);
  document.querySelector('.sidebottom .details:last-child').textContent = isCupAdmin
    ? (sessionRole === 'super_admin' ? 'Huvudadministratör' : 'Cupadministratör')
    : 'Medlem';
  document.getElementById('crumb').textContent = 'Översikt';
  go('home');
  if (typeof window.loadTeamData === 'function') await window.loadTeamData();
  if (isCupAdmin) {
    await ensureSummerCups();
    await updateApprovals();
    await loadResultReports();
    await loadAuditLog();
  }
}

document.getElementById('authForm').onsubmit = async event => {
  event.preventDefault();
  const email = document.getElementById('authEmail').value.trim().toLowerCase();
  const password = document.getElementById('authPassword').value;
  const submit = document.getElementById('authSubmit');
  submit.disabled = true;
  authScreenMessage('');
  try {
    if (authMode === 'register') {
      const fullName = document.getElementById('regName').value.trim();
      const startedYear = Number(document.getElementById('regStartYear').value);
      const battingStyle = document.getElementById('regStyle').value;
      if (!fullName || !Number.isInteger(startedYear) || startedYear < 1900 || startedYear > new Date().getFullYear() || !battingStyle) {
        authScreenMessage('Fyll i namn, startår och slagstil för att skapa konto.');
        return;
      }
      const { error } = await supabaseClient.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin + window.location.pathname,
          data: { full_name: fullName, started_year: startedYear, batting_style: battingStyle }
        }
      });
      if (error) throw error;
      document.getElementById('authForm').reset();
      document.getElementById('authEmail').value = email;
      document.getElementById('registerFields').style.display = 'none';
      authMode = 'login';
      document.querySelectorAll('[data-auth-mode]').forEach(button => button.classList.toggle('active', button.dataset.authMode === 'login'));
      document.getElementById('authTitle').textContent = 'Kontrollera din e-post';
      document.getElementById('authIntro').textContent = 'Öppna verifieringslänken i mejlet innan du loggar in. Kontot behöver också godkännas av en administratör.';
      document.getElementById('authSubmit').textContent = 'Logga in';
      authScreenMessage('Ett verifieringsmejl har skickats om adressen kan registreras. Du kan be om en ny länk nedan.', true);
      document.getElementById('resendVerification').style.display = 'inline-block';
      return;
    }
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    document.getElementById('resendVerification').style.display = 'none';
    await enterAuthenticatedApp(data.user);
  } catch (error) {
    const message = String(error?.message || 'Inloggningen misslyckades.');
    authScreenMessage(/not confirmed|email not confirmed/i.test(message)
      ? 'Bekräfta e-postadressen via länken i mejlet. Du kan skicka en ny verifieringslänk nedan.'
      : message);
    if (/not confirmed|email not confirmed/i.test(message)) document.getElementById('resendVerification').style.display = 'inline-block';
  } finally {
    submit.disabled = false;
  }
};

document.getElementById('resendVerification').onclick = async () => {
  const email = document.getElementById('authEmail').value.trim().toLowerCase();
  if (!email) return authScreenMessage('Ange e-postadressen först.');
  const { error } = await supabaseClient.auth.resend({
    type: 'signup', email,
    options: { emailRedirectTo: window.location.origin + window.location.pathname }
  });
  authScreenMessage(error ? error.message : 'Om adressen väntar på verifiering har ett nytt mejl skickats.', !error);
};

document.getElementById('forgotPassword').onclick = async () => {
  const email = document.getElementById('authEmail').value.trim().toLowerCase();
  if (!email) {
    document.getElementById('authEmail').focus();
    return authScreenMessage('Ange e-postadressen först så skickar vi en återställningslänk.');
  }
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + window.location.pathname
  });
  authScreenMessage(error ? error.message : 'Om kontot finns skickas en länk för att välja ett nytt lösenord.', !error);
};

function showRecoveryForm() {
  recoveryInProgress = true;
  body.innerHTML = '<h2>Välj ett nytt lösenord</h2><p>Ange ett nytt lösenord för ditt konto.</p><label class=field>Nytt lösenord</label><input id="recoveryPassword" type="password" minlength="8" autocomplete="new-password"><label class=field>Bekräfta lösenord</label><input id="recoveryPasswordConfirm" type="password" minlength="8" autocomplete="new-password"><div id="recoveryError" class="auth-error"></div><div class=modal-actions><button class="btn save">Spara lösenord</button></div>';
  modal.classList.add('open');
  body.querySelector('.save').onclick = async () => {
    const password = body.querySelector('#recoveryPassword').value;
    const confirm = body.querySelector('#recoveryPasswordConfirm').value;
    const errorEl = body.querySelector('#recoveryError');
    if (password.length < 8 || password !== confirm) {
      errorEl.textContent = password.length < 8 ? 'Lösenordet behöver vara minst 8 tecken.' : 'Lösenorden stämmer inte överens.';
      return;
    }
    const { error } = await supabaseClient.auth.updateUser({ password });
    if (error) { errorEl.textContent = error.message; return; }
    recoveryInProgress = false;
    await supabaseClient.auth.signOut();
    close();
    showSignedOut('Lösenordet är ändrat. Logga in med ditt nya lösenord.');
  };
}

document.getElementById('logoutBtn').onclick = async () => {
  await supabaseClient.auth.signOut();
  showSignedOut();
};

document.getElementById('changePasswordBtn').onclick = () => {
  body.innerHTML = '<h2>Byt lösenord</h2><label class=field>Nytt lösenord</label><input id="newPassword" type="password" minlength="8" autocomplete="new-password"><label class=field>Bekräfta nytt lösenord</label><input id="confirmNewPassword" type="password" minlength="8" autocomplete="new-password"><div id="passwordUpdateError" class="auth-error"></div><div class=modal-actions><button class="btn light cancel">Avbryt</button><button class="btn save">Spara lösenord</button></div>';
  modal.classList.add('open');
  body.querySelector('.cancel').onclick = close;
  body.querySelector('.save').onclick = async () => {
    const password = body.querySelector('#newPassword').value;
    const confirm = body.querySelector('#confirmNewPassword').value;
    const errorEl = body.querySelector('#passwordUpdateError');
    if (password.length < 8 || password !== confirm) {
      errorEl.textContent = password.length < 8 ? 'Lösenordet behöver vara minst 8 tecken.' : 'Lösenorden stämmer inte överens.';
      return;
    }
    const { error } = await supabaseClient.auth.updateUser({ password });
    if (error) { errorEl.textContent = error.message; return; }
    body.innerHTML = '<h2>Lösenordet är ändrat</h2><p>Ditt nya lösenord är sparat.</p><div class=modal-actions><button class="btn save">Klart</button></div>';
    body.querySelector('.save').onclick = close;
  };
};

document.getElementById('profileEmailBtn').onclick = () => {
  body.innerHTML = '<h2>Ändra e-postadress</h2><p>Supabase skickar en bekräftelselänk innan den nya adressen börjar användas.</p><label class=field>Ny e-postadress</label><input id="newEmail" type="email" autocomplete="email"><div id="emailUpdateError" class="auth-error"></div><div class=modal-actions><button class="btn light cancel">Avbryt</button><button class="btn save">Skicka bekräftelse</button></div>';
  modal.classList.add('open');
  body.querySelector('#newEmail').value = sessionEmail;
  body.querySelector('.cancel').onclick = close;
  body.querySelector('.save').onclick = async () => {
    const email = body.querySelector('#newEmail').value.trim().toLowerCase();
    const errorEl = body.querySelector('#emailUpdateError');
    const { error } = await supabaseClient.auth.updateUser({ email });
    if (error) { errorEl.textContent = error.message; return; }
    errorEl.style.color = '#34754e';
    errorEl.textContent = 'Bekräftelselänk skickad. E-postadressen ändras när du bekräftat den.';
  };
};

document.getElementById('profileNameBtn').onclick = () => {
  body.innerHTML = '<h2>Ändra fullständigt namn</h2><label class=field>Fullständigt namn</label><input id="fullNameInput" autocomplete="name" maxlength="100"><div id="fullNameError" class="auth-error"></div><div class=modal-actions><button class="btn light cancel">Avbryt</button><button class="btn save">Spara namn</button></div>';
  modal.classList.add('open');
  body.querySelector('#fullNameInput').value = sessionFullName;
  body.querySelector('.cancel').onclick = close;
  body.querySelector('.save').onclick = async () => {
    const name = body.querySelector('#fullNameInput').value.trim();
    const errorEl = body.querySelector('#fullNameError');
    if (name.length < 2) { errorEl.textContent = 'Ange ditt fullständiga namn.'; return; }
    const { error } = await supabaseClient.from('user_profiles').update({ full_name: name }).eq('id', sessionUserId);
    if (error) { errorEl.textContent = error.message; return; }
    sessionFullName = name;
    activeProfile.full_name = name;
    document.getElementById('profileName').textContent = name;
    document.querySelector('.person .details').textContent = name;
    document.querySelector('.person .avatar').textContent = profileInitials(name);
    body.innerHTML = '<h2>Namn uppdaterat</h2><p>Ditt fullständiga namn har ändrats.</p><div class=modal-actions><button class="btn save">Klart</button></div>';
    body.querySelector('.save').onclick = close;
  };
};

document.getElementById('editMyProfile').onclick = () => {
  body.innerHTML = '<h2>Redigera profil</h2><label class=field>Fullständigt namn</label><input id="editName" autocomplete="name" maxlength="100"><label class=field>Slagstil</label><select id="editStyle"><option>Forehand</option><option>Backhand</option><option>Båda</option></select><label class=field>Vilket år började du spela brännboll?</label><input id="editStartYear" type=number min=1900 max="'+new Date().getFullYear()+'"><div id="profileEditError" class="auth-error"></div><div class=modal-actions><button class="btn light cancel">Avbryt</button><button class="btn save">Spara</button></div>';
  modal.classList.add('open');
  body.querySelector('#editName').value = sessionFullName;
  body.querySelector('#editStyle').value = activeProfile.batting_style || 'Forehand';
  body.querySelector('#editStartYear').value = activeProfile.started_year || '';
  body.querySelector('.cancel').onclick = close;
  body.querySelector('.save').onclick = async () => {
    const full_name = body.querySelector('#editName').value.trim();
    const batting_style = body.querySelector('#editStyle').value;
    const started_year = Number(body.querySelector('#editStartYear').value);
    const errorEl = body.querySelector('#profileEditError');
    if (full_name.length < 2 || !Number.isInteger(started_year) || started_year < 1900 || started_year > new Date().getFullYear()) {
      errorEl.textContent = 'Fyll i namn och ett giltigt startår.'; return;
    }
    const { error } = await supabaseClient.from('user_profiles').update({ full_name, batting_style, started_year }).eq('id', sessionUserId);
    if (error) { errorEl.textContent = error.message; return; }
    activeProfile = { ...activeProfile, full_name, batting_style, started_year };
    sessionFullName = full_name;
    document.getElementById('profileName').textContent = full_name;
    document.querySelector('.person .details').textContent = full_name;
    document.querySelector('.person .avatar').textContent = profileInitials(full_name);
    document.getElementById('profileStyle').textContent = batting_style;
    document.getElementById('profileStartYear').textContent = started_year;
    close();
  };
};

updateApprovals = async () => {
  const list = document.getElementById('pendingUsersList');
  const teams = document.getElementById('pendingTeamsList');
  const count = document.getElementById('pendingCount');
  list.innerHTML = '<p class="notice">Hämtar konton…</p>';
  const { data, error } = await supabaseClient.rpc('admin_list_pending_users');
  if (error) {
    list.textContent = 'Kunde inte hämta väntande konton. Kontrollera att migrationen är installerad.';
    return;
  }
  list.replaceChildren();
  if (!data?.length) list.innerHTML = '<p class="notice">Inga nya användare väntar.</p>';
  for (const user of data || []) {
    const row = document.createElement('div');
    row.className = 'approval-item';
    const info = document.createElement('div');
    const title = document.createElement('b'); title.textContent = user.full_name || 'Namn saknas';
    const details = document.createElement('p'); details.textContent = `${user.email || ''} · ${user.batting_style || 'Slagstil saknas'} · Startår ${user.started_year || 'saknas'}`;
    info.append(title, details);
    const actions = document.createElement('div'); actions.className = 'approval-actions';
    const approve = document.createElement('button'); approve.className = 'btn'; approve.textContent = 'Godkänn';
    const reject = document.createElement('button'); reject.className = 'btn light'; reject.textContent = 'Avslå';
    approve.onclick = () => setAccountApproval(user.user_id, 'approved');
    reject.onclick = () => setAccountApproval(user.user_id, 'rejected');
    actions.append(approve, reject); row.append(info, actions); list.append(row);
  }
  let pendingTeams = [];
  if (teams) {
    const { data: teamData, error: teamError } = await supabaseClient.rpc('admin_list_pending_team_applications');
    if (teamError) {
      teams.textContent = 'Kunde inte läsa lagansökningar. Kör team-relations-migrationen i Supabase.';
    } else {
      pendingTeams = teamData || [];
      teams.replaceChildren();
      if (!pendingTeams.length) teams.innerHTML = '<p class="notice">Inga nya lagansökningar väntar.</p>';
      for (const application of pendingTeams) {
        const row = document.createElement('div'); row.className = 'approval-item';
        const info = document.createElement('div');
        const title = document.createElement('b'); title.textContent = application.proposed_name;
        const details = document.createElement('p');
        details.textContent = `${application.applicant_name || 'Namn saknas'} · ${application.applicant_email || ''} · ${application.home_town || 'Hemort saknas'}${application.short_description ? ' · ' + application.short_description : ''}`;
        info.append(title, details);
        const actions = document.createElement('div'); actions.className = 'approval-actions';
        const approve = document.createElement('button'); approve.className = 'btn'; approve.textContent = 'Godkänn lag';
        const reject = document.createElement('button'); reject.className = 'btn light'; reject.textContent = 'Avslå';
        approve.onclick = () => setTeamApplicationDecision(application.application_id, 'approved');
        reject.onclick = () => setTeamApplicationDecision(application.application_id, 'rejected');
        actions.append(approve, reject); row.append(info, actions); teams.append(row);
      }
    }
  }
  count.textContent = `${(data?.length || 0) + pendingTeams.length} ansökningar`;
};

async function setTeamApplicationDecision(applicationId, decision) {
  const { error } = await supabaseClient.rpc('admin_review_team_application', {
    target_application_id: applicationId, decision, review_note: null
  });
  if (error) { alert('Kunde inte spara beslutet: ' + error.message); return; }
  await updateApprovals();
  await loadAuditLog();
  if (typeof window.loadTeamData === 'function') await window.loadTeamData();
}

async function setAccountApproval(userId, status) {
  const { error } = await supabaseClient.rpc('admin_set_user_approval', {
    target_user_id: userId, new_status: status
  });
  if (error) { alert('Kunde inte spara godkännandet: ' + error.message); return; }
  await updateApprovals();
  await loadAuditLog();
}

async function loadAuditLog() {
  const container = document.getElementById('adminAuditLog');
  if (!container) return;
  container.textContent = 'Hämtar logg…';
  const { data, error } = await supabaseClient.from('admin_audit_log')
    .select('id, actor_id, action, entity_type, entity_id, old_data, new_data, created_at')
    .order('created_at', { ascending: false }).limit(50);
  if (error) { container.textContent = 'Kunde inte läsa revisionsloggen. Kontrollera migration och behörigheter.'; return; }
  container.replaceChildren();
  if (!data?.length) { container.textContent = 'Inga administratörshändelser har loggats ännu.'; return; }
  for (const event of data) {
    const row = document.createElement('div'); row.className = 'news-item';
    const details = document.createElement('div'); details.className = 'news-copy';
    const title = document.createElement('b'); title.textContent = `${event.action.replaceAll('_', ' ')} · ${event.entity_type}`;
    const meta = document.createElement('p');
    meta.textContent = `${new Date(event.created_at).toLocaleString('sv-SE')} · ${event.actor_id || 'Okänd användare'}`;
    const change = document.createElement('p');
    if (event.action === 'result_adjusted') {
      const before = event.old_data || {}; const after = event.new_data || {};
      change.textContent = `Resultat: ${before.home_score ?? '—'}–${before.away_score ?? '—'} → ${after.home_score ?? '—'}–${after.away_score ?? '—'}`;
    } else if (event.action === 'role_changed' || event.action === 'approval_status_changed') {
      change.textContent = `${JSON.stringify(event.old_data || {})} → ${JSON.stringify(event.new_data || {})}`;
    } else {
      change.textContent = event.entity_id || '';
    }
    details.append(title, meta, change); row.append(details); container.append(row);
  }
}

async function loadResultReports() {
  const container = document.getElementById('adminResultReports');
  if (!container) return;
  container.textContent = 'Hämtar inrapporterade resultat…';
  const { data, error } = await supabaseClient.from('match_result_reports')
    .select('id, match_label, home_team, away_team, home_score, away_score, result_status, reported_by, adjusted_by, adjustment_reason, created_at')
    .order('created_at', { ascending: false }).limit(50);
  if (error) { container.textContent = 'Kunde inte hämta resultat. Kontrollera att migrationen är installerad.'; return; }
  container.replaceChildren();
  if (!data?.length) { container.textContent = 'Inga resultat har rapporterats ännu.'; return; }
  for (const result of data) {
    const row = document.createElement('div'); row.className = 'news-item';
    const copy = document.createElement('div'); copy.className = 'news-copy';
    const heading = document.createElement('b'); heading.textContent = result.match_label;
    const score = document.createElement('p'); score.textContent = `${result.home_team} ${result.home_score} – ${result.away_score} ${result.away_team}`;
    const note = document.createElement('p');
    note.textContent = result.result_status === 'adjusted'
      ? `Justerat ${new Date(result.created_at).toLocaleString('sv-SE')}${result.adjustment_reason ? ' · ' + result.adjustment_reason : ''}`
      : `Rapporterat ${new Date(result.created_at).toLocaleString('sv-SE')}`;
    copy.append(heading, score, note); row.append(copy);
    if (result.result_status !== 'adjusted') {
      const adjust = document.createElement('button'); adjust.className = 'btn light'; adjust.textContent = 'Justera resultat';
      adjust.onclick = () => openResultAdjustment(result);
      row.append(adjust);
    }
    container.append(row);
  }
}

function openResultAdjustment(result) {
  body.innerHTML = '<h2>Justera matchresultat</h2><p>' + escapeHtml(result.match_label) + '</p><label class=field>' + escapeHtml(result.home_team) + '</label><input id="adjustHome" type=number min=0 value="' + Number(result.home_score) + '"><label class=field>' + escapeHtml(result.away_team) + '</label><input id="adjustAway" type=number min=0 value="' + Number(result.away_score) + '"><label class=field>Orsak till ändringen</label><textarea id="adjustReason" rows=3 maxlength=500 placeholder="Beskriv kort varför resultatet ändras"></textarea><div id="adjustError" class="auth-error"></div><div class=modal-actions><button class="btn light cancel">Avbryt</button><button class="btn save">Spara justering</button></div>';
  modal.classList.add('open');
  body.querySelector('.cancel').onclick = close;
  body.querySelector('.save').onclick = async () => {
    const home = Number(body.querySelector('#adjustHome').value);
    const away = Number(body.querySelector('#adjustAway').value);
    const reason = body.querySelector('#adjustReason').value.trim();
    const errorEl = body.querySelector('#adjustError');
    if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || !reason) {
      errorEl.textContent = 'Fyll i båda poängen och ange en orsak.'; return;
    }
    const { error } = await supabaseClient.rpc('admin_adjust_match_result', {
      target_report_id: result.id,
      corrected_home_score: home,
      corrected_away_score: away,
      reason
    });
    if (error) { errorEl.textContent = error.message; return; }
    close();
    await loadResultReports();
    await loadAuditLog();
  };
}

function escapeHtml(value) {
  const element = document.createElement('span');
  element.textContent = String(value ?? '');
  return element.innerHTML;
}

document.querySelectorAll('.report').forEach(button => {
  button.onclick = () => {
    if (!sessionUserId) { authScreenMessage('Logga in för att rapportera ett resultat.'); return; }
    const fixture = button.closest('.fixture');
    const homeTeam = fixture?.querySelector('.team:not(.right)')?.textContent.trim() || 'Lag 1';
    const awayTeam = fixture?.querySelector('.team.right')?.textContent.trim() || 'Lag 2';
    const time = fixture?.querySelector('.date')?.textContent.replace(/\s+/g, ' ').trim() || 'Match';
    const label = `${time} · ${homeTeam} mot ${awayTeam}`;
    body.innerHTML = '<h2>Rapportera matchresultat</h2><p>' + escapeHtml(label) + '</p><label class=field>' + escapeHtml(homeTeam) + '</label><input id="reportHome" type=number min=0><label class=field>' + escapeHtml(awayTeam) + '</label><input id="reportAway" type=number min=0><div id="reportError" class="auth-error"></div><div class=modal-actions><button class="btn light cancel">Avbryt</button><button class="btn save">Skicka resultat</button></div>';
    modal.classList.add('open');
    body.querySelector('.cancel').onclick = close;
    body.querySelector('.save').onclick = async () => {
      const home = Number(body.querySelector('#reportHome').value);
      const away = Number(body.querySelector('#reportAway').value);
      const errorEl = body.querySelector('#reportError');
      if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0) {
        errorEl.textContent = 'Ange giltiga poäng för båda lagen.'; return;
      }
      const { error } = await supabaseClient.from('match_result_reports').insert({
        match_label: label,
        home_team: homeTeam,
        away_team: awayTeam,
        home_score: home,
        away_score: away,
        reported_by: sessionUserId
      });
      if (error) { errorEl.textContent = error.message; return; }
      close();
      button.textContent = 'Inskickat ✓';
      button.disabled = true;
      button.classList.add('light');
      if (['cup_admin', 'super_admin'].includes(sessionRole)) {
        await loadResultReports();
        await loadAuditLog();
      }
    };
  };
});

document.getElementById('publish').addEventListener('click', async () => {
  if (!['cup_admin', 'super_admin'].includes(sessionRole)) return;
  const selector = document.querySelector('#admin .toolbar select');
  const { data: cup } = await supabaseClient.from('cups').select('id').eq('name', selector.value.split(' · ')[0]).eq('year', new Date().getFullYear()).maybeSingle();
  if (!cup) return;
  const { error } = await supabaseClient.from('cups').update({ status: 'in_progress' }).eq('id', cup.id);
  if (error) authScreenMessage(error.message);
  await loadAuditLog();
});

supabaseClient.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') {
    setTimeout(showRecoveryForm, 0);
  } else if (event === 'SIGNED_OUT' && !recoveryInProgress) {
    if (document.body.classList.contains('logged-in')) setTimeout(() => showSignedOut(), 0);
  } else if (event === 'INITIAL_SESSION' && session?.user) {
    setTimeout(() => enterAuthenticatedApp(session.user), 0);
  }
});

supabaseClient.auth.getSession().then(({ data }) => {
  if (data.session?.user) enterAuthenticatedApp(data.session.user);
});
