import { render } from 'preact';

function Bootstrap() {
  return <main>Wireless Move</main>;
}

const container = document.getElementById('app');
if (container) render(<Bootstrap />, container);
