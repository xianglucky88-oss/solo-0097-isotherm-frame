export function controls(state) {
    const { width, height } = state.result.spec;
    const numeric = (label, axis, size) => ({ label, value: String(state.options[axis] ?? 0), options: Array.from({ length: size }, (_, i) => [String(i), String(i)]), run: value => { state.options[axis] = Number(value); state.view = state.result.signing ? 'trace' : 'pixel'; } });
    const list = [numeric('列', 'x', width), numeric('行', 'y', height)];
    if (state.view === 'trace' && state.result.signing?.solvable) {
        const count = state.result.signing.compatible.length;
        list.push({
            label: '相容档组',
            value: String(state.options.gearIndex ?? ''),
            options: [['', '三级叠图'], ...Array.from({ length: count }, (_, i) => [String(i), `档组 ${i}`])],
            run: value => { state.options.gearIndex = value === '' ? null : Number(value); },
        });
    }
    return list;
}
