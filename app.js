'use strict';
const M = window.CarnetModel, TODAY = M.DEMO_TODAY, THIS_MONTH = TODAY.slice(0, 7), YESTERDAY = M.shiftDay(TODAY, -1);
const $ = (selector, root = document) => root.querySelector(selector);
const app = $('#app'), modal = $('#modal');
const STORAGE_KEY = 'carnet-leman-demo-v1';
const ALL = 'Toutes les espèces';
const HISTORY_STEP = 20;

/* ---------- Données et stockage ---------- */
let data, exportsByMonth, invitations, storageOk = true, storageNotice = '';

function load() {
  data = M.demoData(); exportsByMonth = {}; invitations = []; storageNotice = '';
  let text;
  try { text = localStorage.getItem(STORAGE_KEY); } catch { storageOk = false; return; }
  if (!text) return;
  let saved = null;
  try { saved = JSON.parse(text); } catch { /* contenu illisible, traité ci-dessous */ }
  const restored = M.restore(saved?.data);
  if (!restored) { storageNotice = 'Les données enregistrées étaient illisibles. Le carnet de démonstration a été rechargé.'; return; }
  data = restored.data;
  if (restored.dropped) storageNotice = 'Certaines données enregistrées étaient illisibles et ont été ignorées. Vérifiez votre carnet.';
  if (saved.exportsByMonth && typeof saved.exportsByMonth === 'object') {
    for (const [month, e] of Object.entries(saved.exportsByMonth)) {
      if (typeof e === 'string') exportsByMonth[month] = { at: e };
      else if (typeof e?.at === 'string') exportsByMonth[month] = { at: e.at, print: e.print };
    }
  }
  if (Array.isArray(saved.invitations)) invitations = saved.invitations.filter(i => typeof i?.name === 'string');
}
function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ data, exportsByMonth, invitations })); storageOk = true; storageNotice = ''; }
  catch { storageOk = false; }
  return storageOk;
}
const session = {
  get(key, fallback) { try { return JSON.parse(sessionStorage.getItem('carnet-leman-' + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { sessionStorage.setItem('carnet-leman-' + key, JSON.stringify(value)); } catch { /* confort seulement */ } }
};

/* ---------- État et navigation ---------- */
const state = { page: 'login', month: THIS_MONTH, date: TODAY, editId: null, otherDay: false, compare: 'month', compareA: THIS_MONTH, compareB: M.shiftMonth(THIS_MONTH, -1), filter: ALL, shown: HISTORY_STEP };
let role = session.get('role', null);
let drafts = session.get('drafts', {});
let carnetView = session.get('view', 'list') === 'calendar' ? 'calendar' : 'list';
const PAGES = { login: null, activate: null, home: 'fisher', carnet: 'fisher', day: 'fisher', form: 'fisher', releves: 'fisher', stats: 'fisher', profile: 'fisher', admin: 'admin' };
const place = () => ({ page: state.page, month: state.month, date: state.date, editId: state.editId, otherDay: state.otherDay });

function go(page, { replace = false, message = '' } = {}) {
  const leftDraft = state.page === 'form' && page !== 'form' && drafts[draftKey()];
  state.page = page;
  history[replace ? 'replaceState' : 'pushState'](place(), '');
  show();
  if (message || leftDraft) toast(message || 'Saisie non enregistrée. Le brouillon est conservé.');
}
function show() { render(); window.scrollTo(0, 0); $('h1')?.focus({ preventScroll: true }); }
/* Redessine sans perdre la position ni le focus clavier. */
function refresh(...selectors) {
  render();
  for (const s of selectors) { const n = [...document.querySelectorAll(s)].find(n => !n.disabled && n.getClientRects().length); if (n) { n.focus({ preventScroll: true }); return; } }
  $('h1')?.focus({ preventScroll: true });
}
function restorePlace(saved) {
  if (!saved || !(saved.page in PAGES)) return false;
  Object.assign(state, saved);
  if (PAGES[state.page] && PAGES[state.page] !== role) state.page = 'login';
  if (!M.pastDate(state.date, TODAY)) state.date = TODAY;
  if (state.page === 'form' && state.editId && !captureById(state.editId)) { state.page = 'day'; state.editId = null; }
  return true;
}
window.addEventListener('popstate', e => {
  closeModal(); /* quitter l'écran abandonne la question posée */
  const leftDraft = state.page === 'form' && drafts[draftKey()];
  if (!restorePlace(e.state)) return;
  show();
  if (leftDraft && state.page !== 'form') toast('Saisie non enregistrée. Le brouillon est conservé.');
});
window.addEventListener('storage', e => {
  if (e.key !== STORAGE_KEY && e.key !== null) return;
  load();
  if (state.page !== 'form' && !modal.open) render();
});

/* ---------- Mise en forme ---------- */
const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }), nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const fmt = v => nf.format(v);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one, many = one + 's') => `${fmt(n)} ${n > 1 ? many : one}`;
const intl = (d, options) => new Intl.DateTimeFormat('fr-FR', options).format(new Date(d + 'T12:00:00')).replace(/(^| )1 (?=\p{L})/u, '$11er ');
const monthLabel = m => intl(m + '-01', { month: 'long', year: 'numeric' });
const dateLabel = d => intl(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = d => intl(d, { weekday: 'long', day: 'numeric', month: 'long' });
const entryTotal = e => Math.round((e?.captures || []).reduce((a, c) => a + c.kg, 0) * 100) / 100;
const captureById = id => data[state.date]?.captures.find(c => c.id === id);
const summaryOf = (month, filter) => M.summary(data, month, filter, TODAY);
const LABELS = { count: 'Nombre de poissons', large: 'Grands pics', bottom: 'Pics de fond' };

/* ---------- Composants ---------- */
const ICONS = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', carnet: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
  releves: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>', stats: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const brand = () => '<div class="brand"><span class="logo" aria-hidden="true"></span>Carnet Léman</div>';
const btn = (label, action, style = '', attrs = '') => `<button type="button" class="btn ${style}" data-action="${action}" ${attrs}>${label}</button>`;
const head = (title, sub = '') => `<header class="page-head"><h1 tabindex="-1">${title}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</header>`;
const note = (title, body, kind = '') => `<div class="note ${kind}"><p><strong>${title}</strong></p>${body ? `<p class="small">${body}</p>` : ''}</div>`;
const kg = v => `${fmt(v)} <span class="unit">kg</span>`;
const vh = text => `<span class="vh">${text}</span>`;
/* Poids par espèce, puis une ligne de total. Sert à l'accueil, à la journée, au carnet et aux relevés. */
const tally = (rows, totalLabel, total) => `<ul class="tally">${rows.map(([n, v]) => `<li><span>${esc(n)}</span><strong>${fmt(v)} kg</strong></li>`).join('')}${totalLabel ? `<li class="sum"><span>${totalLabel}</span><strong>${fmt(total)} kg</strong></li>` : ''}</ul>`;
const NAV = [['home', 'Accueil'], ['carnet', 'Carnet'], ['releves', 'Relevés'], ['stats', 'Statistiques']];

function nav() {
  const active = ['day', 'form'].includes(state.page) ? 'carnet' : state.page;
  return `<nav class="nav" aria-label="Navigation principale">${NAV.map(([p, l]) => `<button type="button" data-action="go" data-page="${p}" ${p === active ? 'aria-current="page"' : ''}>${icon(p)}<span>${l}</span></button>`).join('')}</nav>`;
}
function banner() {
  if (!storageOk) return note('Enregistrement impossible sur cet appareil', 'Vos saisies seront perdues à la fermeture de la page. Vérifiez que le navigateur n’est pas en mode privé et qu’il reste de la place.', 'danger');
  return storageNotice ? note('Données rechargées', storageNotice) : '';
}
function shell(content) {
  const fisher = role === 'fisher';
  return `<div class="shell ${state.page === 'form' ? 'focused' : ''}">
    <header class="top">${brand()}<div class="top-end"><span class="demo">Démo<span class="wide"> · données fictives</span></span>${fisher ? `<button type="button" class="account" data-action="go" data-page="profile" ${state.page === 'profile' ? 'aria-current="page"' : ''}>${icon('profile')}<span class="wide">Mon compte</span><span class="vh narrow">Mon compte</span></button>` : ''}</div></header>
    ${fisher ? nav() : ''}<main id="main" tabindex="-1">${banner()}${content}</main></div>`;
}

/* ---------- Écrans ---------- */
function login() {
  const activation = state.page === 'activate';
  const body = activation
    ? `<form id="activate-form" class="card fields" novalidate>${textField('code', 'Code d’invitation', 'LEMAN-DEMO')}${textField('name', 'Nom fictif', '', 'N’indiquez pas votre vrai nom.')}<button class="btn large" type="submit">Activer mon compte (démo)</button>${btn('Retour', 'logout', 'secondary')}</form>`
    : `<section class="card stack"><h2>Je suis pêcheur</h2>${btn('Ouvrir mon carnet', 'login-fisher', 'large')}${btn('J’ai reçu un code d’invitation', 'activate', 'secondary')}</section>
       <section class="card stack"><h2>Je gère l’association</h2><p class="muted small">Gestion des accès, sans voir les captures des adhérents.</p>${btn('Ouvrir l’administration', 'login-admin', 'secondary')}</section>`;
  return `<main id="main" tabindex="-1" class="login">${brand()}${head(activation ? 'Activer un compte' : 'Votre carnet de pêche', activation ? 'Simulation : aucun compte réel n’est créé.' : 'Notez vos captures et retrouvez vos relevés du mois.')}${body}<p class="small muted"><strong>Prototype de démonstration.</strong> Pas de mot de passe, données fictives : ne saisissez aucune information réelle.</p></main>`;
}
const textField = (name, label, value = '', hint = '') => `<div class="field"><label for="field-${name}">${label}</label>${hint ? `<span class="hint" id="hint-${name}">${hint}</span>` : ''}<input id="field-${name}" name="${name}" value="${esc(value)}" maxlength="60" autocomplete="off" aria-describedby="${hint ? `hint-${name} ` : ''}error-${name}"><span class="error" id="error-${name}"></span></div>`;

function draftNotes() {
  return Object.entries(drafts).map(([key, d]) => {
    const [date, id] = key.split('|');
    if (state.page === 'day' && date !== state.date) return '';
    const what = [esc(d.species), d.kg && esc(d.kg) + ' kg'].filter(Boolean).join(' · ') || 'capture incomplète';
    return `<div class="note stack"><p><strong>Saisie non enregistrée</strong><br>${cap(shortDate(date))} : ${what}</p>${btn('Reprendre la saisie', 'resume', 'secondary', `data-date="${date}" data-id="${id === 'new' ? '' : esc(id)}"`)}</div>`;
  }).join('');
}

/* Accueil : une action principale, puis ce qui a été pris aujourd'hui et le total du mois. Aucune relance. */
function home() {
  const today = data[TODAY], rows = M.speciesTotals(today), month = summaryOf(THIS_MONTH);
  return head('Bonjour, Pierre', `${cap(shortDate(TODAY))} <span class="small">(date simulée)</span>`) + `<div class="grid two home">
    <div class="stack">${btn(`<span class="plus" aria-hidden="true">${icon('plus')}</span><span>Ajouter une capture</span>`, 'add-today', 'hero-add')}${draftNotes()}
      <section class="card stack" aria-labelledby="today-title"><h2 id="today-title">Prises du jour</h2>
        ${rows.length ? tally(rows, 'Total du jour', entryTotal(today)) : `<p class="muted">${today?.zero ? 'Sortie notée sans capture.' : 'Aucune capture enregistrée aujourd’hui.'}</p>`}
        ${rows.length ? btn('Voir ou modifier ma journée', 'open-day', 'secondary', `data-date="${TODAY}"`) : ''}</section></div>
    <section class="card month-card" aria-labelledby="month-title"><h2 id="month-title">Total du mois</h2><p class="muted">${cap(monthLabel(THIS_MONTH))}</p><p class="big" id="month-total">${kg(month.total)}</p></section>
  </div>`;
}

function monthControl() {
  const side = (delta, label, sign, off) => `<button type="button" class="btn secondary square" data-action="month" data-delta="${delta}" aria-label="${label}" ${off ? 'disabled' : ''}>${sign}</button>`;
  return `<div class="row month-control">${side(-1, 'Mois précédent', '‹')}<h2 class="month">${cap(monthLabel(state.month))}</h2>${side(1, 'Mois suivant', '›', state.month >= THIS_MONTH)}</div>`;
}

/* Carnet : historique des journées avec captures par défaut, calendrier en option. */
function carnet() {
  const views = [['list', 'Liste', 'list'], ['calendar', 'Calendrier', 'carnet']];
  const switcher = `<div class="switch" role="group" aria-label="Affichage du carnet">${views.map(([v, l, i]) => `<button type="button" class="btn ${carnetView === v ? 'on' : 'secondary'}" data-action="view" data-view="${v}" aria-pressed="${carnetView === v}">${icon(i)}<span>${l}</span></button>`).join('')}</div>`;
  return head('Mon carnet', carnetView === 'list' ? 'Vos journées avec captures, de la plus récente à la plus ancienne.' : 'Touchez un jour pour voir ou ajouter des captures.') + switcher + (carnetView === 'list' ? historyList() : calendarView());
}
function historyList() {
  const days = M.catchDays(data).filter(d => d <= TODAY), shown = days.slice(0, state.shown);
  if (!days.length) return `<section class="card stack"><p>Aucune capture enregistrée pour l’instant.</p>${btn(`${icon('plus')}<span>Ajouter une capture</span>`, 'add-today', 'large')}</section>`;
  const months = [...new Set(shown.map(d => d.slice(0, 7)))];
  return `<div class="stack">${months.map(m => `<section class="card history" aria-labelledby="h-${m}"><div class="row history-head"><h2 id="h-${m}">${cap(monthLabel(m))}</h2><p><span class="vh">Total du mois : </span><strong>${fmt(summaryOf(m).total)} kg</strong></p></div>
    <ul class="days">${shown.filter(d => d.startsWith(m)).map(d => { const e = data[d]; return `<li><button type="button" class="line" data-action="open-day" data-date="${d}"><span><strong>${cap(shortDate(d))}</strong><span class="small muted">${esc(daySpecies(e))}</span></span><span class="value">${fmt(entryTotal(e))} kg</span></button></li>`; }).join('')}</ul></section>`).join('')}
    ${days.length > shown.length ? btn(`Afficher les journées plus anciennes (${days.length - shown.length})`, 'more', 'secondary') : `<p class="small muted end">Début de votre carnet.</p>`}</div>`;
}
/* Une seule espèce : son nom suffit, le poids est à droite. Plusieurs : le détail par espèce. */
const daySpecies = e => { const rows = M.speciesTotals(e); return rows.length === 1 ? rows[0][0] : rows.map(([n, v]) => `${n} ${fmt(v)} kg`).join(', '); };
function calendarView() {
  const [y, m] = state.month.split('-').map(Number), start = (new Date(y, m - 1, 1).getDay() + 6) % 7, s = summaryOf(state.month);
  const cells = Array.from({ length: start }, () => '<span aria-hidden="true"></span>');
  for (let i = 1; i <= M.daysIn(state.month); i++) {
    const d = M.iso(state.month, i), e = data[d], total = entryTotal(e), future = d > TODAY;
    /* Journée vide : neutre, aucun chiffre. Elle n'est ni manquante ni égale à zéro. */
    const kind = e?.captures.length ? 'caught' : e?.zero ? 'zero' : future ? 'future' : 'empty';
    const shown = kind === 'caught' ? (fmt(total).length > 5 ? nf0.format(total) : fmt(total)) : kind === 'zero' ? '0' : '';
    const spoken = { caught: `, ${fmt(total)} kg`, zero: ', sortie sans capture', future: ', à venir', empty: '' }[kind];
    cells.push(`<button type="button" class="day ${kind}" data-action="open-day" data-date="${d}" ${d === TODAY ? 'aria-current="date"' : ''} ${future ? 'disabled' : ''}><span>${i}</span>${vh(intl(d, { month: 'long' }) + ', ' + intl(d, { weekday: 'long' }) + spoken)}<span class="day-status" aria-hidden="true">${shown}</span></button>`);
  }
  const rows = Object.entries(s.bySpecies).sort((a, b) => b[1] - a[1]);
  return `<div class="grid two"><section class="card calendar-card">${monthControl()}
    <div class="calendar">${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(x => `<span class="weekday">${x}</span>`).join('')}${cells.join('')}</div>
    <p class="legend"><span><i class="dot caught"></i>Jour avec captures, en kg</span>${s.zero ? '<span>0 : sortie notée sans capture</span>' : ''}</p></section>
    <section class="card stack"><h2>Captures du mois</h2>${rows.length ? tally(rows, 'Total du mois', s.total) : '<p class="muted">Aucune capture enregistrée ce mois-ci.</p>'}</section></div>`;
}

function day() {
  const e = data[state.date], captures = e?.captures || [];
  const extras = c => Object.keys(LABELS).filter(f => f in c).map(f => `${LABELS[f]} : ${fmt(c[f])}`).join(' · ');
  const list = captures.map(c => `<li class="capture"><div class="row"><strong>${esc(c.species)}</strong><span class="kg">${fmt(c.kg)} kg</span></div>${extras(c) ? `<p class="small muted">${extras(c)}</p>` : ''}<div class="capture-actions">${btn('Modifier' + vh(` ${esc(c.species)} ${fmt(c.kg)} kg`), 'edit', 'secondary', `data-id="${esc(c.id)}"`)}${btn('Supprimer' + vh(` ${esc(c.species)} ${fmt(c.kg)} kg`), 'delete', 'danger', `data-id="${esc(c.id)}"`)}</div></li>`).join('');
  return btn('‹ Mon carnet', 'go', 'text back', 'data-page="carnet"') + head(cap(dateLabel(state.date)), state.date === TODAY ? 'Aujourd’hui' : '') + `<div class="single stack">${draftNotes()}<section class="card stack">
    ${captures.length ? `<div class="row day-total"><h2>Total du jour</h2><p class="big">${kg(entryTotal(e))}</p></div><ul class="captures" aria-label="Captures du jour">${list}</ul>` : `<p>${e?.zero ? 'Sortie notée sans capture.' : 'Aucune capture enregistrée ce jour.'}</p>`}
    ${btn(`${icon('plus')}<span>Ajouter une capture</span>`, 'add', 'large')}
    ${captures.length ? '' : e?.zero ? btn('Retirer la mention « sans capture »', 'undo-zero', 'text') : btn('Noter une sortie sans capture (facultatif)', 'zero', 'text')}</section></div>`;
}

/* ---------- Saisie d'une capture ---------- */
const FIELDS = ['species', 'kg', 'count', 'large', 'bottom'];
const draftKey = () => state.date + '|' + (state.editId || 'new');
const decimal = v => String(v ?? '').replace('.', ',');
function initialValues() { const c = state.editId ? captureById(state.editId) : null; return Object.fromEntries(FIELDS.map(f => [f, c ? decimal(c[f]) : ''])); }
function readForm(form) { const all = { ...initialValues(), ...drafts[draftKey()], ...Object.fromEntries(new FormData(form)) }; return Object.fromEntries(FIELDS.map(f => [f, all[f] ?? ''])); }
function setDraft(key, value) { if (value) drafts[key] = value; else delete drafts[key]; session.set('drafts', drafts); }
const changed = values => { const start = initialValues(); return FIELDS.some(k => values[k] !== start[k]); };

const numberField = (key, label, value, hint = '') => `<div class="field ${key === 'kg' ? 'weight' : ''}"><label for="field-${key}">${label}</label>${hint ? `<span class="hint" id="hint-${key}">${hint}</span>` : ''}<input id="field-${key}" name="${key}" inputmode="${key === 'kg' ? 'decimal' : 'numeric'}" value="${esc(value)}" autocomplete="off" aria-describedby="${hint ? `hint-${key} ` : ''}error-${key}"><span class="error" id="error-${key}"></span></div>`;
function extraFields(values) {
  const spec = M.species.find(s => s.name === values.species);
  const already = (data[state.date]?.captures || []).filter(c => c.species === values.species && c.id !== state.editId);
  return `${already.length ? `<p class="hint">Déjà saisi ce jour : ${esc(values.species)} ${fmt(entryTotal({ captures: already }))} kg. Cette capture s’ajoutera.</p>` : ''}${(spec?.fields || []).map(f => numberField(f, LABELS[f], values[f], f === 'count' ? '' : '0 si aucun')).join('')}`;
}
/* Jour de pêche : aujourd'hui, hier, ou un autre jour passé (saisie rétroactive). */
function whenField() {
  const pick = state.otherDay || ![TODAY, YESTERDAY].includes(state.date) ? 'other' : state.date === TODAY ? 'today' : 'yesterday';
  const short = d => intl(d, { weekday: 'short', day: 'numeric', month: 'short' });
  const choice = (value, label, sub) => `<label class="choice"><input type="radio" name="when" value="${value}" ${pick === value ? 'checked' : ''}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></label>`;
  return `<fieldset class="field" aria-describedby="error-date"><legend>Jour de pêche</legend><div class="choices when">${choice('today', 'Aujourd’hui', short(TODAY))}${choice('yesterday', 'Hier', short(YESTERDAY))}${choice('other', 'Autre jour', '')}</div>
    ${pick === 'other' ? `<div class="field"><label for="field-date">Date de la pêche</label><input type="date" id="field-date" name="date" max="${TODAY}" value="${state.date}" aria-describedby="error-date"></div>` : ''}<span class="error" id="error-date"></span></fieldset>`;
}
function form() {
  const values = { ...initialValues(), ...drafts[draftKey()] };
  return btn('‹ Retour à la journée', 'go', 'text back', 'data-page="day"') + head(state.editId ? 'Modifier la capture' : 'Nouvelle capture', `<span id="form-when">${forWhen()}</span>`) + `
    <form id="capture-form" class="card fields narrow-card" novalidate>
      ${state.editId ? '' : whenField()}
      <fieldset class="field" aria-describedby="error-species"><legend>Espèce</legend><div class="choices species">${M.species.map(s => `<label class="choice"><input type="radio" name="species" value="${esc(s.name)}" ${values.species === s.name ? 'checked' : ''}><span>${esc(s.name)}</span></label>`).join('')}</div><span class="error" id="error-species"></span></fieldset>
      ${numberField('kg', 'Poids en kg', values.kg)}
      <div id="extra-fields" class="fields">${extraFields(values)}</div>
      <span id="error-form" class="error" role="alert"></span>
      <div class="actions"><button class="btn large" type="submit" value="save">Enregistrer</button>
      ${state.editId ? '' : '<button class="btn secondary large" type="submit" value="another">Enregistrer et ajouter une autre</button>'}
      ${btn('Annuler', 'cancel-form', 'text')}</div>
    </form><p id="recap" class="muted recap">${recap()}</p>`;
}
const forWhen = () => `Pour le <strong>${dateLabel(state.date)}</strong>${state.date === TODAY ? ' (aujourd’hui)' : ''}`;
function recap() {
  const e = data[state.date];
  return !state.editId && e?.captures.length ? `Déjà enregistré ce jour : ${esc(M.speciesTotals(e).map(([n, v]) => `${n} ${fmt(v)} kg`).join(', '))}.` : '';
}
/* Change le jour d'une nouvelle capture : la saisie en cours suit le jour choisi.
   Jamais d'écrasement : si le jour visé a déjà une saisie non enregistrée et que la saisie en cours a été modifiée,
   le changement est refusé (blocked) et les deux brouillons restent intacts. Saisie en cours vide : le brouillon du jour visé est repris. */
const DRAFT_CONFLICT = 'Une autre saisie non enregistrée existe déjà pour ce jour. Enregistrez ou annulez d’abord celle-ci, puis reprenez l’autre depuis l’accueil.';
const blocked = (date, form) => date !== state.date && Boolean(drafts[date + '|new']) && changed(readForm(form));
function moveTo(date, form) {
  const values = readForm(form);
  setDraft(draftKey(), null);
  state.date = date; state.month = date.slice(0, 7);
  if (changed(values)) setDraft(draftKey(), values);
  history.replaceState(place(), '');
}
function showErrors(form, errors) {
  for (const n of form.querySelectorAll('.error')) n.textContent = '';
  for (const n of form.querySelectorAll('[aria-invalid]')) n.removeAttribute('aria-invalid');
  let first;
  for (const [key, message] of Object.entries(errors)) {
    const error = $('#error-' + key, form), input = $('#field-' + key, form) || $(`[name="${key}"]`, form);
    if (error) error.textContent = message;
    if (input) { if (input.type !== 'radio') input.setAttribute('aria-invalid', 'true'); first ??= input; }
  }
  first?.focus();
  return Boolean(first || errors.form);
}
const DATE_ERROR = 'Choisissez aujourd’hui ou un jour passé.';
function submitCapture(form, another, confirmed = false) {
  const picked = form.elements.date?.value;
  if (picked !== undefined) {
    if (!M.pastDate(picked, TODAY)) { showErrors(form, { date: DATE_ERROR }); return; }
    if (blocked(picked, form)) { showErrors(form, { date: DRAFT_CONFLICT }); return; }
    if (picked !== state.date) moveTo(picked, form);
  }
  const raw = readForm(form), { errors, capture } = M.validate(raw);
  if (showErrors(form, errors)) return;
  if (capture.kg > M.UNUSUAL_KG && !confirmed) {
    ask(`${fmt(capture.kg)} kg : est-ce exact ?`, `Ce poids est inhabituel pour une capture (${esc(capture.species)}). Vérifiez la virgule.`, 'Oui, enregistrer', () => submitCapture(form, another, true), { cancel: 'Corriger', onCancel: () => $('#field-kg')?.select() });
    return;
  }
  const saved = M.saveCapture(data, state.date, raw, state.editId);
  if (showErrors(form, saved.errors)) return;
  setDraft(draftKey(), null);
  const ok = persist(), text = `${capture.species} · ${fmt(capture.kg)} kg `, wasEdit = state.editId, when = state.date === TODAY ? '' : ` (${shortDate(state.date)})`;
  state.editId = null;
  go(another ? 'form' : 'day', { replace: true, message: ok ? text + (wasEdit ? 'modifié.' : 'enregistré' + when + '.') : text + 'ajouté, mais NON conservé sur cet appareil.' });
}
function openForm(id = null) { state.editId = id || null; state.otherDay = false; go('form'); }

/* ---------- Relevés ---------- */
const monthCsv = month => M.csv(data, month, TODAY);
function exportState() {
  const e = exportsByMonth[state.month];
  return { at: e?.at, stale: Boolean(e?.print && e.print !== M.fingerprint(monthCsv(state.month))) };
}
function releves() {
  const s = summaryOf(state.month), done = exportState(), rows = Object.entries(s.bySpecies).sort((a, b) => b[1] - a[1]);
  return head('Mes relevés', 'Choisissez un mois, puis téléchargez son relevé.') + `<div class="grid two">
    <section class="card stack">${monthControl()}${rows.length ? tally(rows, 'Total du mois', s.total) : '<p class="muted">Aucune capture enregistrée ce mois-ci.</p>'}</section>
    <section class="card stack"><h2>Relevé de ${monthLabel(state.month)}</h2>
      ${done.at ? (done.stale ? note('Captures modifiées depuis le téléchargement', `Fichier téléchargé le ${esc(done.at)}. Téléchargez-le à nouveau pour avoir la version à jour.`) : note('Fichier téléchargé', `Le ${esc(done.at)}.`, 'good')) : ''}
      ${btn(`${icon('download')}<span>Télécharger le relevé</span>`, 'export', 'large')}
      <p class="small muted">Fichier CSV de démonstration, sans valeur officielle : ce n’est pas une déclaration. Le modèle réglementaire reste à valider avec la DDT.</p>
      ${btn('Préparer un e-mail (simulation)', 'mail', 'secondary')}</section></div>`;
}
function download() {
  const csv = monthCsv(state.month), url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
  a.href = url; a.download = `DEMO-captures-${state.month}.csv`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  exportsByMonth[state.month] = { at: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date()), print: M.fingerprint(csv) };
  persist(); refresh('[data-action=export]'); toast('Relevé de démonstration téléchargé.');
}
const mailText = () => ({ subject: `Relevé de captures – ${monthLabel(state.month)}`, body: `Bonjour,\nVous trouverez ci-joint mon relevé de captures pour ${monthLabel(state.month)}.\nCordialement.` });
function mail() {
  const t = mailText(), done = exportState();
  openModal(`<h2 id="modal-title">Message à envoyer</h2><div class="stack">${note('Simulation : aucun e-mail n’est envoyé', done.at && !done.stale ? 'Joignez le fichier téléchargé à votre message.' : 'Téléchargez d’abord le relevé du mois pour pouvoir le joindre.')}<p><strong>Objet :</strong> ${esc(t.subject)}</p><p>${esc(t.body).replaceAll('\n', '<br>')}</p><p id="copy-status" class="small" role="status"></p>${btn('Copier le texte', 'copy-mail')}${btn('Fermer', 'close-modal', 'secondary')}</div>`);
}

