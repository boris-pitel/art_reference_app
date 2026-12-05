export function createActivityTracker(show, { delay = 1000, schedule = setTimeout, cancel = clearTimeout } = {}) {
  let pending = 0;
  let visible = false;
  return async function track(operation) {
    pending++;
    const timer = schedule(() => {
      if (!visible) {
        visible = true;
        show(true);
      }
    }, delay);
    try {
      return await operation();
    } finally {
      cancel(timer);
      if (--pending === 0 && visible) {
        visible = false;
        show(false);
      }
    }
  };
}

let indicator;
export const trackFrameActivity = createActivityTracker(visible => {
  if (!visible && !indicator) return;
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.className = 'frame-activity';
    indicator.setAttribute('role', 'status');
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '⏳';
    indicator.append(icon, ' Working…');
  }
  if (visible) {
    (document.querySelector('dialog[open]') ?? document.body).append(indicator);
  } else {
    indicator.remove();
  }
});
