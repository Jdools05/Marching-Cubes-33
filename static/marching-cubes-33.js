import * as THREE from 'three';
import { edgeVertexIndices, edgeMasks } from './marching-cubes-lookup.js';

// Corner offsets using lookup file's bit layout:
// i: 0..7, x = (i & 1), y = (i & 2) >> 1, z = (i & 4) >> 2
const cornerOffset = [
  new THREE.Vector3(0, 0, 0), // 0
  new THREE.Vector3(1, 0, 0), // 1
  new THREE.Vector3(0, 1, 0), // 2
  new THREE.Vector3(1, 1, 0), // 3
  new THREE.Vector3(0, 0, 1), // 4
  new THREE.Vector3(1, 0, 1), // 5
  new THREE.Vector3(0, 1, 1), // 6
  new THREE.Vector3(1, 1, 1), // 7
];

// Face definitions: for each face, list its 4 vertex indices (cycle) and the 4 edge indices (cycle)
const faces = [
  // -X face (x=0)
  { verts: [0, 2, 6, 4], edges: [3, 11, 7, 8] },
  // +X face (x=1)
  { verts: [1, 3, 7, 5], edges: [1, 10, 5, 9] },
  // -Y face (y=0)
  { verts: [0, 1, 5, 4], edges: [0, 9, 4, 8] },
  // +Y face (y=1)
  { verts: [2, 3, 7, 6], edges: [2, 10, 6, 11] },
  // -Z face (z=0)
  { verts: [0, 1, 3, 2], edges: [0, 1, 2, 3] },
  // +Z face (z=1)
  { verts: [4, 5, 7, 6], edges: [4, 5, 6, 7] },
];

function valueAt(grid, x, y, z) {
  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const sizeZ = grid.sizeZ ?? grid.size;
  if (x < 0 || y < 0 || z < 0 || x >= sizeX || y >= sizeY || z >= sizeZ) return 0;
  return grid.data[x + y * sizeX + z * sizeX * sizeY];
}

function gradientAt(grid, x, y, z) {
  const gx = 0.5 * (valueAt(grid, x + 1, y, z) - valueAt(grid, x - 1, y, z));
  const gy = 0.5 * (valueAt(grid, x, y + 1, z) - valueAt(grid, x, y - 1, z));
  const gz = 0.5 * (valueAt(grid, x, y, z + 1) - valueAt(grid, x, y, z - 1));
  return new THREE.Vector3(gx, gy, gz);
}

// Build adjacency connections on a face given which edges are intersected.
function connectFaceEdges(face, maskBits, valsMinusIso) {
  const { edges } = face;
  const present = edges.filter(e => (maskBits & (1 << e)) !== 0);
  const connections = [];

  if (present.length === 2) {
    // Simple case: link the two edges
    connections.push([present[0], present[1]]);
  } else if (present.length === 4) {
    // Ambiguous: use asymptotic decider
    const [v0, v1, v2, v3] = face.verts;
    const f00 = valsMinusIso[v0];
    const f10 = valsMinusIso[v1];
    const f01 = valsMinusIso[v2];
    const f11 = valsMinusIso[v3];
    const decider = f00 * f11 - f10 * f01;
    // Two possible pairings in marching squares
    const [e0, e1, e2, e3] = edges;
    if (decider > 0) {
      // Pair (e0-e1) and (e2-e3)
      connections.push([e0, e1], [e2, e3]);
    } else if (decider < 0) {
      // Pair (e1-e2) and (e3-e0)
      connections.push([e1, e2], [e3, e0]);
    } else {
      // Tie-breaker: fall back to a stable default
      connections.push([e0, e1], [e2, e3]);
    }
  }

  return connections;
}

export function marchingCubes33(grid, isoLevel = 0.5, opts = {}) {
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

        // temp vectors for orientation check
        const ta = new THREE.Vector3();
        const tb = new THREE.Vector3();
        const tc = new THREE.Vector3();
        const e1 = new THREE.Vector3();
        const e2 = new THREE.Vector3();
        const n = new THREE.Vector3();
        const gsum = new THREE.Vector3();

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

            const adj = neighbors[curr];
            if (adj.length === 0) break; // safety
            // choose next neighbor different from prev
            const next = adj[0] === prev ? adj[1] : adj[0];
            prev = curr;
            curr = next;
            if (curr === start) break;
            // safety cap
            if (loopVerts.length > 24) break;
          }

          if (loopVerts.length >= 3) {
            // Triangulate fan around centroid
            const center = new THREE.Vector3();
            for (const v of loopVerts) center.add(v);
            center.multiplyScalar(1 / loopVerts.length);

            // Use vertex normals as given, but enforce consistent triangle orientation
            for (let i = 1; i < loopVerts.length - 1; i++) {
              const a = loopVerts[0];
              const b = loopVerts[i];
              const c = loopVerts[i + 1];
              const na = loopNorms[0];
              const nb = loopNorms[i];
              const nc = loopNorms[i + 1];

              // Orientation check: geometric normal should align with averaged vertex normal (outward)
              ta.copy(a); tb.copy(b); tc.copy(c);
              e1.subVectors(tb, ta);
              e2.subVectors(tc, ta);
              n.copy(e1).cross(e2); // not normalized; sign is sufficient
              gsum.copy(na).add(nb).add(nc);

              if (n.dot(gsum) < 0) {
                // Flip winding: swap b and c, and their normals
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

  const geom = new THREE.BufferGeometry();
  if (positions.length === 0) {
    geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
    return geom;
  }

  geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(positions), 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(normals), 3));
  geom.computeBoundingSphere();
  geom.computeBoundingBox();
  return geom;
}

