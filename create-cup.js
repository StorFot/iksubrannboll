(() => {
  const page = document.getElementById('createCup');
  const form = page.querySelector('form');
  const status = page.querySelector('[role=status]');
  const fields = form.elements;
  const isOrganizer = () => ['cup_admin','super_admin'].includes(window.teamAppContext?.().role);
  const number = field => field.value === '' ? null : Number(field.value);
  const fieldEditor = cupFieldMap.editor(page.querySelector('#createCupFieldMap'),
    () => Math.min(20,Math.max(1,Math.floor(number(fields.fields) || 1))));
  fields.fields.addEventListener('input',fieldEditor.syncCount);

  form.onsubmit = async event => {
    event.preventDefault();
    if (!isOrganizer()) return;
    const name = fields.cupName.value.trim();
    const duration = number(fields.duration), interval = number(fields.interval);
    if (!name || interval < duration) {
      status.textContent = 'Ange ett namn och ett matchintervall som är minst lika långt som matchlängden.';
      return;
    }
    const fieldMap = fieldEditor.value();
    const start = fields.date.value + 'T' + fields.start.value;
    const submit = form.querySelector('button[type=submit]');
    submit.disabled = true;
    status.textContent = 'Sparar cupen…';
    try {
      const {error} = await supabaseClient.from('cups').insert({
        name, year:Number(fields.date.value.slice(0,4)),
        status:fields.open.checked ? 'registration_open' : 'draft',
        max_teams:number(fields.capacity),event_start_local:start,planned_duration:duration,
        planned_interval:interval,planned_fields:number(fields.fields),
        planned_lunch_start:fields.lunchStart.value,planned_lunch_minutes:number(fields.lunchMinutes),
        contact_email:fields.contact.value.trim() || null,
        ...(Object.keys(fieldMap).length ? {field_map:fieldMap} : {})
      });
      if (error) throw error;
      form.reset();
      fieldEditor.reset();
      status.textContent = name + ' är skapad. ' +
        'Du hittar cupen i Arrangörsadmin.';
      document.dispatchEvent(new Event('season-cups-updated'));
    } catch (error) {
      status.textContent = error.code === '23505' ? 'En cup med det namnet finns redan för det året.'
        : ['PGRST204','42703'].includes(error.code) ? 'Cupformuläret behöver databasmigreringarna create-cup.sql och cup-field-map.sql.'
        : 'Kunde inte skapa cupen. ' + (error.message || 'Försök igen.');
    } finally { submit.disabled = false; }
  };
})();
