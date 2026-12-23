"use client";

import * as React from "react";
import { ChevronUp, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

function useSafeUiNumberInputTranslations() {
  try {
    return useTranslations("ui.numberInput");
  } catch {
    return null;
  }
}

function toFiniteNumber(value: string | number | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : undefined;
}

export interface NumberInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  success?: boolean;
  hint?: string;
  showUSDC?: boolean;
  /** Accessible name for the increment stepper button. Defaults to the localized ui.numberInput.increment message. */
  incrementLabel?: string;
  /** Accessible name for the decrement stepper button. Defaults to the localized ui.numberInput.decrement message. */
  decrementLabel?: string;
}

const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      className,
      label,
      error,
      success,
      hint,
      showUSDC = true,
      id,
      onChange,
      disabled,
      incrementLabel,
      decrementLabel,
      min,
      max,
      step,
      ...props
    },
    ref
  ) => {
    const t = useSafeUiNumberInputTranslations();
    const effectiveIncrementLabel =
      incrementLabel ?? t?.("increment") ?? "Increment value";
    const effectiveDecrementLabel =
      decrementLabel ?? t?.("decrement") ?? "Decrement value";

    const generatedId = React.useId();
    const inputId = id || label?.toLowerCase().replace(/\s+/g, "-") || generatedId;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;

    const minNum = toFiniteNumber(min);
    const maxNum = toFiniteNumber(max);
    const stepNum = toFiniteNumber(step) ?? 1;

    const localRef = React.useRef<HTMLInputElement>(null);
    React.useImperativeHandle(ref, () => localRef.current!);

    const triggerChange = () => {
      if (localRef.current) {
        const event = new Event("change", { bubbles: true });
        localRef.current.dispatchEvent(event);
        if (onChange) {
          const changeEvent = {
            target: localRef.current,
            currentTarget: localRef.current,
          } as React.ChangeEvent<HTMLInputElement>;
          onChange(changeEvent);
        }
      }
    };

    const applyStep = (direction: 1 | -1) => {
      const input = localRef.current;
      if (!input || disabled) return;

      const raw = input.value.trim();
      const current = raw === "" ? undefined : Number(raw);
      const hasValue = current !== undefined && Number.isFinite(current);

      let next: number;
      if (direction === 1) {
        const base = hasValue ? current : (minNum ?? 0);
        next = base + stepNum;
        if (maxNum !== undefined && next > maxNum) next = maxNum;
        if (minNum !== undefined && next < minNum) next = minNum;
      } else {
        const base = hasValue ? current : (maxNum ?? 0);
        next = base - stepNum;
        if (minNum !== undefined && next < minNum) next = minNum;
        if (maxNum !== undefined && next > maxNum) next = maxNum;
      }

      const nextValue = String(Number(next.toFixed(10)));
      if (input.value === nextValue) return;

      input.value = nextValue;
      triggerChange();
    };

    const handleIncrement = (e: React.MouseEvent) => {
      e.preventDefault();
      applyStep(1);
    };

    const handleDecrement = (e: React.MouseEvent) => {
      e.preventDefault();
      applyStep(-1);
    };

    const ariaDescribedBy = [
      error ? errorId : null,
      hint ? hintId : null,
      props["aria-describedby"],
    ]
      .filter(Boolean)
      .join(" ");

    const ariaValueMin = minNum !== undefined ? minNum : undefined;
    const ariaValueMax = maxNum !== undefined ? maxNum : undefined;

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label htmlFor={inputId} className="text-sm font-medium text-foreground">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {showUSDC && (
            <div className="pointer-events-none absolute left-3 text-xs font-bold text-muted-foreground select-none uppercase tracking-wider">
              USDC
            </div>
          )}
          <input
            id={inputId}
            type="number"
            role="spinbutton"
            ref={localRef}
            onChange={onChange}
            disabled={disabled}
            min={min}
            max={max}
            step={step}
            aria-valuemin={ariaValueMin}
            aria-valuemax={ariaValueMax}
            aria-describedby={ariaDescribedBy || undefined}
            aria-invalid={!!error}
            className={cn(
              "h-10 w-full rounded-lg border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors",
              "border-input [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none",
              "focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring/50",
              "disabled:cursor-not-allowed disabled:opacity-50",
              showUSDC && "pl-14",
              "pr-10",
              success && !error && "border-emerald-500/50 focus:border-emerald-500 focus:ring-emerald-500/30",
              error && "border-destructive/50 focus:border-destructive focus:ring-destructive/30",
              className
            )}
            {...props}
          />
          <div className="absolute right-1 flex flex-col h-8 justify-between border-l border-zinc-800 pl-1 py-0.5">
            <button
              type="button"
              tabIndex={-1}
              onClick={handleIncrement}
              disabled={disabled}
              className="flex items-center justify-center p-0.5 rounded text-muted-foreground hover:bg-zinc-800 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
              aria-label={effectiveIncrementLabel}
            >
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={handleDecrement}
              disabled={disabled}
              className="flex items-center justify-center p-0.5 rounded text-muted-foreground hover:bg-zinc-800 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
              aria-label={effectiveDecrementLabel}
            >
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        {error && (
          <p id={errorId} className="text-xs text-destructive">
            {error}
          </p>
        )}
        {hint && !error && (
          <p id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )}
      </div>
    );
  }
);
NumberInput.displayName = "NumberInput";

export { NumberInput };
