import * as THREE from 'three';
import {edgeVertexIndices, edgeMasks, cornerOffset} from './marching-cubes-lookup.js';
import {faces, connectFaceEdges, gradientAt, isWasmReady, marchingCubes33Chunk} from "./marching-cubes-core.js";


export function marchingCubes33(grid, isoLevel = 0.5, opts = {}) {
    const cellSize = opts.cellSize ?? 1;
    const center = opts.center ?? true;
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;

    if (isWasmReady()) {
        const data = grid.data instanceof Float32Array ? grid.data : new Float32Array(grid.data);
        const {positions, normals} = marchingCubes33Chunk({
            data, sizeX, sizeY, sizeZ, isoLevel, cellSize, center, zStart: 0, zEnd: sizeZ - 1
        });
        const geom = new THREE.BufferGeometry();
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

    // Iterate over each cell in the grid
    for (let z = 0; z < sizeZ - 1; z++) {
        for (let y = 0; y < sizeY - 1; y++) {
            for (let x = 0; x < sizeX - 1; x++) {
                // Corner positions, values, gradients
                for (let i = 0; i < 8; i++) {
                    const cx = x + cornerOffset[i].x;
                    const cy = y + cornerOffset[i].y;
                    const cz = z + cornerOffset[i].z;
                    const wx = cx * cellSize - (center ? halfX : 0);
                    const wy = cy * cellSize - (center ? halfY : 0);
                    const wz = cz * cellSize - (center ? halfZ : 0);
                    p[i] = new THREE.Vector3(wx, wy, wz);
                    val[i] = grid.data[cx + cy * sizeX + cz * sizeX * sizeY];
                    grad[i] = gradientAt(grid, cx, cy, cz);
                }

                // Build edge mask via bitpacking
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
                if (mask === 0) continue;

                // Interpolate intersections along cube edges
                for (let e = 0; e < 12; e++) {
                    // If edge is intersected
                    if (mask & (1 << e)) {
                        const [a, b] = edgeVertexIndices[e];
                        const va = val[a], vb = val[b];
                        const mu = (isoLevel - va) / (vb - va);
                        // Interpolated vertex position
                        vertList[e] = new THREE.Vector3(
                            p[a].x + mu * (p[b].x - p[a].x),
                            p[a].y + mu * (p[b].y - p[a].y),
                            p[a].z + mu * (p[b].z - p[a].z)
                        );
                        // Interpolate gradient and negate for outward normal
                        const nx = grad[a].x + mu * (grad[b].x - grad[a].x);
                        const ny = grad[a].y + mu * (grad[b].y - grad[a].y);
                        const nz = grad[a].z + mu * (grad[b].z - grad[a].z);
                        normList[e] = new THREE.Vector3(-nx, -ny, -nz).normalize();
                    } else {
                        vertList[e] = undefined;
                        normList[e] = undefined;
                    }
                }

                // Build adjacency by resolving each face with asymptotic decider where needed
                const valsMinusIso = val.map(v => v - isoLevel);
                const neighbors = Array.from({length: 12}, () => []);

                // For each face, get edge connections
                for (const face of faces) {
                    // This is where asymptotic decider is applied
                    const conns = connectFaceEdges(face, mask, valsMinusIso);
                    for (const [e0, e1] of conns) {
                        neighbors[e0].push(e1);
                        neighbors[e1].push(e0);
                    }
                }

                // Extract polygons (cycles) from adjacency graph
                const visited = new Array(12).fill(false);

                // temp vectors for orientation check
                const ta = new THREE.Vector3();
                const tb = new THREE.Vector3();
                const tc = new THREE.Vector3();
                const e1 = new THREE.Vector3();
                const e2 = new THREE.Vector3();
                const n = new THREE.Vector3();
                const gsum = new THREE.Vector3();

                // Walk each edge to find loops
                for (let e = 0; e < 12; e++) {
                    if (!vertList[e] || visited[e] || neighbors[e].length === 0) continue;

                    const loopVerts = [];
                    const loopNorms = [];

                    // Start walking the loop from edge e
                    let start = e;
                    let prev = -1;
                    let curr = e;
                    // Follow adjacency until we return to start
                    while (true) {
                        visited[curr] = true;
                        loopVerts.push(vertList[curr]);
                        loopNorms.push(normList[curr]);

                        // Get next edge in the loop
                        const adj = neighbors[curr];
                        if (adj.length === 0) break;
                        // Choose next neighbor different from prev
                        const next = adj[0] === prev ? adj[1] : adj[0];
                        prev = curr;
                        curr = next;
                        if (curr === start) break;
                    }

                    // Triangulate the loop if it has at least 3 vertices
                    if (loopVerts.length >= 3) {
                        // Triangulate fan around centroid
                        const center = new THREE.Vector3();
                        for (const v of loopVerts) center.add(v);
                        // Average to get centroid
                        center.multiplyScalar(1 / loopVerts.length);

                        // Use vertex normals as given, but enforce consistent triangle orientation
                        for (let i = 1; i < loopVerts.length - 1; i++) {
                            const a = loopVerts[0];
                            const b = loopVerts[i];
                            const c = loopVerts[i + 1];
                            const na = loopNorms[0];
                            const nb = loopNorms[i];
                            const nc = loopNorms[i + 1];

                            // Orientation check
                            ta.copy(a);
                            tb.copy(b);
                            tc.copy(c);
                            e1.subVectors(tb, ta);
                            e2.subVectors(tc, ta);
                            // Sign is sufficient
                            n.copy(e1).cross(e2);
                            gsum.copy(na).add(nb).add(nc);

                            if (n.dot(gsum) < 0) {
                                // Flip winding if we are the wrong way
                                positions.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
                                normals.push(na.x, na.y, na.z, nc.x, nc.y, nc.z, nb.x, nb.y, nb.z);
                            } else {
                                positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
                                normals.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z);
                            }
                        }
                    }
                }
            }
        }
    }

    // Build geometry
    const geom = new THREE.BufferGeometry();
    if (positions.length === 0) {
        geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
        geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
        return geom;
    }

    // Finalize geometry
    geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(positions), 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(normals), 3));
    geom.computeBoundingSphere();
    geom.computeBoundingBox();
    return geom;
}

