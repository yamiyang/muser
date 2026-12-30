const query = new URL(location.href).searchParams;
const route = query.get('compare') === '1' ? import('./Compare') : import('./Mixer');
Promise.all([import('./bootstrap'), route]).then(([{ mount }, { default: Page }]) => mount(Page));
