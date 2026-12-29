import { render } from 'preact';
import { App } from './App.jsx';
// Google Sans, the same font as the phone app; bundled, so no network is needed.
import '@fontsource-variable/google-sans';
import './styles.css';

render(<App />, document.getElementById('app'));
