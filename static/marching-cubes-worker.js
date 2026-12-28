// Web Worker for parallel marching cubes processing
let marchingCubesChunk, marchingCubes33Chunk, countVoxelsChunk;
let initPromise = null;

async function init() {
    try {
        const core = await import('./marching-cubes-core.js');
        marchingCubesChunk = core.marchingCubesChunk;
        marchingCubes33Chunk = core.marchingCubes33Chunk;
        countVoxelsChunk = core.countVoxelsChunk;
        try {
            await core.initWasm();
        } catch (wasmErr) {
            console.warn('Worker Blood Wasm init failed, falling back to JS:', wasmErr);
        }
    } catch (e) {
        console.error('Worker failed to load modules:', e);
        self.postMessage({type: 'initError', error: e.message});
        throw e;
    }
}

initPromise = init();

// Worker message handler
self.onmessage = async function (e) {
    const {type, params, taskId} = e.data;

    // Wait for initialization
    try {
        await initPromise;
    } catch (error) {
        self.postMessage({taskId, result: null, error: `Module load failed: ${error.message}`});
        return;
    }

    let result;

    try {
        switch (type) {
            case 'marchingCubes':
                result = marchingCubesChunk(params);
                break;
            case 'marchingCubes33':
                result = marchingCubes33Chunk(params);
                break;
            case 'countVoxels':
                result = countVoxelsChunk(params);
                break;
            default:
                throw new Error(`Unknown task type: ${type}`);
        }

        // Transfer ownership of typed arrays for better performance
        const transferables = [];
        if (result.positions) transferables.push(result.positions.buffer);
        if (result.normals) transferables.push(result.normals.buffer);
        if (result.activeVoxels) transferables.push(result.activeVoxels.buffer);

        self.postMessage({taskId, result, error: null}, transferables);
    } catch (error) {
        self.postMessage({taskId, result: null, error: error.message});
    }
};
