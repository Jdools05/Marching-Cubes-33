# Marching Cubes 3D Visualization

A web application for 3D surface reconstruction using the your choice of Voxels, Marching Cubes, Marching Cubes 33 algorithms, with support for MRI data visualization and performance benchmarking.

Data Source: UNC Paired 3T-7T dataset
- https://www.nature.com/articles/s41597-023-02400-y
## Requirements

- Python 3.x

## Installation

1. Clone the repository
2. Install Python dependencies:

```bash
pip install -r requirements.txt
```

## Usage

1. Start the Flask server:

```bash
python main.py
```

2. Open your browser and navigate to:
   - `http://localhost:5000/` - Main demo page
   - `http://localhost:5000/mri` - MRI data viewer
   - `http://localhost:5000/tests` - Performance benchmarks
   - `http://localhost:5000/tests-mc33` - MC33 correctness tests

## Project Structure

```
├── main.py                 # Flask server
├── mri_data_reader.py      # MRI file loading utilities
├── requirements.txt        # Python dependencies
├── mri-data/               # MRI dataset folder
│   └── dataset/
│       └── Nifti/          # NIfTI format MRI files
└── static/
    ├── favicon.ico                 # Site favicon
    ├── grid-display.js             # Grid data structure utilities
    ├── index.html                  # Main demo page
    ├── loading-utils.js            # Loading overlay utilities
    ├── main.js                     # Main application logic
    ├── marching-cubes.js           # MC implementation
    ├── marching-cubes-33.js        # MC33 implementation
    ├── marching-cubes-core.js      # Core MC algorithms
    ├── marching-cubes-lookup.js    # MC lookup tables
    ├── marching-cubes-parallel.js  # Parallel processing support
    ├── marching-cubes-worker.js    # Web Worker for MC
    ├── mesh-builder.js             # Mesh construction utilities
    ├── mri-display.html            # MRI viewer page
    ├── mri-display.js              # MRI display logic
    ├── scene-setup.js              # Three.js scene configuration
    ├── tests.html                  # Performance tests page
    ├── tests.js                    # Performance test logic
    ├── tests-mc33-correctness.html # MC33 correctness tests page
    └── tests-mc33-correctness.js   # MC33 correctness test logic
```

## Performance (Blood WebAssembly)

Heavy compute kernels (Voxel Counting, Marching Cubes, and Marching Cubes 33) are compiled from [Blood](https://bloodlang.dev) (`wasm/src/mc_wasm.blood`) to a standalone zero-import WebAssembly module (`static/mc_wasm.wasm`, 21 KB raw / 8.35 KB gzipped) with automatic JS fallback.

At `201³` (8M cubes), Blood Wasm delivers **3.7×** faster voxel counting, **10.7×** faster MC, and **12.9×** faster MC33 while cutting peak RSS by up to **72.8%** (`1,165.7 MB → 316.8 MB`). See [benchmarks/RESULTS.md](benchmarks/RESULTS.md) for the full table.

Rebuild the Wasm binary (requires Blood 0.0.25+, Clang, and `wasm-ld`):

```bash
cd wasm
blood build . --target wasm32-unknown-unknown --emit cdylib --opt 3 -o ../static/mc_wasm.wasm
```

Run correctness checks and benchmarks:

```bash
node benchmarks/verify.mjs
node benchmarks/bench.mjs --max-size 201
```

## Dependencies

### Python
- Flask - Web framework
- NumPy - Numerical computing
- NiBabel - Neuroimaging file I/O

### JavaScript (All dependencies are handled through CDN links)
- Three.js - 3D graphics library
- Chart.js - Charting library for performance visualization

