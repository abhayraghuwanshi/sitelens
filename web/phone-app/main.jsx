import { render } from 'preact';
import '@fontsource-variable/sn-pro';
import './phone.css';
import { Phone } from './Phone.jsx';

// iPhone only shows a button being pressed if something listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

render(<Phone />, document.getElementById('phone'));
