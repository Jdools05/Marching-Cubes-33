// Minimal voxel grid utilities and a simple Three.js renderer for visualization
// The grid stores scalar values (density) per cell; you can threshold them later for marching cubes.

export function createGrid(size = 8, initialValue = 0) {
  const total = size * size * size;
  const data = new Float32Array(total);
  if (initialValue !== 0) data.fill(initialValue);
  return { size, sizeX: size, sizeY: size, sizeZ: size, data };
}

// Create a non-cubic 3D grid with different dimensions
export function createGrid3D(sizeX, sizeY, sizeZ, initialValue = 0) {
  const total = sizeX * sizeY * sizeZ;
  const data = new Float32Array(total);
  if (initialValue !== 0) data.fill(initialValue);
  // size is kept for backward compatibility (uses max dimension)
  return { size: Math.max(sizeX, sizeY, sizeZ), sizeX, sizeY, sizeZ, data };
}

// Create a grid from MRI matrix data (normalizes values to 0-1 range)
// Note: numpy tobytes() uses C-order where last dimension varies fastest
// Our grid uses x + y*sizeX + z*sizeX*sizeY where x varies fastest
// So we need to reorder the data appropriately
export function createGridFromMatrix(matrix) {
  // numpy shape [d0, d1, d2] - in C-order, d2 varies fastest
  // We interpret this as [sizeZ, sizeY, sizeX] to match our indexing
  const [d0, d1, d2] = matrix.shape;
  const sizeX = d2;  // last numpy dim = our X (varies fastest in our grid)
  const sizeY = d1;  // middle numpy dim = our Y
  const sizeZ = d0;  // first numpy dim = our Z (varies slowest)
  const srcData = matrix.data;

  // Find min/max for normalization
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < srcData.length; i++) {
    const v = srcData[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }

  const range = max - min || 1; // avoid division by zero
  const total = sizeX * sizeY * sizeZ;
  const data = new Float32Array(total);

  // Reorder from C-order (z,y,x with x fastest in source) to our order (x + y*sizeX + z*sizeX*sizeY)
  // C-order source index: x + y * sizeX + z * sizeX * sizeY (x varies fastest) - actually matches!
  // Wait - C-order for shape [d0,d1,d2] means index = d2 + d1*shape[2] + d0*shape[2]*shape[1]
  // So srcData[i] where i = x + y*sizeX + z*sizeX*sizeY already has x varying fastest
  // The shapes just need to be swapped: numpy [d0,d1,d2] -> our [sizeX=d2, sizeY=d1, sizeZ=d0]

  // Normalize to 0-1 range - data layout already matches since C-order has last dim fastest
  for (let i = 0; i < srcData.length; i++) {
    data[i] = (srcData[i] - min) / range;
  }

  return {
    size: Math.max(sizeX, sizeY, sizeZ),
    sizeX,
    sizeY,
    sizeZ,
    data,
    originalMin: min,
    originalMax: max
  };
}

export function index3D(grid, x, y, z) {
  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  return x + y * sizeX + z * sizeX * sizeY;
}

export function inBounds(grid, x, y, z) {
  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const sizeZ = grid.sizeZ ?? grid.size;
  return x >= 0 && y >= 0 && z >= 0 && x < sizeX && y < sizeY && z < sizeZ;
}

export function setValue(grid, x, y, z, value) {
  if (!inBounds(grid, x, y, z)) return;
  grid.data[index3D(grid, x, y, z)] = value;
}

export function getValue(grid, x, y, z) {
  if (!inBounds(grid, x, y, z)) return undefined;
  return grid.data[index3D(grid, x, y, z)];
}

export function forEachCell(grid, fn) {
  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const sizeZ = grid.sizeZ ?? grid.size;
  const { data } = grid;
  let i = 0;
  for (let z = 0; z < sizeZ; z++) {
    for (let y = 0; y < sizeY; y++) {
      for (let x = 0; x < sizeX; x++, i++) {
        fn(x, y, z, data[i]);
      }
    }
  }
}

