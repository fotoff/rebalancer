"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Large running text whose highlighted words can be changed. */
export function Sentence({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("text-[clamp(1.45rem,1.05rem+1.75vw,2.2rem)] font-medium leading-[1.62] tracking-[-0.02em]", className)}>
      {children}
    </p>
  );
}

const Caret = () => <ChevronDown aria-hidden className="h-[0.55em] w-[0.55em] self-center opacity-60" strokeWidth={3} />;

export function WordButton({ tone, label, onClick, children }: {
  tone?: "sell" | "buy";
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className={cn("chip", tone === "sell" && "chip-sell", tone === "buy" && "chip-buy")}>
      {children}
      <Caret />
    </button>
  );
}

export function WordSelect<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: { value: T; label: string; short?: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <Menu.Root>
      <Menu.Trigger className="chip" aria-label={`${label}: ${current?.label ?? ""}`}>
        {current?.short ?? current?.label}
        <Caret />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="start" sideOffset={6} className="z-50 min-w-48 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          {options.map((o) => (
            <Menu.Item key={o.value} onSelect={() => onChange(o.value)} className="flex cursor-pointer items-center justify-between gap-6 rounded-md px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-accent">
              {o.label}
              {o.value === value && <Check className="h-4 w-4" />}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function WordInput({ value, onChange, label, prefix, suffix, placeholder = "0", mode = "decimal", invalid, className }: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  mode?: "decimal" | "text";
  invalid?: boolean;
  className?: string;
}) {
  return (
    <label className={cn("chip cursor-text", invalid && "ring-2 ring-destructive", className)}>
      {prefix && <span aria-hidden>{prefix}</span>}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode={mode}
        placeholder={placeholder}
        // Where field-sizing is not supported yet, size sets the width instead.
        size={Math.max(1, (value || placeholder).length)}
        aria-label={label}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        spellCheck={false}
      />
      {suffix && <span aria-hidden>{suffix}</span>}
    </label>
  );
}

export function Presets<T extends string | number>({ label, options, value, onPick }: {
  label: string;
  options: { value: T; label: string }[];
  value: T | null;
  onPick: (v: T) => void;
}) {
  return (
    <div className="-mx-2.5 flex flex-wrap items-center gap-1 sm:mx-0 sm:gap-1.5" role="group" aria-label={label}>
      <span className="mr-1 basis-full px-2.5 text-sm text-muted-foreground sm:basis-auto sm:px-0">{label}</span>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onPick(o.value)}
          className="rounded-full px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground aria-pressed:bg-foreground aria-pressed:text-background"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
