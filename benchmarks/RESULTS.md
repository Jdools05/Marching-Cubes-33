# Blood WebAssembly Performance Results

Branch: `perf/blood-wasm`  
Compiler: `blood 0.0.25 (store vintage #e480e909)`  
Target: `wasm32-unknown-unknown --emit cdylib --opt 3`  
Binary: `static/mc_wasm.wasm` (**21 KB raw / 8,352 bytes gzipped**, **0 host imports**)  
Runtime: Node.js `v22.22.1` (isolated subprocess per measurement via `node benchmarks/bench.mjs --max-size 201`)

## What Was Moved to Blood Wasm

1. **Voxel Counting** (`mc_count_voxels`, `mc_fill_voxels`)
2. **Marching Cubes** (`mc_count_triangles`, `mc_fill_triangles`)
3. **Marching Cubes 33** (`mc33_count_triangles`, `mc33_fill_triangles`)

### Key Optimizations

- **Zero per-cell heap allocations**: all corner positions, values, gradients, edge intersections, MC33 adjacency lists, and cycle loops live in fixed stack arrays.
- **Lazy gradient evaluation**: gradients are only computed for active cells (`edgeMask != 0`), avoiding 48 scalar loads per empty/full cell.
- **MC33 unambiguous-cube fast path**: precomputed `MC33_AMBIGUOUS[256]` table skips adjacency graph construction and cycle walking for all 136 unambiguous cube indices during counting.
- **Single-pass slice counting + bounded slab streaming**: counts write exact per-Z-slice totals in one pass; `static/marching-cubes-wasm.js` packs consecutive Z-slices into reusable 2 MB scratch buffers per output array so Wasm linear memory stays compact (since Wasm memory never shrinks).
- **Exact JS TypedArray allocation**: `positions`, `normals`, and `activeVoxels` are allocated once at exact final size, eliminating V8 boxed-number dynamic array growth and GC churn.
- **Branchless hot loops**: `@overflow(wrap)` and `& 255` index masking on internal hot paths, plus interior bounds-check elimination for central-difference gradients.
- **Graceful JS fallback**: `static/marching-cubes-core.js` preserves `*ChunkJS` reference functions and falls back cleanly if Wasm fails to initialize.

## Execution Time & Memory Footprint Comparison

All tests use 3D Perlin noise (`seed = 42`, `isoLevel = 0.5`). Each `(algorithm, size, backend)` runs in a fresh Node.js subprocess so **Peak RSS** (`process.resourceUsage().maxRSS`) reflects true OS peak resident memory. `HeapΔ` measures max V8 `heapUsed` delta during a run.

