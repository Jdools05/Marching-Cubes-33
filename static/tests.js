import {marchingCubesChunk, marchingCubes33Chunk, countVoxelsChunk, initWasm, isWasmReady} from './marching-cubes-core.js';
import {
    marchingCubesParallel,
    marchingCubes33Parallel,
    countVoxelsParallel,
    terminateWorkers
} from './marching-cubes-parallel.js';

// Perlin Noise Implementation for Grid Generation
class PerlinNoise {
    constructor(seed = 0) {
        this.permutation = this.generatePermutation(seed);
        this.p = new Uint8Array(512);
        for (let i = 0; i < 256; i++) {
            this.p[i] = this.permutation[i];
            this.p[256 + i] = this.permutation[i];
        }
    }

    // Generate a permutation array based on the seed
    generatePermutation(seed) {
        const perm = new Uint8Array(256);
        for (let i = 0; i < 256; i++) perm[i] = i;

        // Fisher-Yates shuffle with seeded random
        let random = this.seededRandom(seed);
        for (let i = 255; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [perm[i], perm[j]] = [perm[j], perm[i]];
        }
        return perm;
    }

    // Simple seeded random number generator
    seededRandom(seed) {
        return function () {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            return seed / 0x7fffffff;
        };
    }

    // Perlin noise functions
    fade(t) {
        return t * t * t * (t * (t * 6 - 15) + 10);
    }

    lerp(t, a, b) {
        return a + t * (b - a);
    }

    grad(hash, x, y, z) {
        const h = hash & 15;
        const u = h < 8 ? x : y;
        const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
        return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
    }

    noise(x, y, z) {
        // Find unit cube containing point
        const X = Math.floor(x) & 255;
        const Y = Math.floor(y) & 255;
        const Z = Math.floor(z) & 255;

        // Find relative position in cube
        x -= Math.floor(x);
        y -= Math.floor(y);
        z -= Math.floor(z);

        // Compute fade curves
        const u = this.fade(x);
        const v = this.fade(y);
        const w = this.fade(z);

        // Hash coordinates of cube corners
        const p = this.p;
        const A = p[X] + Y;
        const AA = p[A] + Z;
        const AB = p[A + 1] + Z;
        const B = p[X + 1] + Y;
        const BA = p[B] + Z;
        const BB = p[B + 1] + Z;

        // Blend results from 8 corners of cube
        return this.lerp(w,
            this.lerp(v,
                this.lerp(u, this.grad(p[AA], x, y, z), this.grad(p[BA], x - 1, y, z)),
                this.lerp(u, this.grad(p[AB], x, y - 1, z), this.grad(p[BB], x - 1, y - 1, z))
            ),
            this.lerp(v,
                this.lerp(u, this.grad(p[AA + 1], x, y, z - 1), this.grad(p[BA + 1], x - 1, y, z - 1)),
                this.lerp(u, this.grad(p[AB + 1], x, y - 1, z - 1), this.grad(p[BB + 1], x - 1, y - 1, z - 1))
            )
        );
    }

    /**
     * Normalized noise returning value in [0, 1]
     */
    noise01(x, y, z, frequency = 1) {
        const n = this.noise(x * frequency, y * frequency, z * frequency);
        // [-1, 1] -> [0, 1]
        return (n + 1) * 0.5;
    }
}

// Generate a 3D grid filled with Perlin noise
function generatePerlinGrid(size, frequency = 0.1, seed = 42) {
    const perlin = new PerlinNoise(seed);
    const data = new Float32Array(size * size * size);

    // Fill the grid with Perlin noise values
    let idx = 0;
    for (let z = 0; z < size; z++) {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                data[idx++] = perlin.noise01(x, y, z, frequency);
            }
        }
    }

    return {
        data,
        sizeX: size,
        sizeY: size,
        sizeZ: size
    };
}

