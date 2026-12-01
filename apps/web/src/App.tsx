import { BrowserRouter, Link, Navigate, NavLink, Route, Routes } from 'react-router-dom';

import { AuthProvider } from './auth/AuthProvider';
import { AccountMenu } from './auth/SignIn';
import { SavedProvider } from './saved/SavedProvider';
import { BookPage } from './routes/BookPage';
import { FavoritesPage } from './routes/FavoritesPage';
import { HomePage } from './routes/HomePage';
import { ReaderPage } from './routes/ReaderPage';

import './styles/app.css';

function Masthead() {
  return (
    <header className="masthead">
      <Link to="/" className="masthead__brand">
        <span className="masthead__mark" aria-hidden="true" />
        Companion
      </Link>

      <nav className="masthead__nav" aria-label="Main">
        <NavLink
          to="/saved"
          className={({ isActive }) => `masthead__link${isActive ? ' masthead__link--on' : ''}`}
        >
          Saved
        </NavLink>
      </nav>

      <AccountMenu />
    </header>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SavedProvider>
          {/* Lets keyboard users jump past the header straight into the text. */}
          <a className="skip-link" href="#main">
            Skip to content
          </a>
          <Masthead />
          <main id="main">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/saved" element={<FavoritesPage />} />
              <Route path="/read/:bookId" element={<BookPage />} />
              <Route path="/read/:bookId/:chapter" element={<ReaderPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </SavedProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
