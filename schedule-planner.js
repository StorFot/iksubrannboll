(() => {
  const stockholm = new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  });
  const local = ms => stockholm.format(new Date(ms)).replace(' ','T');
  function timestamp(value) {
    if (!value) return NaN;
    const target = Date.parse(value + ':00Z');
    if (!Number.isFinite(target)) return NaN;
    let guess = target;
    for (let i=0;i<3;i++) {
      guess += target - Date.parse(local(guess) + ':00Z');
      if (local(guess) === value) return guess;
    }
    return NaN;
  }

  window.cupClock = {local,timestamp};

  window.openSchedulePlanner = ({cup,matches,teams,saveMatch,onSaved}) => {
    const eligible = matches.filter(m => m.phase === 'group' && m.result_status === 'pending' &&
      m.home_team_id && m.away_team_id);
    const fixed = matches.filter(m => m.scheduled_at && !eligible.includes(m)).map(match => ({
      match, time:Date.parse(match.scheduled_at),field:match.field_name || ''
    }));
    const dialog = document.createElement('dialog');
    dialog.className = 'schedule-planner';
    dialog.setAttribute('aria-labelledby','plannerTitle');
    dialog.innerHTML = `
      <header><div><h2 id="plannerTitle">Planera matchtider</h2><p data-cup-name></p></div>
        <button type="button" class="btn light" data-close>Stäng</button></header>
      <form><fieldset><div class="planner-inputs">
        <label>Första matchstart (svensk tid)<input type="datetime-local" name="start" required></label>
        <label>Matchlängd (minuter)<input type="number" name="duration" value="24" min="1" max="180" required></label>
        <label>Tid mellan matchstarter (minuter)<input type="number" name="step" value="30" min="1" max="240" required></label>
        <label>Antal planer<input type="number" name="fields" value="1" min="1" max="20" required></label>
        <label>Lunch börjar<input type="time" name="lunch" value="12:00" required></label>
        <label>Lunchpaus (minuter, 0 för ingen)<input type="number" name="pause" value="45" min="0" max="240" required></label>
      </div><button class="btn">Förhandsgranska schema</button></fieldset></form>
      <p role="status"></p><div data-preview></div>
      <button type="button" class="btn" data-save hidden>Spara matchtider</button>`;
    const form = dialog.querySelector('form');
    const inputs = form.elements;
    const preview = dialog.querySelector('[data-preview]');
    const status = dialog.querySelector('[role=status]');
    const save = dialog.querySelector('[data-save]');
    const close = dialog.querySelector('[data-close]');
    dialog.querySelector('[data-cup-name]').textContent = cup.name + ' · Gruppspel';
    const scheduled = eligible.map(m => Date.parse(m.scheduled_at)).filter(Number.isFinite);
    inputs.start.value = scheduled.length ? local(Math.min(...scheduled))
      : cup.event_start_local ? cup.event_start_local.slice(0,16) : local(Date.now()).slice(0,10) + 'T09:00';
    inputs.duration.value = cup.planned_duration ?? 24;
    inputs.step.value = cup.planned_interval ?? 30;
    inputs.fields.value = cup.planned_fields ?? 1;
    inputs.lunch.value = cup.planned_lunch_start?.slice(0,5) || '12:00';
    inputs.pause.value = cup.planned_lunch_minutes ?? 45;
    let rows = [], settings, saving = false;

    function clear() {
      rows = [];
      preview.replaceChildren();
      save.hidden = true;
      status.textContent = '';
    }
    form.oninput = clear;

    function conflict(row, others) {
      const {time,field,match} = row;
      const {start,duration,step,lunch,lunchEnd} = settings;
      if (!Number.isFinite(time) || time < start || !field.trim()) return 'Kontrollera tid och plan.';
      if (lunchEnd > lunch && time < lunchEnd && time + duration > lunch) return 'Krockar med lunchpausen.';
      for (const other of others) {
        if (row === other) continue;
        const distance = Math.abs(time-other.time);
        if (field.trim().toLowerCase() === other.field.trim().toLowerCase() && distance < step)
          return 'Planen är upptagen eller har för kort tid mellan starterna.';
        if (distance < duration && [match.home_team_id,match.away_team_id].some(id =>
          id && (id === other.match.home_team_id || id === other.match.away_team_id)))
          return 'Ett lag har en annan match samtidigt.';
      }
      return '';
    }

    function validate() {
      let conflicts = 0;
      const others = [...fixed,...rows];
      for (const row of rows) {
        const error = conflict(row,others);
        row.warning.textContent = error;
        row.warning.closest('tr').classList.toggle('planner-conflict',!!error);
        if (error) conflicts++;
      }
      status.textContent = conflicts ? conflicts + ' matcher behöver justeras innan schemat kan sparas.'
        : rows.length + ' matcher är klara att spara. Du kan ändra tider och planer i tabellen.';
      save.disabled = !!conflicts;
      return !conflicts;
    }

    function render() {
      preview.innerHTML = '<div class="planner-table"><table><thead><tr><th>Match</th><th>Starttid</th><th>Plan</th><th>Status</th></tr></thead><tbody></tbody></table></div>';
      const body = preview.querySelector('tbody');
      for (const row of rows) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<th scope="row"></th><td><input type="datetime-local" required></td><td><input type="text" maxlength="40" required></td><td></td>';
        const title = (teams.get(row.match.home_team_id)?.name || 'Hemmalag') + ' – ' +
          (teams.get(row.match.away_team_id)?.name || 'Bortalag');
        tr.querySelector('th').textContent = title;
        const [time,field] = tr.querySelectorAll('input');
        time.value = local(row.time);
        field.value = row.field;
        time.setAttribute('aria-label','Starttid för ' + title);
        field.setAttribute('aria-label','Plan för ' + title);
        row.warning = tr.lastElementChild;
        time.oninput = () => { row.time = timestamp(time.value); validate(); };
        field.oninput = () => { row.field = field.value; validate(); };
        body.append(tr);
      }
      save.hidden = false;
      validate();
    }

    form.onsubmit = event => {
      event.preventDefault();
      clear();
      const start = timestamp(inputs.start.value);
      const duration = Number(inputs.duration.value)*60000;
      const step = Number(inputs.step.value)*60000;
      const pause = Number(inputs.pause.value)*60000;
      const lunch = timestamp(inputs.start.value.slice(0,10) + 'T' + inputs.lunch.value);
      if (!Number.isFinite(start) || (pause && !Number.isFinite(lunch)) || step < duration) {
        status.textContent = 'Kontrollera tiderna. Tiden mellan matchstarter måste minst motsvara matchlängden.';
        return;
      }
      settings = {start,duration,step,lunch,lunchEnd:lunch+pause};
      let time = start;
      const remaining = [...eligible];
      while (remaining.length) {
        if (pause && time < lunch + pause && time + duration > lunch) time = lunch + pause;
        for (let p=1;p<=Number(inputs.fields.value);p++) {
          const field = 'Plan ' + p;
          const index = remaining.findIndex(match => !conflict({match,time,field},[...fixed,...rows]));
          if (index >= 0) rows.push({match:remaining.splice(index,1)[0],time,field});
        }
        time += step;
      }
      render();
    };

    save.onclick = async () => {
      if (saving || !rows.length || !validate()) return;
      if (scheduled.length && !confirm('Spara schemat? Befintliga tider och planer för de här ospelade gruppmatcherna ersätts.')) return;
      saving = save.disabled = close.disabled = true;
      dialog.querySelectorAll('input, form button').forEach(el => {el.disabled = true;});
      let saved = 0;
      try {
        for (const {match,time,field} of rows) {
          status.textContent = 'Sparar ' + (saved+1) + ' av ' + rows.length + ' matcher…';
          await saveMatch(match.id,new Date(time).toISOString(),field.trim());
          saved++;
        }
        status.textContent = saved + ' matchtider och planer sparades.';
        save.hidden = true;
      } catch (error) {
        status.textContent = saved + ' av ' + rows.length + ' matcher sparades. ' + (error.message || 'Försök igen.');
      } finally {
        saving = close.disabled = save.disabled = false;
        dialog.querySelectorAll('input, form button').forEach(el => {el.disabled = false;});
        await onSaved();
      }
    };
    close.onclick = () => dialog.close();
    dialog.oncancel = event => { if (saving) event.preventDefault(); };
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  };
})();
