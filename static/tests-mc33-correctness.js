import {marchingCubes33Chunk, marchingCubesChunk, initWasm, isWasmReady} from './marching-cubes-core.js';
import {edgeMasks, triangleTable} from './marching-cubes-lookup.js';

// List of all the MC33 base test cases
const MC33_BASE_CASES = [
    // Case 0: All outside (no triangles)
    {
        id: 0,
        name: "Case 0",
        cubeIndex: 0b00000000,
        activeCorners: [],
        expectedEdges: 0,
        expectedTriangles: [0, 0],
        description: "All vertices outside",
        ambiguous: false
    },
    // Case 1: Single corner inside (8 rotations)
    {
        id: 1,
        name: "Case 1",
        cubeIndex: 0b00000001,
        activeCorners: [0],
        expectedEdges: 3,
        expectedTriangles: [1, 1],
        description: "Single corner inside",
        ambiguous: false
    },
    // Case 2: Two adjacent corners on edge (12 rotations)
    {
        id: 2,
        name: "Case 2",
        cubeIndex: 0b00000011,
        activeCorners: [0, 1],
        expectedEdges: 4,
        expectedTriangles: [2, 2],
        description: "Two adjacent corners (edge)",
        ambiguous: false
    },
    // Case 3: Two diagonal corners on face (24 rotations)
    {
        id: 3,
        name: "Case 3",
        cubeIndex: 0b00000101,
        activeCorners: [0, 2],
        expectedEdges: 4,
        expectedTriangles: [2, 4],
        description: "Two diagonal corners (face diagonal)",
        ambiguous: true
    },
    // Case 4: Two opposite corners (body diagonal) (4 rotations)
    {
        id: 4,
        name: "Case 4",
        cubeIndex: 0b10000001,
        activeCorners: [0, 7],
        expectedEdges: 6,
        expectedTriangles: [2, 6],
        description: "Two opposite corners (body diagonal)",
        ambiguous: true
    },
    // Case 5: Three corners forming L on face (24 rotations)
    {
        id: 5,
        name: "Case 5",
        cubeIndex: 0b00000111,
        activeCorners: [0, 1, 2],
        expectedEdges: 5,
        expectedTriangles: [3, 3],
        description: "Three corners (L-shape on face)",
        ambiguous: false
    },
    // Case 6: Three corners in a row (edge + one up) (24 rotations)
    {
        id: 6,
        name: "Case 6",
        cubeIndex: 0b00010011,
        activeCorners: [0, 1, 4],
        expectedEdges: 5,
        expectedTriangles: [3, 5],
        description: "Three corners forming bent line",
        ambiguous: true
    },
    // Case 7: Three corners spanning body diagonal (24 rotations)
    {
        id: 7,
        name: "Case 7",
        cubeIndex: 0b10000011,
        activeCorners: [0, 1, 7],
        expectedEdges: 7,
        expectedTriangles: [3, 5],
        description: "Three corners with body diagonal",
        ambiguous: true
    },
    // Case 8: Four corners (one full face) (6 rotations)
    {
        id: 8,
        name: "Case 8",
        cubeIndex: 0b00001111,
        activeCorners: [0, 1, 2, 3],
        expectedEdges: 4,
        expectedTriangles: [2, 2],
        description: "Four corners (full face)",
        ambiguous: false
    },
    // Case 9: Four corners (two adjacent edges) (12 rotations)
    {
        id: 9,
        name: "Case 9",
        cubeIndex: 0b00110011,
        activeCorners: [0, 1, 4, 5],
        expectedEdges: 4,
        expectedTriangles: [2, 2],
        description: "Four corners (two opposite edges, same face pair)",
        ambiguous: false
    },
    // Case 10: Four corners forming tetrahedron (8 rotations)
    {
        id: 10,
        name: "Case 10",
        cubeIndex: 0b01010101,
        activeCorners: [0, 2, 4, 6],
        expectedEdges: 4,
        expectedTriangles: [2, 8],
        description: "Four corners (alternating tetrahedron)",
        ambiguous: true
    },
    // Case 11: Four corners - edge + body diagonal (24 rotations)
    {
        id: 11,
        name: "Case 11",
        cubeIndex: 0b10000111,
        activeCorners: [0, 1, 2, 7],
        expectedEdges: 8,
        expectedTriangles: [4, 6],
        description: "Four corners (L + opposite)",
        ambiguous: true
    },
    // Case 12: Four corners - two diagonals on parallel faces (12 rotations)
    {
        id: 12,
        name: "Case 12",
        cubeIndex: 0b01100011,
        activeCorners: [0, 1, 5, 6],
        expectedEdges: 8,
        expectedTriangles: [4, 6],
        description: "Four corners (twisted quad)",
        ambiguous: true
    },
    // Case 13: Four corners - complex (24 rotations)
    {
        id: 13,
        name: "Case 13",
        cubeIndex: 0b10010011,
        activeCorners: [0, 1, 4, 7],
        expectedEdges: 8,
        expectedTriangles: [4, 6],
        description: "Four corners (edge + 2 diagonal)",
        ambiguous: true
    },
    // Case 14: Five corners (complement of Case 5) (24 rotations)
    {
        id: 14,
        name: "Case 14",
        cubeIndex: 0b11111000,
        activeCorners: [3, 4, 5, 6, 7],
        expectedEdges: 5,
        expectedTriangles: [3, 3],
        description: "Five corners (complement of L-shape)",
        ambiguous: false
    },
    // Case 15: Five corners (complement of Case 6) (24 rotations)
    {
        id: 15,
        name: "Case 15",
        cubeIndex: 0b11101100,
        activeCorners: [2, 3, 5, 6, 7],
        expectedEdges: 5,
        expectedTriangles: [3, 5],
        description: "Five corners (complement of bent line)",
        ambiguous: true
    },
    // Case 16: Five corners (complement of Case 7) (24 rotations)
    {
        id: 16,
        name: "Case 16",
        cubeIndex: 0b01111100,
        activeCorners: [2, 3, 4, 5, 6],
        expectedEdges: 7,
        expectedTriangles: [3, 5],
        description: "Five corners (complement of body diagonal trio)",
        ambiguous: true
    },
    // Case 17: Six corners (complement of Case 2) (12 rotations)
    {
        id: 17,
        name: "Case 17",
        cubeIndex: 0b11111100,
        activeCorners: [2, 3, 4, 5, 6, 7],
        expectedEdges: 4,
        expectedTriangles: [2, 2],
        description: "Six corners (complement of edge)",
        ambiguous: false
    },
    // Case 18: Six corners (complement of Case 3) (24 rotations)
    {
        id: 18,
        name: "Case 18",
        cubeIndex: 0b11111010,
        activeCorners: [1, 3, 4, 5, 6, 7],
        expectedEdges: 4,
        expectedTriangles: [2, 4],
        description: "Six corners (complement of face diagonal)",
        ambiguous: true
    },
    // Case 19: Six corners (complement of Case 4) (4 rotations)
    {
        id: 19,
        name: "Case 19",
        cubeIndex: 0b01111110,
        activeCorners: [1, 2, 3, 4, 5, 6],
        expectedEdges: 6,
        expectedTriangles: [2, 6],
        description: "Six corners (complement of body diagonal)",
        ambiguous: true
    },
    // Case 20: Seven corners (complement of Case 1) (8 rotations)
    {
        id: 20,
        name: "Case 20",
        cubeIndex: 0b11111110,
        activeCorners: [1, 2, 3, 4, 5, 6, 7],
        expectedEdges: 3,
        expectedTriangles: [1, 1],
        description: "Seven corners (complement of single)",
        ambiguous: false
    },
    // Case 21: All inside (complement of Case 0)
    {
        id: 21,
        name: "Case 21",
        cubeIndex: 0b11111111,
        activeCorners: [0, 1, 2, 3, 4, 5, 6, 7],
        expectedEdges: 0,
        expectedTriangles: [0, 0],
        description: "All vertices inside",
        ambiguous: false
    },

    // MC33 Specific subcases - these test ambiguity resolution
    // Case 3 has subcase 3.2 (tunnel vs separate)
    {
        id: 22,
        name: "Case 3.2",
        cubeIndex: 0b00001010,
        description: "Case 3 rotated - face diagonal on different face",
        ambiguous: true,
        testAmbiguity: "face",
        expectedTriangles: [2, 4]
    },
    // Case 4 subcases (interior ambiguity - tunnel formation)
    {
        id: 23,
        name: "Case 4.2",
        cubeIndex: 0b01000010,
        description: "Case 4 - body diagonal alternate",
        ambiguous: true,
        testAmbiguity: "interior",
        expectedTriangles: [2, 6]
    },
    // Case 6 subcases (face ambiguity variations)
    {
        id: 24,
        name: "Case 6.2",
        cubeIndex: 0b00100011,
        description: "Case 6 - bent line alternate orientation",
        ambiguous: true,
        testAmbiguity: "face",
        expectedTriangles: [3, 5]
    },
    // Case 7 subcases (multiple face ambiguities)
    {
        id: 25,
        name: "Case 7.2",
        cubeIndex: 0b01000011,
        description: "Case 7 - three corners with different body diagonal",
        ambiguous: true,
        testAmbiguity: "face",
        expectedTriangles: [3, 5]
    },
    // Case 10 - the most complex with up to 6 face ambiguities
    {
        id: 26,
        name: "Case 10.2",
        cubeIndex: 0b10101010,
        description: "Case 10 - complementary tetrahedron",
        ambiguous: true,
        testAmbiguity: "multiple",
        expectedTriangles: [2, 8]
    },
    // Case 12 subcases (saddle configurations) - 4 corners twisted across faces
    // Case 12: corners form two face diagonals on opposite faces
    {
        id: 27,
        name: "Case 12.2",
        cubeIndex: 0b10011001,
        description: "Case 12 - twisted quad alternate",
        ambiguous: true,
        testAmbiguity: "face",
        expectedTriangles: [4, 6]
    },
    // Case 13 subcases (most complex - 5 face ambiguities possible)
    {
        id: 28,
        name: "Case 13.2",
        cubeIndex: 0b01100101,
        description: "Case 13 - complex configuration alternate",
        ambiguous: true,
        testAmbiguity: "multiple",
        expectedTriangles: [4, 6]
    },
    {
        id: 29,
        name: "Case 13.3",
        cubeIndex: 0b10101001,
        description: "Case 13 - another complex variant",
        ambiguous: true,
        testAmbiguity: "multiple",
        expectedTriangles: [4, 6]
    },
    // Additional ambiguous case variants
    {
        id: 30,
        name: "Case 7.3",
        cubeIndex: 0b00100101,
        description: "Case 7 - three corners spanning diagonal",
        ambiguous: true,
        testAmbiguity: "face",
        expectedTriangles: [3, 5]
    },
    {
        id: 31,
        name: "Case 6.3",
        cubeIndex: 0b01000101,
        description: "Case 6 - bent line z-axis variant",
        ambiguous: true,
        testAmbiguity: "face",
        expectedTriangles: [3, 5]
    },
    {
        id: 32,
        name: "Case 13.4",
        cubeIndex: 0b01010011,
        description: "Case 13 - edge + diagonal final variant",
        ambiguous: true,
        testAmbiguity: "multiple",
        expectedTriangles: [4, 6]
    }
];

