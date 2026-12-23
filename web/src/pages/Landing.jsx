import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useInstall } from "../context/InstallContext.jsx";
import { useTheme } from "../context/ThemeContext.jsx";
import Brand from "../components/Brand.jsx";
import Icon from "../components/Icon.jsx";
import PromoCarousel from "../components/PromoCarousel.jsx";

const FALLBACK_PLANS = [
  {
    code: "free",
    name: "Free",
    monthlyNgn: 0,
    annualNgn: 0,
    audience: "For individuals getting started",
    highlights: [
      "Personal finance tracking & budgets",
      "Savings goals & offline PWA sync",
      "On-device AI categorisation & insights",
      "25 online Gemini AI coach queries / month",
    ],
  },
  {
    code: "personal_pro",
    name: "Personal Pro",
    monthlyNgn: 2500,
    annualNgn: 25000,
    audience: "For individuals wanting deeper AI intelligence",
    highlights: [
      "Everything in Free",
      "250 online Gemini AI coach queries / month",
      "WhatsApp personal expense & report assistant",
      "Custom categories & full period exports",
    ],
  },
  {
    code: "business_pro",
    name: "Business Pro",
    monthlyNgn: 7500,
    annualNgn: 75000,
    recommended: true,
    audience: "For entrepreneurs & SMEs",
    highlights: [
      "Up to 3 independent business workspaces",
      "Sales, mixed payment channels & COGS profit",
      "Customer profiles, credit sales, loans & reminders",
      "WhatsApp business assistant & audit trails",
    ],
  },
  {
    code: "business_growth",
    name: "Business Growth",
    monthlyNgn: 18000,
    annualNgn: 180000,
    audience: "For multi-business & multi-branch teams",
    highlights: [
      "Up to 10 business workspaces & branches",
      "Consolidated multi-business reporting",
      "Team roles, approvals & expanded AI quota",
      "Automated WhatsApp overdue alerts",
    ],
  },
  {
    code: "enterprise",
    name: "Enterprise",
    monthlyNgn: 0,
    annualNgn: 0,
    customPricing: true,
    audience: "For organisations & holdings",
    highlights: [
      "Organisation-level isolation & consolidated P&L",
      "Custom approval thresholds & audit retention",
      "Dedicated Paystack / invoice settlement",
      "Custom AI & WhatsApp quotas",
    ],
  },
];

const FAQS = [
  {
    q: "Can I use Datamesolution Finance for both personal money and my businesses?",
    a: "Yes. Your personal ledger stays completely separate from each business workspace. You can also view a Consolidated Overview across personal and business accounts without mixing operational totals.",
  },
  {
    q: "How do credit sales and customer loan repayments affect profit?",
    a: "Sales revenue is recorded when the sale happens, while credit repayments and loan repayments are tracked strictly against outstanding balances so repayments are never double-counted as new revenue.",
  },
  {
    q: "Does the app work offline and on mobile?",
    a: "Yes. All transactions, sales, expenses, and on-device insights work offline using local IndexedDB storage and automatically sync to PostgreSQL when connectivity returns. Tap Install App to add it to your phone or desktop.",
  },
  {
    q: "How does WhatsApp integration work?",
    a: "In Settings, you generate a verification code and link your WhatsApp number to Datamesolution Finance. You can also generate polite WhatsApp and email payment reminders for customers with upcoming or overdue balances.",
  },
];

const ngn = (v) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(v);

