import { render } from 'preact';
import '@fontsource-variable/google-sans';
import './phone.css';
import './trends.css';
import './home.css';
import './settings.css';
import { open } from './data.js';
import { openUp } from './opening.js';
import { Phone } from './Phone.jsx';

// iPhone only shows a button being pressed if something listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

const root = document.getElementById('phone');
// With what was saved last time, if anything: it takes a moment to read, and never holds the app up.
open().catch(() => {}).then(() => { render(<Phone />, root); openUp(root); });
