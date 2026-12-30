// Entry point for the single-file build (npm run standalone). The Next.js app uses src/app instead.
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/grenze-gotisch';
import '@fontsource/alegreya-sans/latin-400.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import './app/globals.css';
import Game from './ui/Game';

createRoot(document.getElementById('game')!).render(<Game />);