// Simple visualization: render voxels with value >= threshold as cubes using InstancedMesh.
// cellSize controls spacing; origin centers the grid.
export function makeVoxelMesh(THREE, grid, opts = {}) {
  const {
    threshold = 0.5,
    cellSize = 1,
    color = 0x44aa88,
  } = opts;

  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const sizeZ = grid.sizeZ ?? grid.size;

  const geometry = new THREE.BoxGeometry(cellSize, cellSize, cellSize);
  const material = new THREE.MeshStandardMaterial({ color });

  // Count active voxels first
  let count = 0;
  forEachCell(grid, (x, y, z, v) => {
    if (v >= threshold) count++;
  });

  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(count, 1));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const dummy = new THREE.Object3D();
  const halfX = (sizeX - 1) * 0.5 * cellSize;
  const halfY = (sizeY - 1) * 0.5 * cellSize;
  const halfZ = (sizeZ - 1) * 0.5 * cellSize;

  let idx = 0;
  forEachCell(grid, (x, y, z, v) => {
    if (v >= threshold) {
      dummy.position.set(
        x * cellSize - halfX,
        y * cellSize - halfY,
        z * cellSize - halfZ
      );
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    }
  });

  // Ensure at least one instance exists to avoid material/geometry issues when count == 0
  if (idx === 0) {
    dummy.position.set(0, -1000, 0); // put far away
    dummy.updateMatrix();
    mesh.setMatrixAt(0, dummy.matrix);
  }

  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Async version with progress callback
export async function makeVoxelMeshAsync(THREE, grid, opts = {}, onProgress = null) {
  const {
    threshold = 0.5,
    cellSize = 1,
    color = 0x44aa88,
  } = opts;

  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const sizeZ = grid.sizeZ ?? grid.size;
  const { data } = grid;

  const geometry = new THREE.BoxGeometry(cellSize, cellSize, cellSize);
  const material = new THREE.MeshStandardMaterial({ color });

  // Count active voxels first
  let count = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] >= threshold) count++;
  }

  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(count, 1));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const dummy = new THREE.Object3D();
  const halfX = (sizeX - 1) * 0.5 * cellSize;
  const halfY = (sizeY - 1) * 0.5 * cellSize;
  const halfZ = (sizeZ - 1) * 0.5 * cellSize;

  const totalCells = sizeX * sizeY * sizeZ;
  const updateInterval = Math.max(1, Math.floor(totalCells / 100));

  let idx = 0;
  let cellIndex = 0;
  for (let z = 0; z < sizeZ; z++) {
    for (let y = 0; y < sizeY; y++) {
      for (let x = 0; x < sizeX; x++) {
        const i = x + y * sizeX + z * sizeX * sizeY;
        const v = data[i];
        if (v >= threshold) {
          dummy.position.set(
            x * cellSize - halfX,
            y * cellSize - halfY,
            z * cellSize - halfZ
          );
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(idx++, dummy.matrix);
        }

        cellIndex++;
        if (onProgress && cellIndex % updateInterval === 0) {
          onProgress(cellIndex / totalCells);
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
      }
    }
  }

  if (onProgress) onProgress(1);

  // Ensure at least one instance exists to avoid material/geometry issues when count == 0
  if (idx === 0) {
    dummy.position.set(0, -1000, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(0, dummy.matrix);
  }

  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Example: fill grid with a sphere field where value decreases with distance from center
// opts: { mode: 'linear'|'smooth'|'power'|'gaussian', exponent?: number, sigma?: number, clampOutside?: boolean }
export function fillSphere(grid, center, radius, opts = {}) {
  const { mode = 'linear', exponent = 2, sigma = radius * 0.35, clampOutside = true } = opts;
  const r = Math.max(1e-6, radius);
  forEachCell(grid, (x, y, z) => {
    const dx = x - center.x;
    const dy = y - center.y;
    const dz = z - center.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const d = Math.sqrt(d2);

    let v;
    if (mode === 'gaussian') {
      v = Math.exp(-(d * d) / (2 * sigma * sigma));
      if (clampOutside && d > r) v = 0;
    } else {
      const t = Math.min(1, d / r);
      switch (mode) {
        case 'smooth': {
          const s = t * t * (3 - 2 * t); // smoothstep
          v = 1 - s;
          break;
        }
        case 'power': {
          v = Math.pow(1 - t, exponent);
          break;
        }
        case 'linear':
        default: {
          v = 1 - t;
        }
      }
    }
    setValue(grid, x, y, z, v);
  });
}

// Create a point cloud from the scalar field with colors mapped from values.
// opts: { threshold?: number, cellSize?: number, colormap?: (v)=>[r,g,b], alpha?: (v)=>number }
export function makePointCloud(THREE, grid, opts = {}) {
    const {
        threshold = 0,
        cellSize = 1,
        colormap = defaultColorMap,
        alpha = (v) => 1
    } = opts;

    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const { data } = grid;

    // Count points passing threshold
    let count = 0;
    for (let i = 0; i < data.length; i++) {
        if (data[i] >= threshold) count++;
    }
    if (count === 0) count = 1; // avoid empty geometry

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 4); // RGBA
    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    let write = 0;
    let colorWrite = 0;
    let i = 0;
    for (let z = 0; z < sizeZ; z++) {
        for (let y = 0; y < sizeY; y++) {
            for (let x = 0; x < sizeX; x++, i++) {
                const v = data[i];
                if (v < threshold) continue;
                positions[write++] = x * cellSize - halfX;
                positions[write++] = y * cellSize - halfY;
                positions[write++] = z * cellSize - halfZ;
                const [r, g, b] = colormap(v);
                colors[colorWrite++] = r;
                colors[colorWrite++] = g;
                colors[colorWrite++] = b;
                colors[colorWrite++] = alpha(v);
            }
        }
    }
    // If no points, place a dummy off-screen
    if (write === 0) {
        positions[0] = 0;
        positions[1] = -1000;
        positions[2] = 0;
        colors[0] = colors[1] = colors[2] = 0;
        colors[3] = 0;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 4));

    const material = new THREE.PointsMaterial({
        size: cellSize * 0.5,
        vertexColors: true,
        transparent: true
    });

    const points = new THREE.Points(geom, material);
    points.frustumCulled = true;
    return points;
}

