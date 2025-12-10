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

// Set parallel processing option
export function setParallelProcessing(enabled) {
    useParallelProcessing = enabled;
    if (!enabled) {
        terminateWorkers();
    }
}

// Default materials for meshes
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

// Build all meshes from the scalar field grid
export async function buildMeshes(grid, isoLevel, options = {}) {
    const {
        pointCloudAlpha = (v) => Math.max(v, 0.05)
    } = options;

    let parallel = useParallelProcessing;
    let modeLabel = parallel ? ' (parallel)' : '';

    let voxelMesh, mcGeom, mc33Geom;

    // Try parallel processing first, fall back to async if it fails
    if (parallel) {
        try {
            // Create new voxel mesh
            updateProgress(`Building voxel mesh${modeLabel}... 0%`, 5);
            await nextFrame();
            voxelMesh = await makeVoxelMeshParallel(THREE, grid, {threshold: isoLevel, cellSize: 1, color: 0x00ff00}, (p) => {
                const progress = 5 + p * 15;
                updateProgress(`Building voxel mesh${modeLabel}... ${Math.round(p * 100)}%`, progress);
            });

            // Create new marching cubes mesh
            updateProgress(`Building marching cubes${modeLabel}... 0%`, 20);
            await nextFrame();
            mcGeom = await marchingCubesParallel(grid, isoLevel, {cellSize: 1, center: true}, (p) => {
                const progress = 20 + p * 25;
                updateProgress(`Building marching cubes${modeLabel}... ${Math.round(p * 100)}%`, progress);
            });

            // Create new MC33 mesh
            updateProgress(`Building MC33${modeLabel}... 0%`, 45);
            await nextFrame();
            mc33Geom = await marchingCubes33Parallel(grid, isoLevel, {cellSize: 1, center: true}, (p) => {
                const progress = 45 + p * 25;
                updateProgress(`Building MC33${modeLabel}... ${Math.round(p * 100)}%`, progress);
            });
        } catch (e) {
            console.warn('Parallel processing failed, falling back to async:', e.message);
            parallel = false;
            modeLabel = ' (async fallback)';
            terminateWorkers();
        }
    }

    // Use async processing (either as primary or fallback)
    if (!parallel) {
        // Create new voxel mesh
        updateProgress(`Building voxel mesh${modeLabel}... 0%`, 5);
        await nextFrame();
        voxelMesh = await makeVoxelMeshAsync(THREE, grid, {threshold: isoLevel, cellSize: 1, color: 0x00ff00}, (p) => {
            const progress = 5 + p * 15;
            updateProgress(`Building voxel mesh${modeLabel}... ${Math.round(p * 100)}%`, progress);
        });

        // Create new marching cubes mesh
        updateProgress(`Building marching cubes${modeLabel}... 0%`, 20);
        await nextFrame();
        mcGeom = await marchingCubesAsync(grid, isoLevel, {cellSize: 1, center: true}, (p) => {
            const progress = 20 + p * 25;
            updateProgress(`Building marching cubes${modeLabel}... ${Math.round(p * 100)}%`, progress);
        });

        // Create new MC33 mesh
        updateProgress(`Building MC33${modeLabel}... 0%`, 45);
        await nextFrame();
        mc33Geom = await marchingCubes33Async(grid, isoLevel, {cellSize: 1, center: true}, (p) => {
            const progress = 45 + p * 25;
            updateProgress(`Building MC33${modeLabel}... ${Math.round(p * 100)}%`, progress);
        });
    }

    const mcMesh = new THREE.Mesh(mcGeom, mcMaterial);
    mcMesh.castShadow = true;
    mcMesh.receiveShadow = true;

    const mc33Mesh = new THREE.Mesh(mc33Geom, mc33Material);
    mc33Mesh.castShadow = true;
    mc33Mesh.receiveShadow = true;

    // Create new point cloud
    updateProgress('Building point cloud... 0%', 70);
    await nextFrame();
    const points = await makePointCloudAsync(THREE, grid, {
        threshold: -10,
        cellSize: 1,
        alpha: pointCloudAlpha
    }, (p) => {
        const progress = 70 + p * 30;
        updateProgress(`Building point cloud... ${Math.round(p * 100)}%`, progress);
    });

    updateProgress('Finalizing...', 100);
    await nextFrame();

    return {voxelMesh, mcMesh, mc33Mesh, points};
}

// Dispose of existing meshes
export function disposeMeshes(scene, meshes) {
    const {voxelMesh, mcMesh, mc33Mesh, points} = meshes;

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

// Add meshes to the scene
export function addMeshesToScene(scene, meshes) {
    const {voxelMesh, mcMesh, mc33Mesh, points} = meshes;
    scene.add(voxelMesh, mcMesh, mc33Mesh, points);
}

// Apply visibility settings from checkboxes to meshes
export function applyVisibility(meshes, checkboxes) {
    const {voxelMesh, mcMesh, mc33Mesh, points} = meshes;
    const {cbVox, cbMC, cbMC33, cbPts} = checkboxes;

    if (voxelMesh) voxelMesh.visible = cbVox?.checked ?? false;
    if (mcMesh) mcMesh.visible = cbMC?.checked ?? false;
    if (mc33Mesh) mc33Mesh.visible = cbMC33?.checked ?? false;
    if (points) points.visible = cbPts?.checked ?? true;
}

// Setup visibility toggle listeners
export function setupVisibilityToggles(checkboxes, getMeshes) {
    const {cbVox, cbMC, cbMC33, cbPts} = checkboxes;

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

// Setup threshold controls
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
