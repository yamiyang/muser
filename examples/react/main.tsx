import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const query = new URL(location.href).searchParams;
const route = query.get('compare') === '1' ? import('./Compare') : import('./Mixer');
route.then(({ default: Page }) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Page />
    </StrictMode>
  );
});
