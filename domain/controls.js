export function controls(state) {
    const { width, height } = state.result.spec;
    const numeric = (label, axis, size) => ({ label, value: String(state.options[axis] ?? 0), options: Array.from({ length: size }, (_, i) => [String(i), String(i)]), run: value => { state.options[axis] = Number(value); state.view = 'pixel'; } });
    return [numeric('列', 'x', width), numeric('行', 'y', height)];
}
