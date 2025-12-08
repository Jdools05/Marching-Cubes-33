/**
 * Parallel dispatcher for marching cubes using Web Workers.
 * Manages worker pool and distributes work across Z-slices.
 */

import * as THREE from 'three';

// Worker pool management
let workerPool = [];
let poolSize = 0;

/**
 * Initialize or resize the worker pool
 */
function ensureWorkerPool(numWorkers) {
  if (poolSize === numWorkers) return;

  // Terminate existing workers
  workerPool.forEach(w => w.terminate());
  workerPool = [];

  // Create new workers
  for (let i = 0; i < numWorkers; i++) {
    const worker = new Worker('./marching-cubes-worker.js', { type: 'module' });
    workerPool.push(worker);
  }
  poolSize = numWorkers;
}

/**
 * Terminate all workers (call when done with parallel processing)
 */
export function terminateWorkers() {
  workerPool.forEach(w => w.terminate());
  workerPool = [];
  poolSize = 0;
}

/**
 * Get optimal number of workers based on hardware and grid size
 */
export function getOptimalWorkerCount(gridSizeZ) {
  const hwConcurrency = navigator.hardwareConcurrency || 4;
  // Don't create more workers than Z-slices, cap at hardware threads
  return Math.min(hwConcurrency, Math.max(1, gridSizeZ - 1));
}

/**
 * Run a task on a worker and return a promise
 */
function runWorkerTask(worker, type, params, taskId) {
  return new Promise((resolve, reject) => {
    const handler = (e) => {
      if (e.data.taskId === taskId) {
        worker.removeEventListener('message', handler);
        if (e.data.error) {
          reject(new Error(e.data.error));
        } else {
          resolve(e.data.result);
        }
      }
    };
    worker.addEventListener('message', handler);

    // Transfer the data array to avoid copying (worker will receive ownership)
    // But we need the data in all workers, so we copy instead
    worker.postMessage({ type, params, taskId });
  });
}

/**
 * Merge multiple geometry results into a single THREE.BufferGeometry
 */
function mergeResults(results) {
  // Calculate total lengths
  let totalPositions = 0;
  let totalNormals = 0;

  for (const result of results) {
    totalPositions += result.positions.length;
    totalNormals += result.normals.length;
  }

  // Merge arrays
  const positions = new Float32Array(totalPositions);
  const normals = new Float32Array(totalNormals);

  let posOffset = 0;
  let normOffset = 0;

  for (const result of results) {
    positions.set(result.positions, posOffset);
    normals.set(result.normals, normOffset);
    posOffset += result.positions.length;
    normOffset += result.normals.length;
  }

  // Create geometry
  const geom = new THREE.BufferGeometry();
  if (totalPositions === 0) {
    geom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
  } else {
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.computeBoundingSphere();
    geom.computeBoundingBox();
  }

  return geom;
}

/**
 * Common parallel execution logic for marching cubes algorithms
 * @param {string} type - Algorithm type ('marchingCubes' or 'marchingCubes33')
 * @param {Object} grid - Grid with data, sizeX, sizeY, sizeZ
 * @param {number} isoLevel - ISO level
 * @param {Object} opts - Options (cellSize, center)
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<THREE.BufferGeometry>}
 */
async function runParallelMarchingCubes(type, grid, isoLevel, opts, onProgress) {
  const cellSize = opts.cellSize ?? 1;
  const center = opts.center ?? true;
  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const sizeZ = grid.sizeZ ?? grid.size;

  const numWorkers = getOptimalWorkerCount(sizeZ);
  ensureWorkerPool(numWorkers);

  // Divide Z-slices among workers
  const totalSlices = sizeZ - 1;
  const slicesPerWorker = Math.ceil(totalSlices / numWorkers);

  // Prepare data for transfer (create a copy as ArrayBuffer)
  const dataArray = grid.data instanceof Float32Array ? grid.data : new Float32Array(grid.data);

  const tasks = [];
  let taskId = 0;

  for (let i = 0; i < numWorkers; i++) {
    const zStart = i * slicesPerWorker;
    const zEnd = Math.min((i + 1) * slicesPerWorker, totalSlices);

    if (zStart >= totalSlices) break;

    const params = {
      data: dataArray,
      sizeX,
      sizeY,
      sizeZ,
      isoLevel,
      cellSize,
      center,
      zStart,
      zEnd
    };

    tasks.push({
      worker: workerPool[i],
      type,
      params,
      taskId: taskId++
    });
  }

  // Track progress
  let completed = 0;
  const totalTasks = tasks.length;

  // Execute all tasks in parallel
  const results = await Promise.all(
    tasks.map(async (task) => {
      const result = await runWorkerTask(task.worker, task.type, task.params, task.taskId);
      completed++;
      if (onProgress) {
        onProgress(completed / totalTasks);
      }
      return result;
    })
  );

  // Merge results into single geometry
  return mergeResults(results);
}

/**
 * Parallel Marching Cubes algorithm using Web Workers
 * @param {Object} grid - Grid with data, sizeX, sizeY, sizeZ
 * @param {number} isoLevel - ISO level (default 0.5)
 * @param {Object} opts - Options: cellSize, center
 * @param {Function} onProgress - Progress callback (0-1)
 * @returns {Promise<THREE.BufferGeometry>}
 */
export async function marchingCubesParallel(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
  return runParallelMarchingCubes('marchingCubes', grid, isoLevel, opts, onProgress);
}

