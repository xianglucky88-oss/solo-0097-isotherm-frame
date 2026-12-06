// 无浏览器环境下的界面冒烟测试：桩最小 DOM/Canvas，导入真实 ui/lag/app.js，
// 跑通装配、点格、校样切换与 PNG 下载路径，捕获引用/渲染异常。
import assert from 'node:assert/strict';

class Ctx2D {
    constructor(canvas) { this.canvas = canvas; }
    fillRect() { } roundRect() { } beginPath() { } moveTo() { } arcTo() { } closePath() { } fill() { } stroke() { } arc() { } fillText() { }
    measureText(text) { return { width: text.length * 7 }; }
    getImageData(x, y, w, h) { return { data: new Uint8Array(w * h * 4) }; }
    fillStyle = ''; strokeStyle = ''; font = ''; lineWidth = 0;
}

class Canvas {
    constructor() { this.width = 0; this.height = 0; this.onclick = null; }
    getContext() { return new Ctx2D(this); }
    getBoundingClientRect() { return { left: 0, top: 0, width: 300, height: 600 }; }
}

class Node {
    constructor(tag) { this.tag = tag; this.children = []; this.textContent = ''; this.innerHTML = ''; this.onclick = null; this.onchange = null; this.oninput = null; this.className = ''; this.value = ''; this.type = ''; this.min = ''; this.max = ''; }
    append(...kids) { for (const k of kids) if (k) this.children.push(k); return kids[0]; }
    replaceChildren(...kids) { this.children = [...kids]; }
}

const registry = new Map();
const canvasNode = new Canvas();
registry.set('#lag-canvas', canvasNode);
function getNode(sel) {
    if (!registry.has(sel))
        registry.set(sel, new Node(sel));
    return registry.get(sel);
}
globalThis.document = {
    createElement: tag => tag === 'canvas' ? new Canvas() : new Node(tag),
    querySelector: getNode
};
globalThis.window = { document: globalThis.document };
globalThis.URL = { createObjectURL: () => 'blob:stub', revokeObjectURL: () => {} };
globalThis.Blob = class { constructor(parts) { this.parts = parts; } };

const downloads = [];
globalThis.__downloadCapture = file => downloads.push(file);

await import('../ui/lag/app.js');

assert.ok(getNode('#lag-regions').children.length === 1, '测区表应渲染。');
assert.ok(getNode('#lag-inspector').children[0].children.length >= 2, '点格面板应渲染。');
assert.ok(getNode('#lag-frame').children[0].children.length >= 2, '单帧面板应渲染。');
const canvas = getNode('#lag-canvas');
assert.ok(canvas.width > 0 && canvas.height > 0, '仪表盘画布应有尺寸。');
// 模拟点击画布（单格工单，命中第一行）。
canvas.onclick({ clientX: 30, clientY: 100 });

// 同屏幕 PNG 下载。
getNode('#download-screen').onclick();
assert.equal(downloads.length, 1, '应产生一个下载文件。');
const screen = downloads[0];
assert.equal(screen.name, 'lag-dashboard-acceptance.png');
const png = Buffer.from(screen.body);
assert.equal(png.toString('ascii', 12, 16), 'IHDR', '下载体应为 PNG。');
assert.ok(png.length > 1000, 'PNG 应有实质内容。');

console.log('ok | smoke | 界面装配、点格与同屏幕 PNG 下载路径正常');
