import { navigation } from './navigation.js';
import { metrics } from './metrics.js';
import { records } from './records.js';
import { proof } from './proof.js';
import { exportsPanel } from './exports.js';

export function draw(product, state, select) {
    const isCycle = state.result?.kind === 'cycle';
    const views = isCycle ? product.cycleViews : product.views;
    const view = views.find(item => item.id === state.view) ?? views[0];
    const result = view.read(state.result, state.options);
    navigation(views, view.id, select);
    document.querySelector('#view-title').textContent = view.label;
    document.querySelector('#notice').textContent = state.message;
    document.querySelector('#description').textContent = result.description ?? '';
    metrics(result.metrics ?? []);
    const onRow = (table, row) => {
        const drill = table?.drill;
        if (!drill)
            return;
        const key = row[drill.keyColumn];
        if (key === null || key === undefined || key === '—')
            return;
        state.options[drill.option] = String(key);
        select(drill.view);
    };
    records(result.columns ?? [], result.rows ?? [], result.tables ?? [], onRow);
    proof(result.art);
    exportsPanel(result.files ?? []);
}
