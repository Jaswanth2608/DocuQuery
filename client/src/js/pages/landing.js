export function renderLanding() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <!-- ═══════════ ATMOSPHERIC BACKGROUND ═══════════ -->
    <div class="lp-bg-layer" aria-hidden="true">
      <div class="lp-bg-dot-grid"></div>
      <div class="lp-bg-ambient-1"></div>
      <div class="lp-bg-ambient-2"></div>
      <div class="lp-bg-ambient-3"></div>
      <div class="lp-bg-ambient-4"></div>
      <svg class="lp-data-network" viewBox="0 0 1200 800" xmlns="http://www.w3.org/2000/svg">
        <line x1="100" y1="200" x2="300" y2="350" stroke="rgba(25,184,166,0.06)" stroke-width="1"/>
        <line x1="300" y1="350" x2="600" y2="300" stroke="rgba(25,184,166,0.05)" stroke-width="1"/>
        <line x1="600" y1="300" x2="900" y2="400" stroke="rgba(25,184,166,0.06)" stroke-width="1"/>
        <line x1="900" y1="400" x2="1100" y2="250" stroke="rgba(25,184,166,0.05)" stroke-width="1"/>
        <line x1="200" y1="500" x2="500" y2="450" stroke="rgba(52,211,153,0.04)" stroke-width="1"/>
        <line x1="500" y1="450" x2="800" y2="550" stroke="rgba(52,211,153,0.04)" stroke-width="1"/>
        <line x1="800" y1="550" x2="1050" y2="500" stroke="rgba(94,234,212,0.04)" stroke-width="1"/>
        <line x1="350" y1="150" x2="600" y2="300" stroke="rgba(25,184,166,0.04)" stroke-width="1"/>
        <line x1="600" y1="300" x2="400" y2="600" stroke="rgba(25,184,166,0.03)" stroke-width="1"/>
        <circle cx="300" cy="350" r="3" fill="rgba(25,184,166,0.12)"/>
        <circle cx="600" cy="300" r="4" fill="rgba(25,184,166,0.15)"/>
        <circle cx="900" cy="400" r="3" fill="rgba(52,211,153,0.12)"/>
        <circle cx="500" cy="450" r="2.5" fill="rgba(94,234,212,0.1)"/>
        <circle cx="800" cy="550" r="3" fill="rgba(25,184,166,0.1)"/>
        <circle cx="200" cy="500" r="2" fill="rgba(52,211,153,0.08)"/>
        <circle cx="1050" cy="500" r="2.5" fill="rgba(94,234,212,0.08)"/>
        <circle cx="350" cy="150" r="2" fill="rgba(25,184,166,0.08)"/>
        <circle cx="1100" cy="250" r="2" fill="rgba(25,184,166,0.08)"/>
      </svg>
      <div class="lp-particle" style="left:12%;top:20%"></div>
      <div class="lp-particle" style="left:68%;top:15%"></div>
      <div class="lp-particle" style="left:30%;top:60%"></div>
      <div class="lp-particle" style="left:75%;top:50%"></div>
      <div class="lp-particle" style="left:10%;top:80%"></div>
      <div class="lp-particle" style="left:60%;top:75%"></div>
      <div class="lp-particle" style="left:88%;top:30%"></div>
      <div class="lp-particle" style="left:40%;top:90%"></div>
    </div>

    <!-- ═══════════ NAVBAR ═══════════ -->
    <nav class="lp-nav" id="lp-nav">
      <div class="lp-container lp-nav-inner">
        <a href="/" class="lp-brand"><img src="/assets/logo-full.svg" alt="DocuQuery" class="lp-brand-img" /></a>
        <div class="lp-nav-links" id="lp-nav-links">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="#use-cases">Use cases</a>
          <a href="#security">Security</a>
        </div>
        <div class="lp-nav-actions">
          <button class="btn btn-ghost" id="lp-signin">Sign in</button>
          <button class="btn btn-primary btn-sm" id="lp-getstarted">Get started</button>
        </div>
        <button class="lp-mobile-menu-btn" id="lp-mobile-menu" aria-label="Menu">☰</button>
      </div>
    </nav>

    <!-- ═══════════ HERO ═══════════ -->
    <section class="lp-hero">
      <div class="lp-hero-bg">
        <div class="lp-grid-pattern"></div>
        <div class="lp-glow lp-glow-1"></div>
        <div class="lp-glow lp-glow-2"></div>
      </div>
      <div class="lp-container lp-hero-content">
        <div class="lp-badge">✦ AI-powered document intelligence</div>
        <h1 class="lp-hero-title">Your documents know the answer.<br><span class="lp-gradient">DocuQuery finds it.</span></h1>
        <p class="lp-hero-desc">Upload PDFs and documents, ask questions, search across hundreds of files, extract information, compare, and review — all from one workspace.</p>
        <div class="lp-hero-actions">
          <button class="btn btn-primary btn-lg" id="lp-hero-cta">Start for free →</button>
          <a href="#how-it-works" class="btn btn-secondary btn-lg">See how it works</a>
        </div>

        <!-- Hero Visual -->
        <div class="lp-hero-visual" id="lp-hero-visual">
          <div class="lp-vis-docs">
            <div class="lp-vis-doc lp-float-1"><span class="lp-doc-icon">📄</span> invoice.pdf</div>
            <div class="lp-vis-doc lp-float-2"><span class="lp-doc-icon">📄</span> contract.pdf</div>
            <div class="lp-vis-doc lp-float-3"><span class="lp-doc-icon">📝</span> proposal.docx</div>
            <div class="lp-vis-doc lp-float-4"><span class="lp-doc-icon">📄</span> report.pdf</div>
          </div>
          <!-- AI Core with connecting lines -->
          <div class="lp-vis-connections" aria-hidden="true">
            <svg class="lp-vis-lines" viewBox="0 0 720 60" preserveAspectRatio="none">
              <line x1="90" y1="0" x2="360" y2="60" stroke="rgba(25,184,166,0.15)" stroke-width="1" stroke-dasharray="4,4">
                <animate attributeName="stroke-dashoffset" from="0" to="-16" dur="2s" repeatCount="indefinite"/>
              </line>
              <line x1="270" y1="0" x2="360" y2="60" stroke="rgba(25,184,166,0.12)" stroke-width="1" stroke-dasharray="4,4">
                <animate attributeName="stroke-dashoffset" from="0" to="-16" dur="2.5s" repeatCount="indefinite"/>
              </line>
              <line x1="450" y1="0" x2="360" y2="60" stroke="rgba(25,184,166,0.12)" stroke-width="1" stroke-dasharray="4,4">
                <animate attributeName="stroke-dashoffset" from="0" to="-16" dur="2.2s" repeatCount="indefinite"/>
              </line>
              <line x1="630" y1="0" x2="360" y2="60" stroke="rgba(25,184,166,0.15)" stroke-width="1" stroke-dasharray="4,4">
                <animate attributeName="stroke-dashoffset" from="0" to="-16" dur="1.8s" repeatCount="indefinite"/>
              </line>
            </svg>
            <div class="lp-vis-ai-core">
              <div class="lp-ai-core-ring"></div>
              <div class="lp-ai-core-dot"></div>
            </div>
          </div>
          <div class="lp-vis-search">
            <div class="lp-vis-search-bar">
              <span>🔍</span>
              <span class="lp-vis-typed" id="lp-typed-query"></span>
              <span class="lp-cursor">|</span>
            </div>
            <div class="lp-vis-connector"></div>
            <div class="lp-vis-answer">
              <div class="lp-vis-answer-badge">✦ AI Answer</div>
              <div class="lp-vis-answer-text">The warranty period is <strong>3 years</strong>, covering parts and labor from the date of installation.</div>
              <div class="lp-vis-sources">
                <span class="lp-vis-src"><span>📄</span> Proposal-B.pdf · p.8</span>
                <span class="lp-vis-src"><span>📄</span> Contract-A.pdf · p.12</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══════════ PROBLEM SECTION ═══════════ -->
    <section class="lp-section lp-problem">
      <div class="lp-container">
        <h2 class="lp-section-title">Stop searching through documents manually.</h2>
        <p class="lp-section-desc">Most teams waste hours digging through PDFs, contracts, and files. DocuQuery changes that.</p>
        <div class="lp-comparison">
          <div class="lp-comparison-card lp-before">
            <div class="lp-comp-label">Before DocuQuery</div>
            <div class="lp-comp-steps">
              <div class="lp-comp-step"><span class="lp-step-num">100 PDFs</span></div>
              <div class="lp-comp-arrow">↓</div>
              <div class="lp-comp-step"><span>Open file manually</span></div>
              <div class="lp-comp-arrow">↓</div>
              <div class="lp-comp-step"><span>Ctrl + F — wrong document</span></div>
              <div class="lp-comp-arrow">↓</div>
              <div class="lp-comp-step"><span>Open another PDF</span></div>
              <div class="lp-comp-arrow">↓</div>
              <div class="lp-comp-step"><span>Repeat for hours</span></div>
            </div>
          </div>
          <div class="lp-comparison-card lp-after">
            <div class="lp-comp-label lp-comp-label-good">With DocuQuery</div>
            <div class="lp-comp-steps">
              <div class="lp-comp-step lp-comp-highlight"><span class="lp-step-num">One question</span></div>
              <div class="lp-comp-arrow">↓</div>
              <div class="lp-comp-step"><span>AI searches all documents</span></div>
              <div class="lp-comp-arrow">↓</div>
              <div class="lp-comp-step"><span>Relevant evidence found</span></div>
              <div class="lp-comp-arrow">↓</div>
              <div class="lp-comp-step lp-comp-highlight"><span class="lp-step-num">Answer + source ✅</span></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══════════ HOW IT WORKS ═══════════ -->
    <section class="lp-section lp-how" id="how-it-works">
      <div class="lp-container">
        <h2 class="lp-section-title">How it works</h2>
        <p class="lp-section-desc">Three steps from documents to answers.</p>
        <div class="lp-steps">
          <div class="lp-step-card">
            <div class="lp-step-number">01</div>
            <div class="lp-step-icon">📎</div>
            <h3>Upload</h3>
            <p>Upload your PDFs and DOCX files. DocuQuery processes and indexes them automatically.</p>
          </div>
          <div class="lp-step-connector"></div>
          <div class="lp-step-card">
            <div class="lp-step-number">02</div>
            <div class="lp-step-icon">✦</div>
            <h3>Ask</h3>
            <p>Ask anything about your documents in natural language. "Where is the termination clause?"</p>
          </div>
          <div class="lp-step-connector"></div>
          <div class="lp-step-card">
            <div class="lp-step-number">03</div>
            <div class="lp-step-icon">🎯</div>
            <h3>Find</h3>
            <p>Get an evidence-backed answer with exact source references from your documents.</p>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══════════ FEATURES ═══════════ -->
    <section class="lp-section lp-features" id="features">
      <div class="lp-container">
        <h2 class="lp-section-title">Everything you need to work with documents.</h2>
        <p class="lp-section-desc">From search to extraction to review — DocuQuery handles it all.</p>
        <div class="lp-feature-grid">
          <div class="lp-feature-card">
            <div class="lp-feature-icon">✦</div>
            <h3>Ask AI</h3>
            <p>Ask questions across your documents and get grounded answers with source citations.</p>
          </div>
          <div class="lp-feature-card">
            <div class="lp-feature-icon">📋</div>
            <h3>Smart Extraction</h3>
            <p>Extract structured information — invoice numbers, vendors, amounts, dates, and more.</p>
          </div>
          <div class="lp-feature-card">
            <div class="lp-feature-icon">⚖️</div>
            <h3>Compare Documents</h3>
            <p>Compare two proposals, contracts, or invoices side by side with AI-powered analysis.</p>
          </div>
          <div class="lp-feature-card">
            <div class="lp-feature-icon">🔍</div>
            <h3>Document Review</h3>
            <p>Review documents for risks, missing information, concerns, and important findings.</p>
          </div>
          <div class="lp-feature-card">
            <div class="lp-feature-icon">📚</div>
            <h3>Source-Grounded Answers</h3>
            <p>Every answer shows exactly where the information came from — no hallucinations.</p>
          </div>
          <div class="lp-feature-card">
            <div class="lp-feature-icon">🗂️</div>
            <h3>Document Search</h3>
            <p>Search and filter large document collections by name, type, status, or content.</p>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══════════ SEARCH ANYTHING ═══════════ -->
    <section class="lp-section lp-search-section">
      <div class="lp-container">
        <h2 class="lp-section-title">From hundreds of documents to one answer.</h2>
        <p class="lp-section-desc">Ask any question. DocuQuery finds the answer across all your documents.</p>
        <div class="lp-search-demo">
          <div class="lp-search-questions">
            <div class="lp-search-q">"Where is the termination clause?"</div>
            <div class="lp-search-q">"Which proposal has the lowest price?"</div>
            <div class="lp-search-q">"What is the invoice due date?"</div>
            <div class="lp-search-q">"Which contract mentions a 3-year warranty?"</div>
            <div class="lp-search-q">"Who is responsible for implementation?"</div>
          </div>
          <div class="lp-search-result-demo">
            <div class="lp-result-header">
              <span class="lp-result-icon">✦</span>
              <span>Found in 2 documents</span>
            </div>
            <div class="lp-result-item">
              <div class="lp-result-doc">📄 Contract-A.pdf</div>
              <div class="lp-result-excerpt">"...termination requires 30 days written notice from either party..."</div>
              <div class="lp-result-meta">Page 12 · 94% relevance</div>
            </div>
            <div class="lp-result-item">
              <div class="lp-result-doc">📄 Proposal-B.pdf</div>
              <div class="lp-result-excerpt">"...either party may terminate with 60 days written notice..."</div>
              <div class="lp-result-meta">Page 8 · 87% relevance</div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══════════ USE CASES ═══════════ -->
    <section class="lp-section lp-use-cases" id="use-cases">
      <div class="lp-container">
        <h2 class="lp-section-title">Built for document-heavy industries.</h2>
        <p class="lp-section-desc">Wherever documents matter, DocuQuery helps you work faster.</p>
        <div class="lp-usecase-grid">
          <div class="lp-usecase-card">
            <div class="lp-usecase-icon">💰</div>
            <h3>Finance & Accounting</h3>
            <p>Invoices, financial statements, vendor documents, and expense reports.</p>
          </div>
          <div class="lp-usecase-card">
            <div class="lp-usecase-icon">⚖️</div>
            <h3>Legal</h3>
            <p>Contracts, agreements, policies, clauses, and compliance documents.</p>
          </div>
          <div class="lp-usecase-card">
            <div class="lp-usecase-icon">📦</div>
            <h3>Procurement</h3>
            <p>Vendor proposals, quotations, specifications, and purchase orders.</p>
          </div>
          <div class="lp-usecase-card">
            <div class="lp-usecase-icon">🏥</div>
            <h3>Healthcare</h3>
            <p>Administrative documents, policies, compliance, and documentation.</p>
          </div>
          <div class="lp-usecase-card">
            <div class="lp-usecase-icon">🎓</div>
            <h3>Education</h3>
            <p>Research papers, administrative documents, policies, and reports.</p>
          </div>
          <div class="lp-usecase-card">
            <div class="lp-usecase-icon">🏛️</div>
            <h3>Government</h3>
            <p>Policy documents, regulations, proposals, and compliance records.</p>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══════════ PRODUCT PREVIEW ═══════════ -->
    <section class="lp-section lp-preview">
      <div class="lp-container">
        <h2 class="lp-section-title">See DocuQuery in action.</h2>
        <div class="lp-preview-window">
          <div class="lp-preview-bar">
            <span class="lp-dot lp-dot-r"></span>
            <span class="lp-dot lp-dot-y"></span>
            <span class="lp-dot lp-dot-g"></span>
            <span class="lp-preview-title">DocuQuery — Ask AI</span>
          </div>
          <div class="lp-preview-content">
            <div class="lp-preview-sidebar">
              <div class="lp-preview-nav-item active">📄 Documents</div>
              <div class="lp-preview-nav-item">✦ Ask AI</div>
              <div class="lp-preview-nav-item">⚖️ Compare</div>
              <div class="lp-preview-nav-item">🔍 Review</div>
            </div>
            <div class="lp-preview-main">
              <div class="lp-preview-docs">
                <div class="lp-preview-doc-row">📄 Vendor-Proposal-A.pdf <span class="lp-pbadge lp-pbadge-ok">Ready</span></div>
                <div class="lp-preview-doc-row">📄 Vendor-Proposal-B.pdf <span class="lp-pbadge lp-pbadge-ok">Ready</span></div>
                <div class="lp-preview-doc-row">📄 Contract-2026.pdf <span class="lp-pbadge lp-pbadge-ok">Ready</span></div>
              </div>
              <div class="lp-preview-chat">
                <div class="lp-preview-msg lp-preview-msg-user">Which vendor offers the longest warranty?</div>
                <div class="lp-preview-msg lp-preview-msg-ai">
                  <strong>Vendor B</strong> offers the longest warranty at <strong>3 years</strong>, covering parts and labor.
                  <div class="lp-preview-src">📄 Vendor-Proposal-B.pdf · Page 8</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══════════ SECURITY ═══════════ -->
    <section class="lp-section lp-security" id="security">
      <div class="lp-container">
        <h2 class="lp-section-title">Security built in from day one.</h2>
        <p class="lp-section-desc">Your documents stay private and protected.</p>
        <div class="lp-security-grid">
          <div class="lp-security-item">
            <div class="lp-security-icon">🔐</div>
            <h4>Authentication</h4>
            <p>Secure sign-in with email or Google OAuth.</p>
          </div>
          <div class="lp-security-item">
            <div class="lp-security-icon">🛡️</div>
            <h4>User Isolation</h4>
            <p>Each user can only access their own documents.</p>
          </div>
          <div class="lp-security-item">
            <div class="lp-security-icon">🔒</div>
            <h4>Private Storage</h4>
            <p>Documents are stored in encrypted private storage.</p>
          </div>
          <div class="lp-security-item">
            <div class="lp-security-icon">🚫</div>
            <h4>No Secrets Exposed</h4>
            <p>API keys and credentials stay on the server.</p>
          </div>
          <div class="lp-security-item">
            <div class="lp-security-icon">📑</div>
            <h4>Source-Grounded AI</h4>
            <p>Answers cite actual document content, not AI guesses.</p>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══════════ CTA ═══════════ -->
    <section class="lp-section lp-cta-section">
      <div class="lp-container lp-cta-inner">
        <h2 class="lp-cta-title">Turn your document library into something you can actually search.</h2>
        <p class="lp-cta-desc">Start for free. No credit card required.</p>
        <div class="lp-cta-actions">
          <button class="btn btn-primary btn-lg" id="lp-cta-btn">Start using DocuQuery →</button>
        </div>
      </div>
    </section>

    <!-- ═══════════ FOOTER ═══════════ -->
    <footer class="lp-footer">
      <div class="lp-container lp-footer-inner">
        <div class="lp-footer-brand">
          <img src="/assets/logo-full.svg" alt="DocuQuery" class="lp-brand-img" />
          <p>AI-powered document intelligence.</p>
        </div>
        <div class="lp-footer-links">
          <div class="lp-footer-col">
            <h4>Product</h4>
            <a href="#features">Features</a>
            <a href="#">Ask AI</a>
            <a href="#">Compare</a>
            <a href="#">Review</a>
          </div>
          <div class="lp-footer-col">
            <h4>Resources</h4>
            <a href="#how-it-works">How it works</a>
            <a href="#use-cases">Use cases</a>
            <a href="#security">Security</a>
          </div>
          <div class="lp-footer-col">
            <h4>Account</h4>
            <a href="#" id="lp-footer-signin">Sign in</a>
            <a href="#" id="lp-footer-signup">Create account</a>
          </div>
        </div>
      </div>
      <div class="lp-container lp-footer-bottom">
        <span>© 2026 DocuQuery. All rights reserved.</span>
      </div>
    </footer>
  `;

  // ── Event Bindings ──
  const goLogin = () => window.dispatchEvent(new CustomEvent('navigate', { detail: 'login' }));
  const goSignup = () => window.dispatchEvent(new CustomEvent('navigate', { detail: 'signup' }));

  document.getElementById('lp-signin')?.addEventListener('click', goLogin);
  document.getElementById('lp-getstarted')?.addEventListener('click', goSignup);
  document.getElementById('lp-hero-cta')?.addEventListener('click', goSignup);
  document.getElementById('lp-cta-btn')?.addEventListener('click', goSignup);
  document.getElementById('lp-footer-signin')?.addEventListener('click', (e) => { e.preventDefault(); goLogin(); });
  document.getElementById('lp-footer-signup')?.addEventListener('click', (e) => { e.preventDefault(); goSignup(); });

  // Mobile menu toggle
  const mobileMenuBtn = document.getElementById('lp-mobile-menu');
  const navLinks = document.getElementById('lp-nav-links');
  mobileMenuBtn?.addEventListener('click', () => {
    navLinks?.classList.toggle('lp-nav-links-open');
  });

  // Sticky navbar
  const nav = document.getElementById('lp-nav');
  window.addEventListener('scroll', () => {
    nav?.classList.toggle('lp-nav-scrolled', window.scrollY > 20);
  }, { passive: true });

  // Typed query animation
  const queries = [
    'Where is the warranty clause?',
    'What is the total amount?',
    'Which vendor offers the best price?',
    'Show me the termination terms.',
    'Who is responsible for delivery?',
  ];
  let qIdx = 0, charIdx = 0, deleting = false;
  const typedEl = document.getElementById('lp-typed-query');
  function typeLoop() {
    if (!typedEl) return;
    const q = queries[qIdx];
    if (!deleting) {
      typedEl.textContent = q.substring(0, charIdx + 1);
      charIdx++;
      if (charIdx === q.length) { deleting = true; setTimeout(typeLoop, 2000); return; }
      setTimeout(typeLoop, 40 + Math.random() * 40);
    } else {
      typedEl.textContent = q.substring(0, charIdx);
      charIdx--;
      if (charIdx < 0) { deleting = false; qIdx = (qIdx + 1) % queries.length; charIdx = 0; setTimeout(typeLoop, 500); return; }
      setTimeout(typeLoop, 20);
    }
  }
  setTimeout(typeLoop, 800);

  // Mouse parallax on hero visual
  const heroVisual = document.getElementById('lp-hero-visual');
  if (heroVisual && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.addEventListener('mousemove', (e) => {
      const x = (e.clientX / window.innerWidth - 0.5) * 12;
      const y = (e.clientY / window.innerHeight - 0.5) * 8;
      heroVisual.style.transform = `translate(${x}px, ${y}px)`;
    }, { passive: true });
  }

  // Scroll reveal animations
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.querySelectorAll('.lp-section, .lp-feature-card, .lp-usecase-card, .lp-step-card, .lp-comparison-card, .lp-security-item, .lp-preview-window, .lp-search-demo').forEach(el => {
      el.classList.add('lp-reveal');
    });
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    document.querySelectorAll('.lp-reveal').forEach(el => revealObserver.observe(el));
  }
}
