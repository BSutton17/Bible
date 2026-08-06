import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';

import { BookPage } from './routes/BookPage';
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
    </header>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      {/* Lets keyboard users jump past the header straight into the text. */}
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Masthead />
      <main id="main">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/read/:bookId" element={<BookPage />} />
          <Route path="/read/:bookId/:chapter" element={<ReaderPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}
