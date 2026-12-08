import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/forms/select";

describe("SelectTrigger caret", () => {
  it("draws the solid Figma triangle, not a thin stroked chevron", () => {
    const { container } = render(
      <Select>
        <SelectTrigger>
          <SelectValue placeholder="Pick" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">A</SelectItem>
        </SelectContent>
      </Select>,
    );
    const caret = container.querySelector("button svg[data-select-caret]");
    expect(caret).not.toBeNull();
    expect(caret?.getAttribute("viewBox")).toBe("0 0 8 4");
    expect(caret?.querySelector("path")?.getAttribute("fill")).toBe("currentColor");
    expect(caret?.querySelector("path")?.getAttribute("stroke")).toBeNull();
  });
});
