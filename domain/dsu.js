// 并查集：用于按连续热区拓扑合并热格点。
// 两个热格点只要在同一单元的同一片 g>0 区域内连通，就合并；
// 仅在等阈鞍点（g=t）接触的两片热区不会合并。
export class DSU {
    constructor(n) {
        this.parent = Int32Array.from({ length: n }, (_, i) => i);
        this.size = new Float64Array(n);
    }
    find(x) {
        let root = x;
        while (this.parent[root] !== root)
            root = this.parent[root];
        while (this.parent[x] !== x) {
            const next = this.parent[x];
            this.parent[x] = root;
            x = next;
        }
        return root;
    }
    union(a, b) {
        const ra = this.find(a), rb = this.find(b);
        if (ra === rb)
            return;
        if (this.size[ra] < this.size[rb])
            [ra, rb] = [rb, ra];
        this.parent[rb] = ra;
        this.size[ra] += this.size[rb];
    }
}
