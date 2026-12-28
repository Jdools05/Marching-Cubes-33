import {edgeVertexIndices, edgeMasks, triangleTable} from './marching-cubes-lookup.js';
import {
    initWasm,
    isWasmReady,
    getWasmMemoryBytes,
    marchingCubesChunk as marchingCubesChunkWasm,
    marchingCubes33Chunk as marchingCubes33ChunkWasm,
    countVoxelsChunk as countVoxelsChunkWasm
} from './marching-cubes-wasm.js';

export {initWasm, isWasmReady, getWasmMemoryBytes};

// Corner offsets using lookup file's bit layout:
// i: 0..7, x = (i & 1), y = (i & 2) >> 1, z = (i & 4) >> 2
export const cornerOffsets = [
    [0, 0, 0], // 0
    [1, 0, 0], // 1
    [0, 1, 0], // 2
    [1, 1, 0], // 3
    [0, 0, 1], // 4
    [1, 0, 1], // 5
    [0, 1, 1], // 6
    [1, 1, 1], // 7
];

// Face definitions for MC33: for each face, list its 4 vertex indices (cycle) and the 4 edge indices (cycle)
export const faces = [
    {verts: [0, 2, 6, 4], edges: [3, 11, 7, 8]},  // -X face (x=0)
    {verts: [1, 3, 7, 5], edges: [1, 10, 5, 9]},  // +X face (x=1)
    {verts: [0, 1, 5, 4], edges: [0, 9, 4, 8]},   // -Y face (y=0)
    {verts: [2, 3, 7, 6], edges: [2, 10, 6, 11]}, // +Y face (y=1)
    {verts: [0, 1, 3, 2], edges: [0, 1, 2, 3]},   // -Z face (z=0)
    {verts: [4, 5, 7, 6], edges: [4, 5, 6, 7]},   // +Z face (z=1)
];

// Compute 1D index from 3D coordinates
export function index3D(grid, x, y, z) {
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    return x + y * sizeX + z * sizeX * sizeY;
}

// Check if coordinates are within grid bounds
export function inBounds(grid, x, y, z) {
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    return x >= 0 && y >= 0 && z >= 0 && x < sizeX && y < sizeY && z < sizeZ;
}

// Get value at (x,y,z), returns 0 if out of bounds
export function getValue(grid, x, y, z) {
    if (!inBounds(grid, x, y, z)) return 0;
    return grid.data[index3D(grid, x, y, z)];
}

// Compute gradient at (x,y,z) using central differences
export function gradientAt(grid, x, y, z) {
    const gx = 0.5 * (getValue(grid, x + 1, y, z) - getValue(grid, x - 1, y, z));
    const gy = 0.5 * (getValue(grid, x, y + 1, z) - getValue(grid, x, y - 1, z));
    const gz = 0.5 * (getValue(grid, x, y, z + 1) - getValue(grid, x, y, z - 1));
    return [gx, gy, gz];
}

// Compute gradient at (x,y,z) using central differences with raw data arrays
// Used in chunk processing functions
function gradientAtRaw(data, sizeX, sizeY, sizeZ, x, y, z) {
    const getVal = (px, py, pz) => {
        if (px < 0 || py < 0 || pz < 0 || px >= sizeX || py >= sizeY || pz >= sizeZ) return 0;
        return data[px + py * sizeX + pz * sizeX * sizeY];
    };
    const gx = 0.5 * (getVal(x + 1, y, z) - getVal(x - 1, y, z));
    const gy = 0.5 * (getVal(x, y + 1, z) - getVal(x, y - 1, z));
    const gz = 0.5 * (getVal(x, y, z + 1) - getVal(x, y, z - 1));
    return [gx, gy, gz];
}

// Create a toroidal scalar field
export function toroidalField(x, y, z, grid) {
    const cx = (grid.size - 1) / 2;
    const cy = (grid.size - 1) / 2;
    const cz = (grid.size - 1) / 2;
    const r1 = 7.0; // major radius
    const r2 = 4.0; // minor radius
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    const q = Math.sqrt(dz * dz + dy * dy) - r1;
    const dist = Math.sqrt(q * q + dx * dx);
    return 1.0 - dist / r2;
}

