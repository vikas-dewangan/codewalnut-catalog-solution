import { useState, useEffect, useRef, useCallback } from 'react';
import './App.css';

const API_BASE = '/api';
const DEBOUNCE_MS = 300;
const PAGE_SIZE = 20;

const USD_FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
});

function formatUsd(cents) {
  return USD_FORMATTER.format(cents / 100);
}

export default function App() {

  const [token, setToken] = useState(null);
  const [role, setRole] = useState(null);

  const [loginError, setLoginError] = useState(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(0);

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [hidingId, setHidingId] = useState(null);
  const [hideError, setHideError] = useState(null);

  const abortRef = useRef(null);
  const debounceRef = useRef(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  const clearPendingRequests = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const clearSession = useCallback(
    (message = null) => {
      clearPendingRequests();
      setToken(null);
      setRole(null);
      setItems([]);
      setTotal(0);
      setTotalPages(0);
      setPage(0);
      setQuery('');
      setCategory('');
      setSearchError(null);
      setHideError(null);
      setSearchLoading(false);
      setHidingId(null);
      setLoginError(message);
    },
    [clearPendingRequests]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingRequests();
    };
  }, [clearPendingRequests]);

  const runSearch = useCallback(
    async (q, cat, targetPage) => {
      if (!token) return;

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++requestIdRef.current;

      setSearchLoading(true);
      setSearchError(null);
      setHideError(null);

      const params = new URLSearchParams();
      const trimmed = q.trim();
      if (trimmed) params.set('q', trimmed);
      if (cat) params.set('category', cat);
      params.set('page', String(targetPage));
      params.set('size', String(PAGE_SIZE));

      try {
        const res = await fetch(`${API_BASE}/products/search?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });

        if (!mountedRef.current || reqId !== requestIdRef.current) return;

        if (res.status === 401) {
          clearSession('Session expired. Please sign in again.');
          return;
        }

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          let message = `Search failed (${res.status})`;
          try {
            const json = JSON.parse(text);
            if (json?.message) message = json.message;
          } catch {
            if (text) message = text;
          }
          setSearchError(message);
          setSearchLoading(false);
          return;
        }

        const data = await res.json();
        if (!mountedRef.current || reqId !== requestIdRef.current) return;

        setItems(Array.isArray(data.items) ? data.items : []);
        setTotal(data.total ?? 0);
        setTotalPages(data.totalPages ?? 0);
        setPage(data.page ?? targetPage);
        setSearchLoading(false);
      } catch (err) {
        if (!mountedRef.current || err.name === 'AbortError' || reqId !== requestIdRef.current) {
          return;
        }
        setSearchError(err.message || 'Network error while searching.');
        setSearchLoading(false);
      }
    },
    [token, clearSession]
  );

  // Debounced search when query, category, or token changes (always resets to page 0)
  useEffect(() => {
    if (!token) return;

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    debounceRef.current = setTimeout(() => {
      runSearch(query, category, 0);
    }, DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [query, category, token, runSearch]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError(null);

    const form = new FormData(e.target);
    const username = String(form.get('username') || '').trim();
    const password = String(form.get('password') || '');

    if (!username || !password) {
      setLoginError('Please enter both username and password.');
      return;
    }

    setLoginLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      if (res.status === 401 || res.status === 400) {
        setLoginError('Invalid username or password.');
        setLoginLoading(false);
        return;
      }

      if (!res.ok) {
        setLoginError(`Sign in failed (${res.status}). Please try again.`);
        setLoginLoading(false);
        return;
      }

      const data = await res.json();
      setToken(data.accessToken);
      setRole(data.role);
      setLoginError(null);
      setLoginLoading(false);
    } catch {
      setLoginError('Unable to reach authentication service.');
      setLoginLoading(false);
    }
  };

  const handlePageChange = (newPage) => {
    if (newPage < 0 || newPage >= totalPages || newPage === page) return;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    runSearch(query, category, newPage);
  };

  const handleClear = () => {
    setQuery('');
    setCategory('');
    setSearchError(null);
    setHideError(null);
  };

  const handleHide = async (id) => {
    if (!token || role !== 'ADMIN') return;
    setHideError(null);
    setHidingId(id);

    try {
      const res = await fetch(`${API_BASE}/products/${encodeURIComponent(id)}/visibility`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ active: false }),
      });

      if (res.status === 401) {
        clearSession('Session expired. Please sign in again.');
        return;
      }

      if (res.status === 403) {
        setHideError('You do not have permission to hide products.');
        setHidingId(null);
        return;
      }

      if (!res.ok) {
        setHideError(`Failed to hide product ${id} (${res.status}).`);
        setHidingId(null);
        return;
      }

      setHidingId(null);

      runSearch(query, category, page);
    } catch (err) {
      setHideError(err.message || 'Network error while hiding product.');
      setHidingId(null);
    }
  };

  if (!token) {
    return (
      <main className="login-shell">
        <div className="card shadow-sm login-card">
          <div className="card-body p-4 p-md-5">
            <div className="text-center mb-4">
              <div className="brand-mark mx-auto mb-2">SH</div>
              <h1 className="h4 fw-bold mb-1">SearchHub Catalog</h1>
              <p className="text-secondary small mb-0">Sign in to search the inventory</p>
            </div>

            {loginError && (
              <div className="alert alert-danger py-2 small" role="alert">
                {loginError}
              </div>
            )}

            <form onSubmit={handleLogin} noValidate>
              <div className="mb-3">
                <label htmlFor="username" className="form-label fw-medium">
                  Username
                </label>
                <input
                  type="text"
                  className="form-control"
                  id="username"
                  name="username"
                  required
                  autoComplete="username"
                  autoFocus
                />
              </div>

              <div className="mb-4">
                <label htmlFor="password" className="form-label fw-medium">
                  Password
                </label>
                <input
                  type="password"
                  className="form-control"
                  id="password"
                  name="password"
                  required
                  autoComplete="current-password"
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary w-100 py-2 fw-medium"
                disabled={loginLoading}
              >
                {loginLoading ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="navbar navbar-light bg-white border-bottom sticky-top">
        <div className="container py-1">
          <span className="navbar-brand fw-bold d-flex align-items-center gap-2 mb-0">
            <span className="brand-mark brand-mark-sm">SH</span>
            SearchHub Catalog
          </span>
          <div className="d-flex align-items-center gap-3">
            <span className="badge text-bg-light border role-badge">
              {role}
            </span>
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => clearSession(null)}
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="container py-4">
        <section className="card shadow-sm border-0 mb-4" aria-label="Search filters">
          <div className="card-body p-3 p-md-4">
            <form className="row g-3 align-items-end" onSubmit={(e) => e.preventDefault()}>
              <div className="col-md-6">
                <label htmlFor="searchQuery" className="form-label fw-medium">
                  Name prefix
                </label>
                <input
                  type="search"
                  className="form-control"
                  id="searchQuery"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. alpha, item, a+b..."
                  maxLength={80}
                  autoComplete="off"
                />
              </div>

              <div className="col-md-4">
                <label htmlFor="categorySelect" className="form-label fw-medium">
                  Category
                </label>
                <select
                  className="form-select"
                  id="categorySelect"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">All categories</option>
                  <option value="TOOLS">TOOLS</option>
                  <option value="OFFICE">OFFICE</option>
                  <option value="ELECTRONICS">ELECTRONICS</option>
                </select>
              </div>

              <div className="col-md-2">
                <button
                  type="button"
                  className="btn btn-outline-secondary w-100"
                  onClick={handleClear}
                  disabled={!query && !category}
                >
                  Clear
                </button>
              </div>
            </form>
            <div className="form-text mt-2">
              Literal prefix match on product name (debounced {DEBOUNCE_MS} ms).
            </div>
          </div>
        </section>

        {searchError && (
          <div className="alert alert-danger alert-dismissible fade show" role="alert">
            {searchError}
            <button
              type="button"
              className="btn-close"
              aria-label="Close error"
              onClick={() => setSearchError(null)}
            />
          </div>
        )}

        {hideError && (
          <div className="alert alert-warning alert-dismissible fade show" role="alert">
            {hideError}
            <button
              type="button"
              className="btn-close"
              aria-label="Close warning"
              onClick={() => setHideError(null)}
            />
          </div>
        )}

        <div className="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
          <div className="text-secondary small">
            <strong>{total.toLocaleString()}</strong> result{total !== 1 ? 's' : ''} found
            {totalPages > 0 && ` (page ${page + 1} of ${totalPages.toLocaleString()})`}
          </div>
          {searchLoading && (
            <div className="d-flex align-items-center gap-2 text-primary small" role="status">
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
              <span>Searching...</span>
            </div>
          )}
        </div>

        <section className="card shadow-sm border-0">
          {items.length === 0 && !searchLoading ? (
            <div className="card-body text-center py-5 text-secondary">
              No active products match your search.
            </div>
          ) : (
            <div className={`table-responsive ${searchLoading ? 'results-dimmed' : ''}`}>
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th scope="col">ID</th>
                    <th scope="col">Name</th>
                    <th scope="col">Category</th>
                    <th scope="col" className="text-end">Price</th>
                    {role === 'ADMIN' && (
                      <th scope="col" className="text-end">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td className="font-monospace small text-secondary">{item.id}</td>
                      <td className="fw-medium">{item.name}</td>
                      <td>
                        <span className="badge text-bg-light border fw-normal">
                          {item.category}
                        </span>
                      </td>
                      <td className="text-end font-monospace">{formatUsd(item.priceCents)}</td>
                      {role === 'ADMIN' && (
                        <td className="text-end">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            onClick={() => handleHide(item.id)}
                            disabled={hidingId === item.id}
                          >
                            {hidingId === item.id ? 'Hiding...' : 'Hide'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {totalPages > 1 && (
          <nav aria-label="Search results pagination" className="mt-4">
            <ul className="pagination justify-content-center align-items-center gap-2 mb-0">
              <li className={`page-item ${page === 0 ? 'disabled' : ''}`}>
                <button
                  type="button"
                  className="page-link rounded"
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page === 0}
                >
                  Previous
                </button>
              </li>
              <li className="px-2 text-secondary small">
                Page {page + 1} of {totalPages.toLocaleString()}
              </li>
              <li className={`page-item ${page >= totalPages - 1 ? 'disabled' : ''}`}>
                <button
                  type="button"
                  className="page-link rounded"
                  onClick={() => handlePageChange(page + 1)}
                  disabled={page >= totalPages - 1}
                >
                  Next
                </button>
              </li>
            </ul>
          </nav>
        )}
      </main>
    </div>
  );
}

// Demo accounts: viewer / ViewerDemo123! or admin / AdminDemo123!