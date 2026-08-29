import { supabase } from './supabase.js';
import { renderLogin } from './pages/login.js';
import { renderSignup } from './pages/signup.js';
import { renderDashboard } from './pages/dashboard.js';

async function init() {
  // Handle OAuth redirect — Supabase parses the hash on return from Google
  const { data: { session } } = await supabase.auth.getSession();

  if (session) {
    // Clean the URL (remove #access_token etc.)
    if (window.location.hash) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    navigate('dashboard');
  } else {
    navigate('login');
  }
}

function navigate(page) {
  switch (page) {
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
  navigate(session ? 'dashboard' : 'login');
});

// Listen for navigation events from page components
window.addEventListener('navigate', (e) => navigate(e.detail));

// Listen for auth-change events (login/logout button clicks)
window.addEventListener('auth-change', async () => {
  const { data: { session } } = await supabase.auth.getSession();
  navigate(session ? 'dashboard' : 'login');
});

init();