// Normalize a 3D vector represented as an array
function normalize(v) {
    const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
    if (len > 0) {
        v[0] /= len;
        v[1] /= len;
        v[2] /= len;
    }
    return v;
}

// Marching Cubes algorithm - processes a chunk of Z slices (pure JS reference)
// params: { data, sizeX, sizeY, sizeZ, isoLevel, cellSize, center, zStart, zEnd }
export function marchingCubesChunkJS(params) {
    const {data, sizeX, sizeY, sizeZ, isoLevel, cellSize, center, zStart, zEnd} = params;

    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    const positions = [];
    const normals = [];

    // Preallocate arrays
    const p = new Array(8);
    const val = new Array(8);
    const g = new Array(8);
    const vertList = new Array(12);
    const normList = new Array(12);

    // Iterate over each cell in the specified Z range
    for (let z = zStart; z < zEnd && z < sizeZ - 1; z++) {
        for (let y = 0; y < sizeY - 1; y++) {
            for (let x = 0; x < sizeX - 1; x++) {
                // Corner positions and scalar values
                for (let i = 0; i < 8; i++) {
                    const cx = x + cornerOffsets[i][0];
                    const cy = y + cornerOffsets[i][1];
                    const cz = z + cornerOffsets[i][2];
                    const wx = cx * cellSize - (center ? halfX : 0);
                    const wy = cy * cellSize - (center ? halfY : 0);
                    const wz = cz * cellSize - (center ? halfZ : 0);
                    p[i] = [wx, wy, wz];
                    val[i] = data[cx + cy * sizeX + cz * sizeX * sizeY];
                    g[i] = gradientAtRaw(data, sizeX, sizeY, sizeZ, cx, cy, cz);
                }

                // Cube index from bitpacking
                let cubeIndex = 0;
                if (val[0] < isoLevel) cubeIndex |= 1;
                if (val[1] < isoLevel) cubeIndex |= 2;
                if (val[2] < isoLevel) cubeIndex |= 4;
                if (val[3] < isoLevel) cubeIndex |= 8;
                if (val[4] < isoLevel) cubeIndex |= 16;
                if (val[5] < isoLevel) cubeIndex |= 32;
                if (val[6] < isoLevel) cubeIndex |= 64;
                if (val[7] < isoLevel) cubeIndex |= 128;

                const mask = edgeMasks[cubeIndex];
                if (mask === 0) continue;

                // Intersections & normals
                for (let e = 0; e < 12; e++) {
                    if (mask & (1 << e)) {
                        const [a, b] = edgeVertexIndices[e];
                        const va = val[a], vb = val[b];
                        const mu = (isoLevel - va) / (vb - va);
                        vertList[e] = [
                            p[a][0] + mu * (p[b][0] - p[a][0]),
                            p[a][1] + mu * (p[b][1] - p[a][1]),
                            p[a][2] + mu * (p[b][2] - p[a][2])
                        ];
                        // Interpolate gradient and negate for outward normal
                        const nx = g[a][0] + mu * (g[b][0] - g[a][0]);
                        const ny = g[a][1] + mu * (g[b][1] - g[a][1]);
                        const nz = g[a][2] + mu * (g[b][2] - g[a][2]);
                        normList[e] = normalize([-nx, -ny, -nz]);
                    }
                }

                // Triangles from lookup
                const triEdges = triangleTable[cubeIndex];
                if (!triEdges || triEdges[0] === -1) continue;

                for (let i = 0; i < triEdges.length && triEdges[i] !== -1; i += 3) {
                    const e0 = triEdges[i];
                    const e1 = triEdges[i + 1];
                    const e2 = triEdges[i + 2];
                    const v0 = vertList[e0];
                    const v1 = vertList[e1];
                    const v2 = vertList[e2];
                    if (!v0 || !v1 || !v2) continue;

                    positions.push(v0[0], v0[1], v0[2], v1[0], v1[1], v1[2], v2[0], v2[1], v2[2]);
                    const n0 = normList[e0];
                    const n1 = normList[e1];
                    const n2 = normList[e2];
                    normals.push(n0[0], n0[1], n0[2], n1[0], n1[1], n1[2], n2[0], n2[1], n2[2]);
                }
            }
        }
    }

    return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals)
    };
}

