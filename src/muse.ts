import Element from './element';
import env, { ENV } from './utils/env';
import { addEventListener } from './worker/message';
import { Data } from './const/common';

export default class Muse {
  constructor(public childs: Element[]) {
    if (env === ENV.worker) addEventListener(this);
  }

  render(props: Data = {}) {
    this.childs.forEach((element) => element.init(props));
  }
}