/**
 * Parallel Marching Cubes 33 algorithm using Web Workers
 * @param {Object} grid - Grid with data, sizeX, sizeY, sizeZ
 * @param {number} isoLevel - ISO level (default 0.5)
 * @param {Object} opts - Options: cellSize, center
 * @param {Function} onProgress - Progress callback (0-1)
 * @returns {Promise<THREE.BufferGeometry>}
 */
export async function marchingCubes33Parallel(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
  return runParallelMarchingCubes('marchingCubes33', grid, isoLevel, opts, onProgress);
}

/**
 * Parallel voxel counting for building InstancedMesh
 * @param {Object} grid - Grid with data, sizeX, sizeY, sizeZ
 * @param {number} threshold - Voxel threshold
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Int32Array>} - Flat array of [x,y,z, x,y,z, ...] active voxel positions
 */
export async function countVoxelsParallel(grid, threshold, onProgress = null) {
  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const sizeZ = grid.sizeZ ?? grid.size;

  const numWorkers = getOptimalWorkerCount(sizeZ);
  ensureWorkerPool(numWorkers);

  const slicesPerWorker = Math.ceil(sizeZ / numWorkers);
  const dataArray = grid.data instanceof Float32Array ? grid.data : new Float32Array(grid.data);

  const tasks = [];
  let taskId = 0;

  for (let i = 0; i < numWorkers; i++) {
    const zStart = i * slicesPerWorker;
    const zEnd = Math.min((i + 1) * slicesPerWorker, sizeZ);

    if (zStart >= sizeZ) break;

    const params = {
      data: dataArray,
      sizeX,
      sizeY,
      sizeZ,
      threshold,
      zStart,
      zEnd
    };

    tasks.push({
      worker: workerPool[i],
      type: 'countVoxels',
      params,
      taskId: taskId++
    });
  }

  let completed = 0;
  const totalTasks = tasks.length;

  const results = await Promise.all(
    tasks.map(async (task) => {
      const result = await runWorkerTask(task.worker, task.type, task.params, task.taskId);
      completed++;
      if (onProgress) {
        onProgress(completed / totalTasks);
      }
      return result;
    })
  );

  // Merge voxel positions
  let totalVoxels = 0;
  for (const result of results) {
    totalVoxels += result.activeVoxels.length;
  }

  const merged = new Int32Array(totalVoxels);
  let offset = 0;
  for (const result of results) {
    merged.set(result.activeVoxels, offset);
    offset += result.activeVoxels.length;
  }

  return merged;
}

/**
 * Build voxel mesh using parallel worker counting
 * @param {Object} THREE - Three.js module
 * @param {Object} grid - Grid data
 * @param {Object} opts - Options: threshold, cellSize, color
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<THREE.InstancedMesh>}
 */
export async function makeVoxelMeshParallel(THREE, grid, opts = {}, onProgress = null) {
  const { threshold = 0.5, cellSize = 1, color = 0x44aa88 } = opts;

  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const sizeZ = grid.sizeZ ?? grid.size;

  // Get active voxel positions in parallel
  const activeVoxels = await countVoxelsParallel(grid, threshold, onProgress);
  const count = activeVoxels.length / 3;

  const geometry = new THREE.BoxGeometry(cellSize, cellSize, cellSize);
  const material = new THREE.MeshStandardMaterial({ color });

  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(count, 1));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const dummy = new THREE.Object3D();
  const halfX = (sizeX - 1) * 0.5 * cellSize;
  const halfY = (sizeY - 1) * 0.5 * cellSize;
  const halfZ = (sizeZ - 1) * 0.5 * cellSize;

  for (let i = 0; i < count; i++) {
    const x = activeVoxels[i * 3];
    const y = activeVoxels[i * 3 + 1];
    const z = activeVoxels[i * 3 + 2];

    dummy.position.set(
      x * cellSize - halfX,
      y * cellSize - halfY,
      z * cellSize - halfZ
    );
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }

  // Handle empty case
  if (count === 0) {
    dummy.position.set(0, -1000, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(0, dummy.matrix);
  }

  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return mesh;
}

/**
 * Auto-select between parallel and async versions based on grid size
 * Uses parallel for larger grids, async for smaller ones
 */
export async function marchingCubesAuto(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
  const sizeZ = grid.sizeZ ?? grid.size;
  const voxelCount = (grid.sizeX ?? grid.size) * (grid.sizeY ?? grid.size) * sizeZ;

  // Use parallel for grids larger than 50k voxels
  if (voxelCount > 50000 && sizeZ > 4) {
    return marchingCubesParallel(grid, isoLevel, opts, onProgress);
  }

  // Fall back to async version (import dynamically to avoid circular deps)
  const { marchingCubesAsync } = await import('./marching-cubes.js');
  return marchingCubesAsync(grid, isoLevel, opts, onProgress);
}

/**
 * Auto-select between parallel and async versions for MC33
 */
export async function marchingCubes33Auto(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
  const sizeZ = grid.sizeZ ?? grid.size;
  const voxelCount = (grid.sizeX ?? grid.size) * (grid.sizeY ?? grid.size) * sizeZ;

  if (voxelCount > 50000 && sizeZ > 4) {
    return marchingCubes33Parallel(grid, isoLevel, opts, onProgress);
  }

  const { marchingCubes33Async } = await import('./marching-cubes-33.js');
  return marchingCubes33Async(grid, isoLevel, opts, onProgress);
}