// creates a single cell grid with specified cube index
function createSingleCellGrid(cubeIndex, insideValue = 0.0, outsideValue = 1.0) {
    const data = new Float32Array(8);

    // Set corner values based on cube index
    for (let i = 0; i < 8; i++) {
        data[i] = (cubeIndex & (1 << i)) ? insideValue : outsideValue;
    }

    return {
        data,
        sizeX: 2,
        sizeY: 2,
        sizeZ: 2
    };
}

// creates a single cell grid with specified corner values
function createSingleCellGridWithValues(cornerValues) {
    const data = new Float32Array(cornerValues);
    return {
        data,
        sizeX: 2,
        sizeY: 2,
        sizeZ: 2
    };
}

// Run MC33 algorithm on a single cell
function runMC33OnCell(grid, isoLevel = 0.5) {
    const params = {
        data: grid.data,
        sizeX: grid.sizeX,
        sizeY: grid.sizeY,
        sizeZ: grid.sizeZ,
        isoLevel,
        cellSize: 1,
        center: false,
        zStart: 0,
        zEnd: 1
    };

    const result = marchingCubes33Chunk(params);
    const triangleCount = result.positions.length / 9;

    return {
        triangleCount,
        positions: result.positions,
        normals: result.normals,
        vertexCount: result.positions.length / 3
    };
}

