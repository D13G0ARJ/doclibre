import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ProveedorUI } from './componentes/ui';
import { iniciarTema } from './lib/tema';

iniciarTema();

createRoot(document.getElementById('root')!).render(
  <ProveedorUI>
    <App />
  </ProveedorUI>,
);