/* ---------- Statistiques : le résultat d'abord, les réglages ensuite ---------- */
function stats() {
  const annual = state.compare === 'year', firstYear = Math.min(+Object.keys(data).sort()[0]?.slice(0, 4) || Infinity, +TODAY.slice(0, 4) - 1);
  const months = []; for (let m = THIS_MONTH; m >= firstYear + '-01'; m = M.shiftMonth(m, -1)) months.push(m);
  const periods = annual ? [...new Set(months.map(m => m.slice(0, 4)))] : months;
  const pick = v => annual ? v.slice(0, 4) : v, label = v => annual ? v : cap(monthLabel(v));
  const sum = p => {
    const list = annual ? months.filter(m => m.startsWith(p)) : [p], r = { total: 0, bySpecies: {} };
    for (const m of list) { const s = summaryOf(m, state.filter); r.total += s.total; for (const [k, v] of Object.entries(s.bySpecies)) r.bySpecies[k] = (r.bySpecies[k] || 0) + v; }
    r.total = Math.round(r.total * 100) / 100;
    return r;
  };
  const pa = pick(state.compareA), pb = pick(state.compareB), a = sum(pa), b = sum(pb), max = Math.max(a.total, b.total, 1), diff = Math.round((a.total - b.total) * 100) / 100;
  const select = (id, text, options, value, name = o => o) => `<div class="field"><label for="${id}">${text}</label><select id="${id}">${options.map(o => `<option value="${esc(o)}" ${o === value ? 'selected' : ''}>${esc(name(o))}</option>`).join('')}</select></div>`;
  const bar = (p, r, alt = '') => `<div><div class="bar-label"><span>${label(p)}</span><strong>${fmt(r.total)} kg</strong></div><div class="bar-track" aria-hidden="true"><div class="bar-fill ${alt}" style="width:${r.total / max * 100}%"></div></div></div>`;
  const names = [...new Set([...Object.keys(a.bySpecies), ...Object.keys(b.bySpecies)])].sort((x, y) => (a.bySpecies[y] || 0) - (a.bySpecies[x] || 0));
  const phrase = pa === pb ? 'Choisissez deux périodes différentes pour comparer.' : !diff ? 'Même poids sur les deux périodes.' : `<strong>${fmt(Math.abs(diff))} kg de ${diff > 0 ? 'plus' : 'moins'}</strong> qu’en ${label(pb).toLowerCase()}${b.total ? ` (${diff > 0 ? '+' : '−'}${nf0.format(Math.abs(diff) / b.total * 100)} %)` : ''}.`;
  return head('Mes statistiques', 'Poids enregistrés dans votre carnet.') + `<div class="grid two"><div class="stack results"><section class="card stack" aria-labelledby="stats-title"><h2 id="stats-title">${state.filter === ALL ? 'Poids total' : esc(state.filter)}</h2>${bar(pa, a)}${bar(pb, b, 'alt')}<p id="stats-result" class="result">${phrase}</p></section>
    ${state.filter === ALL && names.length ? `<section class="card"><h2>Par espèce, en kg</h2><table><thead><tr><th scope="col">Espèce</th><th scope="col" class="num">${label(pa)}</th><th scope="col" class="num">${label(pb)}</th></tr></thead><tbody>${names.map(n => `<tr><th scope="row">${esc(n)}</th><td class="num">${fmt(a.bySpecies[n] || 0)}</td><td class="num">${fmt(b.bySpecies[n] || 0)}</td></tr>`).join('')}</tbody></table></section>` : ''}</div>
    <section class="card fields filters" aria-labelledby="filters-title"><h2 id="filters-title">Changer la comparaison</h2>${select('compare-type', 'Comparer par', ['month', 'year'], state.compare, o => o === 'month' ? 'Mois' : 'Année')}<div class="fields split">${select('compare-a', 'Période', periods, pa, label)}${select('compare-b', 'Comparée à', periods, pb, label)}</div>${select('stats-species', 'Espèce', [ALL, ...M.species.map(s => s.name)], state.filter)}</section></div>`;
}

