import {marchingCubesChunk, marchingCubes33Chunk, countVoxelsChunk} from './marching-cubes-core.js';

// Worker message handler
self.onmessage = function (e) {
    const {type, params, taskId} = e.data;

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

