(() => {
  const page = document.getElementById('createCup');
  const form = page.querySelector('form');
  const status = page.querySelector('[role=status]');
  const fields = form.elements;
  let map, marker, mapLoading = false;
  const isOrganizer = () => ['cup_admin','super_admin'].includes(window.teamAppContext?.().role);
  const number = field => field.value === '' ? null : Number(field.value);
  const fieldEditor = cupFieldMap.editor(page.querySelector('#createCupFieldMap'),
    () => Math.min(20,Math.max(1,Math.floor(number(fields.fields) || 1))));
  fields.fields.addEventListener('input',fieldEditor.syncCount);

  function syncPin() {
    if (!map) return;
    const lat = number(fields.latitude), lon = number(fields.longitude);
    if (lat === null || lon === null || !fields.latitude.validity.valid || !fields.longitude.validity.valid) {
      if (marker) { marker.remove(); marker = null; }
      return;
    }
    if (!marker) marker = L.circleMarker([lat,lon],{radius:10,color:'#fff',weight:3,fillColor:getComputedStyle(document.documentElement).getPropertyValue('--site-orange').trim(),fillOpacity:1}).addTo(map);
    else marker.setLatLng([lat,lon]);
  }

  window.showCreateCup = () => {
    if (!isOrganizer()) return;
    if (map) { requestAnimationFrame(() => map.invalidateSize()); return; }
    if (mapLoading) return;
    mapLoading = true;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
    document.head.append(link);
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
    script.onload = () => {
      map = L.map('cupVenueMap').setView([63.82,20.31],12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
      map.on('click', event => {
        fields.latitude.value = event.latlng.lat.toFixed(6);
        fields.longitude.value = event.latlng.lng.toFixed(6);
        syncPin();
      });
      syncPin();
      requestAnimationFrame(() => map.invalidateSize());
    };
    script.onerror = () => {
      page.querySelector('#cupVenueMap').textContent = 'Kartan kunde inte laddas. Du kan ange GPS-koordinaterna nedan.';
    };
    document.head.append(script);
  };
  fields.latitude.onchange = fields.longitude.onchange = syncPin;
  page.querySelector('[data-clear-pin]').onclick = () => {
    fields.latitude.value = fields.longitude.value = '';
    syncPin();
  };

  form.onsubmit = async event => {
    event.preventDefault();
    if (!isOrganizer()) return;
    const name = fields.cupName.value.trim();
    const lat = number(fields.latitude), lon = number(fields.longitude);
    const duration = number(fields.duration), interval = number(fields.interval);
    if (!name || interval < duration || (lat === null) !== (lon === null)) {
      status.textContent = 'Ange ett namn, minst lika långt intervall som matchlängd och båda GPS-koordinaterna om du vill ange en plats.';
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
        venue_name:fields.venue.value.trim() || null,venue_lat:lat,venue_lon:lon,
        contact_email:fields.contact.value.trim() || null,
        ...(Object.keys(fieldMap).length ? {field_map:fieldMap} : {})
      });
      if (error) throw error;
      form.reset();
      fieldEditor.reset();
      syncPin();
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