/* ---------- Compte et administration ---------- */
function profile() {
  return head('Mon compte') + `<div class="grid two"><section class="card stack"><h2>Pierre Démo</h2><p class="muted">Pêcheur · compte fictif</p>${btn('Se déconnecter', 'logout', 'secondary')}</section><section class="card stack"><h2>Démonstration</h2><p class="muted">Vos modifications restent dans ce navigateur. Rien n’est envoyé.</p>${btn('Réinitialiser les données fictives', 'reset', 'danger')}</section></div>`;
}
function admin() {
  const members = [['Pierre Démo', 'Actif'], ['Camille Démo', 'Actif'], ...invitations.map(i => [i.name, 'Invité'])];
  return head('Gestion des adhérents', 'Vous gérez les accès. Les captures des adhérents ne sont pas visibles ici.') + `<div class="grid two"><section class="card"><h2>${plural(members.length, 'adhérent')}</h2><table><thead><tr><th scope="col">Nom</th><th scope="col">Statut</th></tr></thead><tbody>${members.map(([n, s]) => `<tr><td>${esc(n)}</td><td><span class="pill ${s === 'Actif' ? '' : 'warn'}">${s}</span></td></tr>`).join('')}</tbody></table></section>
    <form class="card fields" id="invite-form" novalidate><h2>Inviter un adhérent</h2>${textField('name', 'Nom fictif', '', 'Exemple : Dominique Démo')}<button class="btn" type="submit">Créer une invitation</button><p class="small muted">Code simulé : il n’ouvre aucun vrai compte.</p></form></div><div class="after">${btn('Se déconnecter', 'logout', 'secondary')}</div>`;
}

