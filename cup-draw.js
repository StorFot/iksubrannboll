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
        <div class="lot-view"><button class="btn light" data-screen aria-pressed="false">⛶ Fullskärm</button><button class="btn light" data-close>Stäng</button></div></header>
      <section data-settings>
        <p>Grupperna sparas för den här cupen när du klickar på Fortsätt efter sista gruppen.</p>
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
        <button class="btn light" data-skip>Visa resten av gruppen</button>
        <button class="btn" data-continue hidden>Fortsätt</button>
        <button class="btn light" data-reset>Lotta om</button>
        <button class="btn" data-start>Starta lottningen</button>
        <button class="btn" data-save>Försök spara igen</button>
      </footer>`;
    const get = selector => dialog.querySelector(selector);
    const proceed = get('[data-continue]');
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
      label.append(box);
      if (team.team_id) label.append(teamLogos.badge(team.team_id));
      label.append(team.requested_team_name);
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
      reset.hidden = mode !== 'done' || !demo;
      save.hidden = mode !== 'error' || demo || replay;
      proceed.hidden = mode !== 'break';
      pause.hidden = skip.hidden = mode !== 'running';
      progress.hidden = mode === 'ready';
    }
    function setup() {
      clearSpotlight();
      stage.querySelectorAll('i').forEach(el => el.remove());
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
      if (team.team_id) row.prepend(teamLogos.badge(team.team_id));
      if (animate) row.className = 'lot-new';
      columns.get(group).append(row);
    }
    function finish() {
      stage.getAnimations({subtree:true}).forEach(animation => animation.cancel());
      clearTimeout(timer);
      clearSpotlight();
      dialog.classList.remove('lot-paused');
      celebrate();
      progress.value = order.length;
      controls('done');
      get('[data-count]').textContent = order.length + ' AV ' + order.length + ' LAG';
      get('[data-name]').textContent = 'Lottningen är klar!';
      get('[data-group]').textContent = replay ? 'Publicerade grupper' : 'Förhandsvisning';
      if (demo || replay) {
        message.textContent = demo ? 'Demon är klar. Inget har sparats.' : '';
      } else {
        saveDraw();
      }
    }
    // Keep only one pending cue so pause, skip and close cannot reveal a team twice.
    let cue, remaining, deadline, paused = false;
    function later(fn, ms) {
      cue = fn;
      remaining = ms;
      deadline = performance.now() + ms;
      timer = setTimeout(fn, ms);
    }
    const name = get('[data-name]'), groupLabel = get('[data-group]');
    function clearSpotlight() {
      stage.querySelector('team-logo')?.remove();
      board.querySelector('.spotlight')?.classList.remove('spotlight');
      stage.classList.remove('rolling','landed','celebrate');
    }
    function countdown(n) {
      if (!n) return next();
      get('[data-count]').textContent = 'GRUPPLOTTNING';
      name.textContent = n;
      groupLabel.textContent = 'Lottningen börjar snart';
      name.animate([{transform:'scale(1.45)',opacity:0},{transform:'none',opacity:1}],{duration:420});
      later(() => countdown(n-1), 800);
    }
    function next() {
      if (index === order.length) return finish();
      clearSpotlight();
      const last = index === order.length - 1;
      const group = order[index].group;
      const lastInGroup = order[index+1]?.group !== group;
      get('[data-count]').textContent = last ? 'SISTA LAGET' : 'LAG ' + (index+1) + ' AV ' + order.length;
      groupLabel.textContent = group;
      stage.classList.add('rolling');
      function roll(step) {
        if (reduced || step === 10) return reveal();
        const i = (index + step + 1) % teams.length;
        name.textContent = teams[i].requested_team_name;
        later(() => roll(step+1), 65 + step*step*2);
      }
      function reveal() {
        name.textContent = order[index].team.requested_team_name;
        const team = order[index].team;
        if (team.team_id) stage.prepend(teamLogos.badge(team.team_id));
        groupLabel.textContent = group;
        if (!reduced) name.animate([{opacity:.3,transform:'scale(.8)'},{opacity:1,transform:'scale(1.06)'},{transform:'none'}],{duration:430});
        later(land, reduced ? 250 : lastInGroup ? 1250 : 750);
      }
      function land() {
        const entry = order[index++];
        stage.classList.remove('rolling');
        stage.classList.add('landed');
        groupLabel.textContent = entry.group;
        progress.value = index;
        addTeam(entry,true);
        columns.get(entry.group).parentElement.classList.add('spotlight');
        later(lastInGroup ? groupDone : next, last ? 2400 : 1550);
      }
      roll(0);
    }
    function groupDone() {
      controls('break');
      clearSpotlight();
      const completed = order[index-1].group;
      columns.get(completed).parentElement.classList.add('spotlight');
      get('[data-count]').textContent = index + ' AV ' + order.length + ' LAG';
      name.textContent = completed + ' är klar!';
      groupLabel.textContent = order[index] ? 'Nästa: ' + order[index].group : 'Alla grupper är klara';
      proceed.focus();
    }
    proceed.onclick = () => {
      if (proceed.hidden) return;
      controls('running');
      dialog.scrollTop = 0;
      next();
    };
    function celebrate() {
      if (reduced) return;
      stage.classList.add('celebrate');
      for (let n=0; n<48; n++) {
        const flake = document.createElement('i');
        flake.style.left = Math.random()*100+'%';
        flake.style.background = ['#ffcc42','#fff','var(--site-orange)','#72e9c4'][n%4];
        stage.append(flake);
        const fall = flake.animate([
          {transform:'translateY(0) rotate(0deg)'},
          {transform:'translateY('+(stage.offsetHeight+35)+'px) rotate(680deg)',opacity:0}
        ],{duration:1200+Math.random()*1600,delay:Math.random()*500});
        fall.onfinish = () => flake.remove();
      }
    }
    function begin() {
      const count = Number(select.value);
      const seeded = shuffle(teams.filter(t => selected.has(t.id)));
      const others = shuffle(teams.filter(t => !selected.has(t.id)));
      const labels = shuffle(Array.from({length:count},(_,i) => 'Grupp '+String.fromCharCode(65+i)));
      order = [...seeded,...others].map((team,i) => ({team,group:replay ? team.group_name : labels[i%count]}));
      // Separate assignment from presentation to keep seeded teams apart.
      order.sort((a,b) => a.group.localeCompare(b.group,'sv',{numeric:true}));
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
      paused = false;
      progress.value = 0;
      if (reduced) next();
      else countdown(3);
    }
    start.onclick = () => {
      if (!demo && schedule && !confirm('Lotta om den här cupen? Gruppschemat byggs om när lottningen sparas. Matchtider och planer behöver anges igen.')) return;
      begin();
    };
    reset.onclick = setup;
    pause.onclick = () => {
      paused = !paused;
      dialog.classList.toggle('lot-paused',paused);
      pause.textContent = paused ? 'Fortsätt' : 'Pausa';
      if (paused) {
        clearTimeout(timer);
        remaining = Math.max(0,deadline-performance.now());
      } else later(cue,remaining);
      for (const animation of stage.getAnimations({subtree:true})) {
        if (paused) animation.pause();
        else animation.play();
      }
    };
    skip.onclick = () => {
      clearTimeout(timer);
      stage.getAnimations({subtree:true}).forEach(animation => animation.cancel());
      paused = false;
      pause.textContent = 'Pausa';
      dialog.classList.remove('lot-paused');
      const current = order[Math.max(0,index - (stage.classList.contains('landed') ? 1 : 0))].group;
      while (order[index]?.group === current) addTeam(order[index++],false);
      progress.value = index;
      groupDone();
    };
    async function saveDraw() {
      if (demo || saving || replay || index !== teams.length) return;
      saving = close.disabled = reset.disabled = save.disabled = true;
      controls('done');
      message.textContent = 'Sparar grupper…';
      try {
        message.textContent = await publish(order.map(({team,group}) => ({id:team.id,grp:group,previous:team.group_name ?? null})));
        get('[data-group]').textContent = 'Grupper sparade';
      } catch (error) {
        controls('error');
        message.textContent = error.code === 'PGRST202' ? 'Kör cup-draw.sql i Supabase för att publicera grupperna.' : error.message;
      } finally { saving = close.disabled = reset.disabled = save.disabled = false; }
    }
    save.onclick = saveDraw;
    // A modal dialog cannot itself request fullscreen. Expand the document behind it.
    const screenButton = get('[data-screen]');
    let owned = false;
    function expand(on) {
      dialog.classList.toggle('lot-wide',on);
      screenButton.textContent = on ? 'Lämna fullskärm' : '⛶ Fullskärm';
      screenButton.setAttribute('aria-pressed',String(on));
    }
    function syncScreen() {
      if (owned && !document.fullscreenElement) {
        owned = false;
        expand(false);
      }
    }
    async function exitScreen() {
      expand(false);
      if (owned && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      owned = false;
    }
    screenButton.onclick = async () => {
      if (dialog.classList.contains('lot-wide')) return exitScreen();
      expand(true);
      if (!document.fullscreenEnabled || document.fullscreenElement) return;
      screenButton.disabled = true;
      try {
        await document.documentElement.requestFullscreen();
        owned = true;
        if (!dialog.open || !dialog.classList.contains('lot-wide')) await exitScreen();
      } catch {
        // The viewport-sized presentation still works on browsers without native fullscreen.
      } finally { screenButton.disabled = false; }
    };
    document.addEventListener('fullscreenchange',syncScreen);
    close.onclick = () => dialog.close();
    dialog.oncancel = event => {
      if (saving || dialog.classList.contains('lot-wide')) event.preventDefault();
      if (!saving) exitScreen();
    };
    dialog.onclose = () => {
      clearTimeout(timer);
      document.removeEventListener('fullscreenchange',syncScreen);
      exitScreen();
      dialog.remove();
    };
    document.body.append(dialog);
    setup();
    dialog.showModal();
    if (replay) begin();
  };
})();
