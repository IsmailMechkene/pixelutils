/** Browser bars and rounding also shrink the visible page, by less than this. */
const smallestKeyboard = 80;

/** How often the measurement repeats while the user is in a text field. */
const typingInterval = 200;

export interface VisibleArea {
  readonly offsetTop: number;
  readonly height: number;
  readonly scale: number;
}

/**
 * What an on-screen keyboard hides, given the bottom edge of the area that
 * fixed elements are placed in. Undefined means no keyboard is open.
 */
export function getKeyboardArea(visible: VisibleArea, fixedBottom: number) {
  const inset = Math.round(fixedBottom - visible.offsetTop - visible.height);
  // Pinch zoom shrinks the visible area too.
  if (visible.scale !== 1 || inset <= smallestKeyboard) return undefined;
  return {
    inset,
    top: Math.max(0, Math.round(visible.offsetTop)),
    height: Math.round(visible.height),
  };
}

function isTextField(target: EventTarget | null) {
  return (
    target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement
  );
}

/**
 * Keeps CSS informed about the on-screen keyboard. iOS lays it over the page
 * and shifts the page instead of making it shorter. window.innerHeight is not
 * the height that fixed elements use there, so an invisible fixed element
 * supplies the real bottom edge. Safari also changes its bars and the word
 * suggestions without always sending an event, hence the repeated measurement.
 */
export function trackKeyboard() {
  const visible = window.visualViewport;
  if (!visible) return () => {};

  const { style } = document.documentElement;
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:fixed;inset:auto 0 0;height:0;visibility:hidden;pointer-events:none";
  document.body.append(probe);
  let timer: ReturnType<typeof setInterval> | undefined;

  function measure() {
    if (!visible) return;
    const area = getKeyboardArea(visible, probe.getBoundingClientRect().bottom);
    if (area) {
      style.setProperty("--keyboard-inset", `${area.inset}px`);
      style.setProperty("--view-top", `${area.top}px`);
      style.setProperty("--view-height", `${area.height}px`);
    } else {
      style.removeProperty("--keyboard-inset");
      style.removeProperty("--view-top");
      style.removeProperty("--view-height");
    }
  }

  function startTyping(event: FocusEvent) {
    if (!isTextField(event.target)) return;
    clearInterval(timer);
    timer = setInterval(measure, typingInterval);
  }

  function stopTyping() {
    clearInterval(timer);
    measure();
  }

  visible.addEventListener("resize", measure);
  visible.addEventListener("scroll", measure);
  document.addEventListener("focusin", startTyping);
  document.addEventListener("focusout", stopTyping);
  return () => {
    clearInterval(timer);
    probe.remove();
    visible.removeEventListener("resize", measure);
    visible.removeEventListener("scroll", measure);
    document.removeEventListener("focusin", startTyping);
    document.removeEventListener("focusout", stopTyping);
  };
}
