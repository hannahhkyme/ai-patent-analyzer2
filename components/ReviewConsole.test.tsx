import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { REVIEW_QUEUE } from "@/lib/fixtures/disclosures";
import { ReviewConsole } from "./ReviewConsole";

afterEach(() => {
  cleanup();
});

function factValue(label: string): HTMLElement {
  const dt = screen.getByText(label);
  expect(dt.tagName).toBe("DT");
  const dd = dt.nextElementSibling;
  expect(dd).not.toBeNull();
  expect(dd!.tagName).toBe("DD");
  return dd as HTMLElement;
}

describe("ReviewConsole next section", () => {
  it("shows the humanized first missing section on the default disclosure", () => {
    render(<ReviewConsole items={REVIEW_QUEUE} />);
    expect(factValue("Next section").textContent).toBe("Specification detail");
  });

  it("shows a muted None empty state when nothing is missing", () => {
    render(<ReviewConsole items={REVIEW_QUEUE} />);
    fireEvent.click(screen.getByText("Self-balancing cargo bike hitch"));
    const value = factValue("Next section");
    expect(value.textContent).toBe("None");
    expect(value.querySelector(".muted")).not.toBeNull();
  });
});
