(() => {
  const page = document.getElementById('createCup');
  const createForm = page.querySelector('form');
  const formTemplate = createForm.cloneNode(true);
  const isOrganizer = () => ['cup_admin','super_admin'].includes(window.teamAppContext?.().role);
  const number = field => Number(field.value);

  function setupForm(form,status,{cup,activeTeams=0,onSaved,onSaving}={}) {
    const fields = form.elements;
    const submit = form.querySelector('button[type=submit]');
    const mapRoot = form.querySelector('[data-cup-form-map]');
    const canChangeRegistration = !cup || ['draft','registration_open'].includes(cup.status);
    if (cup) {
      const start = cup.event_start_local || '';
      const values = {
        cupName:cup.name,date:start.slice(0,10),capacity:cup.max_teams,
        start:start.slice(11,16) || '09:00',duration:cup.planned_duration,
        interval:cup.planned_interval,fields:cup.planned_fields,
        lunchStart:cup.planned_lunch_start?.slice(0,5),lunchMinutes:cup.planned_lunch_minutes,
        contact:cup.contact_email || ''
      };
      for (const [field,value] of Object.entries(values)) {
        if (value != null) fields[field].value = value;
      }
      fields.date.required = false;
      fields.capacity.min = Math.max(1,activeTeams);
      fields.open.checked = cup.status === 'registration_open';
      fields.open.closest('label').hidden = !canChangeRegistration;
      fields.open.nextSibling.textContent = ' Anmälan öppen';
      submit.textContent = 'Spara cup';
    }
    const fieldEditor = cupFieldMap.editor(mapRoot,
      () => Math.min(20,Math.max(1,Math.floor(number(fields.fields) || 1))),cup?.field_map);
    fields.fields.addEventListener('input',fieldEditor.syncCount);
    const syncStart = () => { fields.start.disabled = !fields.date.value && !!cup; };
    fields.date.addEventListener('input',syncStart);
    syncStart();

    function values() {
      const date = fields.date.value;
      return {
        name:fields.cupName.value.trim(),
        year:date ? Number(date.slice(0,4)) : cup?.year,
        ...(canChangeRegistration ? {status:fields.open.checked ? 'registration_open' : 'draft'} : {}),
        max_teams:number(fields.capacity),event_start_local:date ? date + 'T' + fields.start.value : null,
        planned_duration:number(fields.duration),planned_interval:number(fields.interval),
        planned_fields:number(fields.fields),planned_lunch_start:fields.lunchStart.value,
        planned_lunch_minutes:number(fields.lunchMinutes),contact_email:fields.contact.value.trim() || null,
        field_map:fieldEditor.value()
      };
    }
    const initial = cup ? structuredClone(values()) : null;
    form.onsubmit = async event => {
      event.preventDefault();
      if (!isOrganizer() || submit.disabled || !form.reportValidity()) return;
      const data = values();
      if (!data.name || data.planned_interval < data.planned_duration) {
        status.textContent = 'Ange ett namn och ett matchintervall som är minst lika långt som matchlängden.';
        return;
      }
      const changes = cup ? Object.fromEntries(Object.entries(data)
        .filter(([key,value]) => JSON.stringify(value) !== JSON.stringify(initial[key]))) : data;
      if (cup && !Object.keys(changes).length) {
        status.textContent = 'Det finns inga ändringar att spara.';
        return;
      }
      if (!cup && !Object.keys(changes.field_map).length) delete changes.field_map;
      submit.disabled = true;
      onSaving?.(true);
      status.textContent = 'Sparar cupen…';
      try {
        const table = supabaseClient.from('cups');
        let request = cup ? table.update(changes).eq('id',cup.id) : table.insert(changes);
        if (cup && Object.hasOwn(changes,'status')) request = request.eq('status',cup.status);
        const {data:saved,error} = cup
          ? await request.select().maybeSingle().abortSignal(AbortSignal.timeout(10000))
          : await request.abortSignal(AbortSignal.timeout(10000));
        if (error) throw error;
        if (cup && !saved) throw Error('Cupen kunde inte uppdateras. Öppna den igen och kontrollera cupstatus.');
        if (cup) {
          onSaved(saved);
        } else {
          form.reset();
          fieldEditor.reset();
          status.textContent = data.name + ' är skapad. Du hittar cupen i Arrangörsadmin.';
          document.dispatchEvent(new Event('season-cups-updated'));
        }
      } catch (error) {
        status.textContent = error.code === '23505' ? 'En cup med det namnet finns redan för det året.'
          : 'Kunde inte spara cupen. ' + (error.message || 'Försök igen.');
      } finally {
        submit.disabled = false;
        onSaving?.(false);
      }
    };
  }

  window.openCupEditor = (cup,activeTeams,onSaved) => {
    if (!isOrganizer()) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'connected-editor field-map-dialog cup-edit-dialog';
    dialog.setAttribute('aria-labelledby','cupEditTitle');
    dialog.innerHTML = `<header><h2 id="cupEditTitle">Redigera cup</h2>
      <button type="button" class="btn light" data-close>Stäng</button></header>`;
    const form = formTemplate.cloneNode(true);
    form.querySelector('[data-cup-form-map]').removeAttribute('id');
    const status = document.createElement('p');
    status.setAttribute('role','status');
    form.querySelector('button[type=submit]').before(status);
    form.querySelector('fieldset:nth-of-type(2) .sub').textContent =
      'Tiderna är förval för matchplaneringen. För att ändra redan schemalagda matcher, använd Planera matchtider.';
    dialog.append(form);
    const close = dialog.querySelector('[data-close]');
    close.onclick = () => dialog.close();
    dialog.oncancel = event => { if (close.disabled) event.preventDefault(); };
    dialog.onclose = () => {
      dialog.remove();
      document.querySelector('#admin [data-action="edit-cup"]')?.focus();
    };
    setupForm(form,status,{
      cup,activeTeams,onSaving:saving => { close.disabled = saving; },
      onSaved:saved => { onSaved(saved); dialog.close(); }
    });
    document.body.append(dialog);
    dialog.showModal();
  };

  setupForm(createForm,page.querySelector('[role=status]'));
})();
