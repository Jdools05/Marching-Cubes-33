/**
 * Loading overlay utilities for showing progress during long operations
 */

// Cache DOM elements
let loadingOverlay = null;
let loadingText = null;
let progressBar = null;
let progressPercent = null;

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
    if (loadingText) loadingText.textContent = message;
    if (progressBar) progressBar.style.width = `${progress}%`;
    if (progressPercent) progressPercent.textContent = `${Math.round(progress)}%`;
    if (loadingOverlay) loadingOverlay.classList.remove('hidden');
}

/**
 * Update the loading overlay message and progress
 * @param {string} message - The message to display
 * @param {number} progress - Progress percentage (0-100)
 */
export function updateProgress(message, progress) {
    if (loadingText) loadingText.textContent = message;
    if (progressBar) progressBar.style.width = `${progress}%`;
    if (progressPercent) progressPercent.textContent = `${Math.round(progress)}%`;
}

/**
 * Hide the loading overlay
 */
export function hideLoading() {
    if (loadingOverlay) loadingOverlay.classList.add('hidden');
}

/**
 * Helper to yield to browser for UI updates (allows animations to play)
 * @returns {Promise} - Resolves on next animation frame
 */
export function nextFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
}