/* ---------- Rendu, dialogues, messages ---------- */
const VIEWS = { home, carnet, day, form, releves, stats, profile, admin };
function render() {
  app.innerHTML = VIEWS[state.page] ? shell(VIEWS[state.page]()) : login();
  document.title = `${$('h1').textContent} – Carnet Léman (prototype)`;
}
let toastTimer;
function toast(message) {
  const t = $('#toast'); t.textContent = message; t.classList.add('show'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); t.textContent = ''; }, 6000);
}
const announce = text => { $('#live').textContent = text; };
/* Modale : un seul point de fermeture, closeModal(), qui exécute au plus un rappel, tout de suite.
   `current` porte les rappels de l'ouverture en cours ; chaque ouverture le remplace.
   Chaque modal.close() envoie plus tard un événement close (tâche asynchrone) : `closing` compte ceux
   que closeModal() a provoqués, pour que l'événement d'une fermeture déjà traitée ne touche jamais
   la modale suivante. */
let current = null, closing = 0;
function openModal(html, confirmed = null, cancelled = null) {
  current = { confirm: confirmed, cancel: cancelled }; modal.innerHTML = html;
  if (!modal.open) modal.showModal();
}
function closeModal(outcome = null) {
  const f = outcome ? current?.[outcome] : null;
  current = null;
  if (modal.open) { closing++; modal.close(); }
  f?.();
}
function ask(title, body, label, action, { danger = false, cancel = 'Annuler', onCancel: cancelled = null } = {}) {
  openModal(`<h2 id="modal-title">${title}</h2><div class="stack"><p>${body}</p>${btn(label, 'confirm', danger ? 'danger-solid' : '')}${btn(cancel, 'close-modal', 'secondary')}</div>`, action, cancelled);
  $('[data-action=close-modal]', modal).focus();
}
/* Échap : cancel est synchrone ; on reprend la main pour fermer par closeModal(). */
modal.addEventListener('cancel', e => { e.preventDefault(); closeModal('cancel'); });
/* close : soit l'écho d'un closeModal() déjà traité (ignoré), soit une fermeture native sans cancel préalable
   (le navigateur peut omettre cancel, faute d'activation utilisateur) : traitée comme une annulation. */
