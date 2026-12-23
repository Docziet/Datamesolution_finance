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
  searchable = false,
  searchPlaceholder = "Search…",
  actions = null,
  className = "",
  placeholder = "Choose…",
  "aria-label": ariaLabel,
  id,
}) {
  const listId = useId();
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const searchRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [query, setQuery] = useState("");

  const items = useMemo(() => extractOptions(options, children), [options, children]);
  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!searchable || !q) return items;
    return items.filter((opt) => String(opt.label ?? "").toLowerCase().includes(q));
  }, [items, searchable, query]);

  const stringVal = String(value ?? "");
  const selectedIdx = items.findIndex((o) => o.value === stringVal);
  const selected = selectedIdx >= 0 ? items[selectedIdx] : null;
  const hasActions = Array.isArray(actions) && actions.length > 0;

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
        setQuery("");
      }
    };
    const onEsc = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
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

  useEffect(() => {
    if (open && searchable) {
      const t = setTimeout(() => searchRef.current?.focus(), 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open, searchable]);

  function openMenu() {
    if (disabled) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      setDropUp(spaceBelow < 280 && rect.top > 280);
    }
    setQuery("");
    setHighlightIdx(selectedIdx >= 0 ? selectedIdx : 0);
    setOpen(true);
  }

  function closeMenu() {
    setOpen(false);
    setQuery("");
  }

  function selectItem(opt) {
    if (!opt || opt.disabled) return;
    closeMenu();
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
        while (next < filteredItems.length && filteredItems[next].disabled) next++;
        return next < filteredItems.length ? next : i;
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => {
        let prev = i - 1;
        while (prev >= 0 && filteredItems[prev].disabled) prev--;
        return prev >= 0 ? prev : i;
      });
    } else if (e.key === "Home") {
      e.preventDefault();
      setHighlightIdx(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setHighlightIdx(Math.max(0, filteredItems.length - 1));
    } else if (e.key === "Enter" || (e.key === " " && e.target !== searchRef.current)) {
      e.preventDefault();
      if (highlightIdx >= 0 && filteredItems[highlightIdx]) {
        selectItem(filteredItems[highlightIdx]);
      }
    } else if (e.key === "Tab") {
      closeMenu();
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
        onClick={() => (open ? closeMenu() : openMenu())}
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
        <div className={`dm-select__popover ${dropUp ? "dm-select__popover--up" : ""}`}>
          {searchable && (
            <div className="dm-select__search">
              <Icon name="search" size={14} />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightIdx(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
              />
              {query && (
                <button
                  type="button"
                  className="dm-select__search-clear"
                  aria-label="Clear search"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setQuery("");
                    setHighlightIdx(0);
                    searchRef.current?.focus();
                  }}
                >
                  <Icon name="x" size={12} />
                </button>
              )}
            </div>
          )}

          <ul id={listId} role="listbox" className="dm-select__menu-list">
            {filteredItems.length === 0 ? (
              <li className="dm-select__empty">No matching options</li>
            ) : (
              filteredItems.map((opt, idx) => {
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
              })
            )}
          </ul>

          {hasActions && (
            <div className="dm-select__actions">
              {actions.map((act, idx) => (
                <button
                  key={`${act.label}-${idx}`}
                  type="button"
                  className={`dm-select__action ${act.accent ? "dm-select__action--accent" : ""}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    closeMenu();
                    act.onClick?.();
                  }}
                >
                  {act.icon && <Icon name={act.icon} size={14} />}
                  <span>{act.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