// Connect edges on a face using asymptotic decider for ambiguous cases
export function connectFaceEdges(face, maskBits, valsMinusIso) {
    const {edges} = face;
    // Determine which edges are present
    const present = edges.filter(e => (maskBits & (1 << e)) !== 0);
    const connections = [];

    // Simple case: two edges present
    if (present.length === 2) {
        connections.push([present[0], present[1]]);
    } else if (present.length === 4) {
        // Ambiguous case use asymptotic decider
        const [v0, v1, v2, v3] = face.verts;
        const f00 = valsMinusIso[v0];
        const f10 = valsMinusIso[v1];
        const f01 = valsMinusIso[v2];
        const f11 = valsMinusIso[v3];
        const decider = f00 * f11 - f10 * f01;
        const [e0, e1, e2, e3] = edges;
        // Resolve connections based on decider
        if (decider >= 0) {
            connections.push([e0, e1], [e2, e3]);
        } else {
            connections.push([e1, e2], [e3, e0]);
        }
    }

    return connections;
}

// MC33 process a chunk of Z slices (pure JS reference)
export function marchingCubes33ChunkJS(params) {
    const {data, sizeX, sizeY, sizeZ, isoLevel, cellSize, center, zStart, zEnd} = params;

    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    const positions = [];
    const normals = [];

    // Preallocate arrays
    const p = new Array(8);
    const val = new Array(8);
    const grad = new Array(8);
    const vertList = new Array(12);
    const normList = new Array(12);

    for (let z = zStart; z < zEnd && z < sizeZ - 1; z++) {
        for (let y = 0; y < sizeY - 1; y++) {
            for (let x = 0; x < sizeX - 1; x++) {
                // Corner positions, values, gradients
                for (let i = 0; i < 8; i++) {
                    const cx = x + cornerOffsets[i][0];
                    const cy = y + cornerOffsets[i][1];
                    const cz = z + cornerOffsets[i][2];
                    const wx = cx * cellSize - (center ? halfX : 0);
                    const wy = cy * cellSize - (center ? halfY : 0);
                    const wz = cz * cellSize - (center ? halfZ : 0);
                    p[i] = [wx, wy, wz];
                    val[i] = data[cx + cy * sizeX + cz * sizeX * sizeY];
                    grad[i] = gradientAtRaw(data, sizeX, sizeY, sizeZ, cx, cy, cz);
                }

                // Build edge mask through bitpacking
                let cubeIndex = 0;
                if (val[0] < isoLevel) cubeIndex |= 1;
                if (val[1] < isoLevel) cubeIndex |= 2;
                if (val[2] < isoLevel) cubeIndex |= 4;
                if (val[3] < isoLevel) cubeIndex |= 8;
                if (val[4] < isoLevel) cubeIndex |= 16;
                if (val[5] < isoLevel) cubeIndex |= 32;
                if (val[6] < isoLevel) cubeIndex |= 64;
                if (val[7] < isoLevel) cubeIndex |= 128;

                const mask = edgeMasks[cubeIndex];
                if (mask === 0) continue;

                // Interpolate intersections along cube edges
                for (let e = 0; e < 12; e++) {
                    if (mask & (1 << e)) {
                        const [a, b] = edgeVertexIndices[e];
                        const va = val[a], vb = val[b];
                        const mu = (isoLevel - va) / (vb - va);
                        vertList[e] = [
                            p[a][0] + mu * (p[b][0] - p[a][0]),
                            p[a][1] + mu * (p[b][1] - p[a][1]),
                            p[a][2] + mu * (p[b][2] - p[a][2])
                        ];
                        // Interpolate gradient and negate for outward normal
                        const nx = grad[a][0] + mu * (grad[b][0] - grad[a][0]);
                        const ny = grad[a][1] + mu * (grad[b][1] - grad[a][1]);
                        const nz = grad[a][2] + mu * (grad[b][2] - grad[a][2]);
                        normList[e] = normalize([-nx, -ny, -nz]);
                    } else {
                        vertList[e] = undefined;
                        normList[e] = undefined;
                    }
                }

                // Build adjacency by resolving each face with asymptotic decider where needed
                const valsMinusIso = val.map(v => v - isoLevel);
                const neighbors = Array.from({length: 12}, () => []);

                for (const face of faces) {
                    // Here is where the asymptotic decider is applied
                    const conns = connectFaceEdges(face, mask, valsMinusIso);
                    for (const [e0, e1] of conns) {
                        neighbors[e0].push(e1);
                        neighbors[e1].push(e0);
                    }
                }

                // Extract polygons (cycles) from adjacency graph
                const visited = new Array(12).fill(false);

                for (let e = 0; e < 12; e++) {
                    if (!vertList[e] || visited[e] || neighbors[e].length === 0) continue;

                    const loopVerts = [];
                    const loopNorms = [];

                    // Walk the loop from edge e
                    let start = e;
                    let prev = -1;
                    let curr = e;
                    while (true) {
                        visited[curr] = true;
                        loopVerts.push(vertList[curr]);
                        loopNorms.push(normList[curr]);

                        // Move to next edge in the loop
                        const adj = neighbors[curr];
                        if (adj.length === 0) break;
                        const next = adj[0] === prev ? adj[1] : adj[0];
                        prev = curr;
                        curr = next;
                        if (curr === start) break;
                        if (loopVerts.length > 24) break;
                    }

                    // Triangulate the polygonal loop
                    if (loopVerts.length >= 3) {
                        // Triangulate fan
                        for (let i = 1; i < loopVerts.length - 1; i++) {
                            const a = loopVerts[0];
                            const b = loopVerts[i];
                            const c = loopVerts[i + 1];
                            const na = loopNorms[0];
                            const nb = loopNorms[i];
                            const nc = loopNorms[i + 1];

                            // Orientation check
                            const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
                            const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
                            const n = [
                                e1[1] * e2[2] - e1[2] * e2[1],
                                e1[2] * e2[0] - e1[0] * e2[2],
                                e1[0] * e2[1] - e1[1] * e2[0]
                            ];
                            const gsum = [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]];
                            const dot = n[0] * gsum[0] + n[1] * gsum[1] + n[2] * gsum[2];

                            // Flip triangle if needed
                            if (dot < 0) {
                                positions.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
                                normals.push(na[0], na[1], na[2], nc[0], nc[1], nc[2], nb[0], nb[1], nb[2]);
                            } else {
                                positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
                                normals.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
                            }
                        }
                    }
                }
            }
        }
    }

    return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals)
    };
}