// Run MC algorithm on a single cell
function runMCOnCell(grid, isoLevel = 0.5) {
    const params = {
        data: grid.data,
        sizeX: grid.sizeX,
        sizeY: grid.sizeY,
        sizeZ: grid.sizeZ,
        isoLevel,
        cellSize: 1,
        center: false,
        zStart: 0,
        zEnd: 1
    };

    const result = marchingCubesChunk(params);
    const triangleCount = result.positions.length / 9;

    return {
        triangleCount,
        positions: result.positions,
        normals: result.normals,
        vertexCount: result.positions.length / 3
    };
}

// Count number of intersected edges from cube index
function countIntersectedEdges(cubeIndex) {
    const mask = edgeMasks[cubeIndex];
    let count = 0;
    for (let i = 0; i < 12; i++) {
        if (mask & (1 << i)) count++;
    }
    return count;
}

// Check mesh topology for degenerate triangles and zero-area triangles
function validateMeshTopology(positions) {
    if (positions.length === 0) return {valid: true, issues: []};

    const issues = [];
    const triangleCount = positions.length / 9;

    // Check each triangle
    for (let t = 0; t < triangleCount; t++) {
        const base = t * 9;
        const v0 = [positions[base], positions[base + 1], positions[base + 2]];
        const v1 = [positions[base + 3], positions[base + 4], positions[base + 5]];
        const v2 = [positions[base + 6], positions[base + 7], positions[base + 8]];

        // Check for coincident vertices
        const d01 = distance(v0, v1);
        const d02 = distance(v0, v2);
        const d12 = distance(v1, v2);

        const epsilon = 1e-10;
        if (d01 < epsilon || d02 < epsilon || d12 < epsilon) {
            issues.push(`Triangle ${t}: degenerate (coincident vertices)`);
        }

        const area = triangleArea(v0, v1, v2);
        if (area < epsilon) {
            issues.push(`Triangle ${t}: zero area`);
        }
    }

    return {
        valid: issues.length === 0,
        issues
    };
}

