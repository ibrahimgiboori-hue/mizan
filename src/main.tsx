import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installKashida } from './utils/kashidaDom';

createRoot(document.getElementById('root')!).render(<App />);
installKashida(document.body);