// Count active voxels above threshold in a chunk of Z slices (pure JS reference)
// params: { data, sizeX, sizeY, sizeZ, threshold, zStart, zEnd }
export function countVoxelsChunkJS(params) {
    const {data, sizeX, sizeY, sizeZ, threshold, zStart, zEnd} = params;

    const activeVoxels = [];

    // Iterate over specified Z range
    for (let z = zStart; z < zEnd && z < sizeZ; z++) {
        for (let y = 0; y < sizeY; y++) {
            for (let x = 0; x < sizeX; x++) {
                const i = x + y * sizeX + z * sizeX * sizeY;
                if (data[i] >= threshold) {
                    activeVoxels.push(x, y, z);
                }
            }
        }
    }

    return {
        activeVoxels: new Int32Array(activeVoxels)
    };
}

// Public dispatchers: use Blood WebAssembly when initialized, otherwise pure JS fallback.
export function marchingCubesChunk(params) {
    if (isWasmReady()) return marchingCubesChunkWasm(params);
    return marchingCubesChunkJS(params);
}

export function marchingCubes33Chunk(params) {
    if (isWasmReady()) return marchingCubes33ChunkWasm(params);
    return marchingCubes33ChunkJS(params);
}

export function countVoxelsChunk(params) {
    if (isWasmReady()) return countVoxelsChunkWasm(params);
    return countVoxelsChunkJS(params);
}