// Run sequential test for marching cubes and measure time
function benchmarkSequential(grid, isoLevel = 0.5, algorithm = 'mc') {
    const {data, sizeX, sizeY, sizeZ} = grid;

    const params = {
        data,
        sizeX,
        sizeY,
        sizeZ,
        isoLevel,
        cellSize: 1,
        center: true,
        zStart: 0,
        zEnd: sizeZ - 1
    };

    // Select appropriate chunk function
    const chunkFn = algorithm === 'mc33' ? marchingCubes33Chunk : marchingCubesChunk;

    // Measure execution time
    const startTime = performance.now();
    const result = chunkFn(params);
    const endTime = performance.now();

    return {
        time: endTime - startTime,
        triangleCount: result.positions.length / 9
    };
}

// Run parallel test for marching cubes and measure time
async function benchmarkParallel(grid, isoLevel = 0.5, algorithm = 'mc') {
    const parallelFn = algorithm === 'mc33' ? marchingCubes33Parallel : marchingCubesParallel;

    // Measure execution time
    const startTime = performance.now();
    const geometry = await parallelFn(grid, isoLevel, {cellSize: 1, center: true});
    const endTime = performance.now();

    const posAttr = geometry.getAttribute('position');
    const triangleCount = posAttr ? posAttr.count / 3 : 0;

    // Clean up geometry
    geometry.dispose();

    return {
        time: endTime - startTime,
        triangleCount
    };
}

// Runs the voxel counting sequentially and measures time
function benchmarkVoxelSequential(grid, threshold = 0.5) {
    const {data, sizeX, sizeY, sizeZ} = grid;

    const params = {
        data,
        sizeX,
        sizeY,
        sizeZ,
        threshold,
        zStart: 0,
        zEnd: sizeZ
    };

    // Measure execution time
    const startTime = performance.now();
    const result = countVoxelsChunk(params);
    const endTime = performance.now();

    return {
        time: endTime - startTime,
        voxelCount: result.activeVoxels.length / 3
    };
}

// Runs the voxel counting in parallel and measures time
async function benchmarkVoxelParallel(grid, threshold = 0.5) {
    const startTime = performance.now();
    const activeVoxels = await countVoxelsParallel(grid, threshold);
    const endTime = performance.now();

    return {
        time: endTime - startTime,
        voxelCount: activeVoxels.length / 3
    };
}

// Generate test sizes for benchmarking
function generateTestSizes() {
    const sizes = [];

    const cubeCounts = [
        1,          // 2^0
        8,          // 2^3
        64,         // 2^6
        512,        // 2^9
        4096,       // 2^12
        32768,      // 2^15
        262144,     // 2^18
        2097152,    // 2^21
        8000000     // 8M
    ];

    for (const cubeCount of cubeCounts) {
        // Grid size needed: (size-1)^3 = cubeCount
        // size = cubeCount^(1/3) + 1
        const size = Math.ceil(Math.pow(cubeCount, 1 / 3)) + 1;
        const actualCubes = Math.pow(size - 1, 3);

        sizes.push({
            size,
            cubes: actualCubes,
            label: `${size}³`
        });
    }

    return sizes;
}

// UI placeholders
let voxelChart = null;
let mcChart = null;
let mc33Chart = null;
let isRunning = false;
let shouldStop = false;
const voxelSequentialResults = [];
const voxelParallelResults = [];
const mcSequentialResults = [];
const mcParallelResults = [];
const mc33SequentialResults = [];
const mc33ParallelResults = [];

// Helper to format numbers
function formatNumber(num) {
    if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
    if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
    if (num >= 1e3) return (num / 1e3).toFixed(2) + 'K';
    return num.toFixed(0);
}

// Helper to format time
function formatTime(ms) {
    if (ms >= 60000) return (ms / 60000).toFixed(2) + ' min';
    if (ms >= 1000) return (ms / 1000).toFixed(2) + ' s';
    return ms.toFixed(2) + ' ms';
}

// Get CSS class based on time
function getTimeClass(ms) {
    if (ms < 100) return 'time-fast';
    if (ms < 1000) return 'time-medium';
    return 'time-slow';
}

