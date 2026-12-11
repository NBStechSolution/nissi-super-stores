import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToString } from 'react-dom/server';

test('App storefront and lazy route/view modules render cleanly without ReferenceError', async () => {
  const vite = await createServer({
    server: { middlewareMode: true, watch: null },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true }
  });

  try {
    const [{ default: App }, { StoreProvider }] = await Promise.all([
      vite.ssrLoadModule('/src/App.jsx'),
      vite.ssrLoadModule('/src/context/StoreContext.jsx')
    ]);

    const appHtml = renderToString(React.createElement(App));
    assert.match(appHtml, /Nissi Super Stores/i);
    assert.match(appHtml, /Sona Masoori Raw Rice/i);

    const viewModules = [
      '/src/components/CheckoutView.jsx',
      '/src/components/OrderTrackingView.jsx',
      '/src/components/AdminDashboard.jsx',
      '/src/components/DeliveryStaffView.jsx'
    ];

    for (const modPath of viewModules) {
      const mod = await vite.ssrLoadModule(modPath);
      const html = renderToString(
        React.createElement(StoreProvider, null, React.createElement(mod.default))
      );
      assert.ok(html.length > 0, `Expected non-empty SSR render for ${modPath}`);
    }
  } finally {
    await vite.close();
  }
});
