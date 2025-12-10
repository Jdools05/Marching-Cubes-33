// DOM elements for the loading overlay
let loadingOverlay = null;
let loadingText = null;
let progressBar = null;
let progressPercent = null;

// Track maximum progress
let maxProgress = 0;

// Initialize references to loading overlay elements
export function initLoadingOverlay() {
    loadingOverlay = document.getElementById('loading-overlay');
    loadingText = document.getElementById('loading-text');
    progressBar = document.getElementById('progress-bar');
    progressPercent = document.getElementById('progress-percent');
}

// Shows the loading overlay with initial message and progress
export function showLoading(message = 'Loading...', progress = 0) {
    // Reset max progress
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

// Update the loading overlay with new message and progress
export function updateProgress(message, progress) {
    // Ensure progress only moves forward
    if (progress > maxProgress) {
        maxProgress = progress;
    }
    if (loadingText) loadingText.textContent = message;
    if (progressBar) progressBar.style.width = `${maxProgress}%`;
    if (progressPercent) progressPercent.textContent = `${Math.round(maxProgress)}%`;
}

// Hides the loading overlay
export function hideLoading() {
    if (loadingOverlay) loadingOverlay.classList.add('hidden');
    // Reset max progress for next loading operation
    maxProgress = 0;
}

// Helper function to wait for the next animation frame
export function nextFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
}
