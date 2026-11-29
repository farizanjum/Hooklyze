import React, { useId, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import * as Select from "@radix-ui/react-select";
import {
  Check,
  BriefcaseBusiness,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  SlidersHorizontal,
  Shapes,
} from "lucide-react";

const allValues = "__all__";

function FilterOption({ value, label, count, disabled }) {
  return (
    <Select.Item
      value={value}
      textValue={label}
      disabled={disabled}
      className="hx-pattern-option"
    >
      <Select.ItemText>{label}</Select.ItemText>
      <small aria-hidden="true">{count.toLocaleString()}</small>
      <Select.ItemIndicator>
        <Check size={15} strokeWidth={2.6} />
      </Select.ItemIndicator>
    </Select.Item>
  );
}

export function FilterPicker({ kind, value, options, total, onChange }) {
  const [Icon, name, all] = {
    industry: [BriefcaseBusiness, "industry", "All industries"],
    technique: [Shapes, "writing technique", "All techniques"],
    pattern: [SlidersHorizontal, "hook pattern", "All patterns"]
  }[kind];
  const trigger = useRef(null);
  const [boundary, setBoundary] = useState(null);
  function placeMenu(open) {
    if (!open || !trigger.current) return;
    setBoundary(trigger.current.closest(".hx-gallery"));
    if (window.innerHeight - trigger.current.getBoundingClientRect().bottom < Math.min(205, window.innerHeight * .4)) {
      trigger.current.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }
  return (
    <Select.Root
      value={value || allValues}
      onOpenChange={placeMenu}
      onValueChange={(next) => onChange(next === allValues ? "" : next)}
    >
      <Select.Trigger
        ref={trigger}
        className="hx-pattern-trigger"
        aria-label={"Filter by " + name}
      >
        <Icon size={15} aria-hidden="true" />
        <Select.Value />
        <Select.Icon className="hx-trigger-chevron">
          <ChevronDown size={14} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="hx-picker-surface hx-pattern-menu"
          position="popper"
          side="bottom"
          collisionBoundary={boundary}
          align="end"
          sideOffset={6}
          collisionPadding={12}
          hideWhenDetached
        >
          <Select.ScrollUpButton className="hx-picker-scroll hx-picker-scroll-up">
            <ChevronUp size={15} />
          </Select.ScrollUpButton>
          <Select.Viewport className="hx-pattern-viewport">
            <FilterOption
              value={allValues}
              label={all}
              count={total}
            />
            <Select.Separator className="hx-option-rule" />
            {options.map(([label, count]) => (
              <FilterOption
                key={label}
                value={label}
                label={label}
                count={count}
                disabled={count === 0 && label !== value}
              />
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="hx-picker-scroll hx-picker-scroll-down">
            <ChevronDown size={15} />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

function JumpToPage({ page, total, go }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const input = useRef(null);
  const id = useId();

  function changeOpen(next) {
    if (next) {
      setDraft(String(page));
      setError("");
    }
    setOpen(next);
  }

  function jump(event) {
    event.preventDefault();
    const numeric = Number(draft.trim());
    if (!/^\d+$/.test(draft.trim()) || numeric < 1 || numeric > total) {
      setError("Choose a page from 1 to " + total + ".");
      input.current?.select();
      return;
    }
    setOpen(false);
    go(numeric);
  }

  return (
    <Popover.Root open={open} onOpenChange={changeOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="hx-jump-trigger"
          aria-label={"Go to page. Page " + page + " of " + total}
          title="Jump to page"
        >
          <b>{page}</b><span aria-hidden="true">/</span>
          {total}
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="hx-picker-surface hx-jump-panel"
          sideOffset={6}
          align="center"
          aria-label="Jump to a gallery page"
          collisionPadding={12}
          hideWhenDetached
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus({ preventScroll: true });
            input.current?.select();
          }}
        >
          <form onSubmit={jump} noValidate>
            <div className="hx-jump-heading">
              <label htmlFor={id}>Jump to page</label>
              <span>1–{total}</span>
            </div>
            <div className="hx-jump-row">
              <input
                id={id}
                autoComplete="off"
                inputMode="numeric"
                maxLength={8}
                ref={input}
                value={draft}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? id + "-error" : undefined}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError("");
                }}
              />
              <button type="submit">
                Go <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
            {error && (
              <p role="alert" id={id + "-error"}>
                {error}
              </p>
            )}
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Paging({ page, total, go }) {
  if (total < 2) return null;
  return (
    <div className="hx-pagination" role="group" aria-label="Gallery pages">
      <button
        type="button"
        aria-label="Previous page"
        disabled={page === 1}
        onClick={() => go(page - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <JumpToPage page={page} total={total} go={go} />
      <button
        type="button"
        aria-label="Next page"
        disabled={page === total}
        onClick={() => go(page + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
