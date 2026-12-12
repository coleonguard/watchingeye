// Kanban client: History API routing, async JSON API, HTML5 drag and drop, localStorage preferences.
const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');
const saved = $('#saved');
const editor = $('#editor');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let board = null;      // the board on screen
let editing = null;    // { col, card } being edited in the drawer

const api = {
  boards: () => fetch('/api/boards').then((r) => r.json()),
  board: (id) => fetch(`/api/boards/${id}`).then((r) => { if (!r.ok) throw new Error(`board ${id}: ${r.status}`); return r.json(); }),
  save: (b) => fetch(`/api/boards/${b.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }),
};

// ---- routing --------------------------------------------------------------------------------------------
function navigate(path) { history.pushState(null, '', path); route(); }
window.addEventListener('popstate', route);
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (a && a.origin === location.origin) { e.preventDefault(); navigate(a.pathname); }
});
$('#switcher').addEventListener('change', (e) => { if (e.target.value) navigate(`/b/${e.target.value}`); });

async function route() {
  // Reset the page chrome for the new view. (The editor drawer is not closed here.)
  document.body.className = '';
  main.removeAttribute('data-ready');
  main.innerHTML = '<div class="spinner" role="status" aria-label="Loading"></div>';
  saved.hidden = true;
  const m = location.pathname.match(/^\/b\/([\w-]+)$/);
  try {
    const list = await api.boards();
    fillSwitcher(list, m?.[1]);
    if (m) await showBoard(m[1]);
    else showList(list);
  } catch (err) {
    main.innerHTML = `<h1>Something went wrong</h1><p class="error">${esc(err.message)}</p>`;
  }
  main.setAttribute('data-ready', '');
}

function fillSwitcher(list, current) {
  $('#switcher').innerHTML = '<option value="">Choose…</option>' +
    list.map((b) => `<option value="${b.id}" ${b.id === current ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
}

function showList(list) {
  const last = localStorage.getItem('kb:lastBoard');
  main.innerHTML = `<h1>Boards</h1>` + (list.length
    ? `<ul class="boards">${list.map((b) => `<li><a href="/b/${b.id}" data-link>${esc(b.name)}${b.id === last ? ' (last opened)' : ''} <span class="count">${b.cards} cards</span></a></li>`).join('')}</ul>`
    : '<p>No boards yet.</p>');
  drawBurndown(null);
}

async function showBoard(id) {
  board = await api.board(id);
  localStorage.setItem('kb:lastBoard', id);
  // Column names are a local preference.
  const names = JSON.parse(localStorage.getItem(`kb:name:${id}`) || '{}');
  for (const c of board.columns) if (names[c.id]) c.name = names[c.id];
  drawBoard();
  // Redraw the chart when the window changes size.
  const b = board;
  window.addEventListener('resize', () => drawBurndown(b));
  board.lastOpened = Date.now();
  save();
}

// ---- saving ---------------------------------------------------------------------------------------------
async function save() {
  saved.hidden = false;
  saved.dataset.board = board.id;
  saved.classList.add('saving');
  saved.textContent = 'Saving…';
  await api.save(board);
  saved.classList.remove('saving');
  saved.textContent = '✓ Saved';
}

// ---- drawing --------------------------------------------------------------------------------------------
const plus = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1v12M1 7h12" stroke-width="2"/></svg>';
function drawBoard() {
  main.innerHTML = `<h1>${esc(board.name)}</h1><div class="columns">${board.columns.map((c) => `
    <section class="column" data-col="${c.id}">
      <div class="col-head">
        <h2>${esc(c.name)}</h2><span class="n">${c.cards.length}</span>
        <button type="button" class="more" aria-label="Column menu for ${esc(c.name)}" aria-expanded="false">…</button>
      </div>
      <div class="cards">${c.cards.map((k) => `
        <div class="card" role="button" tabindex="0" draggable="true" data-card="${k.id}">
          <p class="title">${esc(k.title)}</p>
          <div class="badges"><span class="badge">${k.points} pts</span>${k.label ? `<span class="badge label">${esc(k.label)}</span>` : ''}</div>
        </div>`).join('')}</div>
      <button type="button" class="add">${plus}</button>
    </section>`).join('')}</div>`;
  drawBurndown(board);
}

function drawBurndown(b) {
  const cv = $('#burndown');
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#9AA0A8';
  g.font = '11px Arial, "Liberation Sans", sans-serif';
  g.fillText('Burndown', 10, 16);
  if (!b) return;
  const total = b.columns.reduce((n, c) => n + c.cards.reduce((s, k) => s + k.points, 0), 0) || 1;
  const done = (b.columns.at(-1)?.cards || []).reduce((s, k) => s + k.points, 0);
  g.strokeStyle = '#F28C28';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(10, 30);
  g.lineTo(110, 30 + 70 * (done / total));
  g.lineTo(210, 100);
  g.stroke();
}

// ---- columns --------------------------------------------------------------------------------------------
const colOf = (el) => board.columns.find((c) => c.id === el.closest('.column').dataset.col);
function closeMenus() { document.querySelectorAll('.menu').forEach((m) => { m.previousElementSibling?.setAttribute('aria-expanded', 'false'); m.remove(); }); }

main.addEventListener('click', (e) => {
  const more = e.target.closest('.more');
  if (more) {
    const open = more.getAttribute('aria-expanded') === 'true';
    closeMenus();
    if (open) return;
    more.setAttribute('aria-expanded', 'true');
    more.insertAdjacentHTML('afterend', `<div class="menu" role="menu">
      <button type="button" role="menuitem" data-act="rename">Rename</button>
      <button type="button" role="menuitem" data-act="sort">Sort by points</button>
      <button type="button" role="menuitem" data-act="collapse">Collapse</button>
      <button type="button" role="menuitem" data-act="clear">Clear column</button></div>`);
    return;
  }
  const item = e.target.closest('.menu [data-act]');
  if (item) {
    const col = colOf(item);
    const act = item.dataset.act;
    closeMenus();
    if (act === 'rename') return startRename(col);
    if (act === 'sort') col.cards.sort((a, b) => b.points - a.points);
    if (act === 'clear') col.cards = [];
    drawBoard();
    if (act !== 'collapse') save();
    return;
  }
  const add = e.target.closest('.add');
  if (add) return openEditor(colOf(add), null);
  const card = e.target.closest('.card');
  if (card) { const col = colOf(card); openEditor(col, col.cards.find((k) => k.id === card.dataset.card)); return; }
  if (!e.target.closest('.menu')) closeMenus();
});
main.addEventListener('keydown', (e) => {
  const card = e.target.closest?.('.card');
  if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); card.click(); }
});

