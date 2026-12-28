// Blood WebAssembly loader and wrapper for Marching Cubes, MC33, and Voxel Counting.
// Zero-import standalone module compiled from wasm/src/mc_wasm.blood via Blood 0.0.25.

let wasmExports = null;
let wasmInitPromise = null;

// Reusable linear-memory buffers to avoid allocator churn and minimize Wasm heap growth.
let inputPtr = 0;
let inputCapBytes = 0;

let scratchAPtr = 0;
let scratchACapBytes = 0;

let scratchBPtr = 0;
let scratchBCapBytes = 0;

let slicesPtr = 0;
let slicesCapBytes = 0;

// Cap slab scratch per output buffer at 2 MB (4 MB combined for positions + normals)
// so Wasm linear memory stays compact even for very large grids (Wasm memory never shrinks).
const TARGET_SLAB_BYTES = 2 * 1024 * 1024;
const ALIGN = 16;

function ensureInput(byteLength) {
    if (byteLength <= inputCapBytes) return inputPtr;
    if (inputPtr !== 0) {
        wasmExports.blood_free(inputPtr, inputCapBytes);
    }
    const newPtr = wasmExports.blood_alloc(byteLength, ALIGN) >>> 0;
    if (newPtr === 0) {
        inputPtr = 0;
        inputCapBytes = 0;
        throw new Error(`Blood Wasm blood_alloc failed for input (${byteLength} bytes)`);
    }
    inputPtr = newPtr;
    inputCapBytes = byteLength;
    return inputPtr;
}

function ensureScratchA(byteLength) {
    if (byteLength <= scratchACapBytes) return scratchAPtr;
    if (scratchAPtr !== 0) {
        wasmExports.blood_free(scratchAPtr, scratchACapBytes);
    }
    const newPtr = wasmExports.blood_alloc(byteLength, ALIGN) >>> 0;
    if (newPtr === 0) {
        scratchAPtr = 0;
        scratchACapBytes = 0;
        throw new Error(`Blood Wasm blood_alloc failed for scratchA (${byteLength} bytes)`);
    }
    scratchAPtr = newPtr;
    scratchACapBytes = byteLength;
    return scratchAPtr;
}

function ensureScratchB(byteLength) {
    if (byteLength <= scratchBCapBytes) return scratchBPtr;
    if (scratchBPtr !== 0) {
        wasmExports.blood_free(scratchBPtr, scratchBCapBytes);
    }
    const newPtr = wasmExports.blood_alloc(byteLength, ALIGN) >>> 0;
    if (newPtr === 0) {
        scratchBPtr = 0;
        scratchBCapBytes = 0;
        throw new Error(`Blood Wasm blood_alloc failed for scratchB (${byteLength} bytes)`);
    }
    scratchBPtr = newPtr;
    scratchBCapBytes = byteLength;
    return scratchBPtr;
}

function ensureSlices(byteLength) {
    if (byteLength <= slicesCapBytes) return slicesPtr;
    if (slicesPtr !== 0) {
        wasmExports.blood_free(slicesPtr, slicesCapBytes);
    }
    const newPtr = wasmExports.blood_alloc(byteLength, ALIGN) >>> 0;
    if (newPtr === 0) {
        slicesPtr = 0;
        slicesCapBytes = 0;
        throw new Error(`Blood Wasm blood_alloc failed for slices (${byteLength} bytes)`);
    }
    slicesPtr = newPtr;
    slicesCapBytes = byteLength;
    return slicesPtr;
}

function copyInputData(data) {
    const f32 = data instanceof Float32Array ? data : new Float32Array(data);
    const bytes = f32.byteLength;
    const ptr = ensureInput(bytes);
    new Float32Array(wasmExports.memory.buffer, ptr, f32.length).set(f32);
    return ptr;
}

/**
 * Initialize the Blood WebAssembly module.
 * Pass `wasmBytes` (ArrayBuffer/Uint8Array) in Node.js or custom environments,
 * or omit in browsers/workers to fetch `./mc_wasm.wasm` relative to this module.
 */
