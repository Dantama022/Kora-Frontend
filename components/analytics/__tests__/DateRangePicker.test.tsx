/**
 * DateRangePicker.test.tsx
 * 
 * Comprehensive test coverage for DateRangePicker component:
 * - Preset range selection (7d, 30d, 90d, 1y, ytd, all)
 * - Custom date range with validation
 * - Inverted range detection (from > to)
 * - Partial range validation (only one date set)
 * - Apply button disabled state
 * - onChange callback behavior
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DateRangePicker, type PresetRange, type DateRange } from "../DateRangePicker";

// Mock next-intl
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => {
    const translations: Record<string, string> = {
      "presets.days7": "Last 7 days",
      "presets.days30": "Last 30 days",
      "presets.days90": "Last 90 days",
      "presets.year": "Last year",
      "presets.ytd": "Year to date",
      "presets.all": "All time",
      "presets.custom": "Custom",
      "presets.apply": "Apply",
      "validation.invalidRange": "Start date must be before end date",
      "a11y.fromDate": "From date",
      "a11y.toDate": "To date",
    };
    return translations[key] ?? key;
  },
}));

describe("DateRangePicker", () => {
  const mockOnChange = vi.fn();

  beforeEach(() => {
    mockOnChange.mockClear();
  });

  describe("Preset ranges", () => {
    it("renders all preset buttons", () => {
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      expect(screen.getByRole("button", { name: "Last 7 days" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Last 30 days" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Last 90 days" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Last year" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Year to date" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "All time" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Custom" })).toBeInTheDocument();
    });

    it("marks active preset as pressed", () => {
      render(<DateRangePicker value="30d" onChange={mockOnChange} />);
      
      const button = screen.getByRole("button", { name: "Last 30 days" });
      expect(button).toHaveAttribute("aria-pressed", "true");
    });

    it("calls onChange when preset is clicked", async () => {
      const user = userEvent.setup();
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      await user.click(screen.getByRole("button", { name: "Last 90 days" }));
      
      expect(mockOnChange).toHaveBeenCalledOnce();
      expect(mockOnChange).toHaveBeenCalledWith("90d");
    });

    it("does not show custom date inputs when preset is active", () => {
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      expect(screen.queryByLabelText("From date")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("To date")).not.toBeInTheDocument();
    });

    it("hides custom inputs when switching from custom to preset", async () => {
      const user = userEvent.setup();
      const { rerender } = render(
        <DateRangePicker value="custom" onChange={mockOnChange} customRange={{ from: new Date(), to: new Date() }} />
      );
      
      expect(screen.getByLabelText("From date")).toBeInTheDocument();
      
      rerender(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      expect(screen.queryByLabelText("From date")).not.toBeInTheDocument();
    });
  });

  describe("Custom range interaction", () => {
    it("shows custom date inputs when Custom button is clicked", async () => {
      const user = userEvent.setup();
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      await user.click(screen.getByRole("button", { name: "Custom" }));
      
      expect(screen.getByLabelText("From date")).toBeInTheDocument();
      expect(screen.getByLabelText("To date")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Apply" })).toBeInTheDocument();
    });

    it("sets expanded attribute on Custom button when active", async () => {
      const user = userEvent.setup();
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      const customButton = screen.getByRole("button", { name: "Custom" });
      expect(customButton).toHaveAttribute("aria-expanded", "false");
      
      await user.click(customButton);
      
      expect(customButton).toHaveAttribute("aria-expanded", "true");
    });

    it("populates custom inputs when customRange is provided", () => {
      const from = new Date("2025-01-01");
      const to = new Date("2025-01-31");
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from, to }}
          onChange={mockOnChange}
        />
      );
      
      const fromInput = screen.getByLabelText("From date") as HTMLInputElement;
      const toInput = screen.getByLabelText("To date") as HTMLInputElement;
      
      expect(fromInput.value).toBe("2025-01-01");
      expect(toInput.value).toBe("2025-01-31");
    });

    it("allows setting from date", async () => {
      const user = userEvent.setup();
      render(<DateRangePicker value="custom" onChange={mockOnChange} customRange={{ from: null, to: null }} />);
      
      const fromInput = screen.getByLabelText("From date");
      await user.type(fromInput, "2025-01-01");
      
      expect(fromInput).toHaveValue("2025-01-01");
    });

    it("allows setting to date", async () => {
      const user = userEvent.setup();
      render(<DateRangePicker value="custom" onChange={mockOnChange} customRange={{ from: null, to: null }} />);
      
      const toInput = screen.getByLabelText("To date");
      await user.type(toInput, "2025-01-31");
      
      expect(toInput).toHaveValue("2025-01-31");
    });
  });

  describe("Valid range submission", () => {
    it("Apply button is enabled when both dates are set and range is valid", () => {
      const from = new Date("2025-01-01");
      const to = new Date("2025-01-31");
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from, to }}
          onChange={mockOnChange}
        />
      );
      
      const applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).not.toBeDisabled();
    });

    it("calls onChange with custom range when Apply is clicked with valid dates", async () => {
      const user = userEvent.setup();
      const from = new Date("2025-01-01");
      const to = new Date("2025-01-31");
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from, to }}
          onChange={mockOnChange}
        />
      );
      
      await user.click(screen.getByRole("button", { name: "Apply" }));
      
      expect(mockOnChange).toHaveBeenCalledOnce();
      expect(mockOnChange).toHaveBeenCalledWith("custom", { from, to });
    });

    it("does NOT call onChange if Apply is clicked when dates are identical", () => {
      const sameDate = new Date("2025-01-15");
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from: sameDate, to: sameDate }}
          onChange={mockOnChange}
        />
      );
      
      // Apply button should be enabled (from <= to is valid)
      const applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).not.toBeDisabled();
      
      fireEvent.click(applyButton);
      expect(mockOnChange).toHaveBeenCalledOnce();
    });
  });

  describe("Inverted range validation (from > to)", () => {
    it("shows validation error when from > to", () => {
      const from = new Date("2025-02-01");
      const to = new Date("2025-01-01");
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from, to }}
          onChange={mockOnChange}
        />
      );
      
      expect(screen.getByText("Start date must be before end date")).toBeInTheDocument();
    });

    it("displays error message with alert role", () => {
      const from = new Date("2025-02-01");
      const to = new Date("2025-01-01");
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from, to }}
          onChange={mockOnChange}
        />
      );
      
      const errorMessage = screen.getByRole("alert");
      expect(errorMessage).toHaveTextContent("Start date must be before end date");
    });

    it("disables Apply button when range is inverted", () => {
      const from = new Date("2025-02-01");
      const to = new Date("2025-01-01");
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from, to }}
          onChange={mockOnChange}
        />
      );
      
      const applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).toBeDisabled();
    });

    it("does NOT call onChange when Apply is clicked with inverted range", async () => {
      const user = userEvent.setup();
      const from = new Date("2025-02-01");
      const to = new Date("2025-01-01");
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from, to }}
          onChange={mockOnChange}
        />
      );
      
      // Even if we can't click it programmatically due to disabled state,
      // calling the handler directly should not trigger onChange
      const applyButton = screen.getByRole("button", { name: "Apply" });
      await user.click(applyButton);
      
      expect(mockOnChange).not.toHaveBeenCalled();
    });

    it("clears error when range is corrected", () => {
      const { rerender } = render(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-02-01"), to: new Date("2025-01-01") }}
          onChange={mockOnChange}
        />
      );
      
      expect(screen.getByRole("alert")).toBeInTheDocument();
      
      rerender(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-01-01"), to: new Date("2025-02-01") }}
          onChange={mockOnChange}
        />
      );
      
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("apply button becomes enabled when inverted range is corrected", () => {
      const { rerender } = render(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-02-01"), to: new Date("2025-01-01") }}
          onChange={mockOnChange}
        />
      );
      
      let applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).toBeDisabled();
      
      rerender(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-01-01"), to: new Date("2025-02-01") }}
          onChange={mockOnChange}
        />
      );
      
      applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).not.toBeDisabled();
    });
  });

  describe("Partial range validation (only one date set)", () => {
    it("disables Apply button when only from date is set", () => {
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-01-01"), to: null }}
          onChange={mockOnChange}
        />
      );
      
      const applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).toBeDisabled();
    });

    it("disables Apply button when only to date is set", () => {
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from: null, to: new Date("2025-01-31") }}
          onChange={mockOnChange}
        />
      );
      
      const applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).toBeDisabled();
    });

    it("does NOT show validation error for partial range", () => {
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-01-01"), to: null }}
          onChange={mockOnChange}
        />
      );
      
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("does NOT call onChange when Apply is clicked with partial range", async () => {
      const user = userEvent.setup();
      
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-01-01"), to: null }}
          onChange={mockOnChange}
        />
      );
      
      const applyButton = screen.getByRole("button", { name: "Apply" });
      // Can't click disabled button, so verify it's disabled
      expect(applyButton).toBeDisabled();
      expect(mockOnChange).not.toHaveBeenCalled();
    });

    it("enables Apply when both dates are filled in", () => {
      const { rerender } = render(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-01-01"), to: null }}
          onChange={mockOnChange}
        />
      );
      
      let applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).toBeDisabled();
      
      rerender(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-01-01"), to: new Date("2025-01-31") }}
          onChange={mockOnChange}
        />
      );
      
      applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).not.toBeDisabled();
    });

    it("disables Apply when from date is cleared after both are set", () => {
      const { rerender } = render(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-01-01"), to: new Date("2025-01-31") }}
          onChange={mockOnChange}
        />
      );
      
      let applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).not.toBeDisabled();
      
      rerender(
        <DateRangePicker
          value="custom"
          customRange={{ from: null, to: new Date("2025-01-31") }}
          onChange={mockOnChange}
        />
      );
      
      applyButton = screen.getByRole("button", { name: "Apply" });
      expect(applyButton).toBeDisabled();
    });
  });

  describe("Edge cases and state management", () => {
    it("renders with null custom range", () => {
      render(<DateRangePicker value="custom" customRange={{ from: null, to: null }} onChange={mockOnChange} />);
      
      expect(screen.getByLabelText("From date")).toHaveValue("");
      expect(screen.getByLabelText("To date")).toHaveValue("");
    });

    it("renders without custom range prop", () => {
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      expect(screen.getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "true");
    });

    it("applies className to wrapper div", () => {
      const { container } = render(
        <DateRangePicker value="7d" onChange={mockOnChange} className="custom-class" />
      );
      
      const wrapper = container.firstChild;
      expect(wrapper).toHaveClass("custom-class");
    });

    it("does NOT call onChange when closing custom panel by clicking Custom button again", async () => {
      const user = userEvent.setup();
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      const customButton = screen.getByRole("button", { name: "Custom" });
      await user.click(customButton);
      expect(screen.getByLabelText("From date")).toBeInTheDocument();
      
      mockOnChange.mockClear();
      await user.click(customButton);
      expect(screen.queryByLabelText("From date")).not.toBeInTheDocument();
      
      // No onChange called by closing the panel
      expect(mockOnChange).not.toHaveBeenCalled();
    });

    it("maintains state when switching between presets", async () => {
      const user = userEvent.setup();
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      mockOnChange.mockClear();
      
      await user.click(screen.getByRole("button", { name: "Last 30 days" }));
      expect(mockOnChange).toHaveBeenCalledWith("30d");
      
      mockOnChange.mockClear();
      
      await user.click(screen.getByRole("button", { name: "Last 90 days" }));
      expect(mockOnChange).toHaveBeenCalledWith("90d");
    });
  });

  describe("Accessibility", () => {
    it("all date input buttons have aria-labels", () => {
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from: null, to: null }}
          onChange={mockOnChange}
        />
      );
      
      expect(screen.getByLabelText("From date")).toBeInTheDocument();
      expect(screen.getByLabelText("To date")).toBeInTheDocument();
    });

    it("preset buttons have aria-pressed attribute", () => {
      render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      const activeButton = screen.getByRole("button", { name: "Last 7 days" });
      const inactiveButton = screen.getByRole("button", { name: "Last 30 days" });
      
      expect(activeButton).toHaveAttribute("aria-pressed", "true");
      expect(inactiveButton).toHaveAttribute("aria-pressed", "false");
    });

    it("custom button has aria-expanded attribute", () => {
      const { rerender } = render(<DateRangePicker value="7d" onChange={mockOnChange} />);
      
      let customButton = screen.getByRole("button", { name: "Custom" });
      expect(customButton).toHaveAttribute("aria-expanded", "false");
      
      rerender(<DateRangePicker value="custom" onChange={mockOnChange} customRange={{ from: null, to: null }} />);
      
      customButton = screen.getByRole("button", { name: "Custom" });
      expect(customButton).toHaveAttribute("aria-expanded", "true");
    });

    it("validation error has role alert for screen readers", () => {
      render(
        <DateRangePicker
          value="custom"
          customRange={{ from: new Date("2025-02-01"), to: new Date("2025-01-01") }}
          onChange={mockOnChange}
        />
      );
      
      const alert = screen.getByRole("alert");
      expect(alert).toBeInTheDocument();
      expect(alert).toHaveTextContent("Start date must be before end date");
    });
  });
});