function startRename(col) {
  const h = main.querySelector(`[data-col="${col.id}"] h2`);
  const input = document.createElement('input');
  input.value = col.name;
  input.setAttribute('aria-label', 'Column name');
  h.replaceWith(input);
  input.focus();
  input.select();
  const commit = () => {
    col.name = input.value.trim() || col.name;
    const names = JSON.parse(localStorage.getItem(`kb:names:${board.id}`) || '{}');
    names[col.id] = col.name;
    localStorage.setItem(`kb:names:${board.id}`, JSON.stringify(names));
    drawBoard();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') drawBoard(); });
  input.addEventListener('blur', () => { if (input.isConnected) commit(); });
}

// ---- drag and drop --------------------------------------------------------------------------------------
let dragging = null;
main.addEventListener('dragstart', (e) => {
  const card = e.target.closest?.('.card');
  if (!card) return;
  dragging = card.dataset.card;
  e.dataTransfer.setData('text/plain', dragging);
  e.dataTransfer.effectAllowed = 'move';
});
main.addEventListener('dragover', (e) => { if (dragging && e.target.closest?.('.column')) e.preventDefault(); });
main.addEventListener('drop', (e) => {
  const colEl = e.target.closest?.('.column');
  if (!dragging || !colEl) return;
  e.preventDefault();
  const from = board.columns.find((c) => c.cards.some((k) => k.id === dragging));
  const card = from.cards.find((k) => k.id === dragging);
  from.cards = from.cards.filter((k) => k !== card);
  const to = colOf(colEl);
  const over = e.target.closest('.card');
  if (over && over.dataset.card !== card.id) to.cards.splice(to.cards.findIndex((k) => k.id === over.dataset.card), 0, card);
  else if (to.cards.length) to.cards.push(card);
  dragging = null;
  drawBoard();
  save();
});
main.addEventListener('dragend', () => { dragging = null; });

// ---- card editor ----------------------------------------------------------------------------------------
function openEditor(col, card) {
  editing = { col, card };
  $('#editor-h').textContent = card ? 'Edit card' : 'New card';
  $('#editor-title').value = card?.title ?? '';
  $('#editor-points').value = String(card?.points ?? 1);
  $('#editor-delete').hidden = !card;
  editor.hidden = false;
  document.body.classList.add('drawer-open');
  $('#editor-title').focus();
}
function closeEditor() { editor.hidden = true; editing = null; document.body.classList.remove('drawer-open'); }
$('#editor-close').addEventListener('click', closeEditor);
$('#editor-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const { col, card } = editing;
  const title = $('#editor-title').value.trim() || 'Untitled';
  const points = Number($('#editor-points').value);
  if (card) Object.assign(card, { title, points });
  else col.cards.push({ id: `n${Date.now().toString(36)}`, title, points, label: '' });
  closeEditor();
  drawBoard();
  save();
});
$('#editor-delete').addEventListener('click', () => {
  const { col, card } = editing;
  col.cards = col.cards.filter((k) => k !== card);
  closeEditor();
  drawBoard();
  save();
  refreshColumnStats(col);
});

// The highest-pointed card of a column, shown as a hint on its header.
async function refreshColumnStats(col) {
  const head = main.querySelector(`[data-col="${col.id}"] .col-head`);
  const top = [...col.cards].sort((a, b) => b.points - a.points)[0];
  head.title = `Biggest: ${top.title} (${top.points} pts)`;
}

route();

// The optional watchingeye hook (B): before a replay the board forgets what this browser remembered (the last
// board, local column names), and each screen the eye checks is saved with what the board held.
import('/eye.js').then(({ eye }) => eye({
  reset: () => { for (const k of Object.keys(localStorage)) if (k.startsWith('kb:')) localStorage.removeItem(k); },
  state: () => ({ path: location.pathname, cards: document.querySelectorAll('.card').length, lastBoard: localStorage.getItem('kb:lastBoard') }),
}));

// PLANTED hover-only: a label's owner shows in a card that appears only under the mouse. The badge cannot take
// focus and its name does not say it, so a keyboard or screen reader user never learns who owns the label.
const OWNERS = { docs: 'Docs team', ui: 'Design team', api: 'Platform team', backend: 'Platform team' };
const ownerTip = document.createElement('div');
ownerTip.className = 'owner-tip';
ownerTip.hidden = true;
document.body.append(ownerTip);
document.addEventListener('mouseover', (e) => {
  const b = e.target.closest?.('.badge.label');
  if (!b) { ownerTip.hidden = true; return; }
  const r = b.getBoundingClientRect();
  ownerTip.textContent = `Owned by the ${OWNERS[b.textContent.trim()] ?? 'unassigned'} queue`;
  Object.assign(ownerTip.style, { left: `${r.left}px`, top: `${r.bottom + 4}px` });
  ownerTip.hidden = false;
});
