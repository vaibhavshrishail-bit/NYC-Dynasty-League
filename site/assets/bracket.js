/* The postseason drawn as one tower.
   The championship bracket climbs: first round at the bottom, the final at the top, the champion above it ("The Summit").
   The Toilet Bowl sinks: first round at the top, the last game at the bottom, last place beneath it ("The Trenches").
   Everything is read from site/data/postseason.json (built by scripts/build-postseason.mjs from the Commissioner's Playbook rules).
   This file never decides a real result. A reader's picks are fan votes: they never change the bracket.
   Needs app.js (esc, emblem, fetchLiveScores) and, for the simulated chances, sim.js (winChance). */
(function () {
  'use strict';
  const CH = ['C1', 'C2', 'C3', 'C4', 'C6'], TB = ['T1', 'T2', 'T3', 'T4', 'T5'], PLACE = ['C5', 'C7'];
  const n2 = (v) => Number(v).toFixed(2), pct = (p) => (p >= 0.995 ? '>99%' : p < 0.005 ? '<1%' : Math.round(p * 100) + '%');
  const ROUND = ['Wild Card round', 'Semifinals', 'Championship week'];
  // One set of names everywhere (bracket, sheet, Pulse, share card). postseason.json keeps its own longer labels; these are what is shown.
  const LBL = { championship: ['Playoff Wild Card', 'Playoff Semifinal', 'Championship'], toilet: ['Toilet Bowl Rd. 1', 'Toilet Bowl Rd. 2', 'Toilet Bowl Final'], placement: ['', '5th Place Game', '3rd Place Game'] };
  const SHORT = { championship: ['Wild Card', 'Semifinal', 'Championship'], toilet: ['Rd. 1', 'Rd. 2', 'Toilet Bowl'], placement: ['', '5th Place', '3rd Place'] };
  const label = (g) => (LBL[g.bracket] || [])[g.round - 1] || g.label, short = (g) => (SHORT[g.bracket] || [])[g.round - 1] || g.label;
  // Fan votes are kept in a small free database (Supabase project "nyc-dynasty-votes"). This key is the public one: it can only call the two
  // functions vote_tally, cast_vote and pickem; the table itself cannot be read or written with it. One vote per browser per game. A vote carries a
  // franchise only if the reader joined the pick'em on this browser (honor system); otherwise it is anonymous.
  const VOTE = { url: 'https://yrpapwussetjohzepzvm.supabase.co', key: 'sb_publishable_5xXYJgEgomYOCbGTSskwIQ_rU0OPAEz' };
  const rpc = (fn, body) => fetch(`${VOTE.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: VOTE.key, Authorization: 'Bearer ' + VOTE.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => (r.ok ? r.json() : r.text().then((t) => Promise.reject(new Error(/vote_cap_reached/.test(t) ? 'full' : /vote_locked/.test(t) ? 'locked' : 'votes ' + r.status)))));
  const VOTE_CAP = 20;   // votes per game; the database enforces it (cast_vote). A browser that has voted can still change its vote when the game is full.
  const voterId = () => { try { let v = localStorage.getItem('nyc.voter'); if (!v) { v = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('')); localStorage.setItem('nyc.voter', v); } return v; } catch (e) { return null; } };

  // ---------- model ----------
  // One resolved copy of the games: real results first, then live scores, then the reader's picks carried forward by the Playbook's rules.
  function resolve(PS, picks = {}, live = null) {
    const seed = (r) => PS.status[r].seed, G = {};
    for (const g of PS.games) G[g.id] = { ...g, hyp: false, hypA: false, hypB: false };
    if (live) for (const g of Object.values(G)) if (g.status !== 'final' && g.week === PS.current_week && g.a != null && g.b != null && live[g.a] && live[g.b]) { g.pa = live[g.a].points ?? 0; g.pb = live[g.b].points ?? 0; g.fromLive = true; }
    const decide = (id) => { const g = G[id], p = picks[id]; if (g.status === 'final' || g.a == null || g.b == null) return; if (p === g.a || p === g.b) { g.won = p; g.lost = p === g.a ? g.b : g.a; g.hyp = true; } };
    const fill = (id, rid, hyp) => { const g = G[id]; if (rid == null || g.a === rid || g.b === rid) return; const k = g.a == null ? 'a' : g.b == null ? 'b' : null; if (!k) return; g[k] = rid; g['seed_' + k] = seed(rid); g[k === 'a' ? 'hypA' : 'hypB'] = hyp; };
    const soft = (id) => G[id].hyp || G[id].hypA || G[id].hypB;
    decide('C1'); decide('C2');
    if (G.C1.won != null && G.C2.won != null) { const w = [G.C1.won, G.C2.won].sort((x, y) => seed(y) - seed(x)), h = soft('C1') || soft('C2'); fill('C3', w[0], h); fill('C4', w[1], h); }   // seed 1 plays the lowest seed left
    if (G.C1.lost != null) fill('C5', G.C1.lost, soft('C1')); if (G.C2.lost != null) fill('C5', G.C2.lost, soft('C2'));
    decide('C3'); decide('C4'); decide('C5');
    for (const s of ['C3', 'C4']) { if (G[s].won != null) fill('C6', G[s].won, soft(s)); if (G[s].lost != null) fill('C7', G[s].lost, soft(s)); }
    decide('C6'); decide('C7');
    decide('T1'); decide('T2');
    if (G.T1.lost != null) fill('T3', G.T1.lost, soft('T1')); if (G.T2.lost != null) fill('T4', G.T2.lost, soft('T2'));   // in the Toilet Bowl the loser moves on
    decide('T3'); decide('T4');
    for (const s of ['T3', 'T4']) if (G[s].lost != null) fill('T5', G[s].lost, soft(s));
    decide('T5');
    return { G, champion: G.C6.won ?? null, championHyp: G.C6.won != null && soft('C6'), last: G.T5.lost ?? null, lastHyp: G.T5.lost != null && soft('T5') };
  }

  // Chance of each outcome from here, by walking every remaining result. A game this week uses the lineup forecast; later games use season strength.
  function chances(PS, L, WK, live) {
    const pv = (WK && WK.preview && WK.preview.week === PS.current_week ? WK.preview.games : []) || [];
    const pA = (g) => { const m = pv.find((x) => (x.a === g.a && x.b === g.b) || (x.a === g.b && x.b === g.a)); if (m && g.week === PS.current_week) { const w = (m.live_forecast || m).win; if (w) return m.a === g.a ? w[0] : w[1]; } try { return winChance(L, g.a, g.b); } catch (e) { return 0.5; } };
    const title = {}, last = {}, final = {};
    const walk = (ids, picks, p, done) => { const M = resolve(PS, picks, live), id = ids.find((k) => M.G[k].won == null && M.G[k].a != null && M.G[k].b != null); if (!id) return done(M, p); const g = M.G[id], q = pA(g); walk(ids, { ...picks, [id]: g.a }, p * q, done); walk(ids, { ...picks, [id]: g.b }, p * (1 - q), done); };
    walk(CH, {}, 1, (M, p) => { if (M.champion != null) title[M.champion] = (title[M.champion] || 0) + p; for (const k of ['a', 'b']) if (M.G.C6[k] != null) final[M.G.C6[k]] = (final[M.G.C6[k]] || 0) + p; });
    walk(TB, {}, 1, (M, p) => { if (M.last != null) last[M.last] = (last[M.last] || 0) + p; });
    return { title, last, final, pA };
  }

  // ---------- drawing ----------
  function mount(root, o) {
    const { c, L, PS, WK } = o, T = (id) => c.byRoster[id], M = (id) => esc(T(id).manager), th = (id) => c.themes[T(id).theme];
    const key = 'nyc.picks.' + c.season, q = new URLSearchParams(location.search);
    const S = { me: o.me || null, focus: null, sel: null, mode: 'real', picks: {}, live: null, liveAt: null };
    // ---- fan vote and hype films ----
    S.tally = {}; S.my = {}; S.hype = {}; S.voteMsg = ''; S.cards = {}; S.pk = []; S.who = null; S.pickWho = false; S.nudge = false; S.pending = null;
    const wk0 = 'nyc.pickem.' + c.season; try { const w = +localStorage.getItem(wk0); if (w && c.byRoster[w]) S.who = w; } catch (e) {}
    // The week being voted on: the first playoff week with a game that has both sides and is not final. (Next week's pairings appear as soon as
    // this week's results are final, which can be a day or two before Sleeper moves its own week on.)
    const wkN = PS.weeks.find((w) => PS.games.some((g) => g.week === w && g.a != null && g.b != null && g.status !== 'final')) ?? Math.min(PS.current_week, PS.weeks[2]);
    // Picks lock five minutes before the first NFL game of the week (from the NFL schedule in nfl.json; the database holds the same moment as a
    // backstop). If the first game's kickoff time is not published yet, the lock is noon Eastern on its date, which is before any kickoff.
    S.lock = {}; const PTS = [10, 20, 40], PERFECT = 1;   // the pick'em: a right pick is worth 10 points in the first week, 20 in the second, 40 in the last; calling every game of a week right adds 1. The total runs across all three weeks.
    const lockTxt = (w) => (S.lock[w] ? new Date(S.lock[w]).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');
    const locked = (g) => S.lock[g.week] != null && Date.now() >= S.lock[g.week];
    const RG = Object.fromEntries(PS.games.map((g) => [g.id, g])), pair = (g) => Math.min(g.a, g.b) + '-' + Math.max(g.a, g.b), mk = 'nyc.myvotes.' + c.season;
    try { const m = JSON.parse(localStorage.getItem(mk) || '{}'); for (const [k, v] of Object.entries(m)) { const g = RG[k], [pr, pk] = String(v).split(':'); if (g && g.a != null && g.b != null && pr === pair(g)) S.my[k] = +pk; } } catch (e) {}
    const saveMy = () => { try { localStorage.setItem(mk, JSON.stringify(Object.fromEntries(Object.entries(S.my).map(([k, v]) => [k, pair(RG[k]) + ':' + v])))); } catch (e) {} };
    const takeTally = (rows, only) => { if (only) delete S.tally[only]; else S.tally = {}; for (const r of rows || []) { const g = RG[r.game_id]; if (!g || g.a == null || g.b == null || r.a !== Math.min(g.a, g.b) || r.b !== Math.max(g.a, g.b)) continue; (S.tally[r.game_id] = S.tally[r.game_id] || {})[r.pick] = +r.n; } };
    const votes = (id) => { const t = S.tally[id] || {}, g = RG[id], na = t[g.a] || 0, nb = t[g.b] || 0; return { na, nb, n: na + nb, pa: na + nb ? na / (na + nb) : 0.5 }; };
    const hypeOf = (g) => { const h = S.hype[g.id]; return h && g.a != null && g.b != null && h.a === g.a && h.b === g.b ? h : null; };
    const parse = (s) => Object.fromEntries(String(s || '').split('-').map((x) => x.split('.')).filter((x) => x.length === 2 && /^[CT]\d$/.test(x[0]) && +x[1] >= 1 && +x[1] <= 12).map((x) => [x[0], +x[1]]));
    // The old "My picks" what-if view is gone (Dec 17): one bracket, and picks are the votes cast on it. An old ?picks= link just opens the bracket.
    if (q.get('picks')) { try { const u = new URL(location.href); u.searchParams.delete('picks'); history.replaceState(null, '', u); localStorage.removeItem(key); } catch (e) {} }
    const save = () => { const s = Object.entries(S.picks).map(([k, v]) => k + '.' + v).join('-'); try { s ? localStorage.setItem(key, s) : localStorage.removeItem(key); } catch (e) {} const u = new URL(location.href); s && S.mode === 'picks' ? u.searchParams.set('picks', s) : u.searchParams.delete('picks'); history.replaceState(null, '', u); };
    const model = () => resolve(PS, S.mode === 'picks' ? S.picks : {}, S.live);
    const done = PS.phase === 'complete', rnd = done ? 'Season complete' : ROUND[Math.max(0, PS.weeks.indexOf(PS.current_week))] || 'The playoffs';
    const pvGame = (g) => (WK && WK.preview && WK.preview.week === g.week ? (WK.preview.games || []).find((x) => (x.a === g.a && x.b === g.b) || (x.a === g.b && x.b === g.a)) : null);
    const proj = (g, rid) => { const m = pvGame(g); if (!m) return null; const p = (m.live_forecast && m.live_forecast.projected) || m.projected; return p ? (m.a === rid ? p[0] : p[1]) : null; };
    const started = (g) => g.status === 'final' || ((g.pa || 0) + (g.pb || 0) > 0);
    const stateOf = (g) => (g.status === 'final' ? 'final' : g.week === PS.current_week ? (started(g) ? 'live' : 'now') : 'later');
    const toilet = (g) => g.bracket === 'toilet';
    // the vote control: two sides to tap; the split shows once this browser has voted or voting has closed (so the count does not lead the vote)
    const open = (g) => g.a != null && g.b != null && g.status !== 'final' && !started(g) && !locked(g) && !g.hyp && !g.hypA && !g.hypB;
    function voteHTML(g, where) {
      if (g.a == null || g.b == null || g.hypA || g.hypB) return '';
      const v = votes(g.id), mine = S.my[g.id], full = v.n >= VOTE_CAP && mine == null, op = open(g) && !full, show = mine != null || !op, lead = v.n ? (v.na === v.nb ? null : v.na > v.nb ? g.a : g.b) : null;
      const btn = (rid, p, n) => `<button type="button" class="bv-b${mine === rid ? ' on' : ''}" data-vote="${g.id}:${rid}" aria-pressed="${mine === rid}"${op ? '' : ' disabled'} aria-label="${op ? 'Vote for' : 'Votes for'} ${M(rid)}${show ? ': ' + Math.round(p * 100) + ' percent' : ''}">${emblem(th(rid))}<strong>${M(rid)}</strong>${show ? `<em>${v.n ? Math.round(p * 100) + '%' : '–'}</em>` : ''}${mine === rid ? '<i>your vote</i>' : ''}</button>`;
      return `<div class="bv-g ${where}${toilet(g) ? ' pit' : ''}" data-vg="${g.id}"><div class="bv-h"><span>${esc(label(g))}${where === 'list' ? ' · Week ' + g.week : ''}</span><span>${op ? (mine != null ? 'Voted · tap the other side to change' : 'Tap a side to vote') : full && open(g) ? `Voting is full · ${VOTE_CAP} votes` : g.status === 'final' ? 'Voting closed' : 'Voting closed at kickoff'}</span></div>
        <div class="bv-r">${btn(g.a, v.pa, v.na)}<span class="bv-vs" aria-hidden="true">v</span>${btn(g.b, 1 - v.pa, v.nb)}</div>
        ${show ? `<div class="bv-bar" aria-hidden="true"><i style="width:${(v.pa * 100).toFixed(1)}%"></i></div>` : ''}
        <div class="bv-f"><span>${!v.n ? 'No votes yet' : !show ? `${v.n} ${v.n === 1 ? 'vote' : 'votes'} in` : lead != null ? `${Math.max(v.na, v.nb)} of ${v.n} ${v.n === 1 ? 'vote' : 'votes'} for ${M(lead)}` : `Tied, ${v.na} ${v.na === 1 ? 'vote' : 'votes'} each`}${g.status === 'final' && lead != null && !g.hyp ? (lead === g.won ? ' · the vote was right' : ' · the vote was wrong') : ''}</span>${where === 'list' && hypeOf(g) ? `<button type="button" class="bv-film" data-g="${g.id}">▶ Hype film</button>` : where === 'list' ? `<button type="button" class="bv-film" data-g="${g.id}">Details</button>` : ''}</div></div>`;
    }
    const soft = () => { const y = scrollY, a = document.activeElement, sel = a && (a.dataset.vote ? `[data-vote="${a.dataset.vote}"]` : a.id ? '#' + a.id : null), inSheet = a && a.closest && a.closest('.bs-p'); draw(); scrollTo(0, y); if (sel) { const n = (inSheet ? sheetEl.querySelector(sel) : null) || root.querySelector(sel); if (n) n.focus({ preventScroll: true }); } };
    // ---- who is picking. A pick needs a name: the reader taps their own franchise once (honor system) and every pick after that counts for it
    //      on the pick'em board. A tap on a team before that is held, the reader is taken to the name step, and the pick is saved once they choose. ----
    const goId = (nudge) => { S.nudge = !!nudge; S.pickWho = true; soft(); const e = root.querySelector('#bk-id'); if (e) { e.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); const f = e.querySelector('[data-who]'); if (f) f.focus({ preventScroll: true }); } };
    const resend = () => { const G = model().G; return Promise.all(Object.entries(S.my).filter(([id]) => RG[id] && open(G[id])).map(([id, rid]) => rpc('cast_vote', { p_season: +c.season, p_game: id, p_a: RG[id].a, p_b: RG[id].b, p_pick: rid, p_voter: voterId(), p_who: S.who }).catch(() => null))).then(() => rpc('pickem', { p_season: +c.season })).then((rows) => { S.pk = rows || []; soft(); }).catch(() => soft()); };
    function setWho(w) {
      if (!c.byRoster[w] || !voterId()) return; const was = S.who, G = model().G, mineOpen = Object.entries(S.my).filter(([id]) => RG[id] && open(G[id]));
      S.who = w; S.me = w; S.pickWho = false; S.nudge = false; try { localStorage.setItem(wk0, String(w)); } catch (e) {} if (o.onIdentify) { try { o.onIdentify(w); } catch (e) {} }
      S.pk = S.pk.filter((r) => !((r.who === was || r.who === w) && mineOpen.some(([id]) => id === r.game_id))); for (const [id, rid] of mineOpen) S.pk.push({ who: w, game_id: id, a: Math.min(RG[id].a, RG[id].b), b: Math.max(RG[id].a, RG[id].b), pick: rid });
      const pend = S.pending; S.pending = null; soft(); if (was !== w && mineOpen.length) resend();
      if (pend) { castVote(pend[0], pend[1]); const b = root.querySelector(`[data-vote="${pend[0]}:${pend[1]}"]`); if (b) { b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); } }
      else { const e = root.querySelector('#id-change'); if (e) e.focus({ preventScroll: true }); }
    }
    function idHTML(G) {
      if (done) return ''; const list = [...c.franchises].sort((x, y) => x.manager.localeCompare(y.manager));
      if (S.who && !S.pickWho) return `<div class="bk-id set" id="bk-id">${emblem(th(S.who))}<div><small>You are picking as</small><strong>${M(S.who)}</strong></div><button type="button" class="id-x" id="id-change">Not you?</button></div>`;
      return `<section class="bk-id${S.nudge ? ' nudge' : ''}" id="bk-id" aria-labelledby="id-h"><span class="bk-ey">${S.who ? 'Change who is picking' : 'Step 1 of 2'}</span><h2 id="id-h">Who are you?</h2>
        <p role="status">${S.nudge ? '<b>Tap your name first.</b> Your pick is saved as soon as you do.' : 'Tap your name. Then tap a team in each game to make your picks. They count for you in the Pick’em.'}</p>
        <div class="id-g">${list.map((f) => `<button type="button" data-who="${f.roster_id}" aria-pressed="${S.who === f.roster_id}">${emblem(th(f.roster_id))}<span>${esc(f.manager)}</span></button>`).join('')}</div>
        <small class="id-n">Honor system: choose your own name.${S.who ? ' <button type="button" class="id-x" id="id-keep">Keep ' + M(S.who) + '</button>' : ''}</small></section>`;
    }
    function castVote(id, rid) {
      const g = RG[id]; if (!g || g.a == null || g.b == null || (rid !== g.a && rid !== g.b)) return;
      if (!S.who) { S.pending = [id, rid]; if (S.sel) closeSheet(); return goId(true); } const who = voterId(); if (!who) { S.voteMsg = 'Votes need browser storage, which is turned off here.'; return soft(); }
      const before = S.my[id], t = (S.tally[id] = S.tally[id] || {}); if (before === rid) return;
      if (S.who) { S.pk = S.pk.filter((r) => !(r.who === S.who && r.game_id === id)); S.pk.push({ who: S.who, game_id: id, a: Math.min(g.a, g.b), b: Math.max(g.a, g.b), pick: rid }); } if (before != null) t[before] = Math.max(0, (t[before] || 0) - 1); t[rid] = (t[rid] || 0) + 1; S.my[id] = rid; S.voteMsg = ''; saveMy(); soft();
      S.busy = (S.busy || 0) + 1; setTimeout(() => { S.busy--; }, 4000);   // holds off the once-a-minute refresh while this vote is on its way
      rpc('cast_vote', { p_season: +c.season, p_game: id, p_a: g.a, p_b: g.b, p_pick: rid, p_voter: who, p_who: S.who }).then((rows) => { takeTally(rows, id); soft(); })
        .catch((e) => { t[rid] = Math.max(0, (t[rid] || 0) - 1); if (before != null) { t[before] = (t[before] || 0) + 1; S.my[id] = before; } else delete S.my[id]; saveMy(); const isFull = e && e.message === 'full', isLock = e && e.message === 'locked'; if (isLock) S.lock[g.week] = Math.min(S.lock[g.week] || Infinity, Date.now()); S.voteMsg = isFull ? `That game already has its ${VOTE_CAP} votes.` : isLock ? 'Picks for this week are locked.' : 'That vote did not save. Check your connection and tap again.'; soft(); if (isFull) rpc('vote_tally', { p_season: +c.season }).then((rows) => { takeTally(rows); soft(); }).catch(() => {}); });
    }
    // what a result does next, in words
    const NEXT = {
      C1: ['plays a semifinal in Week ' + PS.weeks[1] + ' (against seed 1 if the lower seed left, otherwise seed 2)', 'plays for fifth place in Week ' + PS.weeks[1]], C2: null,
      C3: ['plays for the title in Week ' + PS.weeks[2], 'plays for third place in Week ' + PS.weeks[2]], C4: null,
      C5: ['finishes fifth', 'finishes sixth'], C6: ['is the ' + c.season + ' champion', 'is the runner-up'], C7: ['finishes third', 'finishes fourth'],
      T1: ['is safe: out of the Toilet Bowl', 'falls to a Toilet Bowl semifinal in Week ' + PS.weeks[1]], T2: null,
      T3: ['is safe: out of the Toilet Bowl', 'falls to the last game in Week ' + PS.weeks[2]], T4: null,
      T5: ['escapes last place', 'finishes last in ' + c.season],
    }; NEXT.C2 = NEXT.C1; NEXT.C4 = NEXT.C3; NEXT.T2 = NEXT.T1; NEXT.T4 = NEXT.T3;

    function side(g, k, MD) {
      const rid = g[k], hyp = k === 'a' ? g.hypA : g.hypB, st = stateOf(g);
      if (rid == null) return `<span class="bk-s tbd"><i class="bk-q" aria-hidden="true">?</i><em>${esc(k === 'a' ? (g.need_a || g.need || 'To be decided') : (g.need || 'To be decided')).replace(/first-round/g, 'Wild Card').replace(/first round/g, 'Wild Card round')}</em></span>`;
      const won = g.won === rid, lost = g.lost === rid, sc = k === 'a' ? g.pa : g.pb, pj = st === 'now' ? proj(g, rid) : null;
      const val = st === 'final' || st === 'live' ? n2(sc || 0) : pj != null ? `<i class="pj">${pj.toFixed(1)}</i>` : '';
      const mark = g.won == null ? '' : toilet(g) ? (lost ? '<u class="dn" title="Falls a level"><span class="sr">falls</span>▼</u>' : '<u class="sf" title="Safe"><span class="sr">safe</span>✓</u>') : (won ? '<u class="up" title="Won"><span class="sr">won</span>▲</u>' : '');
      const pickable = S.mode === 'picks' && g.status !== 'final' && g.a != null && g.b != null, mine = S.mode === 'real' ? S.my[g.id] : null, votable = canVote(g);
      const tag = pickable || votable ? 'button' : 'span', attr = pickable ? ` type="button" data-pick="${g.id}:${rid}" aria-pressed="${g.hyp && won}" aria-label="Pick ${M(rid)} to win ${esc(label(g))}"` : votable ? ` type="button" data-vote="${g.id}:${rid}" aria-pressed="${mine === rid}" aria-label="Vote for ${M(rid)}, ${esc(label(g))}"` : '';
      return `<${tag} class="bk-s${won ? ' won' : ''}${lost ? ' lost' : ''}${hyp ? ' hyp' : ''}${rid === S.me ? ' me' : ''}${S.focus === rid ? ' fo' : ''}${votable ? ' vt' : ''}${mine === rid ? ' mine' : ''}"${attr} data-rid="${rid}"><span class="bk-c">${emblem(th(rid))}<b>${g['seed_' + k] ?? PS.status[rid].seed}</b>${mark}</span><strong>${M(rid)}</strong><span class="bk-v">${val}</span></${tag}>`;
    }
    // Voting happens on the bracket itself. A game this week with both sides known is a group: the two sides are the vote buttons while voting
    // is open, then a line says where the vote stands (or how it came out), with a film button and a details button underneath.
    const canVote = (g) => { if (S.mode !== 'real' || g.a == null || g.b == null || g.hypA || g.hypB || !open(g)) return false; return !(votes(g.id).n >= VOTE_CAP && S.my[g.id] == null); };
    function voteLine(g) {
      const v = votes(g.id), mine = S.my[g.id], st = stateOf(g), full = v.n >= VOTE_CAP && mine == null, lead = v.n ? (v.na === v.nb ? null : v.na > v.nb ? g.a : g.b) : null;
      const split = !v.n ? 'No votes' : lead != null ? `${Math.max(v.na, v.nb)} of ${v.n} for ${M(lead)}` : `Tied, ${v.na} each`;
      if (st === 'final') { const you = mine != null ? `<b class="${mine === g.won ? 'ok' : 'no'}">You had ${M(mine)}: ${mine === g.won ? 'right' : 'wrong'}</b>` : ''; return { show: v.n > 0, txt: `${v.n ? `League vote: ${lead != null ? `${Math.max(v.na, v.nb)} of ${v.n} had ${M(lead)}, ${lead === g.won ? 'right' : 'wrong'}` : `tied, ${v.na} each`}` : 'No votes were cast'}${you}` }; }
      if (!open(g)) return { show: v.n > 0, txt: `Picks locked · ${split}` };
      if (full) return { show: true, txt: `Voting is full · ${split}` };
      if (mine == null) return { show: false, txt: v.n ? `<b class="cta">Tap a team to vote</b>${v.n} ${v.n === 1 ? 'vote' : 'votes'} in` : '<b class="cta">Tap a team to vote</b>' };
      return { show: true, txt: split };
    }
    function tile(g, MD, cls = '') {
      const st = stateOf(g), lab = st === 'final' ? (g.hyp ? 'Your pick' : 'Final') : st === 'live' ? '<i class="lv">Live</i>' : st === 'now' ? (pvGame(g) && g.a != null ? 'Projected' : 'This week') : 'Week ' + g.week;
      const hasMe = S.me != null && (g.a === S.me || g.b === S.me), dim = S.focus != null && g.a !== S.focus && g.b !== S.focus;
      const both = g.a != null && g.b != null && !g.hypA && !g.hypB, film = hypeOf(g), head = `<span class="bk-gh"><span>${esc(short(g))}</span><span>${g.hyp ? 'Your pick' : lab}</span></span>${side(g, 'a', MD)}${side(g, 'b', MD)}`;
      const base = `bk-g ${cls} st-${st}${hasMe ? ' me' : ''}${dim ? ' dim' : ''}`;
      if (S.mode === 'picks' && g.status !== 'final' && g.a != null && g.b != null) return `<div class="${base}${g.hyp ? ' picked' : ''}" id="bk-${g.id}" role="group" aria-label="${esc(label(g))}: pick a winner">${head}<button type="button" class="bk-more" data-g="${g.id}">Details</button></div>`;
      if (S.mode === 'real' && both && (g.week === wkN || g.status === 'final')) { const vl = voteLine(g), v = votes(g.id);
        return `<div class="${base} vg${canVote(g) ? ' open' : ''}${S.my[g.id] != null ? ' voted' : ''}" id="bk-${g.id}" data-vg="${g.id}" role="group" aria-label="${esc(label(g))}: ${M(g.a)} against ${M(g.b)}">${head}
          ${vl.show ? `<span class="bk-vb" aria-hidden="true"><i style="width:${(v.pa * 100).toFixed(1)}%"></i></span>` : ''}<span class="bk-vl" role="status">${vl.txt}</span>
          <span class="bk-ac">${film ? `<button type="button" class="bk-film" data-g="${g.id}" data-film="1" aria-label="Play the hype film: ${M(g.a)} against ${M(g.b)}"><i aria-hidden="true">▶</i> Film</button>` : ''}<button type="button" class="bk-more" data-g="${g.id}">Details</button></span></div>`; }
      return `<button type="button" class="${base}${g.hypA || g.hypB ? ' soft' : ''}" id="bk-${g.id}" data-g="${g.id}" aria-label="${esc(label(g))}${g.a != null && g.b != null ? `: ${M(g.a)} against ${M(g.b)}` : ''}. Open details">${head}</button>`;
    }
    // ---- the week's games, the share card for them, and the dock that walks the reader through the vote ----
    const weekGames = (w) => PS.games.filter((g) => g.week === w && g.a != null && g.b != null).sort((x, y) => (x.bracket === 'toilet') - (y.bracket === 'toilet') || x.id.localeCompare(y.id));
    const cardsOk = (w, gs) => { const h = S.cards[w]; return !!h && (h.games || []).join() === gs.map((g) => g.id).join(); };
    const shareUrl = (w) => new URL(`${_base()}share/${c.season}-w${w}/${weekGames(w).map((g) => (S.my[g.id] === g.a ? 'a' : S.my[g.id] === g.b ? 'b' : '0')).join('-')}.html`, location.href).href;
    const myRecord = (gs) => { let w = 0, l = 0; for (const g of gs) if (g.status === 'final' && S.my[g.id] != null) { if (S.my[g.id] === g.won) w++; else l++; } return [w, l]; };
    const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    function dockHTML(G) {
      if (S.mode !== 'real') return ''; const gs = weekGames(wkN); if (!gs.length) return '';
      if (!S.who && gs.some((g) => canVote(G[g.id]))) return '';   // the name step at the top comes first; no dock until then (it would sit on top of the names)
      const np = gs.filter((g) => S.my[g.id] != null).length, fin = gs.every((g) => g.status === 'final'), todo = gs.filter((g) => S.my[g.id] == null && canVote(G[g.id])), can = cardsOk(wkN, gs);
      if (fin) { if (!np || !can) return ''; const [w, l] = myRecord(gs); return `<div class="bk-dock rdy"><span><b>You went ${w}–${l}</b>Week ${wkN} is final</span><button type="button" class="bv-share" id="bv-share" data-share="${wkN}">Share my results${SHARE_ICON}</button></div>`; }
      if (todo.length) return `<div class="bk-dock"><span><b>${np} of ${gs.length} picked</b>${lockTxt(wkN) ? 'Picks lock ' + lockTxt(wkN) : np ? 'Keep going' : 'Tap a team in each game'}</span><button type="button" class="bk-next" data-next="${todo[0].id}">${np ? 'Next game' : 'First game'} <i aria-hidden="true">↓</i></button></div>`;
      if (!np || !can) return '';
      return `<div class="bk-dock rdy"><span><b>${np === gs.length ? 'All picks in' : np + ' of ' + gs.length + ' picked'}</b>${gs.some((g) => open(G[g.id])) && lockTxt(wkN) ? 'Change them until ' + lockTxt(wkN) : 'Picks are locked'}</span><button type="button" class="bv-share" id="bv-share" data-share="${wkN}">Share my picks${SHARE_ICON}</button></div>`;
    }
    // ---- the pick'em: who has called the playoffs best. Only readers who joined (and so put a franchise on their votes) are listed. ----
    function pickemHTML() {
      const rows = {}; for (const r of S.pk) { const g = RG[r.game_id]; if (!g || g.a == null || g.b == null || !T(r.who) || pair(g) !== r.a + '-' + r.b) continue; const o = (rows[r.who] = rows[r.who] || { w: 0, l: 0, p: 0, pts: 0, wk: {}, perf: 0, pk: {} }); o.pk[g.id] = r.pick; if (g.status === 'final') { if (r.pick === g.won) { o.w++; o.pts += PTS[g.round - 1] || PTS[0]; o.wk[g.week] = (o.wk[g.week] || 0) + 1; } else o.l++; } else o.p++; }
      // a perfect week: every game of the week is final and this franchise called all of them
      for (const w of PS.weeks) { const gs = weekGames(w); if (!gs.length || !gs.every((g) => g.status === 'final')) continue; for (const o of Object.values(rows)) if ((o.wk[w] || 0) === gs.length) { o.pts += PERFECT; o.perf++; } }
      const list = Object.entries(rows).map(([k, o]) => ({ rid: +k, ...o })).sort((x, y) => y.pts - x.pts || y.w - x.w || x.l - y.l || T(x.rid).manager.localeCompare(T(y.rid).manager));
      let rk = 0; list.forEach((x, i) => { if (!i || x.pts !== list[i - 1].pts || x.w !== list[i - 1].w || x.l !== list[i - 1].l) rk = i + 1; x.rk = rk; });
      // Once a week is locked nobody can change a pick, so everyone's picks for it are shown: one small line per manager, the games in the
      // same order as the key above the list. A right pick turns green, a wrong one is struck through. (The newest locked week is shown.)
      const shown = [...PS.weeks].reverse().find((w) => { const gs = weekGames(w); return gs.length && (gs.every((g) => g.status === 'final') || gs.some((g) => locked(g))); }), sg = shown != null ? weekGames(shown) : [];
      const picksOf = (x) => sg.map((g) => { const p = x.pk[g.id]; return p == null ? '<s class="none">no pick</s>' : `<s class="${g.status === 'final' ? (p === g.won ? 'ok' : 'no') : ''}">${M(p)}</s>`; }).join('');
      const prev = [...PS.weeks].reverse().find((w) => w < wkN || done), pg = prev != null && prev !== wkN ? weekGames(prev) : [], pr = pg.length && pg.every((g) => g.status === 'final') && pg.some((g) => S.my[g.id] != null) && cardsOk(prev, pg) ? myRecord(pg) : null;
      return `<section class="bk-pe" aria-labelledby="bk-h3"><header><span class="bk-ey">Three weeks · every playoff and Toilet Bowl game</span><h2 id="bk-h3">The Pick’em</h2><p>A right pick scores <b>${PTS[0]}</b> in Week ${PS.weeks[0]}, <b>${PTS[1]}</b> in Week ${PS.weeks[1]} and <b>${PTS[2]}</b> in Week ${PS.weeks[2]}, plus <b>${PERFECT}</b> for a perfect week.${lockTxt(wkN) && PS.games.some((g) => g.week === wkN && g.status !== 'final' && !locked(g)) ? ` This week’s picks lock ${lockTxt(wkN)}.` : ''}</p></header>
        ${S.who ? `<p class="pe-me">You are on the board as <b>${M(S.who)}</b>.</p>` : `<p class="pe-me"><a href="#bk-id">Tap your name at the top of this page</a> to play.</p>`}
        ${done && list.length && list[0].w + list[0].l ? (() => { const top = list.filter((x) => x.rk === 1).map((x) => M(x.rid)); return `<p class="pe-win"><small>Pick’em ${top.length > 1 ? 'winners' : 'winner'}, ${c.season}</small><b>${top.length > 2 ? top.slice(0, -1).join(', ') + ' and ' + top[top.length - 1] : top.join(' and ')}</b><span>${list[0].pts} points</span></p>`; })() : ''}
        ${list.length && sg.length ? `<p class="pe-key"><b>Week ${shown} picks</b> ${sg.map((g) => `${M(g.a)} v ${M(g.b)}`).join(' · ')}</p>` : ''}
        ${list.length ? `<ol class="pe-l">${list.map((x) => `<li class="${x.rid === S.who ? 'me' : ''}"><i>${x.w + x.l ? x.rk : '–'}</i>${emblem(th(x.rid))}<strong>${M(x.rid)}</strong><b>${x.pts}<u>pts</u></b><small>${[x.w + x.l ? `${x.w}–${x.l}` : '', x.perf ? `${x.perf} perfect ${x.perf === 1 ? 'week' : 'weeks'}` : '', x.p && !sg.some((g) => g.status !== 'final' && x.pk[g.id] != null) ? `${x.p} ${x.p === 1 ? 'pick' : 'picks'} in` : ''].filter(Boolean).join(' · ')}${sg.length ? `<span class="pe-pk">${picksOf(x)}</span>` : ''}</small></li>`).join('')}</ol>` : `<p class="pe-n">${S.who ? 'Vote on a game above and you are on the board.' : 'Nobody has joined yet. Be the first.'}</p>`}
        ${pr ? `<div class="pe-r"><span><b>You went ${pr[0]}–${pr[1]}</b> in Week ${prev}</span><button type="button" class="pe-b" data-share="${prev}">Share my results</button></div>` : ''}
        </section>`;
    }
    function chip(rid, CHN, kind) {
      const s = PS.status[rid], p = kind === 'sum' ? CHN.title[rid] : CHN.last[rid];
      const out = kind === 'sum' ? !['alive', 'bye', 'champion'].includes(s.state) && s.state !== 'runner_up' : s.state === 'safe';
      const wait = (kind === 'sum' && PS.byes.includes(rid)) || (kind === 'pit' && PS.toilet_byes.includes(rid));
      return `<button type="button" class="bk-ch${rid === S.me ? ' me' : ''}${S.focus === rid ? ' fo' : ''}${out ? ' out' : ''}" data-focus="${rid}" id="bk-s${s.seed}" aria-pressed="${S.focus === rid}" aria-label="${M(rid)}, seed ${s.seed}. Show this franchise's path">${emblem(th(rid))}<b>${s.seed}</b><strong>${M(rid)}</strong><small>${done ? (kind === 'sum' ? (PS.champion === rid ? 'champion' : '') : (PS.toilet_loser === rid ? 'last' : '')) : p != null && p > 0 ? pct(p) : kind === 'sum' ? 'out' : 'safe'}</small>${!done && wait && PS.current_week === PS.weeks[0] ? `<em>${kind === 'sum' ? 'bye' : 'waits'}</em>` : ''}</button>`;
    }

    function draw() {
      const MD = model(), G = MD.G, CHN = chances(PS, L, WK, S.live), sd = (k) => PS.seeds[k - 1];
      const champ = MD.champion, lastp = MD.last, picksN = Object.keys(S.picks).length;
      const fo = S.focus, fs = fo != null ? PS.status[fo] : null;
      root.innerHTML = `
      ${idHTML(G)}
      ${fo != null ? `<div class="bk-path" role="status"><span class="bk-c big">${emblem(th(fo))}<b>${fs.seed}</b></span><div><strong>${M(fo)}</strong><span>${esc(T(fo).team_name)} · ${esc(T(fo).record)} · ${esc(fs.line || '').replace(/First round/g,'Wild Card').replace(/first round/g,'Wild Card round')}</span><span class="pth">${Object.values(G).filter((g) => g.a === fo || g.b === fo).sort((x, y) => x.week - y.week).map((g) => `<a href="#bk-${g.id}">${esc(label(g).replace('Toilet Bowl ', 'TB ').replace('Playoff ', ''))}${g.won != null ? (g.won === fo ? ' · won' : ' · lost') : ''}</a>`).join('<i>›</i>')}</span></div><span class="bk-pa"><a class="btn" href="franchise.html?f=${T(fo).slug}">Franchise page</a><button type="button" class="bk-x" data-focus="${fo}" aria-label="Stop following this path">Clear</button></span></div>` : ''}

      ${S.voteMsg ? `<p class="bv-msg" role="alert">${esc(S.voteMsg)}</p>` : ''}
      <section class="bk-sum" aria-labelledby="bk-h1">
        <div class="bk-sky" aria-hidden="true"><i class="ray"></i><i class="cl c1"></i><i class="cl c2"></i><i class="cl c3"></i><i class="cl c4"></i></div>
        <header class="bk-rh"><span class="bk-ey">The championship bracket · seeds 1 to 6</span><h2 id="bk-h1">The Summit</h2><p>Win and climb. Seeds 1 and 2 sit out the Wild Card round, and the field is re-seeded every round.</p></header>
        <div class="bk-tw" data-realm="sum"><svg class="bk-ln" aria-hidden="true"></svg>
          <div class="bk-crown${champ != null ? ' set' : ''}${MD.championHyp ? ' hyp' : ''}" id="bk-crown"><svg viewBox="0 0 120 60" aria-hidden="true"><path d="M10 50 L20 14 L42 34 L60 6 L78 34 L100 14 L110 50 Z" /><rect x="10" y="50" width="100" height="7" rx="2"/></svg><span>${champ != null ? (MD.championHyp ? 'Your champion' : c.season + ' champion') : 'The title · Week ' + PS.weeks[2]}</span><strong>${champ != null ? M(champ) : 'Unclaimed'}</strong></div>
          <div class="bk-row one">${tile(G.C6, MD, 'fin')}</div>
          <div class="bk-rl"><span>Semifinals · Week ${PS.weeks[1]}</span></div>
          <div class="bk-row">${tile(G.C3, MD)}${tile(G.C4, MD)}</div>
          <div class="bk-rl"><span>Wild Card · Week ${PS.weeks[0]}</span></div>
          <div class="bk-row">${tile(G.C1, MD)}${tile(G.C2, MD)}</div>
          <div class="bk-strip" aria-label="The six playoff seeds${done ? '' : ', with each one\'s simulated chance to win the title'}">${[1, 3, 6, 4, 5, 2].map((k) => chip(sd(k), CHN, 'sum')).join('')}</div>
          ${done ? '' : '<p class="bk-cap">Under each crest: simulated chance to win the title from here.</p>'}
        </div>
        <div class="bk-ledge"><h3>The ledge<small>placement games</small></h3><div class="bk-row">${tile(G.C7, MD, 'sm')}${tile(G.C5, MD, 'sm')}</div></div>
      </section>

      <div class="bk-cut" role="separator"><svg viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0 H400 V8 L372 20 L350 9 L322 24 L296 10 L270 19 L244 8 L214 26 L190 11 L160 22 L136 9 L104 21 L80 10 L52 23 L28 9 L0 18 Z"/></svg><span><b>The cut line</b> Seeds 1 to 6 climb. Seeds 7 to 12 fall.</span></div>

      <section class="bk-pit" aria-labelledby="bk-h2">
        <div class="bk-fire" aria-hidden="true"><i class="glow"></i><i class="fume f1"></i><i class="fume f2"></i>${Array.from({ length: 14 }, (_, i) => `<i class="em" style="--x:${(i * 37 + 11) % 100}%;--d:${(i * 1.7) % 9}s;--t:${7 + (i * 3) % 6}s"></i>`).join('')}</div>
        <header class="bk-rh"><span class="bk-ey">The Toilet Bowl · seeds 7 to 12</span><h2 id="bk-h2">The Trenches</h2><p>Win and you are out of it. Lose and you sink a level. Whoever loses the last game finishes last.</p></header>
        <div class="bk-tw" data-realm="pit"><svg class="bk-ln" aria-hidden="true"></svg>
          ${done ? '' : '<p class="bk-cap" style="margin:0 0 8px">Under each crest: simulated chance to finish last from here.</p>'}
          <div class="bk-strip" aria-label="The six franchises outside the playoffs${done ? '' : ', with each one\'s simulated chance to finish last'}">${[12, 8, 9, 7, 10, 11].map((k) => chip(sd(k), CHN, 'pit')).join('')}</div>
          <div class="bk-rl"><span>Rd. 1 · Week ${PS.weeks[0]}</span></div>
          <div class="bk-row">${tile(G.T1, MD)}${tile(G.T2, MD)}</div>
          <div class="bk-rl"><span>Rd. 2 · Week ${PS.weeks[1]}</span></div>
          <div class="bk-row">${tile(G.T3, MD)}${tile(G.T4, MD)}</div>
          <div class="bk-rl"><span>Toilet Bowl Final · Week ${PS.weeks[2]}</span></div>
          <div class="bk-row one">${tile(G.T5, MD, 'fin')}</div>
          <div class="bk-drain${lastp != null ? ' set' : ''}${MD.lastHyp ? ' hyp' : ''}" id="bk-drain"><span>${lastp != null ? (MD.lastHyp ? 'Your last place' : 'Last place, ' + c.season) : 'Last place'}</span><strong>${lastp != null ? M(lastp) : 'Still open'}</strong></div>
        </div>
      </section>
      ${dockHTML(G)}
      ${S.mode === 'real' ? pickemHTML() : ''}
      <p class="bk-note">${S.liveAt ? `Scores from Sleeper at ${new Date(S.liveAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. ` : ''}Pairings follow the Commissioner's Playbook. Chances are simulated: this week's games use the lineup forecast, later games use each team's scoring this season. ${(PS.notes || []).map(esc).join(' ')}</p>`;
      wire(MD, CHN); lines(MD);
      // an open sheet is left alone (a film may be playing in it); only its vote block is refreshed
      if (S.sel && MD.G[S.sel]) { const vb = sheetEl.querySelector('.bv-g.sheet'), h = S.mode === 'real' ? voteHTML(MD.G[S.sel], 'sheet') : ''; if (vb && h) { vb.outerHTML = h; wireVotes(sheetEl); } }
    }

    // connector lines: drawn from the real positions of the tiles, so they stay right at any width
    function lines(MD) {
      const G = MD.G, sd = (k) => PS.seeds[k - 1];
      for (const tw of root.querySelectorAll('.bk-tw')) {
        const svg = tw.querySelector('.bk-ln'), R = tw.getBoundingClientRect(), up = tw.dataset.realm === 'sum';
        const box = (id) => { const e = root.querySelector('#' + id); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left - R.left + r.width / 2, t: r.top - R.top, b: r.bottom - R.top, l: r.left - R.left, r: r.right - R.left }; };
        const E = [];
        const add = (from, to, cls, rids, fx, tx) => { const a = box(from), b = box(to); if (!a || !b) return; const y1 = up ? a.t : a.b, y2 = up ? b.b : b.t, x1 = fx != null ? a.l + (a.r - a.l) * fx : a.x, x2 = tx != null ? b.l + (b.r - b.l) * tx : b.x, m = (y1 + y2) / 2; E.push(`<path class="${cls}${S.focus != null && rids.includes(S.focus) ? ' on' : ''}" d="M${x1.toFixed(1)} ${y1.toFixed(1)} C${x1.toFixed(1)} ${m.toFixed(1)} ${x2.toFixed(1)} ${m.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`); };
        const inG = (id) => [G[id].a, G[id].b].filter((x) => x != null);
        if (up) {
          add('bk-s3', 'bk-C1', 'k', [sd(3)], null, 0.3); add('bk-s6', 'bk-C1', 'k', [sd(6)], null, 0.7); add('bk-s4', 'bk-C2', 'k', [sd(4)], null, 0.3); add('bk-s5', 'bk-C2', 'k', [sd(5)], null, 0.7);
          for (const s of ['C1', 'C2']) { const w = G[s].won; if (w != null && (G.C3.a === w || G.C3.b === w || G.C4.a === w || G.C4.b === w)) add('bk-' + s, G.C3.a === w || G.C3.b === w ? 'bk-C3' : 'bk-C4', 'k' + (G[s].hyp ? ' h' : ''), [w]); else { add('bk-' + s, 'bk-C3', 'k maybe', []); add('bk-' + s, 'bk-C4', 'k maybe', []); } }
          add('bk-C3', 'bk-C6', 'k' + (G.C3.hyp ? ' h' : ''), G.C3.won != null ? [G.C3.won] : inG('C3'), null, 0.3); add('bk-C4', 'bk-C6', 'k' + (G.C4.hyp ? ' h' : ''), G.C4.won != null ? [G.C4.won] : inG('C4'), null, 0.7);
          add('bk-C6', 'bk-crown', 'k' + (G.C6.hyp ? ' h' : ''), G.C6.won != null ? [G.C6.won] : inG('C6'));
        } else {
          add('bk-s8', 'bk-T1', 'k', [sd(8)], null, 0.3); add('bk-s9', 'bk-T1', 'k', [sd(9)], null, 0.7); add('bk-s7', 'bk-T2', 'k', [sd(7)], null, 0.3); add('bk-s10', 'bk-T2', 'k', [sd(10)], null, 0.7);
          add('bk-T1', 'bk-T3', 'k' + (G.T1.hyp ? ' h' : ''), G.T1.lost != null ? [G.T1.lost] : inG('T1')); add('bk-T2', 'bk-T4', 'k' + (G.T2.hyp ? ' h' : ''), G.T2.lost != null ? [G.T2.lost] : inG('T2'));
          add('bk-T3', 'bk-T5', 'k' + (G.T3.hyp ? ' h' : ''), G.T3.lost != null ? [G.T3.lost] : inG('T3'), null, 0.3); add('bk-T4', 'bk-T5', 'k' + (G.T4.hyp ? ' h' : ''), G.T4.lost != null ? [G.T4.lost] : inG('T4'), null, 0.7);
          add('bk-T5', 'bk-drain', 'k' + (G.T5.hyp ? ' h' : ''), G.T5.lost != null ? [G.T5.lost] : inG('T5'));
        }
        svg.setAttribute('viewBox', `0 0 ${R.width.toFixed(0)} ${R.height.toFixed(0)}`); svg.style.width = R.width + 'px'; svg.style.height = R.height + 'px'; svg.innerHTML = E.join('');
      }
    }

    // the game sheet: details on demand
    function sheet(MD, CHN, id, keep, play) {
      const g = MD.G[id], el = sheetEl; if (!g) return;
      const st = stateOf(g), both = g.a != null && g.b != null, m = both ? pvGame(g) : null, pa = both ? CHN.pA(g) : null, nx = NEXT[id];
      const row = (k) => { const rid = g[k]; if (rid == null) return `<div class="bs-t tbd"><span class="bk-q">?</span><div><strong>To be decided</strong><span>${esc(g.need || '')}</span></div></div>`; const f = T(rid), sc = k === 'a' ? g.pa : g.pb, pj = proj(g, rid);
        const head = `<span class="bk-c big">${emblem(th(rid))}<b>${PS.status[rid].seed}</b></span><div><strong>${M(rid)}</strong><span>${esc(f.team_name)} · ${esc(f.record)}</span></div><em>${st === 'final' || st === 'live' ? n2(sc || 0) : pj != null ? pj.toFixed(1) : ''}</em>`, cls = `bs-t${g.won === rid ? ' won' : ''}${g.lost === rid ? ' lost' : ''}`;
        // the starting lineup folds open under the name: who starts, his NFL game and when it kicks off, and his projection (or points once he has played)
        const lu = m ? (m.a === rid ? m.lineup_a : m.lineup_b) : null; if (!lu || !lu.length) return `<div class="${cls}">${head}</div>`;
        const ko = (p) => { const gm = S.nfl && ((S.nfl.weeks[g.week] || {}).games || []).find((x) => x.home === p.nfl_team || x.away === p.nfl_team); return gm && gm.kickoff ? new Date(gm.kickoff).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : p.day ? p.day[0] + p.day.slice(1).toLowerCase() : ''; };
        const line = (p) => p.empty ? `<li class="mt"><i>${esc(p.slot)}</i><span><b>Empty</b></span><em>0.0</em></li>` : `<li><i>${esc(p.slot)}</i><span><b>${esc(p.name)}</b><small>${esc(p.nfl_team || 'FA')}${p.opp ? ' ' + esc(p.opp) : ' · no game'}${p.opp && ko(p) ? ' · ' + ko(p) : ''}${p.status ? ' · <s>' + esc(p.status) + '</s>' : ''}</small></span><em>${p.game_state && p.game_state !== 'upcoming' ? Number(p.live || 0).toFixed(2) : p.projected != null ? Number(p.projected).toFixed(1) : ''}</em></li>`;
        return `<details class="bs-lu${S.lu && S.lu[rid] ? ' ' : ''}" data-lu="${rid}"${S.lu && S.lu[rid] ? ' open' : ''}><summary class="${cls}">${head}<u>Lineup</u></summary><ol>${lu.map(line).join('')}</ol><p class="bs-lf"><span>${st === 'final' ? 'Points scored' : 'Projected points; kickoff in your time zone'}</span><a href="franchise.html?f=${f.slug}">${M(rid)}’s franchise page</a></p></details>`; };
      const ser = m && m.series && m.series.games ? `${M(m.a)} ${m.series.a}–${m.series.b} ${M(m.b)} all time` : '';
      el.innerHTML = `<div class="bs-b" data-close></div><div class="bs-p ${toilet(g) ? 'pit' : 'sum'}" role="dialog" aria-modal="true" aria-labelledby="bs-h" tabindex="-1">
        <button type="button" class="bs-x" data-close aria-label="Close">×</button>
        <div class="bk-ey">${esc(g.bracket === 'toilet' ? 'The Trenches' : g.bracket === 'placement' ? 'The ledge' : 'The Summit')} · Week ${g.week} · ${st === 'final' ? (g.hyp ? 'your pick' : 'final') : st === 'live' ? 'live' : st === 'now' ? 'this week' : 'not yet played'}</div>
        <h3 id="bs-h">${esc(label(g))}</h3>
        ${hypeOf(g) ? `<div class="bs-vid"><video controls playsinline preload="none" poster="${_base()}hype/${hypeOf(g).poster}" aria-label="Hype film: ${M(g.a)} against ${M(g.b)}"><source src="${_base()}hype/${hypeOf(g).file}" type="video/mp4"></video></div>` : ''}
        ${S.mode === 'real' ? voteHTML(g, 'sheet') : ''}
        ${row('a')}${row('b')}
        ${both && g.won == null ? `<div class="bs-wp"><div class="bs-bar" aria-hidden="true"><i style="width:${(pa * 100).toFixed(1)}%"></i></div><div class="bs-wl"><span><b>${pct(pa)}</b> ${M(g.a)}</span><span>${st === 'now' || st === 'live' ? (m ? 'lineup forecast' : 'season strength') : 'season strength'}</span><span>${M(g.b)} <b>${pct(1 - pa)}</b></span></div></div>` : ''}
        ${nx ? `<div class="bs-st"><h4>What it decides</h4><p><b>${toilet(g) ? 'Winner' : 'Winner'}</b> ${esc(nx[0])}.</p><p><b>Loser</b> ${esc(nx[1])}.</p></div>` : ''}
        ${m && m.headline ? `<p class="bs-hl">${esc(m.headline.join(' '))}</p>` : ''}
        ${ser ? `<p class="bs-ser">${ser}.</p>` : ''}
        ${g.sleeper_pairs_differently ? '<p class="bs-ser">Sleeper pairs this round differently because it does not re-seed. This is the Playbook game.</p>' : ''}
        <div class="bs-a">${m && both ? `<a class="btn" href="week.html#m${((WK && WK.preview && WK.preview.games) || []).indexOf(m)}">Detailed Lineups &amp; Scores</a>` : ''}${both ? `<a class="btn" href="rivalry.html?a=${T(g.a).slug}&b=${T(g.b).slug}">Rivalry file</a>` : ''}${both ? `<a class="btn" href="nfl.html?w=${g.week}">NFL slate</a>` : ''}</div></div>`;
      el.hidden = false; document.documentElement.classList.add('bk-open'); const p = el.querySelector('.bs-p'); if (!keep) p.focus();
      el.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeSheet)); wireVotes(el); S.lu = S.lu || {}; el.querySelectorAll('details[data-lu]').forEach((d) => (d.ontoggle = () => { S.lu[d.dataset.lu] = d.open; }));
      if (play) { const v = el.querySelector('video'); if (v) { v.preload = 'auto'; const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); } }   // the film button plays it straight away (inside the tap, so phones allow sound)
      p.onkeydown = (e) => { if (e.key === 'Escape') closeSheet(); if (e.key === 'Tab') { const f = [...p.querySelectorAll('a,button')]; if (!f.length) return; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } } };
    }
    function closeSheet() { const el = sheetEl, id = S.sel; S.sel = null; el.hidden = true; el.innerHTML = ''; document.documentElement.classList.remove('bk-open'); const b = id && ((S.from === 'film' && root.querySelector(`.bk-film[data-g="${id}"]`)) || root.querySelector(`#bk-${id} .bk-more`) || root.querySelector('#bk-' + id) || root.querySelector(`[data-g="${id}"]`)); if (b) b.focus(); }

    const sheetEl = document.createElement('div'); sheetEl.className = 'bk-sheet'; sheetEl.id = 'bk-sheet'; sheetEl.hidden = true; document.body.appendChild(sheetEl);
    const wireVotes = (scope) => scope.querySelectorAll('[data-vote]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const [id, r] = b.dataset.vote.split(':'); castVote(id, +r); }));
    function wire(MD, CHN) {
      root.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => { S.sel = b.dataset.g; S.from = b.dataset.film ? 'film' : 'tile'; sheet(MD, CHN, S.sel, false, !!b.dataset.film); }));
      root.querySelectorAll('[data-focus]').forEach((b) => (b.onclick = () => { const r = +b.dataset.focus, top0 = b.classList.contains('bk-ch') ? b.getBoundingClientRect().top : null; S.focus = S.focus === r ? null : r; const y = scrollY; draw(); scrollTo(0, y); const n = root.querySelector(`.bk-ch[data-focus="${r}"]`); if (n) { if (top0 != null) scrollBy(0, n.getBoundingClientRect().top - top0); n.focus({ preventScroll: true }); } }));   // the path card opens above the bracket, so the tapped crest is held where it was
      root.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { if (b.disabled) return; S.mode = b.dataset.mode; save(); draw(); root.querySelector(`[data-mode="${S.mode}"]`).focus({ preventScroll: true }); }));
      root.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => { const [id, r] = b.dataset.pick.split(':'), rid = +r; if (S.picks[id] === rid) delete S.picks[id]; else S.picks[id] = rid;
        // a changed pick can make later picks impossible; drop the ones that no longer name a side in their game
        for (let i = 0; i < 4; i++) { const Mx = resolve(PS, S.picks, S.live); for (const k of Object.keys(S.picks)) { const gg = Mx.G[k]; if (!gg || gg.status === 'final' || (S.picks[k] !== gg.a && S.picks[k] !== gg.b)) delete S.picks[k]; } }
        save(); const y = scrollY; draw(); scrollTo(0, y); const n = root.querySelector(`[data-pick="${id}:${rid}"]`); if (n) n.focus({ preventScroll: true }); }));
      wireVotes(root);
      root.querySelectorAll('[data-share]').forEach((b) => (b.onclick = async () => { const d = { url: shareUrl(+b.dataset.share) }, said = () => { const t = b.firstChild; if (t && t.nodeType === 3) { const was = t.textContent; t.textContent = 'Link copied'; setTimeout(() => { t.textContent = was; }, 2200); } };   // the link alone: any text here arrives as a separate message bubble next to the card
        try { if (navigator.share) await navigator.share(d); else { await navigator.clipboard.writeText(d.url); said(); } } catch (e) { if (e && e.name !== 'AbortError') { try { await navigator.clipboard.writeText(d.url); said(); } catch (e2) { prompt('Copy this link', d.url); } } } }));
      const nx = root.querySelector('[data-next]'); if (nx) nx.onclick = () => { const t = root.querySelector('#bk-' + nx.dataset.next); if (!t) return; t.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); const f = t.querySelector('[data-vote]'); if (f) f.focus({ preventScroll: true }); t.classList.add('hl'); setTimeout(() => t.classList.remove('hl'), 1600); };
      // joining the pick'em puts a franchise on this browser's votes: the open ones are sent again with the name, and later votes carry it
      root.querySelectorAll('[data-who]').forEach((b) => (b.onclick = () => setWho(+b.dataset.who)));
      const ic = root.querySelector('#id-change'); if (ic) ic.onclick = () => { S.pickWho = true; soft(); const f = root.querySelector('#bk-id [data-who]'); if (f) f.focus({ preventScroll: true }); };
      const ik = root.querySelector('#id-keep'); if (ik) ik.onclick = () => { S.pickWho = false; S.nudge = false; soft(); };
      const ig = root.querySelector('[data-goid]'); if (ig) ig.onclick = () => goId(false);
      const rs = root.querySelector('#bk-reset'); if (rs) rs.onclick = () => { S.picks = {}; save(); draw(); };
      const sh = root.querySelector('#bk-share'); if (sh) sh.onclick = async () => { save(); try { if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title: 'My NYC Dynasty League bracket', url: location.href }); else { await navigator.clipboard.writeText(location.href); sh.textContent = 'Link copied'; } } catch (e) { sh.textContent = 'Copy the address bar'; } };
    }

    let rt = null; const relayout = () => { clearTimeout(rt); rt = setTimeout(() => lines(model()), 80); };
    addEventListener('resize', relayout); if (window.ResizeObserver) new ResizeObserver(relayout).observe(root); if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);
    draw();
    rpc('vote_tally', { p_season: +c.season }).then((rows) => { takeTally(rows); soft(); }).catch(() => { S.voteMsg = 'The vote count could not be loaded. You can still vote.'; soft(); });
    // The share cards are drawn at deploy (scripts/build_share_cards.py). The buttons appear only when that week's set is really there.
    fetch(_base() + 'share/cards.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((h) => { if (h && h.weeks && +h.season === +c.season) { S.cards = h.weeks; soft(); } }).catch(() => {});
    // The lock times: the database's own (the ones it enforces) when it answers, else worked out from the NFL schedule.
    const armLock = () => { const ms = (S.lock[wkN] || 0) - Date.now(); clearTimeout(lockT); if (ms > 0 && ms < 2e9) lockT = setTimeout(soft, ms + 500); };
    rpc('lock_times', { p_season: +c.season }).then((rows) => { const by = {}; for (const r of rows || []) { const g = RG[r.game_id], t = Date.parse(r.lock_at); if (g && !isNaN(t)) by[g.week] = Math.min(by[g.week] || Infinity, t); } if (Object.keys(by).length) { S.lockDb = by; Object.assign(S.lock, by); soft(); armLock(); } }).catch(() => {});
    let lockT = null; fetch(_base() + 'data/nfl.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((n) => { if (!n || !n.weeks) return; S.nfl = n;
      for (const w of PS.weeks) { if (S.lockDb && S.lockDb[w]) continue; const ts = ((n.weeks[w] || {}).games || []).map((x) => (x.kickoff ? Date.parse(x.kickoff) - 5 * 60000 : x.date ? Date.parse(x.date + 'T17:00:00Z') : NaN)).filter((t) => !isNaN(t)); if (ts.length) S.lock[w] = Math.min(...ts); }
      soft(); armLock(); }).catch(() => {});
    rpc('pickem', { p_season: +c.season }).then((rows) => { S.pk = rows || []; soft(); }).catch(() => {});
    fetch(_base() + 'hype/hype.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((h) => { if (h && h.films) { S.hype = h.films; soft(); } }).catch(() => {});
    // live scores for this week's games, straight from Sleeper, while a game is undecided
    const poll = async () => { if (done || !PS.games.some((g) => g.week === PS.current_week && g.status !== 'final') || PS.current_week !== c.current_week || document.hidden) return; try { const by = await fetchLiveScores(c); if (!Object.values(by).some((m) => (m.points || 0) > 0)) return; const sig = JSON.stringify(Object.values(by).map((m) => [m.roster_id, m.points])); if (sig === S.sig) return; S.sig = sig; S.live = by; S.liveAt = Date.now(); const y = scrollY, a = document.activeElement && document.activeElement.id; draw(); scrollTo(0, y); if (a) { const n = document.getElementById(a); if (n) n.focus({ preventScroll: true }); } } catch (e) {} };
    poll(); const iv = setInterval(poll, 60000);
    // The vote counts and the pick'em board are read again every minute and whenever the reader comes back to the tab, so a page left open
    // does not show an old board (Dec 17: a page opened before two managers finished voting kept showing them short). Skipped while a vote is being sent.
    const fresh = () => { if (document.hidden || S.busy) return; Promise.all([rpc('vote_tally', { p_season: +c.season }), rpc('pickem', { p_season: +c.season })]).then(([t, k]) => { if (S.busy) return; const was = JSON.stringify([S.tally, S.pk]); takeTally(t); S.pk = k || []; if (JSON.stringify([S.tally, S.pk]) !== was) soft(); }).catch(() => {}); };
    const iv2 = setInterval(fresh, 60000); document.addEventListener('visibilitychange', fresh);
    return { setMe(id) { S.me = id || null; draw(); }, redraw: draw, stop() { clearInterval(iv); clearInterval(iv2); document.removeEventListener('visibilitychange', fresh); clearTimeout(lockT); }, state: S };
  }

  // A short version for the Pulse page: this round's games in both realms, and who leads each race.
  function summary(o) {
    const { c, L, PS, WK, me } = o, T = (id) => c.byRoster[id], M = (id) => esc(T(id).manager), th = (id) => c.themes[T(id).theme];
    const MD = resolve(PS, {}, o.live || null), CHN = chances(PS, L, WK, o.live || null), done = PS.phase === 'complete', w = Math.min(PS.current_week, PS.weeks[2]);
    const now = (ids) => ids.map((k) => MD.G[k]).filter((g) => g.week === w);
    const pj = (g, rid) => { const m = WK && WK.preview && WK.preview.week === g.week ? (WK.preview.games || []).find((x) => (x.a === g.a && x.b === g.b) || (x.a === g.b && x.b === g.a)) : null, p = m && ((m.live_forecast && m.live_forecast.projected) || m.projected); return p ? (m.a === rid ? p[0] : p[1]) : null; };
    const mini = (g) => `<a class="bm-g${me != null && (g.a === me || g.b === me) ? ' me' : ''}" href="playoffs.html#bk-${g.id}"><span class="bm-l">${esc(short(g))}${g.status === 'final' ? ' · final' : ''}</span>${['a', 'b'].map((k) => g[k] == null ? `<span class="bm-s tbd">${esc(g.need || 'To be decided')}</span>` : `<span class="bm-s${g.won === g[k] ? ' won' : ''}${g.lost === g[k] ? ' lost' : ''}">${emblem(th(g[k]))}<b>${M(g[k])}</b><i>${g.status === 'final' || (g.pa || 0) + (g.pb || 0) > 0 ? n2((k === 'a' ? g.pa : g.pb) || 0) : pj(g, g[k]) != null ? pj(g, g[k]).toFixed(1) : 'seed ' + PS.status[g[k]].seed}</i></span>`).join('')}</a>`;
    const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([r, p]) => `<span class="bm-o${+r === me ? ' me' : ''}">${emblem(th(+r))}<b>${M(+r)}</b><i>${pct(p)}</i></span>`).join('');
    return `<div class="bm"><a class="bm-r sum" href="playoffs.html" aria-label="The Summit: open the bracket"><span class="bk-ey">The Summit · ${done ? 'final' : esc(ROUND[Math.max(0, PS.weeks.indexOf(w))])}</span><strong>${done ? M(PS.champion) + ' is the champion' : 'Six climb for the title'}</strong></a>
      <div class="bm-gs sum">${now([...CH, ...PLACE]).map(mini).join('')}</div>${done ? '' : `<div class="bm-os sum"><span class="bm-k">Title chances</span>${top(CHN.title, 6)}</div>`}
      <a class="bm-r pit" href="playoffs.html#bk-h2" aria-label="The Trenches: open the bracket"><span class="bk-ey">The Trenches · the Toilet Bowl</span><strong>${done ? M(PS.toilet_loser) + ' finishes last' : 'Six fight to stay out of last'}</strong></a>
      <div class="bm-gs pit">${now(TB).map(mini).join('')}</div>${done ? '' : `<div class="bm-os pit"><span class="bm-k">Chance to finish last</span>${top(CHN.last, 6)}</div>`}
      <a class="btn solid bm-cta" href="playoffs.html">Open the full bracket</a></div>`;
  }

  window.Bracket = { mount, summary, resolve, chances, label, short, ROUND };
})();
