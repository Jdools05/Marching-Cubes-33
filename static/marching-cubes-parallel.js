import * as THREE from 'three';

// Worker pool management
let workerPool = [];
let poolSize = 0;

// Ensure the worker pool has the desired number of workers
function ensureWorkerPool(numWorkers) {
    if (poolSize === numWorkers) return;

    // Terminate existing workers
    workerPool.forEach(w => w.terminate());
    workerPool = [];

    // Create worker URL using import.meta.url for proper path resolution
    const workerUrl = new URL('./marching-cubes-worker.js', import.meta.url);

    // Create new workers
    for (let i = 0; i < numWorkers; i++) {
        const worker = new Worker(workerUrl, {type: 'module'});
        worker.onerror = (e) => {
            console.error('Worker initialization error:', e);
            console.error('Error details:', {
                message: e.message,
                filename: e.filename,
                lineno: e.lineno,
                colno: e.colno,
                error: e.error
            });
        };
        workerPool.push(worker);
    }
    poolSize = numWorkers;
}

// Terminate all workers in the pool
export function terminateWorkers() {
    workerPool.forEach(w => w.terminate());
    workerPool = [];
    poolSize = 0;
}

// Determine optimal number of workers based on grid size and hardware concurrency
export function getOptimalWorkerCount(gridSizeZ) {
    const hwConcurrency = navigator.hardwareConcurrency || 4;
    // Don't create more workers than Z-slices
    return Math.min(hwConcurrency, Math.max(1, gridSizeZ - 1));
}

// Run a task on a worker and return a promise for the result
function runWorkerTask(worker, type, params, taskId) {
    return new Promise((resolve, reject) => {
        const TIMEOUT_MS = 60000; // 60 second timeout
        let timeoutId;

        const cleanup = () => {
            clearTimeout(timeoutId);
            worker.removeEventListener('message', handler);
            worker.removeEventListener('error', errorHandler);
        };

        const handler = (e) => {
            if (e.data.taskId === taskId) {
                cleanup();
                if (e.data.error) {
                    reject(new Error(e.data.error));
                } else {
                    resolve(e.data.result);
                }
            }
        };
        const errorHandler = (e) => {
            cleanup();
            console.error('Worker error:', e);
            reject(new Error(`Worker error: ${e.message || 'Unknown error'}`));
        };

        timeoutId = setTimeout(() => {
            cleanup();
            reject(new Error(`Worker task timed out after ${TIMEOUT_MS}ms`));
        }, TIMEOUT_MS);

        worker.addEventListener('message', handler);
        worker.addEventListener('error', errorHandler);

        // Transfer the data array to avoid copying
        // But we need the data in all workers, so we copy instead
        worker.postMessage({type, params, taskId});
    });
}

// Merge results from all workers into a single BufferGeometry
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

    // Copy data into merged arrays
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

// Main function to run parallel marching cubes
async function runParallelMarchingCubes(type, grid, isoLevel, opts, onProgress) {
    const cellSize = opts.cellSize ?? 1;
    const center = opts.center ?? true;
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;

    // Determine number of workers
    const numWorkers = getOptimalWorkerCount(sizeZ);
    ensureWorkerPool(numWorkers);

    // Divide Z-slices among workers
    const totalSlices = sizeZ - 1;
    const slicesPerWorker = Math.ceil(totalSlices / numWorkers);

    // Prepare data for transfer (create a copy as ArrayBuffer)
    const dataArray = grid.data instanceof Float32Array ? grid.data : new Float32Array(grid.data);

    const tasks = [];
    let taskId = 0;

    // Create tasks for each worker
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

// Exported functions
export async function marchingCubesParallel(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
    return runParallelMarchingCubes('marchingCubes', grid, isoLevel, opts, onProgress);
}

export async function marchingCubes33Parallel(grid, isoLevel = 0.5, opts = {}, onProgress = null) {
    return runParallelMarchingCubes('marchingCubes33', grid, isoLevel, opts, onProgress);
}

// Count active voxels in parallel
export async function countVoxelsParallel(grid, threshold, onProgress = null) {
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;

    // Determine number of workers
    const numWorkers = getOptimalWorkerCount(sizeZ);
    ensureWorkerPool(numWorkers);

    // Divide Z-slices among workers
    const slicesPerWorker = Math.ceil(sizeZ / numWorkers);
    const dataArray = grid.data instanceof Float32Array ? grid.data : new Float32Array(grid.data);

    const tasks = [];
    let taskId = 0;

    // Create tasks for each worker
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

// Create a voxel mesh from the scalar field using InstancedMesh in parallel
// opts: { threshold?: number, cellSize?: number, color?: number }
export async function makeVoxelMeshParallel(THREE, grid, opts = {}, onProgress = null) {
    const {threshold = 0.5, cellSize = 1, color = 0x44aa88} = opts;

    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;

    // Get active voxel positions in parallel
    const activeVoxels = await countVoxelsParallel(grid, threshold, onProgress);
    const count = activeVoxels.length / 3;

    const geometry = new THREE.BoxGeometry(cellSize, cellSize, cellSize);
    const material = new THREE.MeshStandardMaterial({color});

    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(count, 1));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const dummy = new THREE.Object3D();
    const halfX = (sizeX - 1) * 0.5 * cellSize;
    const halfY = (sizeY - 1) * 0.5 * cellSize;
    const halfZ = (sizeZ - 1) * 0.5 * cellSize;

    // Set instance matrices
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

    // Finalize
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    return mesh;
}