export default function Landing() {
  const { user } = useAuth();
  const { installed, triggerInstall } = useInstall();
  const { theme, toggleTheme } = useTheme();
  const [plans, setPlans] = useState(FALLBACK_PLANS);
  const [annual, setAnnual] = useState(false);

  useEffect(() => {
    api
      .billingPlans()
      .then((res) => {
        if (Array.isArray(res?.plans) && res.plans.length) setPlans(res.plans);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="landing-nav__inner">
          <Link to="/" className="nav__home" aria-label="Datamesolution Finance">
            <Brand size={36} onDark={false} />
          </Link>

          <nav className="landing-nav__links" aria-label="Product sections">
            <a href="#personal-business">Features</a>
            <a href="#ai-whatsapp">AI &amp; WhatsApp</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>

          <div className="landing-nav__actions">
            {!installed && (
              <button type="button" className="btn btn--ghost btn--small landing-install-btn" onClick={triggerInstall}>
                <Icon name="download" size={14} /> Install App
              </button>
            )}
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} size={15} />
            </button>
            {user ? (
              <Link to="/" className="btn btn--primary btn--small">Open Dashboard</Link>
            ) : (
              <>
                <Link to="/login" className="btn btn--ghost btn--small landing-login-btn">Log in</Link>
                <Link to="/register" className="btn btn--primary btn--small">Get Started</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-hero__copy">
            <p className="eyebrow">Datamesolution Technologies</p>
            <h1>Your money. Your business. Your financial intelligence.</h1>
            <p className="landing-hero__lead">
              Manage personal income, budgets, and savings goals alongside multi-business sales,
              customer credit, expenses, and AI-powered forecasting — online or offline.
            </p>
            <div className="landing-hero__cta">
              <Link to={user ? "/" : "/register"} className="btn btn--gold btn--lg">
                {user ? "Go to Dashboard" : "Create Free Account"}
              </Link>
              {!installed && (
                <button type="button" className="btn btn--ghost-dark btn--lg" onClick={triggerInstall}>
                  <Icon name="download" size={18} /> Download / Install App
                </button>
              )}
            </div>
            {!user && (
              <p className="landing-hero__signin-row">
                Already have an account?{" "}
                <Link to="/login">Sign in with Google or Email →</Link>
              </p>
            )}
            <p className="landing-hero__meta">
              Works on Android, iPhone, Tablet &amp; Desktop · Backed by PostgreSQL &amp; Firebase Auth
            </p>
          </div>

          <div className="landing-hero__preview" aria-label="Platform snapshot">
            <div className="preview-panel">
              <div className="preview-panel__head">
                <div>
                  <span className="eyebrow">Consolidated Snapshot</span>
                  <strong>Personal + 2 Active Businesses</strong>
                </div>
                <span className="preview-status-text">Synced · Live</span>
              </div>
              <div className="preview-metrics">
                <div className="preview-metric">
                  <span>Monthly Sales Revenue</span>
                  <b>₦4,850,000</b>
                </div>
                <div className="preview-metric">
                  <span>Cash Collected</span>
                  <b>₦4,120,000</b>
                </div>
                <div className="preview-metric">
                  <span>Customer Credit Due</span>
                  <b>₦730,000</b>
                </div>
                <div className="preview-metric">
                  <span>Personal Savings Rate</span>
                  <b>28% kept</b>
                </div>
              </div>
              <div className="preview-coach">
                <Icon name="coach" size={16} />
                <p>
                  “Three customer credit invoices totaling ₦215,000 are due within 3 days. Sending
                  polite WhatsApp reminders today keeps cashflow steady.”
                </p>
              </div>
            </div>
          </div>
        </section>

        <div className="landing-promo-wrap">
          <PromoCarousel compact />
        </div>

        <section id="personal-business" className="landing-section">
          <div className="landing-section__head">
            <p className="eyebrow">Built for clarity</p>
            <h2>Everything personal and business finances demand — cleanly separated</h2>
          </div>

          <div className="landing-grid-3">
            <article className="feature-card">
              <div className="feature-card__icon"><Icon name="wallet" size={20} /></div>
              <h3>Manage personal finances</h3>
              <p>
                Log expenses in plain language (“spent 3500 on lunch yesterday”), manage budgets
                by category, track savings goal ETAs, and review weekly &amp; monthly reports offline.
              </p>
            </article>

            <article className="feature-card">
              <div className="feature-card__icon"><Icon name="business" size={20} /></div>
              <h3>Track business performance</h3>
              <p>
                Operate isolated workspaces per business with sales, split payment channels (Cash,
                POS, Transfer), COGS gross profit, recurring expenses, and consolidated P&amp;L.
              </p>
            </article>

            <article className="feature-card">
              <div className="feature-card__icon"><Icon name="credit" size={20} /></div>
              <h3>Control credit sales &amp; loans</h3>
              <p>
                Record part-paid credit sales and cash loans, collect partial repayments, reverse
                mistakes safely with audit trails, and review aging buckets before balances go overdue.
              </p>
            </article>
          </div>
        </section>

        <section id="ai-whatsapp" className="landing-section landing-section--tinted">
          <div className="landing-grid-2">
            <div>
              <p className="eyebrow">Intelligent workflow</p>
              <h2>Gemini AI insights + official WhatsApp Business connectivity</h2>
              <p className="landing-copy">
                Whether you are online with Gemini AI (with automatic fallback and offline on-device
                assistance) or messaging from the shop floor, your questions are answered strictly
                from verified ledger summaries.
              </p>
              <ul className="landing-checklist">
                <li><Icon name="check" size={16} /> Natural-language quick entry &amp; smart category learning</li>
                <li><Icon name="check" size={16} /> Workspace-aware AI Coach across personal or business metrics</li>
                <li><Icon name="check" size={16} /> One-tap customer payment reminders for WhatsApp &amp; email</li>
                <li><Icon name="check" size={16} /> Full light &amp; dark mode with mobile-first PWA install</li>
              </ul>
            </div>

            <div className="wa-card">
              <div className="wa-card__head">
                <Icon name="whatsapp" size={18} />
                <strong>Datamesolution WhatsApp &amp; Reminder Flow</strong>
              </div>
              <div className="wa-bubble wa-bubble--in">
                How did Shop A perform this week and who is overdue?
              </div>
              <div className="wa-bubble wa-bubble--out">
                Shop A recorded ₦680,000 in sales (₦540,000 collected across POS &amp; Transfer).
                2 credit customers owe ₦140,000 total; 1 invoice (₦65,000) is 4 days overdue.
              </div>
              <div className="wa-card__foot">
                <Icon name="shield" size={14} />
                <span>Customer reminders always require owner review before sending.</span>
              </div>
            </div>
          </div>
        </section>

        <section id="pricing" className="landing-section">
          <div className="landing-section__head landing-section__head--row">
            <div>
              <p className="eyebrow">Paystack Plans</p>
              <h2>Start free, scale when your businesses grow</h2>
            </div>
            <div className="segmented" role="group" aria-label="Billing interval">
              <button
                type="button"
                className={`segmented__btn ${!annual ? "segmented__btn--active" : ""}`}
                onClick={() => setAnnual(false)}
              >
                Monthly
              </button>
              <button
                type="button"
                className={`segmented__btn ${annual ? "segmented__btn--active" : ""}`}
                onClick={() => setAnnual(true)}
              >
                Annual (Save 2 months)
              </button>
            </div>
          </div>

          <div className="pricing-grid">
            {plans
              .filter((p) => !p.customPricing)
              .map((p) => {
                const price =
                  p.monthlyNgn === 0 ? "₦0" : ngn(annual ? p.annualNgn : p.monthlyNgn);
                return (
                  <article
                    key={p.code}
                    className={`plan-card ${p.recommended ? "plan-card--featured" : ""}`}
                  >
                    <div className="plan-card__head">
                      <h3>{p.name}</h3>
                      {p.recommended && <span className="plan-card__popular">Most popular</span>}
                    </div>
                    <p className="plan-card__audience">{p.audience}</p>
                    <p className="plan-card__price">
                      <b>{price}</b>
                      {p.monthlyNgn > 0 && <span>/{annual ? "year" : "month"}</span>}
                    </p>
                    <ul>
                      {p.highlights.map((h) => (
                        <li key={h}><Icon name="check" size={14} /> <span>{h}</span></li>
                      ))}
                    </ul>
                    <Link
                      to={user ? "/settings" : "/register"}
                      className={`btn btn--block ${p.recommended ? "btn--primary" : "btn--ghost"}`}
                    >
                      {user ? "Manage Plan" : "Get Started"}
                    </Link>
                  </article>
                );
              })}
          </div>

          {plans
            .filter((p) => p.customPricing)
            .map((p) => (
              <article key={p.code} className="plan-card plan-card--enterprise">
                <div className="plan-card--enterprise__lead">
                  <div className="plan-card__head">
                    <h3>{p.name}</h3>
                    <span className="plan-card--enterprise__tag">Custom pricing</span>
                  </div>
                  <p className="plan-card__audience">{p.audience}</p>
                </div>
                <ul className="plan-card--enterprise__list">
                  {p.highlights.map((h) => (
                    <li key={h}><Icon name="check" size={14} /> <span>{h}</span></li>
                  ))}
                </ul>
                <div className="plan-card--enterprise__cta">
                  <Link to={user ? "/settings" : "/register"} className="btn btn--ghost">
                    Contact &amp; Configure
                  </Link>
                </div>
              </article>
            ))}
        </section>

        <section id="faq" className="landing-section landing-section--tinted">
          <div className="landing-section__head">
            <p className="eyebrow">Questions</p>
            <h2>Frequently asked questions</h2>
          </div>
          <div className="faq-grid">
            {FAQS.map((item) => (
              <article key={item.q} className="faq-card">
                <h3>{item.q}</h3>
                <p>{item.a}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer__inner">
          <div className="landing-footer__brand">
            <strong>Datamesolution Finance</strong>
            <p>Personal &amp; business financial intelligence by Datamesolution Technologies.</p>
          </div>
          <div className="landing-footer__links">
            <a href="#personal-business">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <a href="https://datamesolution.ng" target="_blank" rel="noopener noreferrer">
              datamesolution.ng
            </a>
            {!installed && (
              <button type="button" className="btn btn--ghost-dark btn--small" onClick={triggerInstall}>
                <Icon name="download" size={14} /> Install App
              </button>
            )}
            <Link to="/login">Log in</Link>
            <Link to="/register" className="btn btn--gold btn--small">Get Started</Link>
          </div>
        </div>
        <div className="landing-footer__bottom">
          <span>© {new Date().getFullYear()} Datamesolution Technologies. All rights reserved.</span>
          <span>Offline-first PWA · Cloud SQL &amp; Gemini AI</span>
        </div>
      </footer>
    </div>
  );
}
