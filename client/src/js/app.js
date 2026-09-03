import { supabase } from './supabase.js';
import { renderLanding } from './pages/landing.js';
import { renderLogin } from './pages/login.js';
import { renderSignup } from './pages/signup.js';
import { renderDashboard } from './pages/dashboard.js';

async function init() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    if (window.location.hash) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    navigate('dashboard');
  } else {
    navigate('landing');
  }
}

function navigate(page) {
  const titles = { landing: 'DocuQuery', login: 'DocuQuery \u2014 Login', signup: 'DocuQuery \u2014 Sign Up', dashboard: 'DocuQuery' };
  document.title = titles[page] || 'DocuQuery';
  switch (page) {
    case 'landing': renderLanding(); break;
    case 'login': renderLogin(); break;
    case 'signup': renderSignup(); break;
    case 'dashboard': renderDashboard(); break;
  }
}

// Listen for auth changes (login, logout, signup, OAuth redirect)
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
    // Clean URL after OAuth redirect
    if (window.location.hash) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }
  // Only navigate on actual sign-in/sign-out — NOT on token refresh.
  // TOKEN_REFRESHED re-renders the entire page and destroys active event listeners.
  if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'PASSWORD_RECOVERY') {
    navigate(session ? 'dashboard' : 'login');
  }
});

// Listen for navigation events from page components
window.addEventListener('navigate', (e) => navigate(e.detail));

// Listen for auth-change events (login/logout button clicks)
window.addEventListener('auth-change', async () => {
  const { data: { session } } = await supabase.auth.getSession();
  navigate(session ? 'dashboard' : 'login');
});

init();
