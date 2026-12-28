import { render } from 'preact';
import { App } from './App.jsx';
// SN Pro, the same font as the phone app; bundled, so no network is needed.
import '@fontsource-variable/sn-pro';
import './styles.css';

render(<App />, document.getElementById('app'));