modal.addEventListener('close', () => { if (closing) { closing--; return; } if (!modal.open) closeModal('cancel'); });
function saveAnd(message, ...focus) { const ok = persist(); refresh(...focus); toast(ok ? message : 'Modification NON conservée sur cet appareil.'); }

/* ---------- Actions ---------- */
const actions = {
  go: b => go(b.dataset.page),
  'login-fisher'() { role = 'fisher'; session.set('role', role); go('home'); },
  'login-admin'() { role = 'admin'; session.set('role', role); go('admin'); },
  logout() { role = null; session.set('role', null); go('login'); },
  activate: () => go('activate'),
  'open-day'(b) { state.date = b.dataset.date; state.month = state.date.slice(0, 7); go('day'); },
  'add-today'() { state.date = TODAY; state.month = THIS_MONTH; openForm(); },
  add: () => openForm(),
  edit: b => openForm(b.dataset.id),
  resume(b) { state.date = b.dataset.date; state.month = state.date.slice(0, 7); openForm(b.dataset.id); },
  'cancel-form'() { setDraft(draftKey(), null); state.editId = null; go('day', { replace: true }); },
  view(b) { carnetView = b.dataset.view; session.set('view', carnetView); refresh(`[data-action=view][data-view="${carnetView}"]`); },
  more() { state.shown += HISTORY_STEP; history.replaceState(place(), ''); refresh('[data-action=more]', '.days li:last-child .line'); },
  month(b) {
    state.month = M.shiftMonth(state.month, Number(b.dataset.delta)); history.replaceState(place(), '');
    refresh(`[data-action=month][data-delta="${b.dataset.delta}"]`, '[data-action=month]'); announce(`${monthLabel(state.month)}, ${fmt(summaryOf(state.month).total)} kg`);
  },
  /* Facultatif : le pêcheur peut noter une sortie sans capture, rien ne l'y oblige. */
  zero() { if (M.markZero(data, state.date)) saveAnd('Sortie notée sans capture.', '[data-action=undo-zero]'); },
  'undo-zero'() { delete data[state.date]; saveAnd('Mention « sans capture » retirée.', '[data-action=zero]'); },
  delete(b) {
    const c = captureById(b.dataset.id); if (!c) return;
    ask(`Supprimer ${esc(c.species)} · ${fmt(c.kg)} kg ?`, `${cap(shortDate(state.date))}. Cette suppression est définitive.`, 'Supprimer', () => { M.removeCapture(data, state.date, c.id); setDraft(state.date + '|' + c.id, null); saveAnd('Capture supprimée.', '[data-action=add]'); }, { danger: true });
  },
  confirm: () => closeModal('confirm'),
  'close-modal': () => closeModal('cancel'),
  export: download,
  mail,
  'copy-mail'() {
    const t = mailText(), say = text => { const n = $('#copy-status'); if (n) n.textContent = text; }, failed = () => say('Copie impossible. Sélectionnez le texte à la main.');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(`Objet : ${t.subject}\n\n${t.body}`).then(() => say('✓ Texte copié.'), failed); else failed();
  },
  reset: () => ask('Réinitialiser la démonstration ?', 'Toutes vos modifications seront effacées et les données fictives d’origine rétablies.', 'Tout réinitialiser', () => {
    data = M.demoData(); exportsByMonth = {}; invitations = []; drafts = {}; session.set('drafts', drafts);
    Object.assign(state, { month: THIS_MONTH, date: TODAY, compare: 'month', compareA: THIS_MONTH, compareB: M.shiftMonth(THIS_MONTH, -1), filter: ALL, shown: HISTORY_STEP });
    const ok = persist(); go('home', { message: ok ? 'Données fictives rétablies.' : 'Réinitialisation NON conservée sur cet appareil.' });
  }, { danger: true })
};