// Update status message
function updateStatus(message) {
    document.getElementById('status').textContent = message;
}

// Update progress bar
function updateProgress(percent) {
    const container = document.getElementById('progressContainer');
    const bar = document.getElementById('progressBar');
    container.style.display = 'block';
    bar.style.width = `${percent * 100}%`;
}

// Hide progress bar
function hideProgress() {
    document.getElementById('progressContainer').style.display = 'none';
}

// Add sequential result to table
function addSequentialResult(result, algorithm = 'mc') {
    const tableId = algorithm === 'mc33' ? '#mc33SequentialTable' : '#mcSequentialTable';
    const tbody = document.querySelector(`${tableId} tbody`);
    const row = document.createElement('tr');
    const cubesPerSec = result.cubes / (result.time / 1000);

    row.innerHTML = `
        <td>${result.label}</td>
        <td>${formatNumber(result.cubes)}</td>
        <td class="${getTimeClass(result.time)}">${formatTime(result.time)}</td>
        <td>${formatNumber(cubesPerSec)}</td>
    `;
    tbody.appendChild(row);
}

// Add parallel result to table
function addParallelResult(result, sequentialTime, algorithm = 'mc') {
    const tableId = algorithm === 'mc33' ? '#mc33ParallelTable' : '#mcParallelTable';
    const tbody = document.querySelector(`${tableId} tbody`);
    const row = document.createElement('tr');
    const speedup = sequentialTime / result.time;
    const speedupClass = speedup > 1 ? 'positive' : 'negative';

    row.innerHTML = `
        <td>${result.label}</td>
        <td>${formatNumber(result.cubes)}</td>
        <td class="${getTimeClass(result.time)}">${formatTime(result.time)}</td>
        <td class="speedup ${speedupClass}">${speedup.toFixed(2)}x</td>
    `;
    tbody.appendChild(row);
}

// Add voxel sequential result to table
function addVoxelSequentialResult(result) {
    const tbody = document.querySelector('#voxelSequentialTable tbody');
    const row = document.createElement('tr');
    const voxelsPerSec = result.voxels / (result.time / 1000);

    row.innerHTML = `
        <td>${result.label}</td>
        <td>${formatNumber(result.voxels)}</td>
        <td class="${getTimeClass(result.time)}">${formatTime(result.time)}</td>
        <td>${formatNumber(voxelsPerSec)}</td>
    `;
    tbody.appendChild(row);
}

// Add voxel parallel result to table
function addVoxelParallelResult(result, sequentialTime) {
    const tbody = document.querySelector('#voxelParallelTable tbody');
    const row = document.createElement('tr');
    const speedup = sequentialTime / result.time;
    const speedupClass = speedup > 1 ? 'positive' : 'negative';

    row.innerHTML = `
        <td>${result.label}</td>
        <td>${formatNumber(result.voxels)}</td>
        <td class="${getTimeClass(result.time)}">${formatTime(result.time)}</td>
        <td class="speedup ${speedupClass}">${speedup.toFixed(2)}x</td>
    `;
    tbody.appendChild(row);
}

