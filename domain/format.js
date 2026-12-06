export function number(value, places = 2) { return Number.isFinite(value) ? Number(value.toFixed(places)) : '—'; }
export function jsonFile(name, data, label = '下载 JSON') {
    return { name: `${name}.json`, body: JSON.stringify(data, null, 2), type: 'application/json', label };
}
export function svgFile(name, source, label = '下载 SVG') {
    return { name: `${name}.svg`, body: source, type: 'image/svg+xml', label };
}
export function csvCell(value) {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
export function csvFile(name, columns, rows, label = '下载 CSV') {
    const lines = [columns.map(csvCell).join(',')];
    for (const row of rows)
        lines.push(row.map(csvCell).join(','));
    return { name: `${name}.csv`, body: `﻿${lines.join('\r\n')}`, type: 'text/csv;charset=utf-8', label };
}
