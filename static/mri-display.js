import {createGrid, createGridFromMatrix, forEachCell} from './grid-display.js';
import {createScene, startAnimationLoop, resetCameraForGrid} from './scene-setup.js';
import {initLoadingOverlay, showLoading, hideLoading, updateProgress, nextFrame} from './loading-utils.js';
import {buildMeshes, disposeMeshes, addMeshesToScene, applyVisibility, setupVisibilityToggles, setupThresholdControls, setParallelProcessing} from './mesh-builder.js';

// Initialize scene
const {scene, camera, renderer, controls} = createScene();
startAnimationLoop({scene, camera, renderer, controls});

// Initialize loading overlay
initLoadingOverlay();

// Create grid with toroidal field as default
let grid = createGrid(32, 0);

function toroidalField(x, y, z, grid) {
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const cx = (sizeX - 1) / 2;
    const cy = (sizeY - 1) / 2;
    const cz = (sizeZ - 1) / 2;
    const r1 = 7.0; // major radius
    const r2 = 4.0; // minor radius
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    const q = Math.sqrt(dz * dz + dy * dy) - r1;
    const dist = Math.sqrt(q * q + dx * dx);
    return 1.0 - dist / r2; // linear falloff
}

// Initialize with default toroidal field
forEachCell(grid, (x, y, z) => {
    const v = toroidalField(x, y, z, grid);
    grid.data[x + y * grid.size + z * grid.size * grid.size] = v;
});

// Current meshes state
let meshes = {
    voxelMesh: null,
    mcMesh: null,
    mc33Mesh: null,
    points: null
};

// ISO level for marching cubes (mutable via slider)
let isoLevel = 0.2;

// Checkbox references
const checkboxes = {
    cbVox: document.getElementById('toggle-voxels'),
    cbMC: document.getElementById('toggle-mc'),
    cbMC33: document.getElementById('toggle-mc33'),
    cbPts: document.getElementById('toggle-points')
};

/**
 * Rebuild all meshes from the current grid data
 * @param {boolean} resetCamera - Whether to reset camera position (default: false)
 */
async function rebuildMeshes(resetCamera = false) {
    // Store visibility states before removing
    const visibilityState = {
        voxel: meshes.voxelMesh?.visible ?? (checkboxes.cbVox?.checked ?? false),
        mc: meshes.mcMesh?.visible ?? (checkboxes.cbMC?.checked ?? false),
        mc33: meshes.mc33Mesh?.visible ?? (checkboxes.cbMC33?.checked ?? false),
        points: meshes.points?.visible ?? (checkboxes.cbPts?.checked ?? true)
    };

    updateProgress('Clearing old meshes...', 2);
    await nextFrame();

    // Remove old meshes
    disposeMeshes(scene, meshes);
    await nextFrame();

    // Build new meshes
    meshes = await buildMeshes(grid, isoLevel, {
        pointCloudAlpha: (v) => Math.max(v, 0.05)
    });

    // Restore visibility
    meshes.voxelMesh.visible = visibilityState.voxel;
    meshes.mcMesh.visible = visibilityState.mc;
    meshes.mc33Mesh.visible = visibilityState.mc33;
    meshes.points.visible = visibilityState.points;

    // Add to scene
    addMeshesToScene(scene, meshes);

    // Update camera to fit new grid dimensions (only when loading new data)
    if (resetCamera) {
        resetCameraForGrid(camera, controls, grid);
        console.log(`Rebuilt meshes for grid: ${grid.sizeX ?? grid.size}x${grid.sizeY ?? grid.size}x${grid.sizeZ ?? grid.size}`);
    } else {
        console.log(`Rebuilt meshes with ISO level: ${isoLevel}`);
    }
}

/**
 * Load MRI data and rebuild the grid and meshes
 */
async function loadMRIData(matrix) {
    showLoading('Building meshes...');
    await nextFrame();

    // Create new grid from matrix data
    grid = createGridFromMatrix(matrix);

    console.log(`Loaded MRI data: ${matrix.shape.join('x')}, range: ${grid.originalMin} to ${grid.originalMax}`);

    // Rebuild all meshes with new grid and reset camera
    await rebuildMeshes(true);

    hideLoading();
}