// Create chart configuration template
function createChartConfig(title = '') {
    return {
        type: 'line',
        data: {
            datasets: [
                {
                    label: 'Sequential',
                    data: [],
                    borderColor: '#ff6b6b',
                    backgroundColor: 'rgba(255, 107, 107, 0.1)',
                    borderWidth: 2,
                    fill: true,
                    tension: 0.3,
                    pointRadius: 4,
                    pointHoverRadius: 6
                },
                {
                    label: 'Parallel',
                    data: [],
                    borderColor: '#00ff88',
                    backgroundColor: 'rgba(0, 255, 136, 0.1)',
                    borderWidth: 2,
                    fill: true,
                    tension: 0.3,
                    pointRadius: 4,
                    pointHoverRadius: 6
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            aspectRatio: 2,
            scales: {
                x: {
                    type: 'logarithmic',
                    title: {
                        display: true,
                        text: 'Number of Cubes',
                        color: '#888'
                    },
                    ticks: {
                        color: '#888',
                        callback: function (value) {
                            return formatNumber(value);
                        }
                    },
                    grid: {color: 'rgba(255,255,255,0.05)'}
                },
                y: {
                    type: 'logarithmic',
                    min: 0.001,
                    title: {
                        display: true,
                        text: 'Time (ms)',
                        color: '#888'
                    },
                    ticks: {
                        color: '#888',
                        callback: function (value) {
                            return formatTime(value);
                        }
                    },
                    grid: {color: 'rgba(255,255,255,0.05)'}
                }
            },
            plugins: {
                title: {
                    display: true,
                    text: title,
                    color: '#00d4ff',
                    font: {
                        size: 16,
                        weight: 'normal'
                    },
                    padding: {
                        top: 10,
                        bottom: 20
                    }
                },
                legend: {
                    display: false
                },
                tooltip: {
                    callbacks: {
                        title: function (context) {
                            return formatNumber(context[0].parsed.x) + ' cubes';
                        },
                        label: function (context) {
                            return `${context.dataset.label}: ${formatTime(context.parsed.y)}`;
                        }
                    }
                }
            }
        }
    };
}

// Initialize charts on screen
function initCharts() {
    const voxelCtx = document.getElementById('voxelPerformanceChart').getContext('2d');
    voxelChart = new Chart(voxelCtx, createChartConfig('Voxel Counting Performance'));

    const mcCtx = document.getElementById('mcPerformanceChart').getContext('2d');
    mcChart = new Chart(mcCtx, createChartConfig('Marching Cubes Performance'));

    const mc33Ctx = document.getElementById('mc33PerformanceChart').getContext('2d');
    mc33Chart = new Chart(mc33Ctx, createChartConfig('Marching Cubes 33 Performance'));
}

// Update chart with new data point
function updateChart(cubes, sequentialTime, parallelTime, algorithm = 'mc') {
    let chart;
    if (algorithm === 'voxel') {
        chart = voxelChart;
    } else if (algorithm === 'mc33') {
        chart = mc33Chart;
    } else {
        chart = mcChart;
    }
    if (!chart) return;

    // Ensure times are at least 0.001ms for logarithmic scale
    const seqTime = Math.max(sequentialTime, 0.001);
    const parTime = Math.max(parallelTime, 0.001);

    chart.data.datasets[0].data.push({x: cubes, y: seqTime});
    chart.data.datasets[1].data.push({x: cubes, y: parTime});
    chart.update();
}

// Clear all results and reset UI
function clearResults() {
    voxelSequentialResults.length = 0;
    voxelParallelResults.length = 0;
    mcSequentialResults.length = 0;
    mcParallelResults.length = 0;
    mc33SequentialResults.length = 0;
    mc33ParallelResults.length = 0;

    document.querySelector('#voxelSequentialTable tbody').innerHTML = '';
    document.querySelector('#voxelParallelTable tbody').innerHTML = '';
    document.querySelector('#mcSequentialTable tbody').innerHTML = '';
    document.querySelector('#mcParallelTable tbody').innerHTML = '';
    document.querySelector('#mc33SequentialTable tbody').innerHTML = '';
    document.querySelector('#mc33ParallelTable tbody').innerHTML = '';

    // Reset charts
    if (voxelChart) {
        voxelChart.data.datasets[0].data = [];
        voxelChart.data.datasets[1].data = [];
        voxelChart.update();
    }
    if (mcChart) {
        mcChart.data.datasets[0].data = [];
        mcChart.data.datasets[1].data = [];
        mcChart.update();
    }
    if (mc33Chart) {
        mc33Chart.data.datasets[0].data = [];
        mc33Chart.data.datasets[1].data = [];
        mc33Chart.update();
    }
}

// Main function to run benchmarks
async function runBenchmarks() {
    if (isRunning) return;

    isRunning = true;
    shouldStop = false;

    const startBtn = document.getElementById('startBtn');
    const stopBtn = document.getElementById('stopBtn');

    startBtn.disabled = true;
    startBtn.style.display = 'none';
    stopBtn.style.display = 'inline-block';

    // Show results sections
    document.getElementById('voxelChartSection').style.display = 'block';
    document.getElementById('voxelResultsContainer').style.display = 'grid';
    document.getElementById('mcChartSection').style.display = 'block';
    document.getElementById('mc33ChartSection').style.display = 'block';
    document.getElementById('mcResultsContainer').style.display = 'grid';
    document.getElementById('mc33ResultsContainer').style.display = 'grid';

    clearResults();

    // Initialize charts if not already done
    if (!voxelChart || !mcChart || !mc33Chart) {
        initCharts();
    }

    const testSizes = generateTestSizes();
    // 3 algorithms and 2 tests each
    const totalTests = testSizes.length * 6;
    let completedTests = 0;

    updateStatus('Initializing Blood WebAssembly module...');
    try {
        await initWasm();
        updateStatus(`Blood WebAssembly ready (${isWasmReady() ? 'active' : 'fallback'}). Starting benchmark...`);
    } catch (err) {
        console.warn('Blood Wasm init failed, benchmarking JS fallback:', err);
        updateStatus('Wasm unavailable; running JS fallback benchmarks...');
    }

    // Run Voxel Counting benchmarks first
    updateStatus('=== Voxel Counting Benchmarks ===');

    // For each test size
    for (let i = 0; i < testSizes.length; i++) {
        if (shouldStop) {
            updateStatus('Benchmark stopped by user');
            break;
        }

        // Get test configuration
        const testConfig = testSizes[i];
        const {size, cubes, label} = testConfig;
        const voxels = size * size * size;

        // Generate grid with Perlin noise
        updateStatus(`[Voxel] Generating Perlin noise grid (${label})...`);
        await new Promise(resolve => setTimeout(resolve, 10));

        const frequency = 0.05 + (0.1 / Math.log2(size + 1));
        const grid = generatePerlinGrid(size, frequency, 42);

        // Run sequential voxel counting benchmark
        updateStatus(`[Voxel] Sequential test (${label} = ${formatNumber(voxels)} voxels)...`);
        await new Promise(resolve => setTimeout(resolve, 10));

        // Benchmark
        const seqResult = benchmarkVoxelSequential(grid, 0.5);
        seqResult.label = label;
        seqResult.voxels = voxels;
        voxelSequentialResults.push(seqResult);
        addVoxelSequentialResult(seqResult);

        completedTests++;
        updateProgress(completedTests / totalTests);

        if (shouldStop) break;

        // Run parallel voxel counting benchmark
        updateStatus(`[Voxel] Parallel test (${label} = ${formatNumber(voxels)} voxels)...`);
        await new Promise(resolve => setTimeout(resolve, 10));

        // Benchmark
        const parResult = await benchmarkVoxelParallel(grid, 0.5);
        parResult.label = label;
        parResult.voxels = voxels;
        voxelParallelResults.push(parResult);
        addVoxelParallelResult(parResult, seqResult.time);

        completedTests++;
        updateProgress(completedTests / totalTests);

        updateChart(voxels, seqResult.time, parResult.time, 'voxel');

        // Small delay to keep UI responsive
        await new Promise(resolve => setTimeout(resolve, 50));
    }

    // Run MC benchmarks
    if (!shouldStop) {
        updateStatus('=== Marching Cubes (MC) Benchmarks ===');

        for (let i = 0; i < testSizes.length; i++) {
            if (shouldStop) {
                updateStatus('Benchmark stopped by user');
                break;
            }

            const testConfig = testSizes[i];
            const {size, cubes, label} = testConfig;

            // Generate grid with Perlin noise
            updateStatus(`[MC] Generating Perlin noise grid (${label})...`);
            await new Promise(resolve => setTimeout(resolve, 10));

            const frequency = 0.05 + (0.1 / Math.log2(size + 1));
            const grid = generatePerlinGrid(size, frequency, 42);

            // Run sequential MC benchmark
            updateStatus(`[MC] Sequential test (${label} = ${formatNumber(cubes)} cubes)...`);
            await new Promise(resolve => setTimeout(resolve, 10));

            const seqResult = benchmarkSequential(grid, 0.5, 'mc');
            seqResult.label = label;
            seqResult.cubes = cubes;
            mcSequentialResults.push(seqResult);
            addSequentialResult(seqResult, 'mc');

            completedTests++;
            updateProgress(completedTests / totalTests);

            if (shouldStop) break;

            // Run parallel MC benchmark
            updateStatus(`[MC] Parallel test (${label} = ${formatNumber(cubes)} cubes)...`);
            await new Promise(resolve => setTimeout(resolve, 10));

            const parResult = await benchmarkParallel(grid, 0.5, 'mc');
            parResult.label = label;
            parResult.cubes = cubes;
            mcParallelResults.push(parResult);
            addParallelResult(parResult, seqResult.time, 'mc');

            completedTests++;
            updateProgress(completedTests / totalTests);

            updateChart(cubes, seqResult.time, parResult.time, 'mc');

            await new Promise(resolve => setTimeout(resolve, 50));
        }
    }

    // Run MC33 benchmarks
    if (!shouldStop) {
        updateStatus('=== Marching Cubes 33 (MC33) Benchmarks ===');

        for (let i = 0; i < testSizes.length; i++) {
            if (shouldStop) {
                updateStatus('Benchmark stopped by user');
                break;
            }

            const testConfig = testSizes[i];
            const {size, cubes, label} = testConfig;

            // Generate grid with Perlin noise
            updateStatus(`[MC33] Generating Perlin noise grid (${label})...`);
            await new Promise(resolve => setTimeout(resolve, 10));

            const frequency = 0.05 + (0.1 / Math.log2(size + 1));
            const grid = generatePerlinGrid(size, frequency, 42);

            // Run sequential MC33 benchmark
            updateStatus(`[MC33] Sequential test (${label} = ${formatNumber(cubes)} cubes)...`);
            await new Promise(resolve => setTimeout(resolve, 10));

            const seqResult = benchmarkSequential(grid, 0.5, 'mc33');
            seqResult.label = label;
            seqResult.cubes = cubes;
            mc33SequentialResults.push(seqResult);
            addSequentialResult(seqResult, 'mc33');

            completedTests++;
            updateProgress(completedTests / totalTests);

            if (shouldStop) break;

            // Run parallel MC33 benchmark
            updateStatus(`[MC33] Parallel test (${label} = ${formatNumber(cubes)} cubes)...`);
            await new Promise(resolve => setTimeout(resolve, 10));

            const parResult = await benchmarkParallel(grid, 0.5, 'mc33');
            parResult.label = label;
            parResult.cubes = cubes;
            mc33ParallelResults.push(parResult);
            addParallelResult(parResult, seqResult.time, 'mc33');

            completedTests++;
            updateProgress(completedTests / totalTests);

            updateChart(cubes, seqResult.time, parResult.time, 'mc33');

            await new Promise(resolve => setTimeout(resolve, 50));
        }
    }

    // Cleanup workers
    terminateWorkers();

    // Finalize UI
    hideProgress();
    startBtn.disabled = false;
    startBtn.style.display = 'inline-block';
    stopBtn.style.display = 'none';
    isRunning = false;

    if (!shouldStop) {
        updateStatus(`Benchmark complete! Tested ${voxelSequentialResults.length} grid sizes for Voxel, MC, and MC33.`);
    }
}

// Stop benchmarks
function stopBenchmarks() {
    shouldStop = true;
    updateStatus('Stopping benchmark...');
}

// Once DOM is loaded, set up event listeners
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('startBtn').addEventListener('click', runBenchmarks);
    document.getElementById('stopBtn').addEventListener('click', stopBenchmarks);

    // Show system info
    const workerCount = navigator.hardwareConcurrency || 4;
    console.log(`System has ${workerCount} logical processors available for parallel processing`);
});

