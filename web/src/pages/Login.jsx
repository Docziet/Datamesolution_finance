import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useOnline } from "../lib/useOnline.js";
import AuthShell from "../components/AuthShell.jsx";

export default function Login() {
  const { login, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const online = useOnline();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email, password);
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
      setError(err.message || "Google sign-in failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell>
      <div className="auth-card">
        <h1>Welcome back</h1>
        <p className="auth-card__sub">Log in to Datamesolution Finance.</p>
        {!online && (
          <p className="form-error">
            You're offline. Signing in needs a connection (once) — after that the app works offline.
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

        <div className="auth-divider"><span>or sign in with email</span></div>

        <form onSubmit={handleSubmit}>
          <label>
            Email
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Password
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn--primary btn--block btn--lg" disabled={loading || !online}>
            {loading ? "Logging in…" : "Log in"}
          </button>
        </form>

        <p className="auth-card__footer">
          New here? <Link to="/register">Create an account</Link>
        </p>
      </div>
    </AuthShell>
  );
}
