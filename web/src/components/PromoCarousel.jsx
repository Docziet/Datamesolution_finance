import { useEffect, useState } from "react";
import { usePopup } from "../context/PopupContext.jsx";
import { POPUP_LEVELS } from "../../../shared/notifications.js";
import Icon from "./Icon.jsx";

const PROMO_CARDS = [
  {
    id: "data-bundles",
    eyebrow: "Datamesolution Technologies",
    title: "Save on affordable data bundles",
    body: "Fast MTN, Airtel, Glo and 9mobile data plans at reseller rates — track every recharge cleanly inside your wallet.",
    cta: "Buy data on datamesolution.ng",
    accent: "indigo",
  },
  {
    id: "airtime-bills",
    eyebrow: "Bills & Airtime",
    title: "Instant airtime & utility bill payments",
    body: "Settle electricity, cable TV and airtime top-ups in seconds with reliable receipts on Datamesolution.",
    cta: "Pay bills on datamesolution.ng",
    accent: "navy",
  },
  {
    id: "digital-growth",
    eyebrow: "Grow Your Digital Business",
    title: "Scale your digital services & reseller income",
    body: "Launch or expand your VTU and digital payments business, then monitor daily sales, credit and profit right here.",
    cta: "Explore datamesolution.ng",
    accent: "gold",
  },
];

export default function PromoCarousel({ compact = false }) {
  const popup = usePopup();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return !compact && window.sessionStorage.getItem("dm_promo_dismissed") === "1";
    } catch {
      return false;
    }
  });

  const suppressedByPriority =
    !compact && popup ? !popup.canShowLevel(POPUP_LEVELS.PROMOTIONAL, "system") : false;

  useEffect(() => {
    if (paused || dismissed || suppressedByPriority) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const id = setInterval(() => {
      setIndex((i) => (i + 1) % PROMO_CARDS.length);
    }, 6500);
    return () => clearInterval(id);
  }, [paused, dismissed, suppressedByPriority]);

  if (dismissed || suppressedByPriority) return null;

  const card = PROMO_CARDS[index];

  function handleDismiss() {
    setDismissed(true);
    try {
      window.sessionStorage.setItem("dm_promo_dismissed", "1");
    } catch {
      // Ignore storage failures
    }
  }

  return (
    <section
      className={`promo-banner promo-banner--${card.accent} ${compact ? "promo-banner--compact" : ""}`}
      aria-label="Datamesolution Technologies services"
    >
      <div className="promo-banner__content">
        <p className="promo-banner__eyebrow">{card.eyebrow}</p>
        <h2 className="promo-banner__title">{card.title}</h2>
        <p className="promo-banner__body">{card.body}</p>
      </div>

      <div className="promo-banner__actions">
        <a
          href="https://datamesolution.ng"
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn--gold btn--small"
        >
          {card.cta} <Icon name="external" size={14} />
        </a>

        <div className="promo-banner__controls">
          <button
            type="button"
            className="promo-icon-btn"
            onClick={() => setIndex((i) => (i - 1 + PROMO_CARDS.length) % PROMO_CARDS.length)}
            aria-label="Previous promotion"
          >
            <Icon name="chevronLeft" size={15} />
          </button>

          <div className="promo-dots" role="tablist" aria-label="Promotional cards">
            {PROMO_CARDS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === index}
                aria-label={item.title}
                className={`promo-dot ${idx === index ? "promo-dot--active" : ""}`}
                onClick={() => setIndex(idx)}
              />
            ))}
          </div>

          <button
            type="button"
            className="promo-icon-btn"
            onClick={() => setIndex((i) => (i + 1) % PROMO_CARDS.length)}
            aria-label="Next promotion"
          >
            <Icon name="chevronRight" size={15} />
          </button>

          <button
            type="button"
            className="promo-icon-btn"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Resume promotion rotation" : "Pause promotion rotation"}
          >
            <Icon name={paused ? "play" : "pause"} size={14} />
          </button>

          {!compact && (
            <button
              type="button"
              className="promo-icon-btn"
              onClick={handleDismiss}
              aria-label="Dismiss Datamesolution promotions"
            >
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
