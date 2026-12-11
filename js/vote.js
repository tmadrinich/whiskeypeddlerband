/* ===========================
   SONG VOTE (vote/index.html)
   Band-only page. Data lives in Supabase (wpb_* tables).
   The key below is the project's publishable key: it is meant to be public.
   Row level security on the tables decides what it can do.
   =========================== */
(function () {
  const SUPABASE_URL = 'https://cgpdzgktbljgfphyahqr.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_va9EhlGXjJh6weSzOhZT9w_urypbpmt';
  const API = SUPABASE_URL + '/rest/v1/';
  const NAME_KEY = 'wpb-vote-name';
  const REFRESH_MS = 20000;

  const state = {
    voters: [], songs: [], votes: [],
    settings: { votes_per_genre: 30, cutoff: 4, voting_open: true },
    me: null, tab: 'rock', busy: new Set(),
  };

  const $ = (id) => document.getElementById(id);
  const statusEl = $('vote-status');

  /* ---------- API ---------- */
  async function api(path, opts = {}) {
    const res = await fetch(API + path, {
      ...opts,
      headers: {
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
        ...(opts.headers || {}),
      },
    });
    if (!res.ok) {
      let msg = 'Something went wrong (' + res.status + ')';
      try { const j = await res.json(); if (j.message) msg = j.message; } catch (e) {}
      throw new Error(msg);
    }
    return res.status === 204 || res.headers.get('content-length') === '0' ? null : res.json().catch(() => null);
  }

  async function load() {
    const [voters, songs, votes, settings] = await Promise.all([
      api('wpb_voters?select=name&active=eq.true&order=sort'),
      api('wpb_songs?select=id,title,artist,genre,note,added_by,created_at&order=title'),
      api('wpb_votes?select=song_id,voter&limit=5000'),
      api('wpb_settings?select=votes_per_genre,cutoff,voting_open&id=eq.1'),
    ]);
    state.voters = voters.map((v) => v.name);
    state.songs = songs;
    state.votes = votes;
    if (settings[0]) state.settings = settings[0];
  }

  /* ---------- Helpers ---------- */
  const sortKey = (s) => s.title.toLowerCase().replace(/^[^a-z0-9]+/, '').replace(/^the /, '');
  const byTitle = (a, b) => sortKey(a).localeCompare(sortKey(b));
  const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
  const countFor = (id) => state.votes.filter((v) => v.song_id === id).length;
  const iVoted = (id) => state.votes.some((v) => v.song_id === id && v.voter === state.me);
  const genreOf = (id) => (state.songs.find((s) => s.id === id) || {}).genre;
  function left(genre) {
    const used = state.votes.filter((v) => v.voter === state.me && genreOf(v.song_id) === genre).length;
    return state.settings.votes_per_genre - used;
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function getSaved() { try { return localStorage.getItem(NAME_KEY); } catch (e) { return null; } }
  function setSaved(v) { try { v ? localStorage.setItem(NAME_KEY, v) : localStorage.removeItem(NAME_KEY); } catch (e) {} }

  /* ---------- Render ---------- */
  function render() {
    $('vote-budget-text').textContent = state.settings.votes_per_genre;
    $('vote-cutoff-text').textContent = state.settings.cutoff;

    if (!state.me || !state.voters.includes(state.me)) {
      state.me = null;
      $('vote-who').hidden = false;
      $('vote-main').hidden = true;
      const box = $('vote-names');
      box.replaceChildren(...state.voters.map((name) => {
        const b = el('button', 'filter-btn vote-name', name);
        b.type = 'button';
        b.addEventListener('click', () => { state.me = name; setSaved(name); render(); window.scrollTo(0, 0); });
        return b;
      }));
      return;
    }

    $('vote-who').hidden = true;
    $('vote-main').hidden = false;
    $('vote-me-name').textContent = state.me;
    $('left-rock').textContent = left('rock');
    $('left-country').textContent = left('country');

    document.querySelectorAll('[data-tab]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.tab === state.tab)));
    const results = state.tab === 'results';
    $('vote-pane').hidden = results;
    $('results-pane').hidden = !results;
    results ? renderResults() : renderList();
  }

  function songRow(s) {
    const voted = iVoted(s.id);
    const li = el('li');
    const b = el('button', 'vote-song' + (voted ? ' is-voted' : ''));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(voted));
    b.disabled = state.busy.has(s.id) || !state.settings.voting_open;
    const mark = el('span', 'vote-mark', voted ? '✓' : '');
    mark.setAttribute('aria-hidden', 'true');
    const text = el('span', 'vote-text');
    text.append(el('span', 'song-title', s.title));
    const sub = [s.artist, s.note ? '“' + s.note + '”' : null].filter(Boolean).join(' · ');
    if (sub) text.append(el('span', 'song-artist', sub));
    b.append(mark, text);
    if (s.added_by) b.append(el('span', 'song-tag', 'New'));
    b.addEventListener('click', () => toggle(s));
    li.append(b);
    return li;
  }

  function renderList() {
    const q = norm($('vote-search').value);
    const mine = $('vote-mine').checked;
    const list = state.songs.filter((s) =>
      s.genre === state.tab &&
      (!q || norm(s.title).includes(q) || norm(s.artist).includes(q)) &&
      (!mine || iVoted(s.id)));
    const fresh = list.filter((s) => s.added_by).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const rest = list.filter((s) => !s.added_by).sort(byTitle);
    $('vote-new-wrap').hidden = !fresh.length;
    $('vote-new').replaceChildren(...fresh.map(songRow));
    $('vote-all-head').hidden = !rest.length;
    $('vote-list').replaceChildren(...rest.map(songRow));
    $('vote-empty').hidden = list.length > 0;
    $('add-genre').value = state.tab;
  }

  function renderResults() {
    ['rock', 'country'].forEach((g) => {
      const ranked = state.songs.filter((s) => s.genre === g)
        .map((s) => ({ s, n: countFor(s.id) }))
        .filter((r) => r.n > 0)
        .sort((a, b) => b.n - a.n || byTitle(a.s, b.s));
      const ol = $('results-' + g);
      const items = [];
      let lineDone = false;
      ranked.forEach((r) => {
        if (!lineDone && r.n < state.settings.cutoff) {
          lineDone = true;
          items.push(el('li', 'result-cutline', 'Cut line: ' + state.settings.cutoff + '+ votes'));
        }
        const li = el('li', 'result-row' + (r.n >= state.settings.cutoff ? ' makes-cut' : ''));
        li.append(el('span', 'result-count', String(r.n)));
        const t = el('span', 'result-title', r.s.title);
        if (iVoted(r.s.id)) t.append(el('span', 'result-mine', ' ✓'));
        li.append(t);
        items.push(li);
      });
      if (!ranked.length) items.push(el('li', 'result-empty', 'No votes yet.'));
      ol.replaceChildren(...items);
    });
  }

  /* ---------- Actions ---------- */
  async function toggle(s) {
    if (state.busy.has(s.id)) return;
    const voted = iVoted(s.id);
    if (!voted && left(s.genre) <= 0) {
      flash('Out of ' + s.genre + ' votes. Take one back first.');
      return;
    }
    state.busy.add(s.id);
    // Optimistic update, rolled back on error
    if (voted) state.votes = state.votes.filter((v) => !(v.song_id === s.id && v.voter === state.me));
    else state.votes.push({ song_id: s.id, voter: state.me });
    render();
    try {
      if (voted) {
        await api('wpb_votes?song_id=eq.' + s.id + '&voter=eq.' + encodeURIComponent(state.me), { method: 'DELETE' });
      } else {
        await api('wpb_votes', { method: 'POST', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ song_id: s.id, voter: state.me }) });
      }
    } catch (err) {
      if (voted) state.votes.push({ song_id: s.id, voter: state.me });
      else state.votes = state.votes.filter((v) => !(v.song_id === s.id && v.voter === state.me));
      flash(err.message);
    } finally {
      state.busy.delete(s.id);
      render();
    }
  }

  async function addSong(e) {
    e.preventDefault();
    const msg = $('add-msg');
    const title = $('add-title').value.trim();
    const artist = $('add-artist').value.trim();
    const genre = $('add-genre').value;
    const note = $('add-note').value.trim();
    const alsoVote = $('add-vote').checked;
    if (!title) { msg.textContent = 'Song name is required.'; $('add-title').focus(); return; }
    const dupe = state.songs.find((s) => s.genre === genre && norm(s.title) === norm(title));
    if (dupe) { msg.textContent = '"' + dupe.title + '" is already on the list.'; return; }
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    msg.textContent = 'Adding…';
    try {
      const rows = await api('wpb_songs?select=id,title,artist,genre,note,added_by,created_at', {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ title, artist: artist || null, genre, note: note || null, added_by: state.me }),
      });
      const song = rows[0];
      state.songs.push(song);
      e.target.reset();
      $('add-vote').checked = true;
      msg.textContent = 'Added "' + song.title + '".';
      state.tab = song.genre;
      if (alsoVote && left(song.genre) > 0) await toggle(song);
      else render();
    } catch (err) {
      msg.textContent = /duplicate/i.test(err.message) ? 'That song is already on the list.' : err.message;
    } finally {
      btn.disabled = false;
    }
  }

  let flashTimer;
  function flash(text) {
    statusEl.textContent = text;
    statusEl.hidden = false;
    statusEl.classList.add('is-alert');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { statusEl.hidden = true; statusEl.classList.remove('is-alert'); }, 4000);
  }

  async function refresh() {
    if (document.hidden || state.busy.size) return;
    try { await load(); render(); } catch (e) { /* keep showing what we have */ }
  }

  /* ---------- Wire up ---------- */
  document.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => { state.tab = b.dataset.tab; render(); }));
  $('vote-search').addEventListener('input', renderList);
  $('vote-mine').addEventListener('change', renderList);
  $('vote-switch').addEventListener('click', () => { state.me = null; setSaved(null); render(); });
  $('vote-add').addEventListener('submit', addSong);
  document.addEventListener('visibilitychange', refresh);

  (async function start() {
    try {
      await load();
      state.me = getSaved();
      statusEl.hidden = true;
      if (!state.settings.voting_open) flash('Voting is closed. Results below.');
      render();
      setInterval(refresh, REFRESH_MS);
    } catch (err) {
      statusEl.textContent = 'Could not load the song list. Refresh to try again.';
    }
  })();
})();
