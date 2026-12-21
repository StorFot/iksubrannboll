(() => {
  function shuffle(items) {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i],list[j]] = [list[j],list[i]];
    }
    return list;
  }

  window.openDemoDraw = () => {
    const names = [
      'Björkarna', 'Norrsken', 'Slagugglorna', 'Älvvind', 'Raketgänget', 'Röda rävarna',
      'Fyrklövern', 'Brännbollarna', 'Skogsstjärnorna', 'Midnattssol', 'Humlorna',
      'Blixtarna', 'Kustkastarna', 'Vildvittrorna', 'Varvlöparna', 'Sommarslaget'
    ];
    const teams = names.map((requested_team_name, i) => ({id:'demo-'+i, requested_team_name}));
    window.openCupDraw({teams, demo:true});
  };

  window.openCupDraw = ({cup, teams, schedule, publish, replay = false, demo = false}) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'lottery';
    dialog.setAttribute('aria-label','Grupplottning');
    dialog.innerHTML = `
      <header><div><small>IKSU · GRUPPLOTTNING</small><h2></h2></div>
        <button class="btn light" data-close>Stäng</button></header>
      <section data-settings>
        <p>Godkända lag fördelas jämnt mellan grupperna. Du kan lotta om innan du publicerar.</p>
        <label>Antal grupper <select class="select"></select></label>
        <details><summary>Seeda lag (valfritt)</summary><p>Välj högst ett lag per grupp. De seedade lagen hamnar i olika grupper.</p><div class="lot-seeds"></div></details>
      </section>
      <div class="lot-stage" aria-live="polite">
        <div class="lot-ball" aria-hidden="true"></div>
        <div><small data-count></small><strong data-name></strong><span data-group></span></div>
      </div>
      <progress></progress>
      <div class="lot-board"></div>
      <p data-message role="status"></p>
      <footer>
        <button class="btn light" data-pause>Pausa</button>
        <button class="btn light" data-skip>Visa alla</button>
        <button class="btn light" data-reset>Lotta om</button>
        <button class="btn" data-start>Starta lottningen</button>
        <button class="btn" data-save>Publicera grupper</button>
      </footer>`;
    const get = selector => dialog.querySelector(selector);
    const select = get('select'), board = get('.lot-board'), progress = get('progress');
    const start = get('[data-start]'), save = get('[data-save]'), pause = get('[data-pause]');
    const skip = get('[data-skip]'), reset = get('[data-reset]'), close = get('[data-close]');
    const message = get('[data-message]'), stage = get('.lot-stage');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const maximum = Math.min(8, Math.floor(teams.length / 2));
    const selected = new Set();
    const columns = new Map();
    let order = [], index = 0, timer, saving = false;
    get('h2').textContent = demo ? 'Demolottning · 16 fiktiva lag' : cup.name + ' · ' + cup.year;
    if (demo) {
      get('[data-settings] p').textContent = 'Prova lottningen med exempellag. Inget sparas och inga riktiga cuper påverkas.';
      start.textContent = 'Starta demolottning';
      save.remove();
    }
    progress.max = teams.length;
    for (let n=1; n<=maximum; n++) select.add(new Option(String(n),n));
    select.value = String(Math.min(4, Math.max(2,Math.ceil(teams.length / 5)), maximum));
    if (!replay) for (const team of teams) {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.onchange = () => {
        if (box.checked) selected.add(team.id);
        else selected.delete(team.id);
        validate();
      };
      label.append(box,team.requested_team_name);
      get('.lot-seeds').append(label);
    }
    function validate() {
      start.disabled = selected.size > Number(select.value);
      message.textContent = start.disabled ? 'Välj färre seedade lag eller fler grupper.' : '';
    }
    select.onchange = validate;

    function controls(mode) {
      get('[data-settings]').hidden = replay || mode !== 'ready';
      start.hidden = mode !== 'ready';
      reset.hidden = mode !== 'done' || replay;
      save.hidden = mode !== 'done' || replay;
      pause.hidden = skip.hidden = mode !== 'running';
      progress.hidden = mode === 'ready';
    }
    function setup() {
      controls('ready');
      board.replaceChildren();
      columns.clear();
      get('[data-count]').textContent = teams.length + (demo ? ' EXEMPELLAG' : ' GODKÄNDA LAG');
      get('[data-name]').textContent = 'Redo för lottning?';
      get('[data-group]').textContent = 'Förhandsvisning';
      validate();
    }
    function addTeam({team,group}, animate) {
      const row = document.createElement('li');
      row.textContent = team.requested_team_name;
      if (animate) row.className = 'lot-new';
      columns.get(group).append(row);
    }
    function finish() {
      clearTimeout(timer);
      progress.value = order.length;
      controls('done');
      get('[data-count]').textContent = order.length + ' AV ' + order.length + ' LAG';
      get('[data-name]').textContent = 'Lottningen är klar!';
      get('[data-group]').textContent = replay ? 'Publicerade grupper' : 'Förhandsvisning';
      message.textContent = demo ? 'Demon är klar. Inget har sparats.' : replay ? '' : schedule
        ? 'Vid publicering byggs gruppschemat om. Matchtider och planer behöver anges igen.'
        : 'Grupperna visas för spelarna när du publicerar.';
    }
    function next() {
      if (index === order.length) return finish();
      const entry = order[index++];
      progress.value = index;
      get('[data-count]').textContent = 'LAG ' + index + ' AV ' + order.length;
      get('[data-name]').textContent = entry.team.requested_team_name;
      get('[data-group]').textContent = entry.group;
      if (!reduced) {
        stage.querySelector('.lot-ball').animate([
          {transform:'translateY(-28px) rotate(-150deg)',opacity:0},
          {transform:'translateY(4px) rotate(8deg)',offset:.7},
          {transform:'none',opacity:1}
        ],{duration:570,easing:'ease-out'});
        get('[data-name]').animate([{opacity:0,transform:'translateX(-20px)'},{opacity:1,transform:'none'}],{duration:450});
        get('[data-group]').animate([{opacity:0,transform:'scale(.7)'},{opacity:1,transform:'none'}],{delay:450,duration:320,fill:'backwards'});
      }
      addTeam(entry,true);
      timer = setTimeout(next,1800);
    }
    function begin() {
      const count = Number(select.value);
      const seeded = shuffle(teams.filter(t => selected.has(t.id)));
      const others = shuffle(teams.filter(t => !selected.has(t.id)));
      const labels = shuffle(Array.from({length:count},(_,i) => 'Grupp '+String.fromCharCode(65+i)));
      order = [...seeded,...others].map((team,i) => ({team,group:replay ? team.group_name : labels[i%count]}));
      index = 0;
      for (const group of [...new Set(order.map(item=>item.group))].sort()) {
        const card = document.createElement('article');
        const title = document.createElement('h3');
        title.textContent = group;
        const list = document.createElement('ul');
        card.append(title,list);
        columns.set(group,list);
        board.append(card);
      }
      controls('running');
      pause.textContent = 'Pausa';
      message.textContent = '';
      dialog.scrollTop = 0;
      next();
    }
    start.onclick = begin;
    reset.onclick = setup;
    pause.onclick = () => {
      if (timer) { clearTimeout(timer); timer = null; pause.textContent = 'Fortsätt'; }
      else { pause.textContent = 'Pausa'; next(); }
    };
    skip.onclick = () => {
      while (index < order.length) addTeam(order[index++],false);
      finish();
    };
    save.onclick = async () => {
      if (demo || saving || replay || index !== teams.length) return;
      if (schedule && !confirm('Bygg om gruppschemat och ta bort tidigare matchtider och planer?')) return;
      saving = close.disabled = reset.disabled = save.disabled = true;
      message.textContent = 'Publicerar…';
      try {
        await publish(order.map(({team,group}) => ({id:team.id,grp:group,previous:team.group_name ?? null})));
        dialog.close();
      } catch (error) {
        message.textContent = error.code === 'PGRST202' ? 'Kör cup-draw.sql i Supabase för att publicera grupperna.' : error.message;
      } finally { saving = close.disabled = reset.disabled = save.disabled = false; }
    };
    close.onclick = () => dialog.close();
    dialog.oncancel = event => { if (saving) event.preventDefault(); };
    dialog.onclose = () => { clearTimeout(timer); dialog.remove(); };
    document.body.append(dialog);
    setup();
    dialog.showModal();
    if (replay) begin();
  };
})();