| Algo | Grid | Output MB | JS ms | Wasm ms | Speedup | JS HeapΔ | Wasm HeapΔ | Wasm LinMem | JS Peak RSS | Wasm Peak RSS | RSS Saved |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| voxel | 17³ | 0.03 | 0.21 | 0.08 | **2.7×** | 0.30 MB | 0.01 MB | 1.06 MB | 68.3 MB | 70.0 MB | +1.8 MB |
| voxel | 33³ | 0.20 | 0.73 | 0.18 | **4.0×** | 2.21 MB | 0.01 MB | 1.38 MB | 70.4 MB | 70.6 MB | +0.2 MB |
| voxel | 65³ | 1.48 | 7.99 | 1.32 | **6.1×** | 8.25 MB | 0.01 MB | 3.56 MB | 82.1 MB | 75.4 MB | **-6.6 MB** |
| voxel | 129³ | 12.30 | 87.17 | 23.84 | **3.7×** | 111.38 MB | 0.02 MB | 11.19 MB | 201.8 MB | 100.8 MB | **-100.9 MB** |
| voxel | 201³ | 46.51 | 271.33 | 72.57 | **3.7×** | 436.59 MB | 0.01 MB | 34.00 MB | 584.0 MB | 180.7 MB | **-403.3 MB** |
| mc | 17³ | 0.10 | 10.36 | 0.29 | **36.1×** | 2.23 MB | 0.01 MB | 1.19 MB | 80.9 MB | 71.1 MB | **-9.8 MB** |
| mc | 33³ | 0.81 | 18.56 | 1.56 | **11.9×** | 14.70 MB | 0.01 MB | 2.00 MB | 120.9 MB | 72.3 MB | **-48.7 MB** |
| mc | 65³ | 6.16 | 169.95 | 12.87 | **13.2×** | 45.89 MB | 0.02 MB | 6.00 MB | 157.9 MB | 83.4 MB | **-74.5 MB** |
| mc | 129³ | 47.52 | 1,167.70 | 115.40 | **10.1×** | 143.81 MB | 0.02 MB | 14.94 MB | 338.3 MB | 141.0 MB | **-197.2 MB** |
| mc | 201³ | 177.45 | 4,433.63 | 414.36 | **10.7×** | 663.36 MB | 0.03 MB | 37.94 MB | 1,157.2 MB | 316.6 MB | **-840.6 MB** |
| mc33 | 17³ | 0.10 | 15.66 | 0.48 | **32.3×** | 2.57 MB | 0.01 MB | 1.19 MB | 87.0 MB | 71.5 MB | **-15.6 MB** |
| mc33 | 33³ | 0.81 | 82.72 | 2.19 | **37.8×** | 15.50 MB | 0.01 MB | 2.00 MB | 130.9 MB | 73.6 MB | **-57.3 MB** |
| mc33 | 65³ | 6.16 | 305.86 | 18.30 | **16.7×** | 47.24 MB | 0.02 MB | 6.00 MB | 154.7 MB | 84.0 MB | **-70.7 MB** |
| mc33 | 129³ | 47.53 | 1,930.88 | 153.63 | **12.6×** | 143.93 MB | 0.02 MB | 14.94 MB | 345.4 MB | 141.1 MB | **-204.3 MB** |
| mc33 | 201³ | 177.53 | 7,049.40 | 548.55 | **12.9×** | 663.48 MB | 0.03 MB | 37.94 MB | 1,165.7 MB | 316.8 MB | **-848.9 MB** |

### Highlights at `201³` (8,000,000 cubes)

- **Voxel Counting**: `3.7×` faster (`271.3 ms → 72.6 ms`), `69.1%` lower peak RSS (`584.0 MB → 180.7 MB`).
- **Marching Cubes**: `10.7×` faster (`4.43 s → 0.41 s`), `72.6%` lower peak RSS (`1,157.2 MB → 316.6 MB`).
- **Marching Cubes 33**: `12.9×` faster (`7.05 s → 0.55 s`), `72.8%` lower peak RSS (`1,165.7 MB → 316.8 MB`).
- **Wasm Linear Memory**: capped at `37.94 MB` even when producing `177.53 MB` of output buffers.

## Iteration History (Before → After Optimization)

At `129³` (2,097,152 cubes) in-process benchmark:

| Algo | JS Baseline | Blood Wasm v1 (naive double-count) | Blood Wasm v2 (slice counts + `MC33_AMBIGUOUS` + `@overflow(wrap)`) |
|---|---:|---:|---:|
| `voxel` | 90.97 ms | 20.23 ms (4.5×) | **13.19 ms (6.9×)** |
| `mc` | 1,248.36 ms | 175.00 ms (7.1×) | **112.26 ms (11.1×)** |
| `mc33` | 2,256.17 ms | 243.98 ms (9.2×) | **150.60 ms (15.0×)** |

## Correctness Verification

Run `node benchmarks/verify.mjs`:

- All 256 MC cube indices: `maxPos = 0.00e+0`, `maxNorm = 5.96e-8`
- All 256 MC33 cube indices: `maxPos = 0.00e+0`, `maxNorm = 5.96e-8`
- All 256 asymmetric MC33 cases (`cellSize = 2.5, center = true`): PASS
- Non-cubic `23×19×29` random grid (`31,543` MC tris, `37,767` MC33 tris): `maxPos = 9.54e-7`, `maxNorm = 1.33e-6`
- Slabbed `65³` random grid (`749,282` MC tris, `896,968` MC33 tris, `7.63 MB` Wasm memory): PASS
- Partial Z-slice worker chunk boundary parity: PASS
- Empty output edge cases: PASS

## Rebuilding the Wasm Module

```bash
cd wasm
blood build . --target wasm32-unknown-unknown --emit cdylib --opt 3 -o ../static/mc_wasm.wasm
```

## Reproducing Verification & Benchmarks

```bash
node benchmarks/verify.mjs
node benchmarks/bench.mjs --max-size 201
```
