// Minimal voxel grid utilities and a simple Three.js renderer for visualization
// The grid stores scalar values (density) per cell; you can threshold them later for marching cubes.

export function createGrid(size = 8, initialValue = 0) {
  const total = size * size * size;
  const data = new Float32Array(total);
  if (initialValue !== 0) data.fill(initialValue);
  return { size, data };
}

export function index3D(grid, x, y, z) {
  const { size } = grid;
  return x + y * size + z * size * size;
}

export function inBounds(grid, x, y, z) {
  const { size } = grid;
  return x >= 0 && y >= 0 && z >= 0 && x < size && y < size && z < size;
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
  const { size, data } = grid;
  let i = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++, i++) {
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

  const { size } = grid;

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
  const half = (size - 1) * 0.5 * cellSize; // center grid around origin

  let idx = 0;
  forEachCell(grid, (x, y, z, v) => {
    if (v >= threshold) {
      dummy.position.set(
        x * cellSize - half,
        y * cellSize - half,
        z * cellSize - half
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

    const { size, data } = grid;
    // Count points passing threshold
    let count = 0;
    for (let i = 0; i < data.length; i++) {
        if (data[i] >= threshold) count++;
    }
    if (count === 0) count = 1; // avoid empty geometry

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 4); // RGBA
    const half = (size - 1) * 0.5 * cellSize;

    let write = 0;
    let colorWrite = 0;
    let i = 0;
    for (let z = 0; z < size; z++) {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++, i++) {
                const v = data[i];
                if (v < threshold) continue;
                positions[write++] = x * cellSize - half;
                positions[write++] = y * cellSize - half;
                positions[write++] = z * cellSize - half;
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
        transparent: true,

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
