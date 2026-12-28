import { render } from 'preact';
import { controller } from './app/controller';
import { App } from './ui/App';
import './ui/styles/index.css';

const container = document.getElementById('app');
if (container) render(<App />, container);

void controller.start();