// Async version with progress callback
export async function marchingCubes33Async(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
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
        if (mask !== 0) {
          // Interpolate intersections along cube edges
          for (let e = 0; e < 12; e++) {
            if (mask & (1 << e)) {
              const [a, b] = edgeVertexIndices[e];
              const va = val[a], vb = val[b];
              const mu = (isoLevel - va) / (vb - va);
              vertList[e] = new THREE.Vector3(
                p[a].x + mu * (p[b].x - p[a].x),
                p[a].y + mu * (p[b].y - p[a].y),
                p[a].z + mu * (p[b].z - p[a].z)
              );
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
          const ta = new THREE.Vector3();
          const tb = new THREE.Vector3();
          const tc = new THREE.Vector3();
          const e1 = new THREE.Vector3();
          const e2 = new THREE.Vector3();
          const n = new THREE.Vector3();
          const gsum = new THREE.Vector3();

          for (let e = 0; e < 12; e++) {
            if (!vertList[e] || visited[e] || neighbors[e].length === 0) continue;

            const loopVerts = [];
            const loopNorms = [];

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
              for (let i = 1; i < loopVerts.length - 1; i++) {
                const a = loopVerts[0];
                const b = loopVerts[i];
                const c = loopVerts[i + 1];
                const na = loopNorms[0];
                const nb = loopNorms[i];
                const nc = loopNorms[i + 1];

                ta.copy(a); tb.copy(b); tc.copy(c);
                e1.subVectors(tb, ta);
                e2.subVectors(tc, ta);
                n.copy(e1).cross(e2);
                gsum.copy(na).add(nb).add(nc);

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
        if (onProgress && cellCount % updateInterval === 0) {
          onProgress(cellCount / totalCells);
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
      }
    }
  }

  if (onProgress) onProgress(1);

  const geom = new THREE.BufferGeometry();
  if (positions.length === 0) {
    geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
    return geom;
  }

  geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(positions), 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(normals), 3));
  geom.computeBoundingSphere();
  geom.computeBoundingBox();
  return geom;
}

export function orientMC33Triangles(THREE, triangles, grid, opts = { cellSize: 1 }) {
    const cellSize = opts.cellSize ?? 1;

    // Grid accessors
    const nx = grid.nx ?? grid.width ?? grid.size?.x;
    const ny = grid.ny ?? grid.height ?? grid.size?.y;
    const nz = grid.nz ?? grid.depth ?? grid.size?.z;
    const values = grid.values ?? grid.data;

    const idx = (x, y, z) => x + nx * (y + ny * z);

    function sampleGradient(x, y, z) {
        const gx = x / cellSize, gy = y / cellSize, gz = z / cellSize;
        const ix = Math.max(1, Math.min(nx - 2, Math.floor(gx)));
        const iy = Math.max(1, Math.min(ny - 2, Math.floor(gy)));
        const iz = Math.max(1, Math.min(nz - 2, Math.floor(gz)));

        const dvx = values[idx(ix + 1, iy, iz)] - values[idx(ix - 1, iy, iz)];
        const dvy = values[idx(ix, iy + 1, iz)] - values[idx(ix, iy - 1, iz)];
        const dvz = values[idx(ix, iy, iz + 1)] - values[idx(ix, iy, iz - 1)];
        return new THREE.Vector3(dvx, dvy, dvz).multiplyScalar(0.5 / cellSize);
    }

    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
    const g0 = new THREE.Vector3(), g1 = new THREE.Vector3(), g2 = new THREE.Vector3(), g = new THREE.Vector3();

    for (let i = 0; i < triangles.length; i++) {
        // triangle as { a:[x,y,z], b:[x,y,z], c:[x,y,z] }
        a.set(triangles[i].a[0], triangles[i].a[1], triangles[i].a[2]);
        b.set(triangles[i].b[0], triangles[i].b[1], triangles[i].b[2]);
        c.set(triangles[i].c[0], triangles[i].c[1], triangles[i].c[2]);

        // geometric normal
        e1.subVectors(b, a);
        e2.subVectors(c, a);
        n.copy(e1).cross(e2); // not normalized; sign is sufficient

        // average gradient at vertices (points from low to high scalar values)
        g0.copy(sampleGradient(a.x, a.y, a.z));
        g1.copy(sampleGradient(b.x, b.y, b.z));
        g2.copy(sampleGradient(c.x, c.y, c.z));
        g.copy(g0).add(g1).add(g2);

        // If normal opposes gradient, flip winding (swap b and c)
        if (n.dot(g) < 0) {
            const tmp = triangles[i].b;
            triangles[i].b = triangles[i].c;
            triangles[i].c = tmp;
        }
    }
    return triangles;
}
