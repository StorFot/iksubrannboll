(() => {
  window.mountRosterAdmin = (root, client, refresh) => {
    const menu = document.createElement('details');
    menu.className = 'cup-data-panel roster-admin';
    menu.innerHTML = `<summary>Hantera lag och spelare</summary>
      <p>Gäller alla lag, oavsett vald cup. För ett avhopp från bara den valda cupen använder du Markera avhopp under Laganmälningar.</p>
      <div class="roster-tools"><input type="search" aria-label="Sök lag eller spelare" placeholder="Sök lag eller spelare">
      <select aria-label="Visa lag"><option value="active">Aktiva lag</option><option value="archive">Arkiverade lag</option></select></div>
      <p role="status"></p><div class="roster-list"></div>`;
    root.querySelector('.cup-data-head').after(menu);
    const search = menu.querySelector('input');
    const filter = menu.querySelector('select');
    const list = menu.querySelector('.roster-list');
    const status = menu.querySelector('[role=status]');
    let teams = [], busy = false;

    function action(label, run) {
      const button = document.createElement('button');
      button.className = 'btn light';
      button.textContent = label;
      button.onclick = run;
      return button;
    }

    function render() {
      list.replaceChildren();
      const query = search.value.trim().toLowerCase();
      for (const team of teams) {
        if (team.archived !== (filter.value === 'archive')) continue;
        const byName = team.name.toLowerCase().includes(query);
        const players = team.players.filter(p => byName || p.name.toLowerCase().includes(query));
        if (!byName && !players.length) continue;
        const group = document.createElement('article');
        group.className = 'roster-team';
        const header = document.createElement('div');
        header.className = 'roster-team-head';
        const members = document.createElement('div');
        members.id = 'roster-players-' + team.id;
        members.hidden = !query;
        const heading = document.createElement('button');
        heading.type = 'button';
        heading.className = 'roster-team-toggle';
        heading.append(teamLogos.badge(team.id), team.name + (team.archived ? '' : ' · ' + team.players.length + ' spelare'));
        heading.setAttribute('aria-controls',members.id);
        heading.setAttribute('aria-expanded',String(!members.hidden));
        heading.onclick = () => {
          members.hidden = !members.hidden;
          heading.setAttribute('aria-expanded',String(!members.hidden));
        };
        const actions = document.createElement('div');
        actions.className = 'roster-team-actions';
        actions.append(
          team.archived ? action('Återställ lag', () => change(team,'restore'))
            : action('Arkivera lag', () => change(team,'archive')),
          action('Radera lag', () => change(team,'delete'))
        );
        header.append(heading,actions);
        group.append(header,members);
        if (!players.length) members.textContent = 'Inga spelare att visa.';
        for (const player of players) {
          const row = document.createElement('div');
          row.className = 'cup-data-row';
          const name = document.createElement('span');
          name.append(teamLogos.badge(team.id), (player.name || 'Namn saknas') + (player.admin ? ' · Lagadministratör' : ''));
          row.append(name,action('Ta bort spelare', () => change(team, 'remove', player)));
          members.append(row);
        }
        list.append(group);
      }
      if (!list.childElementCount) list.textContent = 'Inga lag eller spelare att visa.';
    }

    async function change(team, operation, player) {
      if (busy) return;
      const message = {
        remove: `Ta bort ${player?.name || 'spelaren'} från ${team.name}? Kontot finns kvar.${player?.admin?' Laget kommer att sakna lagadministratör.':''}`,
        archive: `Arkivera ${team.name}?\n\n${team.players.length} spelare lämnar laget. ${team.pending} medlemsansökningar avslås och ${team.entries} cupanmälningar avslutas. Lagadministratören tas bort.\n\nMatcher och resultat bevaras. Kontrollera återstående matcher manuellt. Om du återställer laget får du lägga tillbaka spelare och anmälningar separat.`,
        delete: `Radera ${team.name} permanent? Lagets medlemskap, lagbild och logotyp tas bort. Spelarnas konton finns kvar.`,
        restore: `Återställ ${team.name} i laglistan? Laget återställs utan spelare, administratör eller nya cupanmälningar.`
      };
      if (!window.confirm(message[operation])) return;
      busy = true;
      status.textContent = 'Sparar…';
      list.inert = true;
      try {
        const {error} = operation === 'delete'
          ? await client.rpc('admin_delete_team', {target_team:team.id})
          : await client.rpc('admin_change_roster', {
            target_team:team.id,operation,membership_id:player?.id || null
          });
        if (error) throw error;
      } catch (error) {
        status.textContent = operation === 'delete' && error.code === 'PGRST202'
          ? 'Kör delete-team.sql i Supabase för att aktivera radering.'
          : 'Kunde inte spara. ' + error.message;
        return;
      } finally {
        list.inert = false;
        busy = false;
      }
      const result = operation === 'remove' ? 'Spelaren har tagits bort från ' + team.name + '.'
        : team.name + (operation === 'archive' ? ' har arkiverats.' : operation === 'delete' ? ' har raderats.' : ' har återställts.');
      list.replaceChildren();
      status.textContent = result;
      await Promise.allSettled([window.loadTeamData?.(),refresh()]);
      const next = root.querySelector('.roster-admin');
      if (!next) return;
      next.querySelector('input').value = search.value;
      next.querySelector('select').value = filter.value;
      next.dataset.result = result;
      next.open = true;
      if (next === menu) load();
    }

    async function load() {
      if (busy) return;
      busy = true;
      status.textContent = 'Hämtar lag…';
      list.replaceChildren();
      teams = [];
      try {
        const {data,error} = await client.rpc('admin_rosters');
        if (error) throw error;
        teams = data;
        render();
        status.textContent = menu.dataset.result || '';
        delete menu.dataset.result;
      } catch (error) {
        status.textContent = error.code === 'PGRST202' ? 'Kör admin-rosters.sql i Supabase för att aktivera menyn.' : 'Kunde inte hämta lag. ' + error.message;
      } finally { busy = false; }
    }
    search.oninput = filter.onchange = render;
    menu.ontoggle = () => { if (menu.open) load(); };
  };
})();
