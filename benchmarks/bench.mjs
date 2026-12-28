// Reproducible comparison benchmark for Voxel Counting, MC, and MC33 (Pure JS vs Blood Wasm).
// Runs each (algo, size, backend) in an isolated subprocess to report TRUE OS peak RSS (maxRSS),
// JS heap delta, output size, and Wasm linear memory footprint alongside median execution time.
//
// Usage: node benchmarks/bench.mjs [--max-size 129]

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

const args = process.argv.slice(2);
const getArg = (name, def) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : def;
};

// Child-process single-case runner
if (args.includes('--single')) {
    const backend = getArg('--backend', 'js');
    const algo = getArg('--algo', 'mc');
    const size = parseInt(getArg('--size', '65'), 10);

    class PerlinNoise {
        constructor(seed = 0) {
            const perm = new Uint8Array(256);
            for (let i = 0; i < 256; i++) perm[i] = i;
            let s = seed;
            const random = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
            for (let i = 255; i > 0; i--) {
                const j = Math.floor(random() * (i + 1));
                [perm[i], perm[j]] = [perm[j], perm[i]];
            }
            this.p = new Uint8Array(512);
            for (let i = 0; i < 256; i++) { this.p[i] = perm[i]; this.p[256 + i] = perm[i]; }
        }
        fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
        lerp(t, a, b) { return a + t * (b - a); }
        grad(hash, x, y, z) {
            const h = hash & 15;
            const u = h < 8 ? x : y;
            const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
            return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
        }
        noise(x, y, z) {
            const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
            x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
            const u = this.fade(x), v = this.fade(y), w = this.fade(z);
            const p = this.p;
            const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z;
            const B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
            return this.lerp(w,
                this.lerp(v,
                    this.lerp(u, this.grad(p[AA], x, y, z), this.grad(p[BA], x - 1, y, z)),
                    this.lerp(u, this.grad(p[AB], x, y - 1, z), this.grad(p[BB], x - 1, y - 1, z))),
                this.lerp(v,
                    this.lerp(u, this.grad(p[AA + 1], x, y, z - 1), this.grad(p[BA + 1], x - 1, y, z - 1)),
                    this.lerp(u, this.grad(p[AB + 1], x, y - 1, z - 1), this.grad(p[BB + 1], x - 1, y - 1, z - 1))));
        }
        noise01(x, y, z, f) { return (this.noise(x * f, y * f, z * f) + 1) * 0.5; }
    }

    const frequency = 0.05 + (0.1 / Math.log2(size + 1));
    const perlin = new PerlinNoise(42);
    const data = new Float32Array(size * size * size);
    let idx = 0;
    for (let z = 0; z < size; z++)
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++)
                data[idx++] = perlin.noise01(x, y, z, frequency);

    const core = await import(`file://${repoRoot}/static/marching-cubes-core.js`);
    let fn;
    if (backend === 'wasm') {
        await core.initWasm(readFileSync(resolve(repoRoot, 'static/mc_wasm.wasm')));
        fn = algo === 'voxel' ? core.countVoxelsChunk : algo === 'mc' ? core.marchingCubesChunk : core.marchingCubes33Chunk;
    } else {
        fn = algo === 'voxel' ? core.countVoxelsChunkJS : algo === 'mc' ? core.marchingCubesChunkJS : core.marchingCubes33ChunkJS;
    }

    const params = algo === 'voxel'
        ? { data, sizeX: size, sizeY: size, sizeZ: size, threshold: 0.5, zStart: 0, zEnd: size }
        : { data, sizeX: size, sizeY: size, sizeZ: size, isoLevel: 0.5, cellSize: 1, center: true, zStart: 0, zEnd: size - 1 };

    const runs = size <= 33 ? 5 : (size <= 65 ? 3 : 1);
    const gc = () => { if (typeof global.gc === 'function') global.gc(); };

    // Warmup for small/medium grids
    if (size <= 65) fn(params);

    const times = [];
    let outBytes = 0;
    let count = 0;
    let maxHeapDelta = 0;
    let lastResult = null;

    for (let r = 0; r < runs; r++) {
        lastResult = null;
        gc();
        const memBefore = process.memoryUsage();
        const t0 = performance.now();
        lastResult = fn(params);
        const t1 = performance.now();
        const memAfter = process.memoryUsage();
        times.push(t1 - t0);
        maxHeapDelta = Math.max(maxHeapDelta, memAfter.heapUsed - memBefore.heapUsed);
    }

    if (algo === 'voxel') {
        count = lastResult.activeVoxels.length / 3;
        outBytes = lastResult.activeVoxels.byteLength;
    } else {
        count = lastResult.positions.length / 9;
        outBytes = lastResult.positions.byteLength + lastResult.normals.byteLength;
    }

    times.sort((a, b) => a - b);
    const medianMs = times[Math.floor(times.length / 2)];
    const peakRssMB = process.resourceUsage().maxRSS / 1024;
    const wasmMemMB = backend === 'wasm' ? core.getWasmMemoryBytes() / 1048576 : 0;

    console.log(JSON.stringify({
        backend,
        algo,
        size,
        cubes: (size - 1) ** 3,
        count,
        inputMB: data.byteLength / 1048576,
        outputMB: outBytes / 1048576,
        medianMs,
        heapDeltaMB: maxHeapDelta / 1048576,
        wasmMemMB,
        peakRssMB,
    }));
    process.exit(0);
}

