import { L } from "./i18n";
const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

function crc32(data: Uint8Array) {
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d: Date) {
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time, date };
}

export type RawEntry = { path: string, name: Uint8Array, method: number, flags: number, time: number, date: number, crc: number, size: number, bytes: Uint8Array };

export type ZipItem = { path: string, data: Uint8Array | string } | RawEntry;

export function readZip(buf: Uint8Array): RawEntry[] {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let end = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
        if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw new Error(L("This file is not a zip."));
    const count = view.getUint16(end + 10, true);
    let p = view.getUint32(end + 16, true);
    if (count === 0xffff || p === 0xffffffff) throw new Error(L("Zip64 is not supported."));
    const dec = new TextDecoder();
    const out: RawEntry[] = [];
    for (let i = 0; i < count; i++) {
        if (view.getUint32(p, true) !== 0x02014b50) throw new Error(L("The zip is damaged."));
        const flags = view.getUint16(p + 8, true);
        const method = view.getUint16(p + 10, true);
        const time = view.getUint16(p + 12, true), date = view.getUint16(p + 14, true);
        const crc = view.getUint32(p + 16, true);
        const csize = view.getUint32(p + 20, true), size = view.getUint32(p + 24, true);
        const nameLen = view.getUint16(p + 28, true), extraLen = view.getUint16(p + 30, true), commentLen = view.getUint16(p + 32, true);
        const offset = view.getUint32(p + 42, true);
        if (csize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new Error(L("Zip64 is not supported."));
        const name = buf.slice(p + 46, p + 46 + nameLen);
        if (view.getUint32(offset, true) !== 0x04034b50) throw new Error(L("The zip is damaged."));
        const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
        out.push({ path: dec.decode(name).replace(/\\/g, "/"), name, method, flags, time, date, crc, size, bytes: buf.subarray(start, start + csize) });
        p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
}

export async function entryBytes(e: RawEntry) {
    if (e.method === 0) return e.bytes;
    if (e.method !== 8) return null;
    const stream = new Blob([e.bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function zip(files: ZipItem[]) {
    const enc = new TextEncoder();
    const now = dosTime(new Date());
    const parts: Uint8Array[] = [];
    const central: Uint8Array[] = [];
    let offset = 0;

    for (const f of files) {
        const raw = "bytes" in f ? f : null;
        const name = raw ? raw.name : enc.encode(f.path);
        const data = raw ? raw.bytes : typeof (f as { data: Uint8Array | string }).data === "string" ? enc.encode((f as { data: string }).data) : (f as { data: Uint8Array }).data;
        const crc = raw ? raw.crc : crc32(data);
        const size = raw ? raw.size : data.length;
        const method = raw ? raw.method : 0;
        const flags = raw ? raw.flags & ~0x8 : 0x0800;
        const time = raw ? raw.time : now.time, date = raw ? raw.date : now.date;

        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(6, flags, true);
        local.setUint16(8, method, true);
        local.setUint16(10, time, true);
        local.setUint16(12, date, true);
        local.setUint32(14, crc, true);
        local.setUint32(18, data.length, true);
        local.setUint32(22, size, true);
        local.setUint16(26, name.length, true);
        local.setUint16(28, 0, true);
        parts.push(new Uint8Array(local.buffer), name, data);

        const cd = new DataView(new ArrayBuffer(46));
        cd.setUint32(0, 0x02014b50, true);
        cd.setUint16(4, 20, true);
        cd.setUint16(6, 20, true);
        cd.setUint16(8, flags, true);
        cd.setUint16(10, method, true);
        cd.setUint16(12, time, true);
        cd.setUint16(14, date, true);
        cd.setUint32(16, crc, true);
        cd.setUint32(20, data.length, true);
        cd.setUint32(24, size, true);
        cd.setUint16(28, name.length, true);
        cd.setUint32(42, offset, true);
        central.push(new Uint8Array(cd.buffer), name);

        offset += 30 + name.length + data.length;
    }

    const cdSize = central.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);

    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of all) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}