export async function initWasm(wasmBytes = null) {
    if (wasmExports) return wasmExports;
    if (wasmInitPromise && wasmBytes === null) return wasmInitPromise;

    const doInit = async () => {
        let instance;
        if (wasmBytes !== null) {
            const res = await WebAssembly.instantiate(wasmBytes, {});
            instance = res.instance;
        } else {
            const url = new URL('./mc_wasm.wasm', import.meta.url);
            if (typeof WebAssembly.instantiateStreaming === 'function') {
                try {
                    const res = await WebAssembly.instantiateStreaming(fetch(url), {});
                    instance = res.instance;
                } catch {
                    const resp = await fetch(url);
                    if (!resp.ok) throw new Error(`Failed to fetch ${url}: ${resp.status}`);
                    const buf = await resp.arrayBuffer();
                    const res = await WebAssembly.instantiate(buf, {});
                    instance = res.instance;
                }
            } else {
                const resp = await fetch(url);
                if (!resp.ok) throw new Error(`Failed to fetch ${url}: ${resp.status}`);
                const buf = await resp.arrayBuffer();
                const res = await WebAssembly.instantiate(buf, {});
                instance = res.instance;
            }
        }
        const exports = instance.exports;
        if (typeof exports.__wasm_call_ctors === 'function') {
            exports.__wasm_call_ctors();
        }
        wasmExports = exports;
        return exports;
    };

    if (wasmBytes !== null) {
        wasmInitPromise = doInit();
    } else {
        wasmInitPromise = doInit();
    }
    try {
        return await wasmInitPromise;
    } catch (err) {
        wasmInitPromise = null;
        throw err;
    }
}

export function isWasmReady() {
    return wasmExports !== null;
}

export function getWasmMemoryBytes() {
    return wasmExports ? wasmExports.memory.buffer.byteLength : 0;
}

export function releaseWasmScratch() {
    if (!wasmExports) return;
    if (inputPtr !== 0) {
        wasmExports.blood_free(inputPtr, inputCapBytes);
        inputPtr = 0;
        inputCapBytes = 0;
    }
    if (scratchAPtr !== 0) {
        wasmExports.blood_free(scratchAPtr, scratchACapBytes);
        scratchAPtr = 0;
        scratchACapBytes = 0;
    }
    if (scratchBPtr !== 0) {
        wasmExports.blood_free(scratchBPtr, scratchBCapBytes);
        scratchBPtr = 0;
        scratchBCapBytes = 0;
    }
    if (slicesPtr !== 0) {
        wasmExports.blood_free(slicesPtr, slicesCapBytes);
        slicesPtr = 0;
        slicesCapBytes = 0;
    }
}

/**
 * Count active voxels >= threshold in Z range [zStart, zEnd).
 * Returns { activeVoxels: Int32Array }.
 */
export function countVoxelsChunk(params) {
    if (!wasmExports) {
        throw new Error('Blood Wasm module not initialized; call initWasm() first');
    }
    const { data, sizeX, sizeY, sizeZ, threshold, zStart, zEnd } = params;
    const zHi = Math.min(zEnd, sizeZ);
    if (zStart >= zHi) {
        return { activeVoxels: new Int32Array(0) };
    }

    const numSlices = zHi - zStart;
    const dataPtr = copyInputData(data);
    const sPtr = ensureSlices(numSlices * 4);
    const totalVoxels = wasmExports.mc_count_voxels(dataPtr, sizeX, sizeY, sizeZ, threshold, zStart, zHi, sPtr) >>> 0;
    if (totalVoxels === 0) {
        return { activeVoxels: new Int32Array(0) };
    }

    const out = new Int32Array(totalVoxels * 3);
    const totalBytes = totalVoxels * 3 * 4;

    if (totalBytes <= TARGET_SLAB_BYTES) {
        const ptr = ensureScratchA(totalBytes);
        wasmExports.mc_fill_voxels(dataPtr, sizeX, sizeY, sizeZ, threshold, zStart, zHi, ptr);
        out.set(new Int32Array(wasmExports.memory.buffer, ptr, totalVoxels * 3));
        return { activeVoxels: out };
    }

    // Single-pass slice counts already computed; pack consecutive Z-slices up to TARGET_SLAB_BYTES
    const sliceCounts = new Uint32Array(wasmExports.memory.buffer, sPtr, numSlices).slice();
    const maxVoxelsPerSlab = Math.max(1, Math.floor(TARGET_SLAB_BYTES / 12));

    let writeOff = 0;
    let i = 0;
    while (i < numSlices) {
        let slabCount = sliceCounts[i];
        let j = i + 1;
        while (j < numSlices && slabCount + sliceCounts[j] <= maxVoxelsPerSlab) {
            slabCount += sliceCounts[j];
            j++;
        }
        if (slabCount > 0) {
            const slabInts = slabCount * 3;
            const ptr = ensureScratchA(slabInts * 4);
            wasmExports.mc_fill_voxels(dataPtr, sizeX, sizeY, sizeZ, threshold, zStart + i, zStart + j, ptr);
            out.set(new Int32Array(wasmExports.memory.buffer, ptr, slabInts), writeOff);
            writeOff += slabInts;
        }
        i = j;
    }

    return { activeVoxels: out };
}