document.addEventListener('click', e => {
  if (e.target.closest('.skip')) { e.preventDefault(); $('#main').focus(); return; }
  const b = e.target.closest('button[data-action]'); if (b) actions[b.dataset.action]?.(b);
});
let pointer = false;
document.addEventListener('pointerdown', () => { pointer = true; }, true);
document.addEventListener('keydown', () => { pointer = false; }, true);
document.addEventListener('input', e => {
  const f = e.target.form; if (f?.id !== 'capture-form' || e.target.name === 'when' || e.target.name === 'date') return;
  const values = readForm(f);
  setDraft(draftKey(), changed(values) ? values : null);
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.name === 'species') {
    $('#extra-fields').innerHTML = extraFields(readForm(t.form)); $('#error-species').textContent = '';
    const weight = $('#field-kg'); if (pointer && !weight.value) weight.focus(); /* au doigt, on enchaîne sur le poids */
    return;
  }
  if (t.name === 'when') {
    const target = t.value === 'today' ? TODAY : YESTERDAY;
    if (t.value !== 'other' && blocked(target, t.form)) {
      /* Refus : le choix précédent est rétabli, le message s'affiche sous « Jour de pêche ». */
      refresh('[name=when]:checked'); showErrors($('#capture-form'), { date: DRAFT_CONFLICT }); announce(DRAFT_CONFLICT);
      return;
    }
    state.otherDay = t.value === 'other';
    if (!state.otherDay) moveTo(target, t.form);
    else history.replaceState(place(), '');
    refresh(state.otherDay ? '#field-date' : `[name=when][value=${t.value}]`);
    return;
  }
  if (t.id === 'field-date') {
    if (!M.pastDate(t.value, TODAY)) { showErrors(t.form, { date: DATE_ERROR }); return; }
    if (blocked(t.value, t.form)) { showErrors(t.form, { date: DRAFT_CONFLICT }); return; }
    /* Pas de nouveau rendu : le champ date reste en cours de saisie. Seuls les textes liés au jour changent. */
    moveTo(t.value, t.form); $('#error-date').textContent = ''; t.removeAttribute('aria-invalid');
    $('#form-when').innerHTML = forWhen(); $('#recap').innerHTML = recap(); $('#extra-fields').innerHTML = extraFields(readForm(t.form));
    document.title = `Nouvelle capture – Carnet Léman (prototype)`;
    return;
  }
  const annual = state.compare === 'year';
  if (t.id === 'compare-type') { state.compare = t.value; if (t.value === 'year' && state.compareA.slice(0, 4) === state.compareB.slice(0, 4)) state.compareB = M.shiftMonth(state.compareA, -12); }
  else if (t.id === 'stats-species') state.filter = t.value;
  else if (t.id === 'compare-a') state.compareA = annual ? t.value + '-09' : t.value;
  else if (t.id === 'compare-b') state.compareB = annual ? t.value + '-09' : t.value;
  else return;
  refresh('#' + t.id); announce($('#stats-result').textContent);
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'capture-form') { submitCapture(f, e.submitter?.value === 'another'); return; }
  const name = f.elements.name.value.trim(), errors = {};
  if (f.id === 'activate-form') {
    if (!f.elements.code.value.trim()) errors.code = 'Saisissez le code reçu.';
    if (!name) errors.name = 'Saisissez un nom fictif.';
    if (showErrors(f, errors)) return;
    role = 'fisher'; session.set('role', role); go('home', { replace: true, message: 'Activation simulée : voici le carnet fictif de Pierre.' });
  } else if (f.id === 'invite-form') {
    if (!name) errors.name = 'Saisissez un nom fictif.';
    else if (['Pierre Démo', 'Camille Démo', ...invitations.map(i => i.name)].some(n => n.toLowerCase() === name.toLowerCase())) errors.name = 'Cet adhérent est déjà dans la liste.';
    if (showErrors(f, errors)) return;
    const code = 'LEMAN-' + Math.floor(1000 + Math.random() * 9000); invitations.push({ name, code });
    saveAnd('Invitation simulée créée.', '#field-name');
    openModal(`<h2 id="modal-title">Invitation créée</h2><div class="stack"><p>Code fictif pour ${esc(name)} :</p><p class="big">${code}</p><p class="small muted">Ce code ne donne accès à aucun compte réel.</p>${btn('Fermer', 'close-modal')}</div>`);
  }
});

load();
if (!restorePlace(history.state)) state.page = role === 'fisher' ? 'home' : role === 'admin' ? 'admin' : 'login';
history.replaceState(place(), '');
render();
