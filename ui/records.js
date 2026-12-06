import { element } from './dom.js';

function buildTable(columns, rows, table, onRow) {
    const tableNode = element('table');
    const header = tableNode.createTHead().insertRow();
    for (const label of columns) {
        const heading = element('th', label);
        heading.scope = 'col';
        header.append(heading);
    }
    const body = tableNode.createTBody();
    rows.forEach((row, rowIndex) => {
        const entry = body.insertRow();
        for (const cell of row)
            entry.append(element('td', cell ?? '—'));
        if (table?.drill && onRow) {
            entry.classList?.add?.('clickable-row');
            entry.tabIndex = 0;
            entry.setAttribute('aria-label', `点查第 ${rowIndex + 1} 行`);
            entry.onclick = () => onRow(table, row, rowIndex);
        }
    });
    return tableNode;
}

export function records(columns = [], rows = [], tables = [], onRow) {
    const host = document.querySelector('#records');
    host.replaceChildren();
    if (tables.length) {
        for (const table of tables) {
            const section = element('section', table.title ? undefined : '');
            section.className = 'record-block';
            if (table.title) {
                const heading = element('h3', table.title);
                heading.className = 'record-title';
                section.append(heading);
            }
            section.append(buildTable(table.columns ?? [], table.rows ?? [], table, onRow));
            host.append(section);
        }
        host.hidden = false;
        return;
    }
    host.hidden = columns.length === 0;
    if (columns.length)
        host.append(buildTable(columns, rows, null, onRow));
}
