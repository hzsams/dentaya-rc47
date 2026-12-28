import { Quaternion, Vector3, type Camera } from "three";

// The camera quaternion transforms camera axes to world axes. Project the
// world frame through its inverse, without modifying the scanner coordinate
// system or adding anything to the exported scene.
export function mountViewportAxes(host: HTMLElement, bottom = 12) {
  const svg = "http://www.w3.org/2000/svg";
  const panel = document.createElementNS(svg, "svg");
  panel.setAttribute("aria-hidden", "true");
  panel.setAttribute("viewBox", "-42 -42 84 84");
  panel.setAttribute("data-viewport-axes", "");
  Object.assign(panel.style, {
    position: "absolute", width: "clamp(58px, 8vmin, 86px)", height: "auto",
    insetInlineEnd: "12px", bottom: bottom + "px", pointerEvents: "none", userSelect: "none",
    font: "600 11px Segoe UI, sans-serif", filter: "drop-shadow(0 1px 2px #10192366)",
  });
  const background = document.createElementNS(svg, "circle");
  background.setAttribute("r", "41");
  background.setAttribute("fill", "#26313ee0");
  panel.appendChild(background);
  const axes = ["X", "Y", "Z"].map((label, i) => {
    const world = new Vector3().setComponent(i, 1);
    const group = document.createElementNS(svg, "g");
    const line = document.createElementNS(svg, "line");
    const text = document.createElementNS(svg, "text");
    const color = ["#ff9c91", "#9be7b1", "#93ccff"][i];
    group.dataset.axis = label;
    line.setAttribute("stroke", color);
    line.setAttribute("stroke-width", "2");
    line.setAttribute("stroke-linecap", "round");
    text.textContent = label;
    text.setAttribute("fill", color);
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("dominant-baseline", "central");
    group.append(line, text);
    panel.appendChild(group);
    return {world, group, line, text, label};
  });
  host.appendChild(panel);
  const inverse = new Quaternion(), projected = new Vector3(), previous = new Quaternion(0, 0, 0, 0);
  return {
    update(camera: Camera) {
      if (previous.equals(camera.quaternion)) return;
      previous.copy(camera.quaternion);
      inverse.copy(previous).invert();
      for (const {world, line, text, group, label} of axes) {
        const {x, y, z} = projected.copy(world).applyQuaternion(inverse);
        const aligned = Math.abs(z) > .98;
        group.setAttribute("opacity", z < -.15 ? ".79" : "1");
        line.setAttribute("x2", (x * 24).toFixed(2));
        line.setAttribute("y2", (-y * 24).toFixed(2));
        line.setAttribute("stroke-dasharray", z < -.15 ? "3 3" : "none");
        text.setAttribute("x", (x * 32).toFixed(2));
        text.setAttribute("y", (-y * 32).toFixed(2));
        text.textContent = aligned ? (z < 0 ? "−" : "+") + label : label;
      }
    },
    dispose: () => panel.remove(),
  };
}
