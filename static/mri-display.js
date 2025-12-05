import * as THREE from 'three';
import {createGrid, createGridFromMatrix, fillSphere, forEachCell, makePointCloud, makeVoxelMesh} from './grid-display.js';
import {marchingCubes} from './marching-cubes.js';
import {marchingCubes33} from './marching-cubes-33.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202025);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);

const renderer = new THREE.WebGLRenderer({antialias: true});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setAnimationLoop(animate);
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
camera.position.set(10, 10, 18);
controls.target.set(0, 0, 0);
controls.update();

// Basic lighting
const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
scene.add(hemi);
const dir = new THREE.DirectionalLight(0xffffff, 1.5);
dir.position.set(10, 20, 10);
scene.add(dir);

// Current grid and meshes - stored globally so they can be updated
let grid = createGrid(32, 0);
let voxelMesh = null;
let mcMesh = null;
let mc33Mesh = null;
let points = null;

// ISO level for marching cubes
const isoLevel = 0.6;

// Keep the sphere comfortably inside the grid to avoid boundary artifacts
// fillSphere(grid, { x: 8, y: 8, z: 8 }, 6.0, { mode: 'smooth' });
// Try different functions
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

// Materials for meshes (reusable)
const voxelMaterial = new THREE.MeshStandardMaterial({color: 0x00ff00});
const mcMat = new THREE.MeshStandardMaterial({color: 0xff8800, metalness: 0.1, roughness: 0.6, side: THREE.DoubleSide});
const mc33Mat = new THREE.MeshStandardMaterial({color: 0x0000ff, metalness: 0.1, roughness: 0.6, side: THREE.DoubleSide});

// Hook up static HTML checkboxes (declare early so rebuildMeshes can reference them)
const cbVox = document.getElementById('toggle-voxels');
const cbMC = document.getElementById('toggle-mc');
const cbMC33 = document.getElementById('toggle-mc33');
const cbPts = document.getElementById('toggle-points');

/**
 * Rebuild all meshes from the current grid data
 */
function rebuildMeshes() {
    // Store visibility states before removing
    const voxelVisible = voxelMesh?.visible ?? (cbVox?.checked ?? false);
    const mcVisible = mcMesh?.visible ?? (cbMC?.checked ?? false);
    const mc33Visible = mc33Mesh?.visible ?? (cbMC33?.checked ?? false);
    const pointsVisible = points?.visible ?? (cbPts?.checked ?? true);

    // Remove old meshes from scene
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

    // Create new voxel mesh
    voxelMesh = makeVoxelMesh(THREE, grid, {threshold: 0.5, cellSize: 1, color: 0x00ff00});
    voxelMesh.visible = voxelVisible;

    // Create new marching cubes mesh
    const mcGeom = marchingCubes(grid, isoLevel, {cellSize: 1, center: true});
    mcMesh = new THREE.Mesh(mcGeom, mcMat);
    mcMesh.castShadow = true;
    mcMesh.receiveShadow = true;
    mcMesh.visible = mcVisible;

    // Create new MC33 mesh
    const mc33Geom = marchingCubes33(grid, isoLevel, {cellSize: 1, center: true});
    mc33Mesh = new THREE.Mesh(mc33Geom, mc33Mat);
    mc33Mesh.castShadow = true;
    mc33Mesh.receiveShadow = true;
    mc33Mesh.visible = mc33Visible;

    // Create new point cloud
    points = makePointCloud(THREE, grid, {threshold: -10, cellSize: 1, alpha: (v) => Math.max(0.6 + 0.85 * v, 0.1)});
    points.visible = pointsVisible;

    // Add all meshes to scene
    scene.add(voxelMesh, mcMesh, mc33Mesh, points);

    // Update camera to fit new grid dimensions
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const maxDim = Math.max(sizeX, sizeY, sizeZ);

    // Adjust camera position based on grid size
    const distance = maxDim * 1.5;
    camera.position.set(distance * 0.6, distance * 0.6, distance);
    controls.target.set(0, 0, 0);
    controls.update();

    console.log(`Rebuilt meshes for grid: ${sizeX}x${sizeY}x${sizeZ}`);
}

/**
 * Load MRI data and rebuild the grid and meshes
 */
function loadMRIData(matrix) {
    // Create new grid from matrix data
    grid = createGridFromMatrix(matrix);

    console.log(`Loaded MRI data: ${matrix.shape.join('x')}, range: ${grid.originalMin} to ${grid.originalMax}`);

    // Rebuild all meshes with new grid
    rebuildMeshes();
}

// Initial mesh creation
rebuildMeshes();


// Initial visibility from checkbox states
if (voxelMesh) voxelMesh.visible = cbVox?.checked ?? false;
if (mcMesh) mcMesh.visible = cbMC?.checked ?? false;
if (mc33Mesh) mc33Mesh.visible = cbMC33?.checked ?? false;
if (points) points.visible = cbPts?.checked ?? true;

// Update on change
cbVox?.addEventListener('change', () => {
    if (voxelMesh) voxelMesh.visible = cbVox.checked;
});
cbMC?.addEventListener('change', () => {
    if (mcMesh) mcMesh.visible = cbMC.checked;
});
cbMC33?.addEventListener('change', () => {
    if (mc33Mesh) mc33Mesh.visible = cbMC33.checked;
});
cbPts?.addEventListener('change', () => {
    if (points) points.visible = cbPts.checked;
});

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('file-selected', async (e) => {
    const selected = e.detail;
    if (!selected) return; // Ignore empty selection

    try {
        const matrix = await loadFile(selected);
        console.log('Loaded file data:', matrix);
        loadMRIData(matrix);
    } catch (err) {
        console.error('Failed to load file:', err);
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
        let items = await res.json(); // expect array of strings or objects
        sel.innerHTML = '';
        // add an explicit empty option as the default
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = 'Select a file';
        sel.appendChild(emptyOpt);
        sel.value = ''; // ensure empty is selected

        if (!Array.isArray(items)) items = [];
        items.forEach(it => {
            const opt = document.createElement('option');
            if (typeof it === 'string') {
                opt.value = it;
                opt.textContent = it;
            } else {
                // support { value, label } or { id, name }
                opt.value = it.value ?? it.id ?? JSON.stringify(it);
                opt.textContent = it.label ?? it.name ?? opt.value;
            }
            sel.appendChild(opt);
        });
        sel.disabled = false;
        // emit initial selection if any
        if (sel.value) {
            document.dispatchEvent(new CustomEvent('file-selected', { detail: sel.value }));
        }
    } catch (err) {
        sel.innerHTML = '<option>Error loading</option>';
        console.error('Failed to load file options:', err);
    }
}

populateFileSelect();

document.getElementById('file-select').addEventListener('change', (e) => {
    document.dispatchEvent(new CustomEvent('file-selected', { detail: e.target.value }));
});

function animate() {
    controls.update();
    renderer.render(scene, camera);
}