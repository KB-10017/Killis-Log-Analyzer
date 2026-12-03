// Attach event handling and update the associated UI control.

function bindVH(h) {
  const c = h.parentElement,
    pr = c.classList.contains("abgrid")
      ? "--ab"
      : c.classList.contains("cg")
        ? "--cg"
        : "--sp";
  let on = false;
  h.onpointerdown = (e) => {
    on = true;
    h.classList.add("on");
    h.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  h.onpointermove = (e) => {
    // Apply this branch only when the analyzer state matches this case.

    if (!on) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty(
      pr,
      Math.max(
        15,
        Math.min(85, ((e.clientX - r.left) / r.width) * 100),
      ).toFixed(1) + "%",
    );
  };
  h.onpointerup = h.onpointercancel = () => {
    on = false;
    h.classList.remove("on");
    window.dispatchEvent(new Event("resize"));
  };
  h.ondblclick = () => c.style.removeProperty(pr);
}
// Run this callback for each matching item and update the current result or UI.
document.querySelectorAll(".vh").forEach(bindVH);
