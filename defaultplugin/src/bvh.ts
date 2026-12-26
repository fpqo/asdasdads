export type Bvh = {
    pos: Float32Array,
    order: Uint32Array,
    box: Float32Array,
    start: Int32Array,
    count: Int32Array,
    right: Int32Array
};

export type RayHit = { distance: number, tri: number, u: number, v: number };

const LEAF = 6;

function select(order: Uint32Array, key: Float32Array, axis: number, lo: number, hi: number, k: number) {
    let l = lo, r = hi - 1;
    while (r > l) {
        const pivot = key[order[(l + r) >> 1] * 3 + axis];
        let i = l, j = r;
        while (i <= j) {
            while (key[order[i] * 3 + axis] < pivot) i++;
            while (key[order[j] * 3 + axis] > pivot) j--;
            if (i <= j) {
                const t = order[i];
                order[i] = order[j];
                order[j] = t;
                i++;
                j--;
            }
        }
        if (k <= j) r = j;
        else if (k >= i) l = i;
        else break;
    }
}

export function buildBvh(pos: Float32Array): Bvh {
    const n = Math.floor(pos.length / 9);
    const order = new Uint32Array(n);
    const center = new Float32Array(n * 3);
    for (let t = 0; t < n; t++) {
        order[t] = t;
        for (let a = 0; a < 3; a++) center[t * 3 + a] = (pos[t * 9 + a] + pos[t * 9 + 3 + a] + pos[t * 9 + 6 + a]) / 3;
    }
    const cap = 2 * Math.ceil(n / 3) + 1;
    const box = new Float32Array(cap * 6);
    const start = new Int32Array(cap), count = new Int32Array(cap), right = new Int32Array(cap);
    let used = 0;
    const build = (lo: number, hi: number): number => {
        const node = used++;
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
        for (let i = lo; i < hi; i++) {
            const t = order[i];
            for (let k = 0; k < 9; k += 3) {
                const x = pos[t * 9 + k], y = pos[t * 9 + k + 1], z = pos[t * 9 + k + 2];
                if (x < x0) x0 = x; if (x > x1) x1 = x;
                if (y < y0) y0 = y; if (y > y1) y1 = y;
                if (z < z0) z0 = z; if (z > z1) z1 = z;
            }
            const cx = center[t * 3], cy = center[t * 3 + 1], cz = center[t * 3 + 2];
            if (cx < cx0) cx0 = cx; if (cx > cx1) cx1 = cx;
            if (cy < cy0) cy0 = cy; if (cy > cy1) cy1 = cy;
            if (cz < cz0) cz0 = cz; if (cz > cz1) cz1 = cz;
        }
        box.set([x0, y0, z0, x1, y1, z1], node * 6);
        if (hi - lo <= LEAF) {
            start[node] = lo;
            count[node] = hi - lo;
            return node;
        }
        const dx = cx1 - cx0, dy = cy1 - cy0, dz = cz1 - cz0;
        const axis = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2;
        const mid = (lo + hi) >> 1;
        select(order, center, axis, lo, hi, mid);
        count[node] = 0;
        build(lo, mid);
        right[node] = build(mid, hi);
        return node;
    };
    if (n) build(0, n);
    return { pos, order, box, start, count, right };
}

export function raycastBvh(bvh: Bvh, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): RayHit[] {
    const hits: RayHit[] = [];
    if (!bvh.order.length) return hits;
    const tiny = (d: number) => Math.abs(d) < 1e-12 ? (d < 0 ? -1e-12 : 1e-12) : d;
    const ix = 1 / tiny(dx), iy = 1 / tiny(dy), iz = 1 / tiny(dz);
    const { pos, order, box, start, count, right } = bvh;
    const stack = [0];
    while (stack.length) {
        const node = stack.pop()!;
        const b = node * 6;
        let t0 = (box[b] - ox) * ix, t1 = (box[b + 3] - ox) * ix;
        let near = Math.min(t0, t1), far = Math.max(t0, t1);
        t0 = (box[b + 1] - oy) * iy; t1 = (box[b + 4] - oy) * iy;
        near = Math.max(near, Math.min(t0, t1)); far = Math.min(far, Math.max(t0, t1));
        t0 = (box[b + 2] - oz) * iz; t1 = (box[b + 5] - oz) * iz;
        near = Math.max(near, Math.min(t0, t1)); far = Math.min(far, Math.max(t0, t1));
        if (far < Math.max(near, 0)) continue;
        if (count[node] === 0) {
            stack.push(right[node], node + 1);
            continue;
        }
        for (let i = start[node], end = start[node] + count[node]; i < end; i++) {
            const t = order[i], p = t * 9;
            const ax = pos[p], ay = pos[p + 1], az = pos[p + 2];
            const e1x = pos[p + 3] - ax, e1y = pos[p + 4] - ay, e1z = pos[p + 5] - az;
            const e2x = pos[p + 6] - ax, e2y = pos[p + 7] - ay, e2z = pos[p + 8] - az;
            const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
            const det = e1x * px + e1y * py + e1z * pz;
            if (Math.abs(det) < 1e-12) continue;
            const inv = 1 / det;
            const sx = ox - ax, sy = oy - ay, sz = oz - az;
            const u = (sx * px + sy * py + sz * pz) * inv;
            if (u < 0 || u > 1) continue;
            const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
            const v = (dx * qx + dy * qy + dz * qz) * inv;
            if (v < 0 || u + v > 1) continue;
            const distance = (e2x * qx + e2y * qy + e2z * qz) * inv;
            if (distance < 0) continue;
            hits.push({ distance, tri: t, u, v });
        }
    }
    return hits.sort((a, b) => a.distance - b.distance);
}
