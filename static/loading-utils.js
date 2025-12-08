/**
 * Loading overlay utilities for showing progress during long operations
 */

// Cache DOM elements
let loadingOverlay = null;
let loadingText = null;
let progressBar = null;
let progressPercent = null;

// Track maximum progress to ensure monotonic increase
let maxProgress = 0;

/**
 * Initialize the loading overlay by caching DOM elements
 * Call this once after the DOM is ready
 */
export function initLoadingOverlay() {
    loadingOverlay = document.getElementById('loading-overlay');
    loadingText = document.getElementById('loading-text');
    progressBar = document.getElementById('progress-bar');
    progressPercent = document.getElementById('progress-percent');
}

/**
 * Show the loading overlay with a message and progress
 * @param {string} message - The message to display
 * @param {number} progress - Progress percentage (0-100)
 */
export function showLoading(message = 'Loading...', progress = 0) {
    // Reset max progress when starting a new loading operation
    maxProgress = progress;
    if (loadingText) loadingText.textContent = message;
    if (progressBar) {
        // Temporarily disable transition to instantly reset the bar
        progressBar.style.transition = 'none';
        progressBar.style.width = `${progress}%`;
        // Force reflow to apply the instant change
        progressBar.offsetWidth;
        // Re-enable transition for smooth progress updates
        progressBar.style.transition = 'width 0.15s ease';
    }
    if (progressPercent) progressPercent.textContent = `${Math.round(progress)}%`;
    if (loadingOverlay) loadingOverlay.classList.remove('hidden');
}

/**
 * Update the loading overlay message and progress
 * Progress is monotonic - it will only increase, never decrease
 * @param {string} message - The message to display
 * @param {number} progress - Progress percentage (0-100)
 */
export function updateProgress(message, progress) {
    // Ensure progress only moves forward
    if (progress > maxProgress) {
        maxProgress = progress;
    }
    if (loadingText) loadingText.textContent = message;
    if (progressBar) progressBar.style.width = `${maxProgress}%`;
    if (progressPercent) progressPercent.textContent = `${Math.round(maxProgress)}%`;
}

/**
 * Hide the loading overlay
 */
export function hideLoading() {
    if (loadingOverlay) loadingOverlay.classList.add('hidden');
    // Reset max progress for next loading operation
    maxProgress = 0;
}

/**
 * Helper to yield to browser for UI updates (allows animations to play)
 * @returns {Promise} - Resolves on next animation frame
 */
export function nextFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
}
