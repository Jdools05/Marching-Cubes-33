import * as THREE from 'three';
import {makeVoxelMeshAsync, makePointCloudAsync} from './grid-display.js';
import {marchingCubesAsync} from './marching-cubes.js';
import {marchingCubes33Async} from './marching-cubes-33.js';
import {
    marchingCubesParallel,
    marchingCubes33Parallel,
    makeVoxelMeshParallel,
    terminateWorkers
} from './marching-cubes-parallel.js';
import {updateProgress, nextFrame} from './loading-utils.js';

// Configuration for parallel processing
let useParallelProcessing = true;

/**
 * Enable or disable parallel processing using Web Workers
 * @param {boolean} enabled - Whether to use parallel processing
 */
export function setParallelProcessing(enabled) {
    useParallelProcessing = enabled;
    if (!enabled) {
        terminateWorkers();
    }
}

/**
 * Check if parallel processing is enabled
 * @returns {boolean}
 */
export function isParallelProcessingEnabled() {
    return useParallelProcessing;
}

// Default materials for meshes (reusable)
export const mcMaterial = new THREE.MeshStandardMaterial({
    color: 0xff8800,
    metalness: 0.1,
    roughness: 0.6,
    side: THREE.DoubleSide
});

export const mc33Material = new THREE.MeshStandardMaterial({
    color: 0xffff00,
    metalness: 0.1,
    roughness: 0.6,
    side: THREE.DoubleSide
});

/**
 * Build all meshes from grid data with progress reporting
 * @param {Object} grid - Grid object with data
 * @param {number} isoLevel - ISO level for marching cubes
 * @param {Object} options - Optional configuration
 * @param {Function} options.pointCloudAlpha - Alpha function for point cloud (default: v => Math.max(v, 0.05))
 * @returns {Promise<Object>} - { voxelMesh, mcMesh, mc33Mesh, points }
 */
export async function buildMeshes(grid, isoLevel, options = {}) {
    const {
        pointCloudAlpha = (v) => Math.max(v, 0.05)
    } = options;

    const parallel = useParallelProcessing;
    const modeLabel = parallel ? ' (parallel)' : '';

    // Create new voxel mesh (5-20%)
    updateProgress(`Building voxel mesh${modeLabel}... 0%`, 5);
    await nextFrame();
    const voxelMesh = parallel
        ? await makeVoxelMeshParallel(THREE, grid, {threshold: isoLevel, cellSize: 1, color: 0x00ff00}, (p) => {
            const progress = 5 + p * 15;
            updateProgress(`Building voxel mesh${modeLabel}... ${Math.round(p * 100)}%`, progress);
        })
        : await makeVoxelMeshAsync(THREE, grid, {threshold: isoLevel, cellSize: 1, color: 0x00ff00}, (p) => {
            const progress = 5 + p * 15;
            updateProgress(`Building voxel mesh... ${Math.round(p * 100)}%`, progress);
        });

    // Create new marching cubes mesh (20-45%)
    updateProgress(`Building marching cubes${modeLabel}... 0%`, 20);
    await nextFrame();
    const mcGeom = parallel
        ? await marchingCubesParallel(grid, isoLevel, {cellSize: 1, center: true}, (p) => {
            const progress = 20 + p * 25;
            updateProgress(`Building marching cubes${modeLabel}... ${Math.round(p * 100)}%`, progress);
        })
        : await marchingCubesAsync(grid, isoLevel, {cellSize: 1, center: true}, (p) => {
            const progress = 20 + p * 25;
            updateProgress(`Building marching cubes... ${Math.round(p * 100)}%`, progress);
        });
    const mcMesh = new THREE.Mesh(mcGeom, mcMaterial);
    mcMesh.castShadow = true;
    mcMesh.receiveShadow = true;

    // Create new MC33 mesh (45-70%)
    updateProgress(`Building MC33${modeLabel}... 0%`, 45);
    await nextFrame();
    const mc33Geom = parallel
        ? await marchingCubes33Parallel(grid, isoLevel, {cellSize: 1, center: true}, (p) => {
            const progress = 45 + p * 25;
            updateProgress(`Building MC33${modeLabel}... ${Math.round(p * 100)}%`, progress);
        })
        : await marchingCubes33Async(grid, isoLevel, {cellSize: 1, center: true}, (p) => {
            const progress = 45 + p * 25;
            updateProgress(`Building MC33... ${Math.round(p * 100)}%`, progress);
        });
    const mc33Mesh = new THREE.Mesh(mc33Geom, mc33Material);
    mc33Mesh.castShadow = true;
    mc33Mesh.receiveShadow = true;

    // Create new point cloud (70-100%)
    updateProgress('Building point cloud... 0%', 70);
    await nextFrame();
    const points = await makePointCloudAsync(THREE, grid, {threshold: -10, cellSize: 1, alpha: pointCloudAlpha}, (p) => {
        const progress = 70 + p * 30;
        updateProgress(`Building point cloud... ${Math.round(p * 100)}%`, progress);
    });

    updateProgress('Finalizing...', 100);
    await nextFrame();

    return { voxelMesh, mcMesh, mc33Mesh, points };
}

