import {createGrid, forEachCell} from './grid-display.js';
import {createScene, startAnimationLoop} from './scene-setup.js';
import {initLoadingOverlay, showLoading, hideLoading, updateProgress, nextFrame} from './loading-utils.js';
import {buildMeshes, disposeMeshes, addMeshesToScene, applyVisibility, setupVisibilityToggles, setupThresholdControls, setParallelProcessing} from './mesh-builder.js';
// Initialize scene
const {scene, camera, renderer, controls} = createScene();
startAnimationLoop({scene, camera, renderer, controls});
// Initialize loading overlay
initLoadingOverlay();
// Create grid with toroidal field
const grid = createGrid(32, 0);
function toroidalField(x, y, z, grid) {
    const cx = (grid.size - 1) / 2;
    const cy = (grid.size - 1) / 2;
    const cz = (grid.size - 1) / 2;
    const r1 = 7.0; // major radius
    const r2 = 4.0; // minor radius
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    const q = Math.sqrt(dz * dz + dy * dy) - r1;
    const dist = Math.sqrt(q * q + dx * dx);
    return 1.0 - dist / r2; // linear falloff
}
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
let isoLevel = 0.6;
// Checkbox references
const checkboxes = {
    cbVox: document.getElementById('toggle-voxels'),
    cbMC: document.getElementById('toggle-mc'),
    cbMC33: document.getElementById('toggle-mc33'),
    cbPts: document.getElementById('toggle-points')
};
/**
 * Rebuild all meshes from the current grid data
 */
async function rebuildMeshes() {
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
        pointCloudAlpha: (v) => Math.max(0.6 + 0.85 * v, 0.1)
    });
    // Restore visibility
    meshes.voxelMesh.visible = visibilityState.voxel;
    meshes.mcMesh.visible = visibilityState.mc;
    meshes.mc33Mesh.visible = visibilityState.mc33;
    meshes.points.visible = visibilityState.points;
    // Add to scene
    addMeshesToScene(scene, meshes);
    console.log('Rebuilt meshes with ISO level: ' + isoLevel);
}
// Setup visibility toggle listeners
setupVisibilityToggles(checkboxes, () => meshes);
// Setup threshold controls
setupThresholdControls(async (newThreshold) => {
    if (newThreshold !== isoLevel) {
        isoLevel = newThreshold;
        console.log('Applying new ISO threshold: ' + isoLevel);
        showLoading('Recalculating meshes...', 0);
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
// Initial mesh creation with loading screen
async function initialize() {
    showLoading('Initializing scene...', 0);
    await nextFrame();
    await rebuildMeshes();
    applyVisibility(meshes, checkboxes);
    hideLoading();
}
initialize();

