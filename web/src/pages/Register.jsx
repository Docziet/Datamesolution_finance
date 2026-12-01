import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useOnline } from "../lib/useOnline.js";
import AuthShell from "../components/AuthShell.jsx";
import Select from "../components/Select.jsx";

export default function Register() {
  const { register, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const online = useOnline();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accountType, setAccountType] = useState("personal");
  const [currency, setCurrency] = useState("NGN");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await register(name, email, password, { accountType, currency });
      navigate("/");
    } catch (err) {
      setError(err.message === "Failed to fetch" ? "Can't reach the server. Check your connection." : err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError("");
    setLoading(true);
    try {
      await loginWithGoogle();
      navigate("/");
    } catch (err) {
      setError(err.message || "Google sign-up failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell>
      <div className="auth-card">
        <h1>Create your account</h1>
        <p className="auth-card__sub">
          Track personal finances, run business workspaces, and unlock Gemini AI insights.
        </p>
        {!online && (
          <p className="form-error">
            Creating an account needs a connection. After that, the app works offline.
          </p>
        )}

        <button
          type="button"
          className="btn btn--ghost btn--block btn--lg auth-google-btn"
          disabled={loading || !online}
          onClick={handleGoogle}
        >
          <span className="google-g" aria-hidden="true">G</span>
          Continue with Google
        </button>

        <div className="auth-divider"><span>or create with email</span></div>

        <form onSubmit={handleSubmit}>
          <label>
            Full name
            <input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label>
            Email
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <div className="tx-form__row">
            <label>
              Account focus
              <Select value={accountType} onChange={(e) => setAccountType(e.target.value)} aria-label="Account focus">
                <option value="personal">Personal</option>
                <option value="business">Business / SME</option>
                <option value="enterprise">Organisation</option>
              </Select>
            </label>
            <label>
              Currency
              <Select value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label="Currency">
                <option value="NGN">NGN (₦)</option>
                <option value="USD">USD ($)</option>
                <option value="GBP">GBP (£)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GHS">GHS (₵)</option>
                <option value="KES">KES (KSh)</option>
              </Select>
            </label>
          </div>
          <label>
            Password
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn--primary btn--block btn--lg" disabled={loading || !online}>
            {loading ? "Creating account…" : "Create account"}
          </button>
        </form>

        <p className="auth-card__footer">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </div>
    </AuthShell>
  );
}
