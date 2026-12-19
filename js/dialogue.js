// Dialogues : un court échange par séance, qui réemploie ses expressions.
// Deux voix enregistrées (Sarah, voix A féminine ; Mike, voix B masculine). On écoute tout,
// ou on joue un rôle : l'app dit les répliques de l'autre personnage et transcrit les vôtres.

import { DB, lessonName } from './data.js';
import { el, button, link, chipGroup, icon } from './util.js';
import { say, stopSpeaking, canSpeak, canListen, createRecognizer } from './speech.js';
import { entryNode, keepInView } from './itemview.js';

// État de la page : rôle choisi, réplique en cours, transcriptions.
const G = { num: 0, role: '', hide: false, pos: -1, running: false, waiting: false, heard: {}, rec: null };

const lessonsWithDialogue = () => DB.lessons.filter((l) => l.dialogue && l.dialogue.lines.length);
const onPage = () => /^#\/?parler\/dialogues\/./.test(location.hash);
const who = (line) => (line.who === 'b' ? 'B' : 'A');
const norm = (s) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const pieces = (text) => [...text.matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]);

function stopAll() {
  G.running = false;
  G.waiting = false;
  stopSpeaking();
  if (G.rec && G.rec.on) G.rec.stop();
}

if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { if (!onPage()) { stopAll(); G.pos = -1; } });

function reset(num) {
  stopAll();
  Object.assign(G, { num, pos: -1, heard: {} });
}

export function renderDialogues(view, arg, rerender) {
  view.append(link('← Parler', '#/parler', 'back'));
  const L = arg && lessonsWithDialogue().find((l) => String(l.num) === String(arg));
  if (!L) return renderList(view);
  if (G.num !== L.num) reset(L.num);
  renderOne(view, L, rerender);
}

function renderList(view) {
  view.append(el('h1', 'page-title', 'Dialogues'));
  view.append(el('p', 'lead', 'Un court dialogue par cours, avec ses expressions. Écoutez-le, puis jouez un rôle : l’app dit les répliques de l’autre personnage, vous dites les vôtres à voix haute.'));
  const list = el('div', 'type-list');
  lessonsWithDialogue().forEach((l) => {
    const a = el('a', 'type-card');
    a.href = '#/parler/dialogues/' + l.num;
    a.append(el('b', null, l.dialogue.title), el('span', null, lessonName(l.num) + (l.dialogue.subtitle ? ' · ' + l.dialogue.subtitle : '')),
      el('small', null, l.dialogue.lines.length + ' répliques · ' + l.dialogue.uses.length + ' expressions'));
    list.append(a);
  });
  view.append(list);
}

// Texte d'une réplique, expressions surlignées (ou masquées pour s'entraîner à les retrouver).
function lineText(text, blank) {
  const p = el('p', 'dl-text');
  let last = 0;
  for (const m of text.matchAll(/\[\[(.+?)\]\]/g)) {
    p.append(text.slice(last, m.index));
    if (blank) {
      const b = el('span', 'blank');
      b.style.minWidth = Math.min(Math.max(m[1].length, 6), 24) + 'ch';
      b.setAttribute('role', 'img');
      b.setAttribute('aria-label', 'expression à retrouver');
      p.append(b);
    } else {
      p.append(el('mark', null, m[1]));
    }
    last = m.index + m[0].length;
  }
  p.append(text.slice(last));
  return p;
}

function heardBlock(i, text) {
  const box = el('div', 'dl-heard');
  const said = G.heard[i] || '';
  const t = el('p', 'dl-said');
  t.id = 'dl-heard-' + i;
  t.textContent = said ? 'Vous : ' + said : (G.waiting && G.pos === i ? 'À vous… parlez, puis touchez « Suivant ».' : '');
  box.append(t);
  if (said && !(G.waiting && G.pos === i)) {
    const got = el('p', 'dl-check');
    pieces(text).forEach((x) => {
      const ok = norm(said).includes(norm(x));
      const s = el('span', ok ? 'ok' : 'ko', (ok ? '✓ ' : '✗ ') + x);
      got.append(s, ' ');
    });
    box.append(got);
  }
  return box;
}

function listenFor(i) {
  if (!canListen) return;
  if (!G.rec) {
    G.rec = createRecognizer({
      onText: (fin, interim) => {
        G.heard[G.pos] = (fin + interim).trim();
        const n = document.getElementById('dl-heard-' + G.pos);
        if (n) n.textContent = 'Vous : ' + G.heard[G.pos];
      },
      onState: () => {},
      onError: () => {},
    });
  }
  G.rec.start('');
  G.heard[i] = '';
}

