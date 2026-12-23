import { mount } from 'svelte';
import './ui/app.css';
import App from './ui/App.svelte';
import { registerFonts } from './ui/fonts.ts';

const target = document.getElementById('app');
if (!target) throw new Error('Element #app fehlt in index.html');

registerFonts().catch((error: unknown) => console.warn('Schrift nicht geladen', error));
mount(App, { target });
