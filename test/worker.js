import { Mot } from '../src/index';
import Wrapper from './components/wrapper';

const muse = new Mot([
  new Wrapper({
    canvas: document.querySelector('#canvas'),
    width: 2000,
    height: 2000,
  }),
]);

muse.render();