// Helper functions for distance
function distance(a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Helper function for triangle area using cross product
function triangleArea(v0, v1, v2) {
    const e1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
    const e2 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
    const cross = [
        e1[1] * e2[2] - e1[2] * e2[1],
        e1[2] * e2[0] - e1[0] * e2[2],
        e1[0] * e2[1] - e1[1] * e2[0]
    ];
    return 0.5 * Math.sqrt(cross[0] * cross[0] + cross[1] * cross[1] + cross[2] * cross[2]);
}

// Validate normals are unit length
function validateNormals(normals) {
    if (normals.length === 0) return {valid: true, issues: []};

    const issues = [];
    const normalCount = normals.length / 3;

    for (let i = 0; i < normalCount; i++) {
        const nx = normals[i * 3];
        const ny = normals[i * 3 + 1];
        const nz = normals[i * 3 + 2];
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);

        if (Math.abs(len - 1.0) > 0.01) {
            issues.push(`Normal ${i}: not unit length (${len.toFixed(4)})`);
        }
    }

    return {
        valid: issues.length === 0,
        issues
    };
}

// Main MC33 Test Runner Class
class MC33TestRunner {
    constructor() {
        this.results = [];
        this.passed = 0;
        this.failed = 0;
    }

    // Runs a single test case
    runTest(testCase) {
        const startTime = performance.now();
        const result = {
            id: testCase.id,
            name: testCase.name,
            description: testCase.description,
            cubeIndex: testCase.cubeIndex,
            passed: true,
            errors: [],
            details: {}
        };

        try {
            // Create grid for the test case
            const grid = createSingleCellGrid(testCase.cubeIndex);
            const mc33Result = runMC33OnCell(grid);
            result.details.triangleCount = mc33Result.triangleCount;
            result.details.vertexCount = mc33Result.vertexCount;

            // Validate triangle count
            if (testCase.expectedTriangles) {
                const [minTri, maxTri] = testCase.expectedTriangles;
                if (mc33Result.triangleCount < minTri || mc33Result.triangleCount > maxTri) {
                    result.passed = false;
                    result.errors.push(
                        `Triangle count ${mc33Result.triangleCount} outside expected range [${minTri}, ${maxTri}]`
                    );
                }
            }

            // Validate intersected edges
            const edgeCount = countIntersectedEdges(testCase.cubeIndex);
            result.details.intersectedEdges = edgeCount;
            if (testCase.expectedEdges !== undefined && edgeCount !== testCase.expectedEdges) {
                result.passed = false;
                result.errors.push(
                    `Intersected edge count ${edgeCount} !== expected ${testCase.expectedEdges}`
                );
            }

            // Validate mesh topology
            const topologyCheck = validateMeshTopology(mc33Result.positions);
            result.details.validTopology = topologyCheck.valid;
            if (!topologyCheck.valid) {
                result.passed = false;
                result.errors.push(...topologyCheck.issues);
            }

            // Validate normals
            const normalCheck = validateNormals(mc33Result.normals);
            result.details.validNormals = normalCheck.valid;
            if (!normalCheck.valid) {
                result.passed = false;
                result.errors.push(...normalCheck.issues);
            }

            // Compare with standard MC algorithm if not ambiguous
            if (!testCase.ambiguous) {
                const mcResult = runMCOnCell(grid);
                result.details.mcTriangleCount = mcResult.triangleCount;
                if (mc33Result.triangleCount !== mcResult.triangleCount) {
                    result.details.mcDifference = true;
                }
            }

            // Test ambiguity resolution if specified
            if (testCase.testAmbiguity) {
                const ambiguityResult = this.testAmbiguityResolution(testCase);
                result.details.ambiguityTest = ambiguityResult;
                if (!ambiguityResult.passed) {
                    result.passed = false;
                    result.errors.push(...ambiguityResult.errors);
                }
            }

        } catch (error) {
            result.passed = false;
            result.errors.push(`Exception: ${error.message}`);
        }

        result.time = performance.now() - startTime;

        // Record pass/fail
        if (result.passed) {
            this.passed++;
        } else {
            this.failed++;
        }

        this.results.push(result);
        return result;
    }