/**
 * Remove and dispose of meshes from scene
 * @param {Object} scene - THREE.Scene
 * @param {Object} meshes - { voxelMesh, mcMesh, mc33Mesh, points }
 */
export function disposeMeshes(scene, meshes) {
    const { voxelMesh, mcMesh, mc33Mesh, points } = meshes;

    if (voxelMesh) {
        scene.remove(voxelMesh);
        voxelMesh.geometry?.dispose();
    }
    if (mcMesh) {
        scene.remove(mcMesh);
        mcMesh.geometry?.dispose();
    }
    if (mc33Mesh) {
        scene.remove(mc33Mesh);
        mc33Mesh.geometry?.dispose();
    }
    if (points) {
        scene.remove(points);
        points.geometry?.dispose();
    }
}

/**
 * Add meshes to scene
 * @param {Object} scene - THREE.Scene
 * @param {Object} meshes - { voxelMesh, mcMesh, mc33Mesh, points }
 */
export function addMeshesToScene(scene, meshes) {
    const { voxelMesh, mcMesh, mc33Mesh, points } = meshes;
    scene.add(voxelMesh, mcMesh, mc33Mesh, points);
}

/**
 * Apply visibility settings to meshes based on checkbox states
 * @param {Object} meshes - { voxelMesh, mcMesh, mc33Mesh, points }
 * @param {Object} checkboxes - { cbVox, cbMC, cbMC33, cbPts }
 */
export function applyVisibility(meshes, checkboxes) {
    const { voxelMesh, mcMesh, mc33Mesh, points } = meshes;
    const { cbVox, cbMC, cbMC33, cbPts } = checkboxes;

    if (voxelMesh) voxelMesh.visible = cbVox?.checked ?? false;
    if (mcMesh) mcMesh.visible = cbMC?.checked ?? false;
    if (mc33Mesh) mc33Mesh.visible = cbMC33?.checked ?? false;
    if (points) points.visible = cbPts?.checked ?? true;
}

/**
 * Setup visibility toggle event listeners for checkboxes
 * @param {Object} checkboxes - { cbVox, cbMC, cbMC33, cbPts }
 * @param {Function} getMeshes - Function that returns current meshes object
 */
export function setupVisibilityToggles(checkboxes, getMeshes) {
    const { cbVox, cbMC, cbMC33, cbPts } = checkboxes;

    cbVox?.addEventListener('change', () => {
        const meshes = getMeshes();
        if (meshes.voxelMesh) meshes.voxelMesh.visible = cbVox.checked;
    });
    cbMC?.addEventListener('change', () => {
        const meshes = getMeshes();
        if (meshes.mcMesh) meshes.mcMesh.visible = cbMC.checked;
    });
    cbMC33?.addEventListener('change', () => {
        const meshes = getMeshes();
        if (meshes.mc33Mesh) meshes.mc33Mesh.visible = cbMC33.checked;
    });
    cbPts?.addEventListener('change', () => {
        const meshes = getMeshes();
        if (meshes.points) meshes.points.visible = cbPts.checked;
    });
}

/**
 * Setup threshold slider and confirm button
 * @param {Function} onThresholdChange - Callback when threshold changes, receives new threshold value
 */
export function setupThresholdControls(onThresholdChange) {
    const thresholdSlider = document.getElementById('threshold-slider');
    const thresholdValue = document.getElementById('threshold-value');
    const thresholdConfirm = document.getElementById('threshold-confirm');

    // Update displayed value as slider moves
    thresholdSlider?.addEventListener('input', () => {
        if (thresholdValue) {
            thresholdValue.textContent = parseFloat(thresholdSlider.value).toFixed(2);
        }
    });

    // Apply new threshold on confirm button click
    thresholdConfirm?.addEventListener('click', async () => {
        const newThreshold = parseFloat(thresholdSlider?.value);
        if (!isNaN(newThreshold)) {
            await onThresholdChange(newThreshold);
        }
    });
}
