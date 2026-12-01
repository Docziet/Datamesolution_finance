import { Link } from "react-router-dom";
import Brand, { BrandMark } from "./Brand.jsx";
import Icon from "./Icon.jsx";

const POINTS = [
  ["wallet", "Track personal cashflow, budgets and savings goals in one place"],
  ["business", "Run multiple businesses with sales, credit tracking and profit analytics"],
  ["coach", "Gemini AI insights, WhatsApp assistant and offline-first PWA sync"],
];

/** Branded two-panel layout shared by Login and Register. */
export default function AuthShell({ children }) {
  return (
    <div className="auth-screen">
      <aside className="auth-aside">
        <div className="auth-aside__top">
          <Link to="/" className="nav__home" aria-label="Datamesolution Finance home">
            <Brand size={44} />
          </Link>
          <Link to="/" className="btn btn--ghost-dark btn--small">
            ← Overview
          </Link>
        </div>
        <div className="auth-aside__body">
          <h2>Your money. Your business.<br />Your financial intelligence.</h2>
          <ul>
            {POINTS.map(([icon, text]) => (
              <li key={text}>
                <span><Icon name={icon} size={18} /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="auth-aside__foot">A product of Datamesolution Technologies · Cloud SQL &amp; Firebase secured</p>
      </aside>
      <main className="auth-main">
        <div className="auth-mobile-brand">
          <Link to="/" className="auth-mobile-brand__link">
            <BrandMark size={52} />
            <strong>Datamesolution Finance</strong>
          </Link>
        </div>
        {children}
        <p className="auth-legal">A product of Datamesolution Technologies</p>
      </main>
    </div>
  );
}