function runSurfaceKernel(params, countFn, fillFn) {
    if (!wasmExports) {
        throw new Error('Blood Wasm module not initialized; call initWasm() first');
    }
    const { data, sizeX, sizeY, sizeZ, isoLevel, cellSize, center, zStart, zEnd } = params;
    const zHi = Math.min(zEnd, sizeZ - 1);
    if (zStart >= zHi) {
        return { positions: new Float32Array(0), normals: new Float32Array(0) };
    }

    const numSlices = zHi - zStart;
    const centerFlag = center ? 1 : 0;
    const dataPtr = copyInputData(data);
    const sPtr = ensureSlices(numSlices * 4);
    const totalTris = countFn(dataPtr, sizeX, sizeY, sizeZ, isoLevel, zStart, zHi, sPtr) >>> 0;
    if (totalTris === 0) {
        return { positions: new Float32Array(0), normals: new Float32Array(0) };
    }

    const totalFloats = totalTris * 9;
    const positions = new Float32Array(totalFloats);
    const normals = new Float32Array(totalFloats);
    const totalBytesPerBuf = totalFloats * 4;

    if (totalBytesPerBuf <= TARGET_SLAB_BYTES) {
        const posPtr = ensureScratchA(totalBytesPerBuf);
        const normPtr = ensureScratchB(totalBytesPerBuf);
        fillFn(dataPtr, sizeX, sizeY, sizeZ, isoLevel, cellSize, centerFlag, zStart, zHi, posPtr, normPtr);
        const mem = wasmExports.memory.buffer;
        positions.set(new Float32Array(mem, posPtr, totalFloats));
        normals.set(new Float32Array(mem, normPtr, totalFloats));
        return { positions, normals };
    }

    // Single-pass slice counts already computed; pack consecutive Z-slices up to TARGET_SLAB_BYTES
    const sliceCounts = new Uint32Array(wasmExports.memory.buffer, sPtr, numSlices).slice();
    const maxTrisPerSlab = Math.max(1, Math.floor(TARGET_SLAB_BYTES / 36));

    let writeOff = 0;
    let i = 0;
    while (i < numSlices) {
        let slabTris = sliceCounts[i];
        let j = i + 1;
        while (j < numSlices && slabTris + sliceCounts[j] <= maxTrisPerSlab) {
            slabTris += sliceCounts[j];
            j++;
        }
        if (slabTris > 0) {
            const slabFloats = slabTris * 9;
            const slabBytes = slabFloats * 4;
            const posPtr = ensureScratchA(slabBytes);
            const normPtr = ensureScratchB(slabBytes);
            fillFn(dataPtr, sizeX, sizeY, sizeZ, isoLevel, cellSize, centerFlag, zStart + i, zStart + j, posPtr, normPtr);
            const mem = wasmExports.memory.buffer;
            positions.set(new Float32Array(mem, posPtr, slabFloats), writeOff);
            normals.set(new Float32Array(mem, normPtr, slabFloats), writeOff);
            writeOff += slabFloats;
        }
        i = j;
    }

    return { positions, normals };
}

/**
 * Run Marching Cubes on Z range [zStart, zEnd) using Blood Wasm.
 * Returns { positions: Float32Array, normals: Float32Array }.
 */
export function marchingCubesChunk(params) {
    return runSurfaceKernel(params, wasmExports.mc_count_triangles, wasmExports.mc_fill_triangles);
}

/**
 * Run Marching Cubes 33 on Z range [zStart, zEnd) using Blood Wasm.
 * Returns { positions: Float32Array, normals: Float32Array }.
 */
export function marchingCubes33Chunk(params) {
    return runSurfaceKernel(params, wasmExports.mc33_count_triangles, wasmExports.mc33_fill_triangles);
}