// Parent orchestrator
const maxSize = parseInt(getArg('--max-size', '129'), 10);
const sizes = [17, 33, 65, 129, 201].filter(s => s <= maxSize);
const algos = ['voxel', 'mc', 'mc33'];

function runOne(backend, algo, size) {
    const out = execFileSync(process.execPath, [
        '--expose-gc',
        fileURLToPath(import.meta.url),
        '--single',
        '--backend', backend,
        '--algo', algo,
        '--size', String(size),
    ], { encoding: 'utf8' });
    return JSON.parse(out.trim());
}

console.log('Algo  | Size  | Output MB | JS ms     | Wasm ms   | Speedup | JS HeapΔ  | Wasm HeapΔ | Wasm LinMem | JS PeakRSS | Wasm PeakRSS | RSS Saved');
console.log('------|-------|-----------|-----------|-----------|---------|-----------|------------|-------------|------------|--------------|----------');

for (const algo of algos) {
    for (const size of sizes) {
        const js = runOne('js', algo, size);
        const w = runOne('wasm', algo, size);
        if (js.count !== w.count) {
            throw new Error(`Count mismatch for ${algo} ${size}^3: js=${js.count} wasm=${w.count}`);
        }
        const speedup = js.medianMs / w.medianMs;
        const rssSaved = js.peakRssMB - w.peakRssMB;
        console.log(
            `${algo.padEnd(5)} | ${String(size).padStart(3)}^3 | ${w.outputMB.toFixed(2).padStart(9)} | ` +
            `${js.medianMs.toFixed(2).padStart(9)} | ${w.medianMs.toFixed(2).padStart(9)} | ` +
            `${(speedup.toFixed(1) + 'x').padStart(7)} | ${(js.heapDeltaMB.toFixed(2) + ' MB').padStart(9)} | ` +
            `${(w.heapDeltaMB.toFixed(2) + ' MB').padStart(10)} | ${(w.wasmMemMB.toFixed(2) + ' MB').padStart(11)} | ` +
            `${(js.peakRssMB.toFixed(1) + ' MB').padStart(10)} | ${(w.peakRssMB.toFixed(1) + ' MB').padStart(12)} | ` +
            `${(rssSaved >= 0 ? '-' : '+') + Math.abs(rssSaved).toFixed(1) + ' MB'}`
        );
    }
}
