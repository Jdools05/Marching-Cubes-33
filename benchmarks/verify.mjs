// Automated correctness verification: compares Blood Wasm output against pure JS reference
// across all 256 cube indices (MC + MC33), asymmetric MC33 ambiguities, non-cubic grids,
// slabbed large grids, AND the marching-cubes-core.js runtime dispatcher.

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

const jsCore = await import(`file://${repoRoot}/static/marching-cubes-core.js`);
const wasmBytes = readFileSync(resolve(repoRoot, 'static/mc_wasm.wasm'));

// Confirm JS fallback works before initWasm()
if (jsCore.isWasmReady()) {
    throw new Error('Expected Wasm to not be initialized yet');
}

const jsRef = {
    marchingCubesChunk: jsCore.marchingCubesChunkJS,
    marchingCubes33Chunk: jsCore.marchingCubes33ChunkJS,
    countVoxelsChunk: jsCore.countVoxelsChunkJS,
};

await jsCore.initWasm(wasmBytes);
if (!jsCore.isWasmReady()) {
    throw new Error('Expected Wasm to be ready after initWasm()');
}

function maxDiff(a, b) {
    if (a.length !== b.length) return Infinity;
    let m = 0;
    for (let i = 0; i < a.length; i++) {
        const d = Math.abs(a[i] - b[i]);
        if (d > m) m = d;
    }
    return m;
}

function assertClose(label, a, b, eps = 1e-4) {
    if (a.length !== b.length) {
        throw new Error(`${label}: length mismatch (js=${a.length}, wasm=${b.length})`);
    }
    const d = maxDiff(a, b);
    if (d > eps || Number.isNaN(d)) {
        throw new Error(`${label}: max diff ${d} > ${eps}`);
    }
    return d;
}

// 1. All 256 single-cell cube configurations for MC, MC33, and Voxel Counting (through dispatcher)
let mcMaxPos = 0, mcMaxNorm = 0;
let mc33MaxPos = 0, mc33MaxNorm = 0;

for (let ci = 0; ci < 256; ci++) {
    const data = new Float32Array(8);
    for (let i = 0; i < 8; i++) data[i] = (ci & (1 << i)) ? 0.0 : 1.0;

    const params = { data, sizeX: 2, sizeY: 2, sizeZ: 2, isoLevel: 0.5, cellSize: 1, center: false, zStart: 0, zEnd: 1 };

    const jsMc = jsRef.marchingCubesChunk(params);
    const wMc = jsCore.marchingCubesChunk(params);
    mcMaxPos = Math.max(mcMaxPos, assertClose(`MC case ${ci} pos`, jsMc.positions, wMc.positions));
    mcMaxNorm = Math.max(mcMaxNorm, assertClose(`MC case ${ci} norm`, jsMc.normals, wMc.normals));

    const jsMc33 = jsRef.marchingCubes33Chunk(params);
    const wMc33 = jsCore.marchingCubes33Chunk(params);
    mc33MaxPos = Math.max(mc33MaxPos, assertClose(`MC33 case ${ci} pos`, jsMc33.positions, wMc33.positions));
    mc33MaxNorm = Math.max(mc33MaxNorm, assertClose(`MC33 case ${ci} norm`, jsMc33.normals, wMc33.normals));

    const vParams = { data, sizeX: 2, sizeY: 2, sizeZ: 2, threshold: 0.5, zStart: 0, zEnd: 2 };
    const jsVox = jsRef.countVoxelsChunk(vParams);
    const wVox = jsCore.countVoxelsChunk(vParams);
    assertClose(`Voxel case ${ci}`, jsVox.activeVoxels, wVox.activeVoxels, 0);
}
console.log(`PASS: all 256 cube cases (MC maxPos=${mcMaxPos.toExponential(2)} maxNorm=${mcMaxNorm.toExponential(2)}, MC33 maxPos=${mc33MaxPos.toExponential(2)} maxNorm=${mc33MaxNorm.toExponential(2)})`);

// 2. Asymmetric ambiguous MC33 values + centered=true + cellSize=2.5
for (let ci = 0; ci < 256; ci++) {
    const data = new Float32Array(8);
    for (let i = 0; i < 8; i++) {
        data[i] = (ci & (1 << i)) ? (0.3 - 0.1 * (i % 3)) : (0.7 + 0.1 * (i % 3));
    }
    const params = { data, sizeX: 2, sizeY: 2, sizeZ: 2, isoLevel: 0.5, cellSize: 2.5, center: true, zStart: 0, zEnd: 1 };
    const jsMc33 = jsRef.marchingCubes33Chunk(params);
    const wMc33 = jsCore.marchingCubes33Chunk(params);
    assertClose(`MC33 asym case ${ci} pos`, jsMc33.positions, wMc33.positions, 1e-4);
    assertClose(`MC33 asym case ${ci} norm`, jsMc33.normals, wMc33.normals, 1e-4);
}
console.log('PASS: all 256 asymmetric MC33 cases (cellSize=2.5, center=true)');

// 3. Multi-cell non-cubic grid (23 x 19 x 29) with pseudo-random values
const sx = 23, sy = 19, sz = 29;
const bigData = new Float32Array(sx * sy * sz);
let seed = 1337;
for (let i = 0; i < bigData.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = seed / 4294967296;
    bigData[i] = Math.abs(v - 0.5) < 1e-4 ? v + 2e-4 : v;
}

const gParams = { data: bigData, sizeX: sx, sizeY: sy, sizeZ: sz, isoLevel: 0.5, cellSize: 1.0, center: true, zStart: 0, zEnd: sz - 1 };
const gvParams = { data: bigData, sizeX: sx, sizeY: sy, sizeZ: sz, threshold: 0.5, zStart: 0, zEnd: sz };

