import { Children, isValidElement, useEffect, useId, useMemo, useRef, useState } from "react";
import Icon from "./Icon.jsx";

function extractOptions(optionsProp, children) {
  if (Array.isArray(optionsProp)) {
    return optionsProp.map((opt) => ({
      value: String(opt.value ?? ""),
      label: opt.label ?? String(opt.value ?? ""),
      color: opt.color || null,
      disabled: Boolean(opt.disabled),
    }));
  }
  const out = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === "option") {
      const val = child.props.value ?? (typeof child.props.children === "string" ? child.props.children : "");
      out.push({
        value: String(val),
        label: child.props.children ?? String(val),
        color: child.props["data-color"] || null,
        disabled: Boolean(child.props.disabled),
      });
    }
  });
  return out;
}

export default function Select({
  value = "",
  onChange,
  options,
  children,
  disabled = false,
  required = false,
  className = "",
  placeholder = "Choose…",
  "aria-label": ariaLabel,
  id,
}) {
  const listId = useId();
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const items = useMemo(() => extractOptions(options, children), [options, children]);
  const stringVal = String(value ?? "");
  const selectedIdx = items.findIndex((o) => o.value === stringVal);
  const selected = selectedIdx >= 0 ? items[selectedIdx] : null;

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onEsc = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("touchstart", onOutside);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("touchstart", onOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  function openMenu() {
    if (disabled) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      setDropUp(spaceBelow < 250 && rect.top > 250);
    }
    setHighlightIdx(selectedIdx >= 0 ? selectedIdx : 0);
    setOpen(true);
  }

  function selectItem(opt) {
    if (!opt || opt.disabled) return;
    setOpen(false);
    if (onChange) {
      onChange({ target: { value: opt.value } });
    }
    triggerRef.current?.focus();
  }

  function handleKeyDown(e) {
    if (disabled) return;
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => {
        let next = i + 1;
        while (next < items.length && items[next].disabled) next++;
        return next < items.length ? next : i;
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => {
        let prev = i - 1;
        while (prev >= 0 && items[prev].disabled) prev--;
        return prev >= 0 ? prev : i;
      });
    } else if (e.key === "Home") {
      e.preventDefault();
      setHighlightIdx(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setHighlightIdx(items.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (highlightIdx >= 0 && items[highlightIdx]) {
        selectItem(items[highlightIdx]);
      }
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div
      ref={rootRef}
      className={`dm-select ${open ? "dm-select--open" : ""} ${disabled ? "dm-select--disabled" : ""} ${className}`.trim()}
    >
      {required && (
        <input
          className="dm-select__validator"
          tabIndex={-1}
          aria-hidden="true"
          value={stringVal}
          onChange={() => {}}
          required
        />
      )}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="dm-select__trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className={`dm-select__value ${!selected ? "dm-select__placeholder" : ""}`}>
          {selected?.color && <i className="dot" style={{ background: selected.color }} />}
          <span>{selected ? selected.label : placeholder}</span>
        </span>
        <span className="dm-select__chevron" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className={`dm-select__menu ${dropUp ? "dm-select__menu--up" : ""}`}
        >
          {items.map((opt, idx) => {
            const isSelected = opt.value === stringVal;
            const isFocused = idx === highlightIdx;
            return (
              <li
                key={`${opt.value}-${idx}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={opt.disabled || undefined}
                className={`dm-select__option ${isSelected ? "dm-select__option--selected" : ""} ${isFocused ? "dm-select__option--active" : ""} ${opt.disabled ? "dm-select__option--disabled" : ""}`}
                onMouseEnter={() => setHighlightIdx(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectItem(opt);
                }}
              >
                <span className="dm-select__option-main">
                  {opt.color && <i className="dot" style={{ background: opt.color }} />}
                  <span>{opt.label}</span>
                </span>
                {isSelected && <Icon name="check" size={14} stroke={2.4} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