// Async version with progress callback
export async function makePointCloudAsync(THREE, grid, opts = {}, onProgress = null) {
    const {
        threshold = 0,
        cellSize = 1,
        colormap = defaultColorMap,
        alpha = (v) => 1
    } = opts;

    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const { data } = grid;

    // Count points passing threshold
    let count = 0;
    for (let i = 0; i < data.length; i++) {
        if (data[i] >= threshold) count++;
    }
    if (count === 0) count = 1;

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 4);
    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    const totalCells = sizeX * sizeY * sizeZ;
    const updateInterval = Math.max(1, Math.floor(totalCells / 100));

    let write = 0;
    let colorWrite = 0;
    let cellIndex = 0;
    for (let z = 0; z < sizeZ; z++) {
        for (let y = 0; y < sizeY; y++) {
            for (let x = 0; x < sizeX; x++) {
                const i = x + y * sizeX + z * sizeX * sizeY;
                const v = data[i];
                if (v >= threshold) {
                    positions[write++] = x * cellSize - halfX;
                    positions[write++] = y * cellSize - halfY;
                    positions[write++] = z * cellSize - halfZ;
                    const [r, g, b] = colormap(v);
                    colors[colorWrite++] = r;
                    colors[colorWrite++] = g;
                    colors[colorWrite++] = b;
                    colors[colorWrite++] = alpha(v);
                }

                cellIndex++;
                if (onProgress && cellIndex % updateInterval === 0) {
                    onProgress(cellIndex / totalCells);
                    await new Promise(resolve => requestAnimationFrame(resolve));
                }
            }
        }
    }

    if (onProgress) onProgress(1);

    // If no points, place a dummy off-screen
    if (write === 0) {
        positions[0] = 0;
        positions[1] = -1000;
        positions[2] = 0;
        colors[0] = colors[1] = colors[2] = 0;
        colors[3] = 0;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 4));

    const material = new THREE.PointsMaterial({
        size: cellSize * 0.5,
        vertexColors: true,
        transparent: true
    });

    const points = new THREE.Points(geom, material);
    points.frustumCulled = true;
    return points;
}

// Simple colormap: blue -> cyan -> green -> yellow -> red
function defaultColorMap(v) {
    const t = Math.max(0, Math.min(1, v));
    // Piecewise gradient
    if (t < 0.25) { // blue to cyan
        const k = t / 0.25;
        return [0, k, 1];
    } else if (t < 0.5) { // cyan to green
        const k = (t - 0.25) / 0.25;
        return [0, 1, 1 - k];
    } else if (t < 0.75) { // green to yellow
        const k = (t - 0.5) / 0.25;
        return [k, 1, 0];
    } else { // yellow to red
        const k = (t - 0.75) / 0.25;
        return [1, 1 - k, 0];
    }
}