assertClose('Non-cubic voxel', jsRef.countVoxelsChunk(gvParams).activeVoxels, jsCore.countVoxelsChunk(gvParams).activeVoxels, 0);
const gJsMc = jsRef.marchingCubesChunk(gParams);
const gWM = jsCore.marchingCubesChunk(gParams);
const d1 = assertClose('Non-cubic MC pos', gJsMc.positions, gWM.positions, 1e-3);
const d2 = assertClose('Non-cubic MC norm', gJsMc.normals, gWM.normals, 1e-3);

const gJsMc33 = jsRef.marchingCubes33Chunk(gParams);
const gWM33 = jsCore.marchingCubes33Chunk(gParams);
const d3 = assertClose('Non-cubic MC33 pos', gJsMc33.positions, gWM33.positions, 1e-3);
const d4 = assertClose('Non-cubic MC33 norm', gJsMc33.normals, gWM33.normals, 1e-3);
console.log(`PASS: non-cubic ${sx}x${sy}x${sz} grid (MC tris=${gWM.positions.length/9} maxPos=${d1.toExponential(2)} maxNorm=${d2.toExponential(2)}, MC33 tris=${gWM33.positions.length/9} maxPos=${d3.toExponential(2)} maxNorm=${d4.toExponential(2)})`);

// 4. Verify slabbed Z-range path (triggers > 2MB scratch cap on 65^3 random grid)
const s65 = 65;
const d65 = new Float32Array(s65 * s65 * s65);
for (let i = 0; i < d65.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = seed / 4294967296;
    d65[i] = Math.abs(v - 0.5) < 1e-4 ? v + 2e-4 : v;
}
const p65 = { data: d65, sizeX: s65, sizeY: s65, sizeZ: s65, isoLevel: 0.5, cellSize: 1.0, center: true, zStart: 0, zEnd: s65 - 1 };
const pv65 = { data: d65, sizeX: s65, sizeY: s65, sizeZ: s65, threshold: 0.5, zStart: 0, zEnd: s65 };
assertClose('65^3 voxel (slabbed)', jsRef.countVoxelsChunk(pv65).activeVoxels, jsCore.countVoxelsChunk(pv65).activeVoxels, 0);
const m65js = jsRef.marchingCubesChunk(p65);
const m65w = jsCore.marchingCubesChunk(p65);
assertClose('65^3 MC pos (slabbed)', m65js.positions, m65w.positions, 1e-3);
assertClose('65^3 MC norm (slabbed)', m65js.normals, m65w.normals, 1e-3);
const m33_65js = jsRef.marchingCubes33Chunk(p65);
const m33_65w = jsCore.marchingCubes33Chunk(p65);
assertClose('65^3 MC33 pos (slabbed)', m33_65js.positions, m33_65w.positions, 1e-3);
assertClose('65^3 MC33 norm (slabbed)', m33_65js.normals, m33_65w.normals, 1e-3);
console.log(`PASS: 65^3 slabbed random grid (MC tris=${m65w.positions.length/9}, MC33 tris=${m33_65w.positions.length/9}, wasmMem=${(jsCore.getWasmMemoryBytes()/1048576).toFixed(2)} MB)`);

// 5. Partial Z-slice chunk (simulating Web Worker slice boundary)
const pSub = { data: d65, sizeX: s65, sizeY: s65, sizeZ: s65, isoLevel: 0.5, cellSize: 1.0, center: true, zStart: 17, zEnd: 35 };
const pvSub = { data: d65, sizeX: s65, sizeY: s65, sizeZ: s65, threshold: 0.5, zStart: 17, zEnd: 35 };
assertClose('Sub-chunk voxel', jsRef.countVoxelsChunk(pvSub).activeVoxels, jsCore.countVoxelsChunk(pvSub).activeVoxels, 0);
assertClose('Sub-chunk MC pos', jsRef.marchingCubesChunk(pSub).positions, jsCore.marchingCubesChunk(pSub).positions, 1e-3);
assertClose('Sub-chunk MC norm', jsRef.marchingCubesChunk(pSub).normals, jsCore.marchingCubesChunk(pSub).normals, 1e-3);
assertClose('Sub-chunk MC33 pos', jsRef.marchingCubes33Chunk(pSub).positions, jsCore.marchingCubes33Chunk(pSub).positions, 1e-3);
assertClose('Sub-chunk MC33 norm', jsRef.marchingCubes33Chunk(pSub).normals, jsCore.marchingCubes33Chunk(pSub).normals, 1e-3);
console.log('PASS: partial Z-slice worker chunk boundary parity');

// 6. Empty output edge case (all above isoLevel)
const flat = new Float32Array(1000).fill(1.0);
const emptyMc = jsCore.marchingCubesChunk({ data: flat, sizeX: 10, sizeY: 10, sizeZ: 10, isoLevel: 0.5, cellSize: 1, center: true, zStart: 0, zEnd: 9 });
const emptyMc33 = jsCore.marchingCubes33Chunk({ data: flat, sizeX: 10, sizeY: 10, sizeZ: 10, isoLevel: 0.5, cellSize: 1, center: true, zStart: 0, zEnd: 9 });
const emptyVox = jsCore.countVoxelsChunk({ data: flat, sizeX: 10, sizeY: 10, sizeZ: 10, threshold: 2.0, zStart: 0, zEnd: 10 });
if (emptyMc.positions.length !== 0 || emptyMc33.positions.length !== 0 || emptyVox.activeVoxels.length !== 0) {
    throw new Error('Expected empty outputs');
}
console.log('PASS: empty output edge cases');

console.log('ALL CORRECTNESS CHECKS PASSED!');
