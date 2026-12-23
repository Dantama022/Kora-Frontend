import React from "react";
import { render as rtlRender, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import es from "@/messages/es.json";
import ar from "@/messages/ar.json";
import ptBR from "@/messages/pt-BR.json";
import { NumberInput } from "../number-input";

function renderWithLocale(
  ui: React.ReactElement,
  locale: "en" | "es" | "ar" | "pt-BR" = "en",
  messages: Record<string, unknown> = en
) {
  return rtlRender(ui, {
    wrapper: ({ children }) => (
      <NextIntlClientProvider locale={locale} messages={messages}>
        {children}
      </NextIntlClientProvider>
    ),
  });
}

describe("NumberInput — localized stepper accessible names (#1399)", () => {
  it("uses the English ui.numberInput keys by default", () => {
    renderWithLocale(<NumberInput label="Amount" />);

    expect(
      screen.getByRole("button", { name: en.ui.numberInput.increment })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: en.ui.numberInput.decrement })
    ).toBeInTheDocument();
  });

  it("translates stepper labels for es, ar and pt-BR", () => {
    const locales = [
      { locale: "es" as const, messages: es },
      { locale: "ar" as const, messages: ar },
      { locale: "pt-BR" as const, messages: ptBR },
    ];

    for (const { locale, messages } of locales) {
      const { unmount } = renderWithLocale(<NumberInput label="Amount" />, locale, messages);

      expect(
        screen.getByRole("button", { name: messages.ui.numberInput.increment })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: messages.ui.numberInput.decrement })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Increment value" })
      ).not.toBeInTheDocument();

      unmount();
    }
  });

  it("accepts explicit label overrides", () => {
    renderWithLocale(
      <NumberInput
        label="Amount"
        incrementLabel="Add one unit"
        decrementLabel="Remove one unit"
      />
    );

    expect(
      screen.getByRole("button", { name: "Add one unit" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove one unit" })
    ).toBeInTheDocument();
  });

  it("falls back to English when no intl provider is present", () => {
    rtlRender(<NumberInput label="Amount" />);

    expect(
      screen.getByRole("button", { name: "Increment value" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Decrement value" })
    ).toBeInTheDocument();
  });
});

describe("NumberInput — stepper and ARIA attributes", () => {
  it("increments and decrements the value", () => {
    const onChange = vi.fn();
    renderWithLocale(
      <NumberInput label="Amount" defaultValue={10} onChange={onChange} />
    );

    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    fireEvent.click(
      screen.getByRole("button", { name: en.ui.numberInput.increment })
    );
    expect(input.value).toBe("11");
    expect(onChange).toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: en.ui.numberInput.decrement })
    );
    expect(input.value).toBe("10");
  });

  it("clamps increments to max", () => {
    renderWithLocale(<NumberInput label="Amount" defaultValue={9} min={0} max={10} />);

    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    const increment = screen.getByRole("button", { name: en.ui.numberInput.increment });

    fireEvent.click(increment);
    expect(input.value).toBe("10");

    fireEvent.click(increment);
    expect(input.value).toBe("10");
  });

  it("clamps decrements to min", () => {
    renderWithLocale(<NumberInput label="Amount" defaultValue={1} min={0} max={10} />);

    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    const decrement = screen.getByRole("button", { name: en.ui.numberInput.decrement });

    fireEvent.click(decrement);
    expect(input.value).toBe("0");

    fireEvent.click(decrement);
    expect(input.value).toBe("0");
  });

  it("respects a custom step value", () => {
    renderWithLocale(<NumberInput label="Amount" defaultValue={100} step={25} />);

    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: en.ui.numberInput.increment }));
    expect(input.value).toBe("125");

    fireEvent.click(screen.getByRole("button", { name: en.ui.numberInput.decrement }));
    fireEvent.click(screen.getByRole("button", { name: en.ui.numberInput.decrement }));
    expect(input.value).toBe("75");
  });

  it("starts from min or max when the input is empty", () => {
    renderWithLocale(<NumberInput label="Amount" min={5} max={20} />);

    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: en.ui.numberInput.increment }));
    expect(input.value).toBe("6");

    input.value = "";
    fireEvent.click(screen.getByRole("button", { name: en.ui.numberInput.decrement }));
    expect(input.value).toBe("19");
  });

  it("exposes aria-valuemin and aria-valuemax when bounds are given", () => {
    renderWithLocale(<NumberInput label="Amount" min={10} max={500} />);

    const input = screen.getByLabelText("Amount");
    expect(input).toHaveAttribute("aria-valuemin", "10");
    expect(input).toHaveAttribute("aria-valuemax", "500");
    expect(input).toHaveAttribute("min", "10");
    expect(input).toHaveAttribute("max", "500");
  });

  it("omits aria-valuemin and aria-valuemax when no bounds are given", () => {
    renderWithLocale(<NumberInput label="Amount" />);

    const input = screen.getByLabelText("Amount");
    expect(input).not.toHaveAttribute("aria-valuemin");
    expect(input).not.toHaveAttribute("aria-valuemax");
  });

  it("blocks stepping when disabled", () => {
    const onChange = vi.fn();
    renderWithLocale(
      <NumberInput label="Amount" defaultValue={10} disabled onChange={onChange} />
    );

    const input = screen.getByLabelText("Amount") as HTMLInputElement;
    const increment = screen.getByRole("button", { name: en.ui.numberInput.increment });
    const decrement = screen.getByRole("button", { name: en.ui.numberInput.decrement });

    expect(increment).toBeDisabled();
    expect(decrement).toBeDisabled();

    fireEvent.click(increment);
    fireEvent.click(decrement);
    expect(input.value).toBe("10");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("marks the input aria-invalid when an error is shown and links the message", () => {
    renderWithLocale(<NumberInput label="Amount" error="Amount is required" />);

    const input = screen.getByLabelText("Amount");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Amount is required");
  });

  it("is not aria-invalid without an error", () => {
    renderWithLocale(<NumberInput label="Amount" />);

    expect(screen.getByLabelText("Amount")).toHaveAttribute("aria-invalid", "false");
  });
});
