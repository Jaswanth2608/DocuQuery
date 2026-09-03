import { supabase } from '../supabase.js';

export function renderLogin() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="auth-page">
      <div class="auth-bg">
        <div class="auth-glow auth-glow-1"></div>
        <div class="auth-glow auth-glow-2"></div>
        <div class="auth-grid-overlay"></div>
      </div>
      <div class="auth-card">
        <a href="/" class="auth-logo" id="auth-home-link"><img src="/assets/logo-full.svg" alt="DocuQuery" class="auth-logo-img" /></a>
        <h1 class="auth-heading">Welcome back</h1>
        <p class="auth-subtext">Sign in to your document workspace</p>

        <button class="btn-google" id="google-login-btn" aria-label="Continue with Google">
          <svg width="18" height="18" viewBox="0 0 24 24">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
          Continue with Google
        </button>

        <div class="auth-divider"><span>or</span></div>

        <form id="login-form" class="auth-form">
          <div class="form-group">
            <label for="email">Email address</label>
            <input type="email" id="email" placeholder="you@example.com" required autocomplete="email" />
          </div>
          <div class="form-group">
            <label for="password">Password</label>
            <div class="auth-input-wrap">
              <input type="password" id="password" placeholder="••••••••" required autocomplete="current-password" />
              <button type="button" class="auth-pw-toggle" id="pw-toggle" aria-label="Show password">👁</button>
            </div>
          </div>
          <div id="login-error" class="form-error" hidden></div>
          <button type="submit" class="btn btn-primary auth-btn" id="login-btn">Sign In</button>
        </form>

        <p class="auth-footer">
          Don't have an account? <a href="#" id="goto-signup">Create one</a>
        </p>
      </div>
    </div>
  `;

  // Password visibility toggle
  const pwInput = document.getElementById('password');
  const pwToggle = document.getElementById('pw-toggle');
  pwToggle?.addEventListener('click', () => {
    const isPassword = pwInput.type === 'password';
    pwInput.type = isPassword ? 'text' : 'password';
    pwToggle.textContent = isPassword ? '🔒' : '👁';
  });

  // Google login
  document.getElementById('google-login-btn').addEventListener('click', async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) {
      document.getElementById('login-error').textContent = error.message;
      document.getElementById('login-error').hidden = false;
    }
  });

  // Email/password login
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const errorEl = document.getElementById('login-error');
    const btn = document.getElementById('login-btn');

    errorEl.hidden = true;
    btn.disabled = true;
    btn.innerHTML = '<span class="btn-spinner"></span> Signing in...';

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      errorEl.textContent = error.message;
      errorEl.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Sign In';
      return;
    }
    window.dispatchEvent(new Event('auth-change'));
  });

  // Navigation
  document.getElementById('goto-signup')?.addEventListener('click', e => {
    e.preventDefault();
    window.dispatchEvent(new CustomEvent('navigate', { detail: 'signup' }));
  });
  document.getElementById('auth-home-link')?.addEventListener('click', e => {
    e.preventDefault();
    window.dispatchEvent(new CustomEvent('navigate', { detail: 'landing' }));
  });
}
