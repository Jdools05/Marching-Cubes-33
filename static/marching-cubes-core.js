/**
 * Core marching cubes algorithms without THREE.js dependency.
 * These functions work with raw arrays and can be used in Web Workers.
 */

import { edgeVertexIndices, edgeMasks, triangleTable } from './marching-cubes-lookup.js';

// Corner offsets using lookup file's bit layout:
// i: 0..7, x = (i & 1), y = (i & 2) >> 1, z = (i & 4) >> 2
const cornerOffsets = [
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
const faces = [
  { verts: [0, 2, 6, 4], edges: [3, 11, 7, 8] },  // -X face (x=0)
  { verts: [1, 3, 7, 5], edges: [1, 10, 5, 9] },  // +X face (x=1)
  { verts: [0, 1, 5, 4], edges: [0, 9, 4, 8] },   // -Y face (y=0)
  { verts: [2, 3, 7, 6], edges: [2, 10, 6, 11] }, // +Y face (y=1)
  { verts: [0, 1, 3, 2], edges: [0, 1, 2, 3] },   // -Z face (z=0)
  { verts: [4, 5, 7, 6], edges: [4, 5, 6, 7] },   // +Z face (z=1)
];

/**
 * Get value at grid position with bounds checking
 */
function valueAt(data, sizeX, sizeY, sizeZ, x, y, z) {
  if (x < 0 || y < 0 || z < 0 || x >= sizeX || y >= sizeY || z >= sizeZ) return 0;
  return data[x + y * sizeX + z * sizeX * sizeY];
}

/**
 * Compute gradient at grid position using central differences
 */
function gradientAt(data, sizeX, sizeY, sizeZ, x, y, z) {
  const gx = 0.5 * (valueAt(data, sizeX, sizeY, sizeZ, x + 1, y, z) - valueAt(data, sizeX, sizeY, sizeZ, x - 1, y, z));
  const gy = 0.5 * (valueAt(data, sizeX, sizeY, sizeZ, x, y + 1, z) - valueAt(data, sizeX, sizeY, sizeZ, x, y - 1, z));
  const gz = 0.5 * (valueAt(data, sizeX, sizeY, sizeZ, x, y, z + 1) - valueAt(data, sizeX, sizeY, sizeZ, x, y, z - 1));
  return [gx, gy, gz];
}

/**
 * Normalize a 3D vector in place, returns the array
 */
function normalize(v) {
  const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  if (len > 0) {
    v[0] /= len;
    v[1] /= len;
    v[2] /= len;
  }
  return v;
}

/**
 * Standard Marching Cubes algorithm - processes a chunk of Z slices
 * @param {Object} params - Algorithm parameters
 * @param {Float32Array} params.data - Grid data
 * @param {number} params.sizeX - Grid X dimension
 * @param {number} params.sizeY - Grid Y dimension
 * @param {number} params.sizeZ - Grid Z dimension
 * @param {number} params.isoLevel - ISO surface level
 * @param {number} params.cellSize - Cell size
 * @param {boolean} params.center - Center the mesh
 * @param {number} params.zStart - Starting Z slice (inclusive)
 * @param {number} params.zEnd - Ending Z slice (exclusive)
 * @returns {Object} - { positions: Float32Array, normals: Float32Array }
 */
export function marchingCubesChunk(params) {
  const { data, sizeX, sizeY, sizeZ, isoLevel, cellSize, center, zStart, zEnd } = params;

  const halfX = (sizeX - 1) * 0.5 * cellSize;
  const halfY = (sizeY - 1) * 0.5 * cellSize;
  const halfZ = (sizeZ - 1) * 0.5 * cellSize;

  const positions = [];
  const normals = [];

  // Reusable arrays
  const p = new Array(8);
  const val = new Array(8);
  const g = new Array(8);
  const vertList = new Array(12);
  const normList = new Array(12);

  for (let z = zStart; z < zEnd && z < sizeZ - 1; z++) {
    for (let y = 0; y < sizeY - 1; y++) {
      for (let x = 0; x < sizeX - 1; x++) {
        // Corner positions & scalar values
        for (let i = 0; i < 8; i++) {
          const cx = x + cornerOffsets[i][0];
          const cy = y + cornerOffsets[i][1];
          const cz = z + cornerOffsets[i][2];
          const wx = cx * cellSize - (center ? halfX : 0);
          const wy = cy * cellSize - (center ? halfY : 0);
          const wz = cz * cellSize - (center ? halfZ : 0);
          p[i] = [wx, wy, wz];
          val[i] = data[cx + cy * sizeX + cz * sizeX * sizeY];
          g[i] = gradientAt(data, sizeX, sizeY, sizeZ, cx, cy, cz);
        }

        // Cube index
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

/**
 * Build adjacency connections on a face given which edges are intersected (MC33)
 */
function connectFaceEdges(face, maskBits, valsMinusIso) {
  const { edges } = face;
  const present = edges.filter(e => (maskBits & (1 << e)) !== 0);
  const connections = [];

  if (present.length === 2) {
    connections.push([present[0], present[1]]);
  } else if (present.length === 4) {
    // Ambiguous: use asymptotic decider
    const [v0, v1, v2, v3] = face.verts;
    const f00 = valsMinusIso[v0];
    const f10 = valsMinusIso[v1];
    const f01 = valsMinusIso[v2];
    const f11 = valsMinusIso[v3];
    const decider = f00 * f11 - f10 * f01;
    const [e0, e1, e2, e3] = edges;
    if (decider > 0) {
      connections.push([e0, e1], [e2, e3]);
    } else if (decider < 0) {
      connections.push([e1, e2], [e3, e0]);
    } else {
      connections.push([e0, e1], [e2, e3]);
    }
  }

  return connections;
}

/**
 * Marching Cubes 33 algorithm - processes a chunk of Z slices
 * @param {Object} params - Algorithm parameters (same as marchingCubesChunk)
 * @returns {Object} - { positions: Float32Array, normals: Float32Array }
 */
export function marchingCubes33Chunk(params) {
  const { data, sizeX, sizeY, sizeZ, isoLevel, cellSize, center, zStart, zEnd } = params;

  const halfX = (sizeX - 1) * 0.5 * cellSize;
  const halfY = (sizeY - 1) * 0.5 * cellSize;
  const halfZ = (sizeZ - 1) * 0.5 * cellSize;

  const positions = [];
  const normals = [];

  // Reusable arrays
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
          grad[i] = gradientAt(data, sizeX, sizeY, sizeZ, cx, cy, cz);
        }

        // Build edge mask via lookup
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
        const neighbors = Array.from({ length: 12 }, () => []);

        for (const face of faces) {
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

            const adj = neighbors[curr];
            if (adj.length === 0) break;
            const next = adj[0] === prev ? adj[1] : adj[0];
            prev = curr;
            curr = next;
            if (curr === start) break;
            if (loopVerts.length > 24) break;
          }

          if (loopVerts.length >= 3) {
            // Triangulate fan
            for (let i = 1; i < loopVerts.length - 1; i++) {
              const a = loopVerts[0];
              const b = loopVerts[i];
              const c = loopVerts[i + 1];
              const na = loopNorms[0];
              const nb = loopNorms[i];
              const nc = loopNorms[i + 1];

              // Orientation check: geometric normal should align with averaged vertex normal
              const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
              const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
              const n = [
                e1[1] * e2[2] - e1[2] * e2[1],
                e1[2] * e2[0] - e1[0] * e2[2],
                e1[0] * e2[1] - e1[1] * e2[0]
              ];
              const gsum = [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]];
              const dot = n[0] * gsum[0] + n[1] * gsum[1] + n[2] * gsum[2];

              if (dot < 0) {
                // Flip winding: swap b and c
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

/**
 * Count voxels above threshold in a Z-slice range
 */
export function countVoxelsChunk(params) {
  const { data, sizeX, sizeY, sizeZ, threshold, zStart, zEnd } = params;

  const activeVoxels = [];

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

