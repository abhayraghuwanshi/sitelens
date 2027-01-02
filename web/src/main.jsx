import { render } from 'preact';
import { App } from './App.jsx';
import { trail } from './next/trail.js';
// Google Sans, the same font as the phone app; bundled, so no network is needed.
import '@fontsource-variable/google-sans';
import './styles.css';

trail.start();
render(<App />, document.getElementById('app'));
