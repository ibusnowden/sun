import type { Component } from "@earendil-works/pi-tui";

/**
 * The adapter between Sun's renderers and pi's component tree.
 *
 * Every renderer Sun kept is a pure `(view, width) => string[]`, and a pi
 * `Component` is an object whose `render(width)` returns `string[]`. So the
 * whole bridge is this function. It is worth having a name because it is the
 * seam the port rests on: nothing in `ui/` imports pi, and nothing outside
 * `ui/` re-implements a layout.
 */
export function lines(render: (width: number) => string[]): Component {
  return {
    render(width: number): string[] {
      return render(Math.max(1, width));
    },
    invalidate() {},
  };
}

/** A component that draws nothing but still occupies its slot. */
export const NOTHING: Component = lines(() => []);