// Async version with progress callback
export async function marchingCubes33Async(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
    if (isWasmReady()) {
        const geom = marchingCubes33(grid, isoLevel, opts);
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

    const p = new Array(8);
    const val = new Array(8);
    const grad = new Array(8);
    const vertList = new Array(12);
    const normList = new Array(12);

    const totalCells = (sizeX - 1) * (sizeY - 1) * (sizeZ - 1);
    let cellCount = 0;
    const updateInterval = Math.max(1, Math.floor(totalCells / 100));

    for (let z = 0; z < sizeZ - 1; z++) {
        for (let y = 0; y < sizeY - 1; y++) {
            for (let x = 0; x < sizeX - 1; x++) {
                // Corner positions, values, gradients
                for (let i = 0; i < 8; i++) {
                    const cx = x + cornerOffset[i].x;
                    const cy = y + cornerOffset[i].y;
                    const cz = z + cornerOffset[i].z;
                    const wx = cx * cellSize - (center ? halfX : 0);
                    const wy = cy * cellSize - (center ? halfY : 0);
                    const wz = cz * cellSize - (center ? halfZ : 0);
                    p[i] = new THREE.Vector3(wx, wy, wz);
                    val[i] = grid.data[cx + cy * sizeX + cz * sizeX * sizeY];
                    grad[i] = gradientAt(grid, cx, cy, cz);
                }

                // Build edge mask via bitpacking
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
                if (mask !== 0) {
                    // Interpolate intersections along cube edges
                    for (let e = 0; e < 12; e++) {
                        if (mask & (1 << e)) {
                            const [a, b] = edgeVertexIndices[e];
                            const va = val[a], vb = val[b];
                            const mu = (isoLevel - va) / (vb - va);
                            // Interpolated vertex position
                            vertList[e] = new THREE.Vector3(
                                p[a].x + mu * (p[b].x - p[a].x),
                                p[a].y + mu * (p[b].y - p[a].y),
                                p[a].z + mu * (p[b].z - p[a].z)
                            );
                            // Interpolate gradient and negate for outward normal
                            const nx = grad[a].x + mu * (grad[b].x - grad[a].x);
                            const ny = grad[a].y + mu * (grad[b].y - grad[a].y);
                            const nz = grad[a].z + mu * (grad[b].z - grad[a].z);
                            normList[e] = new THREE.Vector3(-nx, -ny, -nz).normalize();
                        } else {
                            vertList[e] = undefined;
                            normList[e] = undefined;
                        }
                    }

                    // Build adjacency by resolving each face with asymptotic decider where needed
                    const valsMinusIso = val.map(v => v - isoLevel);
                    const neighbors = Array.from({length: 12}, () => []);

                    // For each face, get edge connections
                    for (const face of faces) {
                        // This is where asymptotic decider is applied
                        const conns = connectFaceEdges(face, mask, valsMinusIso);
                        for (const [e0, e1] of conns) {
                            neighbors[e0].push(e1);
                            neighbors[e1].push(e0);
                        }
                    }

                    // Extract polygons (cycles) from adjacency graph
                    const visited = new Array(12).fill(false);
                    const ta = new THREE.Vector3();
                    const tb = new THREE.Vector3();
                    const tc = new THREE.Vector3();
                    const e1 = new THREE.Vector3();
                    const e2 = new THREE.Vector3();
                    const n = new THREE.Vector3();
                    const gsum = new THREE.Vector3();

                    // Walk each edge to find loops
                    for (let e = 0; e < 12; e++) {
                        if (!vertList[e] || visited[e] || neighbors[e].length === 0) continue;

                        const loopVerts = [];
                        const loopNorms = [];

                        // Start walking the loop from edge e
                        let start = e;
                        let prev = -1;
                        let curr = e;
                        while (true) {
                            visited[curr] = true;
                            loopVerts.push(vertList[curr]);
                            loopNorms.push(normList[curr]);

                            // Get next edge in the loop
                            const adj = neighbors[curr];
                            if (adj.length === 0) break;
                            const next = adj[0] === prev ? adj[1] : adj[0];
                            prev = curr;
                            curr = next;
                            if (curr === start) break;
                        }

                        // Triangulate the loop if it has at least 3 vertices
                        if (loopVerts.length >= 3) {
                            for (let i = 1; i < loopVerts.length - 1; i++) {
                                const a = loopVerts[0];
                                const b = loopVerts[i];
                                const c = loopVerts[i + 1];
                                const na = loopNorms[0];
                                const nb = loopNorms[i];
                                const nc = loopNorms[i + 1];

                                // Orientation check
                                ta.copy(a);
                                tb.copy(b);
                                tc.copy(c);
                                e1.subVectors(tb, ta);
                                e2.subVectors(tc, ta);
                                n.copy(e1).cross(e2);
                                gsum.copy(na).add(nb).add(nc);

                                // Flip winding if needed
                                if (n.dot(gsum) < 0) {
                                    positions.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
                                    normals.push(na.x, na.y, na.z, nc.x, nc.y, nc.z, nb.x, nb.y, nb.z);
                                } else {
                                    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
                                    normals.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z);
                                }
                            }
                        }
                    }
                }

                cellCount++;
                // Update progress
                if (onProgress && cellCount % updateInterval === 0) {
                    onProgress(cellCount / totalCells);
                    await new Promise(resolve => requestAnimationFrame(resolve));
                }
            }
        }
    }

    // Final progress update
    if (onProgress) onProgress(1);

    // Build geometry
    const geom = new THREE.BufferGeometry();
    if (positions.length === 0) {
        geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
        geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
        return geom;
    }

    // Finalize geometry
    geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(positions), 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(normals), 3));
    geom.computeBoundingSphere();
    geom.computeBoundingBox();
    return geom;
}
