const fs = require('fs');
const path = require('path');

const DEFAULT_STATE = Object.freeze({
  width: 1366,
  height: 860,
  isMaximized: false,
  zoomFactor: 1.0,
});

const MIN_WIDTH = 1024;
const MIN_HEIGHT = 680;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;

function clampNumber(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function isRectVisibleOnAnyDisplay(rect, displays = []) {
  if (!Array.isArray(displays) || displays.length === 0) {
    return true;
  }
  if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) {
    return false;
  }

  const centerX = rect.x + rect.width / 2;
  const centerY = rect.y + rect.height / 2;

  return displays.some((display) => {
    const area = (display && (display.workArea || display.bounds)) || null;
    if (!area) return false;
    return (
      centerX >= area.x &&
      centerX <= area.x + area.width &&
      centerY >= area.y &&
      centerY <= area.y + area.height
    );
  });
}

function loadWindowState(stateFilePath, displays = []) {
  try {
    if (!stateFilePath || !fs.existsSync(stateFilePath)) {
      return { ...DEFAULT_STATE };
    }
    const raw = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
    const width = Math.max(MIN_WIDTH, Math.round(Number(raw.width) || DEFAULT_STATE.width));
    const height = Math.max(MIN_HEIGHT, Math.round(Number(raw.height) || DEFAULT_STATE.height));
    const zoomFactor = Number(clampNumber(raw.zoomFactor, MIN_ZOOM, MAX_ZOOM, DEFAULT_STATE.zoomFactor).toFixed(2));
    const isMaximized = Boolean(raw.isMaximized);

    const candidate = {
      width,
      height,
      isMaximized,
      zoomFactor,
    };

    if (
      Number.isFinite(raw.x) &&
      Number.isFinite(raw.y) &&
      isRectVisibleOnAnyDisplay({ x: raw.x, y: raw.y, width, height }, displays)
    ) {
      candidate.x = Math.round(raw.x);
      candidate.y = Math.round(raw.y);
    }

    return candidate;
  } catch (_) {
    return { ...DEFAULT_STATE };
  }
}

function saveWindowState(stateFilePath, state) {
  if (!stateFilePath || !state) return false;
  try {
    const dir = path.dirname(stateFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const payload = {
      width: Math.max(MIN_WIDTH, Math.round(Number(state.width) || DEFAULT_STATE.width)),
      height: Math.max(MIN_HEIGHT, Math.round(Number(state.height) || DEFAULT_STATE.height)),
      ...(Number.isFinite(state.x) ? { x: Math.round(state.x) } : {}),
      ...(Number.isFinite(state.y) ? { y: Math.round(state.y) } : {}),
      isMaximized: Boolean(state.isMaximized),
      zoomFactor: Number(clampNumber(state.zoomFactor, MIN_ZOOM, MAX_ZOOM, DEFAULT_STATE.zoomFactor).toFixed(2)),
    };
    fs.writeFileSync(stateFilePath, JSON.stringify(payload, null, 2), 'utf8');
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  DEFAULT_STATE,
  MIN_WIDTH,
  MIN_HEIGHT,
  loadWindowState,
  saveWindowState,
  isRectVisibleOnAnyDisplay,
};
