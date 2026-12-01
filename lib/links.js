// Link schemes the reader is allowed to hand to the OS.
const SAFE = new Set(['http:', 'https:', 'mailto:']);

function isSafeExternal(href) {
  try {
    return SAFE.has(new URL(href).protocol);
  } catch {
    return false;
  }
}

module.exports = { isSafeExternal };