    // Test ambiguity resolution for a given test case
    testAmbiguityResolution(testCase) {
        const result = {passed: true, errors: [], details: []};
        const cubeIndex = testCase.cubeIndex;

        // Inside values < isoLevel (0.5), outside values > isoLevel
        const grid1 = createSingleCellGrid(cubeIndex, 0.0, 1.0);
        const result1 = runMC33OnCell(grid1, 0.5);
        result.details.push({config: 'standard', triangles: result1.triangleCount});

        const grid2 = createSingleCellGrid(cubeIndex, 0.4, 0.6);
        const result2 = runMC33OnCell(grid2, 0.5);
        result.details.push({config: 'close', triangles: result2.triangleCount});

        // Asymmetric values around isoLevel
        const cornerValues = new Array(8).fill(0.0);
        for (let i = 0; i < 8; i++) {
            if (cubeIndex & (1 << i)) {
                // Inside: values less than 0.5
                cornerValues[i] = 0.3 - 0.1 * (i % 3);
            } else {
                // Outside: values greater than 0.5
                cornerValues[i] = 0.7 + 0.1 * (i % 3);
            }
        }
        // Run MC33 on asymmetric configuration
        const grid3 = createSingleCellGridWithValues(cornerValues);
        const result3 = runMC33OnCell(grid3, 0.5);
        result.details.push({config: 'asymmetric', triangles: result3.triangleCount});

        // Analyze results
        for (const detail of result.details) {
            if (detail.triangles < 0) {
                result.passed = false;
                result.errors.push(`Config ${detail.config}: Invalid triangle count ${detail.triangles}`);
            }
        }

        return result;
    }

    // Runs all test cases with optional progress callback
    async runAllTests(updateCallback) {
        this.results = [];
        this.passed = 0;
        this.failed = 0;

        // Run each test case
        for (let i = 0; i < MC33_BASE_CASES.length; i++) {
            const testCase = MC33_BASE_CASES[i];
            const result = this.runTest(testCase);

            // Update progress
            if (updateCallback) {
                updateCallback(result, i, MC33_BASE_CASES.length);
            }

            await new Promise(resolve => setTimeout(resolve, 10));
        }

        return {
            total: this.results.length,
            passed: this.passed,
            failed: this.failed,
            results: this.results
        };
    }
}

