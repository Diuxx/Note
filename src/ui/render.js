import { groupNotes, localDateKey } from '../../resources/js/notes.js';
import { highlightCode } from '../../resources/js/highlight.js';

export const priorities = { normal: 'Normale', info: 'Information', important: 'Prioritaire', critical: 'Critique' };
export const element = id => document.getElementById(id);
export function node(tag, className = '', text) {
  const value = document.createElement(tag); value.className = className;
  if (text !== undefined) value.textContent = text;
  return value;
}
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('nz-icon'); svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', `/nicolabz/icons/icons.svg#${name}`); svg.append(use); return svg;
}
function button(label, action, iconName) {
  const value = node('button', 'nz-button nz-button-secondary', iconName ? undefined : label);
  value.type = 'button'; value.addEventListener('click', action);
  if (iconName) { value.classList.add('nz-icon-button'); value.setAttribute('aria-label', label); value.append(icon(iconName)); }
  return value;
}

export function renderNotes(records, search, actions) {
  const active = records.filter(note => !note.deleted);
  const groups = groupNotes(active, { search, order: 'asc' });
  const fragment = document.createDocumentFragment();
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  const formatter = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'long', year: 'numeric' });
  for (const [date, notes] of [...groups].sort(([a], [b]) => b.localeCompare(a))) {
    const section = node('section', 'nz-day');
    const prefix = date === localDateKey() ? 'Aujourd’hui · ' : date === localDateKey(yesterday) ? 'Hier · ' : '';
    section.append(node('h2', '', prefix + formatter.format(new Date(`${date}T12:00:00`))));
    for (const note of notes) {
      const card = node('article', 'nz-note'); card.dataset.noteId = note.id;
      const meta = node('div', 'nz-note-meta');
      const time = node('time', '', new Intl.DateTimeFormat('fr', { hour: '2-digit', minute: '2-digit' }).format(new Date(note.createdAt)) +
        (note.type === 'code' ? ` · ${note.language}` : note.type === 'task' ? ' · Tâche' : ''));
      time.dateTime = note.createdAt; meta.append(time);
      if (note.conflictOf) meta.append(node('span', 'nz-badge', 'Version conservée'));
      if (note.importance !== 'normal') meta.append(node('span', `nz-badge nz-priority-${note.importance}`, priorities[note.importance]));
      meta.append(button('Copier la note', () => actions.copy(note), 'copy'));
      const menu = node('details', 'nz-dropdown');
      const summary = node('summary', 'nz-button nz-button-secondary nz-icon-button');
      summary.setAttribute('aria-label', 'Actions de la note'); summary.append(icon('menu'));
      const panel = node('div', 'nz-dropdown-panel');
      panel.append(button('Modifier', () => actions.edit(note)), button('Supprimer', () => actions.remove(note)));
      menu.append(summary, panel); meta.append(menu); card.append(meta);
      if (note.type === 'code') {
        const pre = node('pre'); const code = node('code');
        code.innerHTML = highlightCode(note.content, note.language); pre.append(code); card.append(pre);
      } else if (note.type === 'task') {
        const label = node('label', 'nz-task'); const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.checked = note.completed;
        checkbox.addEventListener('change', () => actions.toggle(note, checkbox.checked));
        label.append(checkbox, node('span', 'nz-note-content', note.content)); card.append(label);
      } else card.append(node('div', 'nz-note-content', note.content));
      section.append(card);
    }
    fragment.append(section);
  }
  if (!groups.size) {
    const empty = node('div', 'nz-empty');
    empty.append(node('h2', '', search ? 'Aucune note trouvée' : 'Une place pour vos idées.'),
      node('p', '', search ? 'Essayez un autre mot.' : 'Une pensée, du code, une tâche. Votre journée commence ici.'));
    fragment.append(empty);
  }
  element('notes-list').replaceChildren(fragment);
  // One delegated handler avoids retaining a document listener per rendered note.
  element('count').textContent = `${active.length} note${active.length === 1 ? '' : 's'} · sauvegarde locale automatique`;
}
