import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// xfwd: a API sabe o endereço real de quem acessa pelo Vite (ex.: celular na rede), e não só "localhost".
export default defineConfig({ plugins: [react()], server: { host: '0.0.0.0', port: 5173, proxy: { '/api': { target: 'http://localhost:3001', xfwd: true } } } });
