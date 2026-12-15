import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

interface FilterSelectProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

/** Keys typed within this many ms of each other count as one search. */
const TYPEAHEAD_MS = 500;

/**
 * Dropdown for the filter bar. Focus stays on the trigger while it is open, and
 * aria-activedescendant tells screen readers which option is highlighted.
 */
export function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: FilterSelectProps<T>) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const selected = options.findIndex((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });

    // Tapping empty space doesn't blur the trigger on iOS, so blur isn't enough.
    function closeOnOutsidePress(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () =>
      document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [open]);

  function show() {
    setActive(selected);
    setOpen(true);
  }

  function choose(index: number) {
    onChange(options[index].value);
    setOpen(false);
  }

  function highlight(index: number) {
    const next = Math.max(0, Math.min(index, options.length - 1));
    setActive(next);
    listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }

  function handleKeyDown(event: KeyboardEvent) {
    const { key } = event;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (key === "Escape" || key === "Tab") {
      setOpen(false);
      return;
    }

    if (["Enter", " ", "ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
      event.preventDefault();
      if (!open) show();
      else if (key === "ArrowDown") highlight(active + 1);
      else if (key === "ArrowUp") highlight(active - 1);
      else if (key === "Home") highlight(0);
      else if (key === "End") highlight(options.length - 1);
      else choose(active);
      return;
    }

    if (key.length === 1) {
      const recent = event.timeStamp - typed.current.at < TYPEAHEAD_MS;
      const text = (recent ? typed.current.text : "") + key.toLowerCase();
      typed.current = { text, at: event.timeStamp };
      const match = options.findIndex((option) =>
        option.label.toLowerCase().startsWith(text),
      );
      if (!open) show();
      if (match !== -1) highlight(match);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <div
        role="combobox"
        tabIndex={0}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={handleKeyDown}
        onBlur={() => setOpen(false)}
        className={`flex cursor-pointer items-center gap-1 rounded-xl py-1 pr-1.5 pl-3 whitespace-nowrap outline-none transition-colors select-none ${
          open ? "bg-accent text-white" : "hover:bg-row focus-visible:bg-row"
        }`}
      >
        {options[selected].label}
        <svg
          viewBox="0 0 24 24"
          className={`size-4 shrink-0 transition-transform lg:size-6 ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </div>

      {/* Heights cut a row in half, to show that the list scrolls. */}
      {open && (
        <ul
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          // Keeps focus on the trigger, which would otherwise blur and close.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute top-full left-1/2 z-10 mt-2 max-h-80 min-w-full -translate-x-1/2 overflow-y-auto overscroll-contain rounded-2xl bg-panel p-1.5 text-base whitespace-nowrap shadow-[0_12px_32px_rgb(0_0_0/0.5)] [scrollbar-color:var(--color-ink-muted)_transparent] [scrollbar-width:thin] sm:max-h-[348px] sm:p-2 sm:text-lg lg:text-xl"
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === selected}
              onClick={() => choose(index)}
              onMouseMove={() => setActive(index)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 sm:px-4 transition-colors select-none active:bg-accent active:text-white ${
                index === selected
                  ? "bg-accent text-white"
                  : index === active
                    ? "bg-row text-ink"
                    : ""
              }`}
            >
              {option.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