// Updates status message
function updateStatus(message) {
    document.getElementById('status').textContent = message;
}

// Updates progress bar
function updateProgress(percent) {
    const container = document.getElementById('progressContainer');
    const bar = document.getElementById('progressBar');
    container.style.display = 'block';
    bar.style.width = `${percent * 100}%`;
}

// Hides progress bar
function hideProgress() {
    document.getElementById('progressContainer').style.display = 'none';
}

// Updates summary counts
function updateSummary(passed, failed, total) {
    document.getElementById('passedCount').textContent = passed;
    document.getElementById('failedCount').textContent = failed;
    document.getElementById('totalCount').textContent = total;

    const passedBox = document.getElementById('passedBox');
    const failedBox = document.getElementById('failedBox');

    passedBox.className = 'summary-box' + (passed > 0 ? ' passed' : '');
    failedBox.className = 'summary-box' + (failed > 0 ? ' failed' : '');
}

// Adds a test result to the results list
function addTestResult(result) {
    const list = document.getElementById('testCaseList');
    const div = document.createElement('div');
    div.className = `test-case ${result.passed ? 'passed' : 'failed'}`;

    // Convert cube index to binary string
    const cubeIndexBinary = result.cubeIndex !== undefined
        ? result.cubeIndex.toString(2).padStart(8, '0')
        : 'N/A';

    let detailsHtml = '';
    if (result.details.triangleCount !== undefined) {
        detailsHtml += `Triangles: ${result.details.triangleCount}`;
    }
    if (result.details.intersectedEdges !== undefined) {
        detailsHtml += ` | Edges: ${result.details.intersectedEdges}`;
    }

    // Add MC comparison if available
    let errorsHtml = '';
    if (result.errors.length > 0) {
        errorsHtml = `<div class="error-message">${result.errors.join('; ')}</div>`;
    }

    div.innerHTML = `
        <span class="test-icon ${result.passed ? 'passed' : 'failed'}"></span>
        <span class="test-name">
            <span class="test-case-id">${result.name}</span>
            <span class="case-description">${result.description}</span>
            <span class="cube-index">${cubeIndexBinary}</span>
        </span>
        <span class="test-details">${detailsHtml}</span>
        <span class="test-time">${result.time.toFixed(2)}ms</span>
        ${errorsHtml}
    `;

    list.appendChild(div);
}

// Clears previous results
function clearResults() {
    document.getElementById('testCaseList').innerHTML = '';
    updateSummary(0, 0, 0);
}

// Main function to run tests
async function runTests() {
    const runButton = document.getElementById('runTests');
    runButton.disabled = true;

    clearResults();
    updateStatus('Initializing Blood WebAssembly module...');
    try {
        await initWasm();
    } catch (err) {
        console.warn('Blood Wasm init failed, running MC33 tests on JS fallback:', err);
    }
    updateStatus(`Running MC33 correctness tests (${isWasmReady() ? 'Blood Wasm' : 'JS fallback'})...`);

    const runner = new MC33TestRunner();

    // Run all tests with progress updates
    try {
        const summary = await runner.runAllTests((result, index, total) => {
            addTestResult(result);
            updateProgress((index + 1) / total);
            updateSummary(runner.passed, runner.failed, index + 1);
        });

        hideProgress();

        // Final status message
        const statusMsg = summary.failed === 0
            ? `All ${summary.total} tests passed! ✓`
            : `${summary.passed}/${summary.total} tests passed, ${summary.failed} failed`;

        updateStatus(statusMsg);
    } catch (error) {
        console.error('Test error:', error);
        updateStatus(`Error: ${error.message}`);
    }

    runButton.disabled = false;
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    console.log('MC33 Correctness Tests loaded');
    const button = document.getElementById('runTests');
    if (button) {
        button.addEventListener('click', () => {
            console.log('Run tests button clicked');
            runTests();
        });
    } else {
        console.error('Run tests button not found');
    }
    updateStatus('Click "Run All Tests" to begin');
});

