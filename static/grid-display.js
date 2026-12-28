import {isWasmReady, countVoxelsChunk} from './marching-cubes-core.js';

// Create a cubic grid of given size and initial value
export function createGrid(size = 8, initialValue = 0) {
    const total = size * size * size;
    const data = new Float32Array(total);
    if (initialValue !== 0) data.fill(initialValue);
    return {size, sizeX: size, sizeY: size, sizeZ: size, data};
}

// Create a grid from MRI matrix data (normalizes values to 0-1 range)
// The data is in C-order where z varies fastest
// Our grid uses x, y, z as fastest to slowest, so we need to reorder accordingly
export function createGridFromMatrix(matrix) {
    // We interpret this as [sizeZ, sizeY, sizeX] to match our indexing
    const [d0, d1, d2] = matrix.shape;
    const sizeX = d2;  // last numpy dim = our X (varies fastest in our grid)
    const sizeY = d1;  // middle numpy dim = our Y
    const sizeZ = d0;  // first numpy dim = our Z (varies slowest)
    const srcData = matrix.data;

    // Find min/max for normalization
    // Should already be normalized but just in case
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < srcData.length; i++) {
        const v = srcData[i];
        if (v < min) min = v;
        if (v > max) max = v;
    }

    const range = max - min || 1;
    const total = sizeX * sizeY * sizeZ;
    const data = new Float32Array(total);

    // Normalize to 0-1 range and reorder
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

// Applies a function to each cell in the grid
export function forEachCell(grid, fn) {
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const {data} = grid;
    let i = 0;
    for (let z = 0; z < sizeZ; z++) {
        for (let y = 0; y < sizeY; y++) {
            for (let x = 0; x < sizeX; x++, i++) {
                fn(x, y, z, data[i]);
            }
        }
    }
}

// Create a voxel mesh from the scalar field using InstancedMesh
// opts: { threshold?: number, cellSize?: number, color?: number }
export async function makeVoxelMeshAsync(THREE, grid, opts = {}, onProgress = null) {
    // Default options
    const {
        threshold = 0.5,
        cellSize = 1,
        color = 0x44aa88,
    } = opts;

    // Grid dimensions
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const {data} = grid;

    const geometry = new THREE.BoxGeometry(cellSize, cellSize, cellSize);
    const material = new THREE.MeshStandardMaterial({color});

    // Fast Blood Wasm path for voxel counting
    if (isWasmReady()) {
        const activeVoxels = countVoxelsChunk({
            data: data instanceof Float32Array ? data : new Float32Array(data),
            sizeX,
            sizeY,
            sizeZ,
            threshold,
            zStart: 0,
            zEnd: sizeZ
        }).activeVoxels;
        const count = activeVoxels.length / 3;
        const mesh = new THREE.InstancedMesh(geometry, material, Math.max(count, 1));
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const dummy = new THREE.Object3D();
        const halfX = (sizeX - 1) * 0.5 * cellSize;
        const halfY = (sizeY - 1) * 0.5 * cellSize;
        const halfZ = (sizeZ - 1) * 0.5 * cellSize;
        for (let i = 0; i < count; i++) {
            dummy.position.set(
                activeVoxels[i * 3] * cellSize - halfX,
                activeVoxels[i * 3 + 1] * cellSize - halfY,
                activeVoxels[i * 3 + 2] * cellSize - halfZ
            );
            dummy.rotation.set(0, 0, 0);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
        }
        if (count === 0) {
            dummy.position.set(0, -1000, 0);
            dummy.updateMatrix();
            mesh.setMatrixAt(0, dummy.matrix);
        }
        if (onProgress) onProgress(1);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
    }

    // Count active voxels first
    let count = 0;
    for (let i = 0; i < data.length; i++) {
        if (data[i] >= threshold) count++;
    }

    // Create InstancedMesh
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(count, 1));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // Set instance matrices
    const dummy = new THREE.Object3D();
    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    const totalCells = sizeX * sizeY * sizeZ;
    const updateInterval = Math.max(1, Math.floor(totalCells / 100));

    // Fill instance matrices
    let idx = 0;
    let cellIndex = 0;
    for (let z = 0; z < sizeZ; z++) {
        for (let y = 0; y < sizeY; y++) {
            for (let x = 0; x < sizeX; x++) {
                const i = x + y * sizeX + z * sizeX * sizeY;
                const v = data[i];
                // Only place instance if above threshold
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
                // Progress callback
                if (onProgress && cellIndex % updateInterval === 0) {
                    onProgress(cellIndex / totalCells);
                    await new Promise(resolve => requestAnimationFrame(resolve));
                }
            }
        }
    }

    // Final progress callback
    if (onProgress) onProgress(1);

    // Ensure at least one instance exists to avoid material/geometry issues when count == 0
    if (idx === 0) {
        dummy.position.set(0, -1000, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(0, dummy.matrix);
    }

    // Update instance count
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
}

// Make a point cloud from the scalar field
// opts: { threshold?: number, cellSize?: number, colormap?: function, alpha?: function }
export async function makePointCloudAsync(THREE, grid, opts = {}, onProgress = null) {
    // Default options
    const {
        threshold = 0,
        cellSize = 1,
        colormap = defaultColorMap,
        alpha = (v) => 1
    } = opts;

    // Grid dimensions
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const {data} = grid;

    // Count points passing threshold
    let count = 0;
    for (let i = 0; i < data.length; i++) {
        if (data[i] >= threshold) count++;
    }
    if (count === 0) count = 1;

    // Prepare position and color arrays
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 4);
    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    const totalCells = sizeX * sizeY * sizeZ;
    const updateInterval = Math.max(1, Math.floor(totalCells / 100));

    // Fill position and color arrays
    let write = 0;
    let colorWrite = 0;
    let cellIndex = 0;
    for (let z = 0; z < sizeZ; z++) {
        for (let y = 0; y < sizeY; y++) {
            for (let x = 0; x < sizeX; x++) {
                const i = x + y * sizeX + z * sizeX * sizeY;
                const v = data[i];
                // Only add point if above threshold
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
                // Progress callback
                if (onProgress && cellIndex % updateInterval === 0) {
                    onProgress(cellIndex / totalCells);
                    await new Promise(resolve => requestAnimationFrame(resolve));
                }
            }
        }
    }

    // Progress done
    if (onProgress) onProgress(1);

    // If no points, place a dummy off-screen
    if (write === 0) {
        positions[0] = 0;
        positions[1] = -1000;
        positions[2] = 0;
        colors[0] = colors[1] = colors[2] = 0;
        colors[3] = 0;
    }

    // Create BufferGeometry and Points
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 4));

    // Create PointsMaterial
    const material = new THREE.PointsMaterial({
        size: cellSize * 0.5,
        vertexColors: true,
        transparent: true
    });

    // Create Points object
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
