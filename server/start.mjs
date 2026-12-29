import { createServer, preview, loadEnv } from 'vite';
process.umask(0o077);
const built = process.argv.includes('--preview');
Object.assign(process.env, loadEnv(built ? 'production' : 'development', process.cwd(), 'VITE_'));
const { createBackend } = await import('./api.mjs');
function attach(server) {
  const backend = createBackend();
  server.middlewares.use('/api', backend.handle);
  server.httpServer?.once('close', backend.close);
}
const options = {
  plugins: [{ name: 'smart-ride-api', enforce: 'pre', configureServer: attach, configurePreviewServer: attach }],
};
const server = built ? await preview(options) : await createServer(options);
if (!built) await server.listen();
server.printUrls();