async function run(from, rerender) {
  const d = DB.lessons.find((l) => l.num === G.num).dialogue;
  G.running = true;
  G.waiting = false;
  for (let i = from; i < d.lines.length; i++) {
    if (!G.running || !onPage()) return;
    G.pos = i;
    const line = d.lines[i];
    if (G.role && line.who === G.role) {
      // Votre réplique : l'app écoute et attend « Suivant ».
      G.waiting = true;
      listenFor(i);
      rerender();
      focusLine(i);
      return;
    }
    rerender();
    focusLine(i);
    const ok = await say(line.text, who(line));
    if (!ok) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  G.running = false;
  G.pos = -1;
  if (onPage()) rerender();
}

function next(rerender) {
  if (G.rec && G.rec.on) G.rec.stop();
  G.waiting = false;
  run(G.pos + 1, rerender);
}

function focusLine(i) {
  const n = document.getElementById('dl-' + i);
  if (n && n.scrollIntoView) n.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function renderOne(view, L, rerender) {
  const d = L.dialogue;
  const names = { a: d.a, b: d.b };
  view.append(el('h1', 'page-title', d.title));
  view.append(el('p', 'lead', lessonName(L.num) + (d.subtitle ? ' · ' + d.subtitle : '')));

  const card = el('section', 'card');
  const roles = el('div', 'chips');
  chipGroup(roles, [
    { value: '', label: 'Écouter' },
    { value: 'a', label: 'Je suis ' + d.a },
    { value: 'b', label: 'Je suis ' + d.b },
  ], G.role, (v) => { stopAll(); G.role = v; G.pos = -1; G.heard = {}; rerender(); }, 'Mode');
  card.append(roles);
  if (G.role) {
    card.append(el('p', 'method', canListen
      ? 'L’app dit les répliques de ' + names[G.role === 'a' ? 'b' : 'a'] + '. À votre tour, dites votre réplique à voix haute : elle est transcrite et l’app vérifie les expressions.'
      : 'L’app dit les répliques de ' + names[G.role === 'a' ? 'b' : 'a'] + '. À votre tour, dites votre réplique à voix haute, puis touchez « Suivant ».'));
    const hide = el('label', 'dl-toggle');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = G.hide;
    cb.addEventListener('change', () => { G.hide = cb.checked; rerender(); });
    hide.append(cb, ' Masquer les expressions de mes répliques');
    card.append(hide);
  }
  const act = el('div', 'actions start');
  if (G.running) {
    if (G.waiting) act.append(button('Suivant', 'btn primary', () => next(rerender)));
    act.append(button('Arrêter', 'btn', () => { stopAll(); rerender(); }));
  } else {
    const started = G.pos >= 0;
    act.append(button(G.role ? (started ? 'Reprendre' : 'Commencer') : (started ? 'Reprendre' : 'Tout écouter'), 'btn primary', () => run(Math.max(G.pos, 0), rerender)));
    if (started || Object.keys(G.heard).length) act.append(button('Recommencer', 'btn', () => { reset(G.num); run(0, rerender); }));
  }
  if (!canSpeak()) act.append(el('p', 'note', 'Ce navigateur ne lit pas le texte à voix haute.'));
  card.append(act);
  view.append(card);

  const list = el('div', 'dl-list');
  d.lines.forEach((line, i) => {
    const mine = G.role && line.who === G.role;
    const row = el('article', 'dl-line who-' + line.who + (i === G.pos ? ' now' : '') + (mine ? ' mine' : ''));
    row.id = 'dl-' + i;
    const head = el('div', 'dl-head');
    head.append(el('b', 'dl-name', names[line.who] + (mine ? ' (vous)' : '')));
    const b = button('', 'icon-btn speak');
    b.append(icon('speaker'));
    b.setAttribute('aria-label', 'Écouter la réplique de ' + names[line.who]);
    b.hidden = !canSpeak();
    b.addEventListener('click', () => { stopAll(); rerender(); say(line.text, who(line)); });
    head.append(b);
    const blank = mine && G.hide && !(G.heard[i] && !(G.waiting && G.pos === i));
    row.append(head, lineText(line.text, blank));
    if (mine && (G.heard[i] !== undefined || (G.waiting && G.pos === i))) row.append(heardBlock(i, line.text));
    list.append(row);
  });
  view.append(list);

  const sec = el('section', 'group');
  sec.append(el('h2', 'group-title', 'Les expressions du dialogue'));
  const box = el('div', 'list');
  d.uses.map((id) => DB.items.get(id)).filter(Boolean).forEach((it) => box.append(entryNode(it, (id) => { rerender(); keepInView(id); })));
  sec.append(box);
  view.append(sec);
}
