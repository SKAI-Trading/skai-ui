import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/forms/select";

function caretOf(trigger: ReactElement) {
  const { container } = render(
    <Select>
      {trigger}
      <SelectContent>
        <SelectItem value="a">A</SelectItem>
      </SelectContent>
    </Select>,
  );
  return container.querySelector("button > svg[data-select-caret]");
}

describe("SelectTrigger caret", () => {
  it("draws the solid Figma triangle, not a thin stroked chevron", () => {
    const caret = caretOf(
      <SelectTrigger>
        <SelectValue placeholder="Pick" />
      </SelectTrigger>,
    );
    expect(caret).not.toBeNull();
    expect(caret?.getAttribute("viewBox")).toBe("0 0 8 4");
    expect(caret?.querySelector("path")?.getAttribute("fill")).toBe("currentColor");
    expect(caret?.querySelector("path")?.getAttribute("stroke")).toBeNull();
  });

  it("sits at the Figma 8x4 and keeps the trigger's colour at 50%", () => {
    const caret = caretOf(
      <SelectTrigger className="text-white [&>svg]:opacity-100">
        <SelectValue placeholder="Pick" />
      </SelectTrigger>,
    );
    const classes = Array.from(caret?.classList ?? []);
    expect(classes).toEqual(expect.arrayContaining(["h-1", "w-2", "shrink-0", "opacity-50"]));
    // A text-* class of its own would stop the caret following the trigger's
    // text colour, which white-text callers rely on with `[&>svg]:opacity-100`.
    expect(classes.filter((c) => c.startsWith("text-"))).toEqual([]);
  });
});
