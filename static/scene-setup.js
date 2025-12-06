import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

/**
 * Create and configure the Three.js scene with camera, renderer, controls, and lighting
 * @returns {Object} - { THREE, scene, camera, renderer, controls }
 */
export function createScene() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x202025);

    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);

    const renderer = new THREE.WebGLRenderer({antialias: true});
    renderer.setSize(window.innerWidth, window.innerHeight);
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

    // Handle window resize
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    return { THREE, scene, camera, renderer, controls };
}

/**
 * Start the animation loop
 * @param {Object} sceneContext - { scene, camera, renderer, controls }
 */
export function startAnimationLoop({ scene, camera, renderer, controls }) {
    function animate() {
        controls.update();
        renderer.render(scene, camera);
    }
    renderer.setAnimationLoop(animate);
}

/**
 * Reset camera to fit grid dimensions
 * @param {Object} camera - THREE.PerspectiveCamera
 * @param {Object} controls - OrbitControls
 * @param {Object} grid - Grid object with size properties
 */
export function resetCameraForGrid(camera, controls, grid) {
    const sizeX = grid.sizeX ?? grid.size;
    const sizeY = grid.sizeY ?? grid.size;
    const sizeZ = grid.sizeZ ?? grid.size;
    const maxDim = Math.max(sizeX, sizeY, sizeZ);

    const distance = maxDim * 1.5;
    camera.position.set(distance * 0.6, distance * 0.6, distance);
    controls.target.set(0, 0, 0);
    controls.update();
}

export { THREE };
