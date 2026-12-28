import { render } from 'preact';
import '@fontsource-variable/sn-pro';
import './phone.css';
import { openUp } from './opening.js';
import { Phone } from './Phone.jsx';

// iPhone only shows a button being pressed if something listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

const root = document.getElementById('phone');
render(<Phone />, root);
openUp(root);
