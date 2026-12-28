import * as THREE from 'three';
import {edgeVertexIndices, edgeMasks, triangleTable} from './marching-cubes-lookup.js';
import {cornerOffset} from "./marching-cubes-lookup.js";
import {gradientAt, isWasmReady, marchingCubesChunk} from "./marching-cubes-core.js";

// Run the Marching Cubes algorithm on the given grid sequentially
export function marchingCubes(grid, isoLevel = 0.5, opts = {}) {
    const cellSize = opts.cellSize ?? 1;
    const center = opts.center ?? true;
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;

    const geom = new THREE.BufferGeometry();

    if (isWasmReady()) {
        const data = grid.data instanceof Float32Array ? grid.data : new Float32Array(grid.data);
        const {positions, normals} = marchingCubesChunk({
            data, sizeX, sizeY, sizeZ, isoLevel, cellSize, center, zStart: 0, zEnd: sizeZ - 1
        });
        return finalizeGeometryTyped(geom, positions, normals);
    }

    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    const positions = [];
    const normals = [];

    // Preallocate arrays
    const p = new Array(8);
    const val = new Array(8);
    const vertList = new Array(12);
    const normList = new Array(12);

    // Iterate over each cell in the grid
    for (let z = 0; z < sizeZ - 1; z++) {
        for (let y = 0; y < sizeY - 1; y++) {
            for (let x = 0; x < sizeX - 1; x++) {
                processCell(grid, x, y, z, isoLevel, cellSize, center, halfX, halfY, halfZ, sizeX, sizeY, p, val, vertList, normList, positions, normals);
            }
        }
    }

    return finalizeGeometry(geom, positions, normals);
}

// Async version of marching cubes with progress callback
export async function marchingCubesAsync(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
    if (isWasmReady()) {
        const geom = marchingCubes(grid, isoLevel, opts);
        if (onProgress) onProgress(1);
        return geom;
    }

    const cellSize = opts.cellSize ?? 1;
    const center = opts.center ?? true;
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    const positions = [];
    const normals = [];

    // Preallocate arrays
    const p = new Array(8);
    const val = new Array(8);
    const vertList = new Array(12);
    const normList = new Array(12);

    const geom = new THREE.BufferGeometry();
    const totalCells = (sizeX - 1) * (sizeY - 1) * (sizeZ - 1);
    let cellCount = 0;
    const updateInterval = Math.max(1, Math.floor(totalCells / 100)); // Update ~100 times

    // Iterate over each cell in the grid
    for (let z = 0; z < sizeZ - 1; z++) {
        for (let y = 0; y < sizeY - 1; y++) {
            for (let x = 0; x < sizeX - 1; x++) {
                processCell(grid, x, y, z, isoLevel, cellSize, center, halfX, halfY, halfZ, sizeX, sizeY, p, val, vertList, normList, positions, normals);

                cellCount++;
                // Progress callback
                if (onProgress && cellCount % updateInterval === 0) {
                    onProgress(cellCount / totalCells);
                    await new Promise(resolve => requestAnimationFrame(resolve));
                }
            }
        }
    }

    // Finished processing
    if (onProgress) onProgress(1);
    return finalizeGeometry(geom, positions, normals);
}

// Compute the Marching Cubes for a single cell
function processCell(grid, x, y, z, isoLevel, cellSize, center, halfX, halfY, halfZ, sizeX, sizeY, p, val, vertList, normList, positions, normals) {
    // Corner positions and scalar values
    for (let i = 0; i < 8; i++) {
        const cx = x + cornerOffset[i].x;
        const cy = y + cornerOffset[i].y;
        const cz = z + cornerOffset[i].z;
        const wx = cx * cellSize - (center ? halfX : 0);
        const wy = cy * cellSize - (center ? halfY : 0);
        const wz = cz * cellSize - (center ? halfZ : 0);
        p[i] = new THREE.Vector3(wx, wy, wz);
        val[i] = grid.data[cx + cy * sizeX + cz * sizeX * sizeY];
    }

    // Gradients at corners for smooth normals
    const g = new Array(8);
    for (let i = 0; i < 8; i++) {
        const cx = x + cornerOffset[i].x;
        const cy = y + cornerOffset[i].y;
        const cz = z + cornerOffset[i].z;
        g[i] = gradientAt(grid, cx, cy, cz);
    }

    // Cube index via bitmask
    let cubeIndex = 0;
    if (val[0] < isoLevel) cubeIndex |= 1;
    if (val[1] < isoLevel) cubeIndex |= 2;
    if (val[2] < isoLevel) cubeIndex |= 4;
    if (val[3] < isoLevel) cubeIndex |= 8;
    if (val[4] < isoLevel) cubeIndex |= 16;
    if (val[5] < isoLevel) cubeIndex |= 32;
    if (val[6] < isoLevel) cubeIndex |= 64;
    if (val[7] < isoLevel) cubeIndex |= 128;

    // Lookup edge mask
    const mask = edgeMasks[cubeIndex];
    if (mask === 0) return;

    // Intersections and normals
    for (let e = 0; e < 12; e++) {
        // Edge is intersected
        if (mask & (1 << e)) {
            // Interpolate vertex position
            const [a, b] = edgeVertexIndices[e];
            const va = val[a], vb = val[b];
            const mu = (isoLevel - va) / (vb - va);
            vertList[e] = new THREE.Vector3(
                p[a].x + mu * (p[b].x - p[a].x),
                p[a].y + mu * (p[b].y - p[a].y),
                p[a].z + mu * (p[b].z - p[a].z)
            );
            // Interpolate gradient and negate for outward normal
            const nx = g[a].x + mu * (g[b].x - g[a].x);
            const ny = g[a].y + mu * (g[b].y - g[a].y);
            const nz = g[a].z + mu * (g[b].z - g[a].z);
            normList[e] = new THREE.Vector3(-nx, -ny, -nz);
        }
    }

    // Triangles from lookup
    const triEdges = triangleTable[cubeIndex];
    if (!triEdges || triEdges[0] === -1) return;

    // Construct triangles
    for (let i = 0; i < triEdges.length && triEdges[i] !== -1; i += 3) {
        const e0 = triEdges[i];
        const e1 = triEdges[i + 1];
        const e2 = triEdges[i + 2];
        const v0 = vertList[e0];
        const v1 = vertList[e1];
        const v2 = vertList[e2];
        if (!v0 || !v1 || !v2) return;
        positions.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);

        // Ensure the normals are normalized
        const n0 = normList[e0].clone().normalize();
        const n1 = normList[e1].clone().normalize();
        const n2 = normList[e2].clone().normalize();
        normals.push(n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z);
    }
}

// Finalize geometry from typed arrays (Wasm zero-copy path)
function finalizeGeometryTyped(geom, positions, normals) {
    if (positions.length === 0) {
        geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
        geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
        return geom;
    }

    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.computeBoundingSphere();
    geom.computeBoundingBox();
    return geom;
}

// Finalize geometry by setting attributes and computing bounds
function finalizeGeometry(geom, positions, normals) {
    return finalizeGeometryTyped(geom, new Float32Array(positions), new Float32Array(normals));
}