// Setup visibility toggle listeners
setupVisibilityToggles(checkboxes, () => meshes);

// Setup threshold controls
setupThresholdControls(async (newThreshold) => {
    if (newThreshold !== isoLevel) {
        isoLevel = newThreshold;
        console.log(`Applying new ISO threshold: ${isoLevel}`);
        showLoading('Recalculating meshes...');
        await nextFrame();
        await rebuildMeshes();
        hideLoading();
    }
});

// Setup parallel processing toggle
const parallelToggle = document.getElementById('toggle-parallel');
parallelToggle?.addEventListener('change', () => {
    setParallelProcessing(parallelToggle.checked);
    console.log('Parallel processing:', parallelToggle.checked ? 'enabled' : 'disabled');
});

// File selection handling
document.addEventListener('file-selected', async (e) => {
    const selected = e.detail;
    if (!selected) return; // Ignore empty selection

    showLoading('Loading MRI data...');
    await nextFrame();

    try {
        const matrix = await loadFile(selected);
        console.log('Loaded file data:', matrix);
        await loadMRIData(matrix);
    } catch (err) {
        console.error('Failed to load file:', err);
        hideLoading();
    }
});

async function loadFile(filename) {
    const res = await fetch(`/api/mri-data/${encodeURIComponent(filename)}`);
    const buffer = await res.arrayBuffer();

    const view = new DataView(buffer);

    // Read dimensions
    const d0 = view.getInt32(0, true);
    const d1 = view.getInt32(4, true);
    const d2 = view.getInt32(8, true);

    // dtype code
    const dtypeCode = view.getUint8(12);

    let TypedArrayConstructor;
    let byteSize;

    if (dtypeCode === 1) { // float32
        TypedArrayConstructor = Float32Array;
        byteSize = 4;
    } else if (dtypeCode === 2) { // float64
        TypedArrayConstructor = Float64Array;
        byteSize = 8;
    } else if (dtypeCode === 3) {
        TypedArrayConstructor = Int32Array;
        byteSize = 4;
    }

    // Start of actual tensor data
    const dataStart = 16; // 12 bytes dims + 4 bytes dtype/padding

    // Create typed array view
    const arr = new TypedArrayConstructor(buffer, dataStart);

    // Optionally reshape for convenience
    const matrix = {shape: [d0, d1, d2], data: arr};
    return matrix;
}

async function populateFileSelect() {
    const sel = document.getElementById('file-select');
    try {
        const res = await fetch('/api/file-options');
        if (!res.ok) throw new Error(res.statusText);
        let items = await res.json();
        sel.innerHTML = '';

        // Add an explicit empty option as the default
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = 'Select a file';
        sel.appendChild(emptyOpt);
        sel.value = '';

        if (!Array.isArray(items)) items = [];
        items.forEach(it => {
            const opt = document.createElement('option');
            if (typeof it === 'string') {
                opt.value = it;
                opt.textContent = it;
            } else {
                opt.value = it.value ?? it.id ?? JSON.stringify(it);
                opt.textContent = it.label ?? it.name ?? opt.value;
            }
            sel.appendChild(opt);
        });
        sel.disabled = false;

        if (sel.value) {
            document.dispatchEvent(new CustomEvent('file-selected', {detail: sel.value}));
        }
    } catch (err) {
        sel.innerHTML = '<option>Error loading</option>';
        console.error('Failed to load file options:', err);
    }
}

populateFileSelect();

document.getElementById('file-select').addEventListener('change', (e) => {
    document.dispatchEvent(new CustomEvent('file-selected', {detail: e.target.value}));
});

// Initial mesh creation with loading screen
async function initialize() {
    showLoading('Initializing scene...', 0);
    await nextFrame();
    await rebuildMeshes();
    applyVisibility(meshes, checkboxes);
    hideLoading();
}

initialize();
